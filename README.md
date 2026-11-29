# Contacte.ar

A Progressive Web App (PWA) for creating and sharing contact lists with granular access control.

🔗 **Live app:** https://contactear.netlify.app

---

## What it does

Contacte.ar lets users organize contacts into custom lists and share them with other registered users. Each list can be shared with read-only or read/write permissions, making it useful for teams, projects, or any collaborative context.

## Features

- User authentication (register / login)
- Create and manage personal contact lists
- Import contacts from vCard (.vcf) or CSV files, or from the device contact picker where supported
- Share lists by email with granular permissions (read or read/write access)
- Installable as a PWA on desktop and mobile
- Responsive design, works on any device

## Tech Stack

- **Frontend:** Vanilla JavaScript (ES6+), HTML5, CSS3, Bootstrap 5
- **Backend/Database:** Supabase (PostgreSQL, Auth, Row Level Security)
- **PWA:** Service Worker, Web App Manifest
- **Hosting:** Netlify

## Architecture Notes

- All data access is controlled through Supabase Row Level Security (RLS) policies
- Authentication handled via Supabase Auth
- No backend server — client communicates directly with Supabase
