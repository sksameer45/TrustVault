import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function genericError(status: number, message: string): Response {
  return json({ error: message }, status);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return genericError(401, "Authentication required");
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_ANON_KEY") ?? "",
      { global: { headers: { Authorization: authHeader } } },
    );

    const { data: claims, error: claimsErr } = await supabase.auth.getUser();
    if (claimsErr || !claims?.user) {
      return genericError(401, "Authentication required");
    }

    // derive the document id from the path: /functions/v1/serve-document/<id>
    const url = new URL(req.url);
    const parts = url.pathname.split("/").filter(Boolean);
    const documentId = parts[parts.length - 1];
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!documentId || !uuidPattern.test(documentId)) {
      return genericError(400, "Invalid document id");
    }

    // the single server-side authorization decision (G1/G2/G3)
    const { data: access, error: accessErr } = await supabase.rpc("can_access_document", {
      p_document_id: documentId,
    });
    if (accessErr) {
      console.error("access check failed", accessErr.message);
      return genericError(500, "Could not verify access");
    }
    const decision = access?.[0];
    if (!decision || !decision.can_view) {
      await supabase.rpc("log_audit", {
        p_action: "access.denied",
        p_document_id: documentId,
        p_target: null,
        p_detail: "document access denied",
      }).catch(() => {});
      return genericError(403, "You do not have access to this document");
    }

    const download = url.searchParams.get("download") === "1";
    if (download && !decision.can_download) {
      await supabase.rpc("log_audit", {
        p_action: "access.denied",
        p_document_id: documentId,
        p_target: null,
        p_detail: "download denied: view-only permission",
      }).catch(() => {});
      return genericError(403, "Download not permitted for this document");
    }

    const { data: doc, error: docErr } = await supabase
      .from("documents")
      .select("name, mime_type, storage_path, owner_id")
      .eq("id", documentId)
      .maybeSingle();
    if (docErr || !doc) {
      console.error("document fetch failed", docErr?.message);
      return genericError(404, "Document not found");
    }

    const { data: file, error: fileErr } = await supabase.storage
      .from("documents")
      .download(doc.storage_path);
    if (fileErr || !file) {
      console.error("storage download failed", JSON.stringify(fileErr));
      return genericError(500, "Could not read document contents");
    }

    const action = download ? "document.downloaded" : "document.viewed";
    await supabase.rpc("log_audit", {
      p_action: action,
      p_document_id: documentId,
      p_target: null,
      p_detail: download ? "file downloaded" : "file viewed",
    }).catch((e) => console.error("audit log failed", JSON.stringify(e)));

    const bytes = await file.arrayBuffer();
    const headers: Record<string, string> = {
      ...corsHeaders,
      "Content-Type": doc.mime_type,
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": download
        ? `attachment; filename="${doc.name.replace(/["\r\n]/g, "")}"`
        : `inline; filename="${doc.name.replace(/["\r\n]/g, "")}"`,
      "Cache-Control": "private, no-store",
    };
    return new Response(bytes, { status: 200, headers });
  } catch (err) {
    console.error("serve-document error", err instanceof Error ? err.message : String(err));
    return genericError(500, "Internal server error");
  }
});
