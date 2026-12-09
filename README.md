# TrustVault
### Secure Document Sharing and Access Control Platform

## Project Overview

TrustVault is a secure document-sharing platform that allows users to upload, manage, share and control access to confidential documents.

It provides authentication, permission-based access, access revocation and tamper-evident audit logging.

## Key Features

- User Registration and Login
- Secure Document Upload
- Private Document Storage
- Document Sharing
- View and Download Permissions
- Immediate Access Revocation
- Audit Logging and Verification
- Responsive Dashboard

## Technology Stack

**Frontend**
- React
- TypeScript
- Vite
- Tailwind CSS

**Backend**
- Supabase
- PostgreSQL
- Supabase Edge Functions
- Supabase Authentication
- Supabase Storage

**Security**
- Row Level Security (RLS)
- HMAC-SHA256
- Server-side Authorization
- Private Storage Buckets

**Deployment**
- Netlify
- GitHub
- Supabase

## Project Architecture

React Frontend → Supabase Authentication → PostgreSQL Database → Private Storage → Edge Functions.

## Installation

```bash
git clone https://github.com/sksameer45/TrustVault.git

cd TrustVault

npm install
```

Create a `.env` file:

```env
VITE_SUPABASE_URL=your_supabase_url
VITE_SUPABASE_ANON_KEY=your_supabase_key
```

Configure your Supabase database, storage, security policies and Edge Functions.

Start the application:

```bash
npm run dev
```

## Available Commands

```bash
npm run dev
npm run build
npm run preview
npm run lint
npm run typecheck
```

## Deployment

- Frontend: Netlify
- Backend: Supabase
- Source Code: GitHub

## Future Enhancements

- Multi-Factor Authentication
- Email Notifications
- Document Version Management
- Advanced Activity Monitoring
- Document Expiration

## Conclusion

TrustVault provides secure document management through authentication, access control, private storage and tamper-evident audit logging.

It demonstrates full-stack development and practical application security.

#GIT REPO : https://github.com/sksameer45/TrustVault/tree/main
#LIVE DEMO : https://trustvault-secure-do-4t4q.bolt.host

## Author

Developed as a Full-Stack Secure Document Sharing Project.
