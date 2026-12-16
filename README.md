JARVIS — Personal AI Assistant

JARVIS is a phone-first personal assistant built as an installable Progressive Web App (PWA).

The project is being developed as a private, single-user assistant that can eventually be accessed across multiple devices.

Current Development Status

Implemented

- Responsive chat interface.
- Existing JARVIS visual design.
- Browser-based speech recognition where supported.
- Speech synthesis for assistant replies.
- Local conversation history.
- Local memory management.
- PWA manifest.
- Service worker for offline app-shell caching.
- Installable app icons (192px and 512px).
- Vite-based frontend configuration.

Not Yet Implemented

- Cloud backend.
- Secure user authentication and sessions.
- Cloud database and multi-device synchronisation.
- Production AI provider integration.
- Production deployment.
- Full offline chat functionality.

Planned Architecture

The intended architecture is:

- Cloudflare Pages: Frontend hosting.
- Cloudflare Workers: Backend API and request handling.
- Cloudflare D1: Persistent storage for conversations and memories.
- Cloud AI provider: AI responses, subject to age eligibility, provider terms and cost requirements.

This architecture is planned and has not yet been deployed.

Project Structure

JARVIS/
├── index.html
├── main.js
├── style.css
├── package.json
├── .gitignore
├── README.md
├── public/
│   ├── manifest.webmanifest
│   ├── sw.js
│   └── icons/
│       ├── icon-192.png
│       └── icon-512.png
└── worker/
    └── (planned backend files)

Frontend Development

The frontend uses Vite.

Requirements

- Node.js
- npm

Install dependencies

npm install

Start development server

npm run dev

Create production build

npm run build

Preview production build

npm run preview

The production build is generated in the "dist/" directory.

PWA Capabilities

The PWA is designed to:

- Install through a supported browser.
- Cache the application shell.
- Load previously cached interface files when offline.

AI responses will require an internet connection and a working backend.

Speech recognition and speech synthesis depend on browser and device support.

Security Principles

- Never commit API keys, passwords or private access codes.
- Never expose AI provider credentials in frontend JavaScript.
- Use secure authentication for backend access.
- Validate incoming requests on the server.
- Restrict access to the single authorised user.
- Keep user data separated and protected.

Cost Objective

The development target is to operate using free service tiers wherever possible.

No lifetime-free hosting or AI service is guaranteed. Provider limits, eligibility requirements and pricing must be checked before integration.

Development Roadmap

1. Complete repository preparation.
2. Verify the PWA configuration and production build.
3. Configure cloud hosting.
4. Implement the backend API.
5. Set up secure authentication.
6. Configure persistent database storage.
7. Connect the frontend to the cloud backend.
8. Select and integrate an eligible AI provider.
9. Test security, offline behaviour and multi-device synchronisation.

---

Project: JARVIS Personal Assistant
Platform: Progressive Web App
Status: Active Development
Priority: Cloud-based, private, multi-device assistant
