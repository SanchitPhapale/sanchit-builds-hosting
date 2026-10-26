SANCHIT BUILDS HOSTING — FULL-STACK STARTER
===========================================

WHAT THIS IS
------------
A personal static-website hosting dashboard built with:
- Frontend: HTML, CSS, Vanilla JavaScript
- Backend: Node.js + Express
- Upload handling: ZIP upload or individual files
- Local storage: data/sites and data/projects.json
- Admin password login and session cookie

It can publish static sites locally under paths like:
http://localhost:3000/sites/ctc/

IMPORTANT HOSTING LIMITATIONS
-----------------------------
1. This starter publishes URLs under /sites/<project-slug>/ on the same app domain.
   It does NOT automatically create ctc.sanchitbuilds.com or wildcard DNS.
2. Render's normal local filesystem is ephemeral. Uploaded websites may disappear
   after a redeploy/restart unless a persistent disk or external object storage is
   configured. For durable production use, connect Cloudflare R2 (or another object
   store) and design a domain-routing layer.
3. This starter is for your personal workspace. Do not expose public registration.
4. Individual file upload is intended for files in one folder. Use ZIP uploads to
   preserve directory structures and assets.
5. Uploaded HTML/JS is executable web content. Only upload files you trust. This
   MVP does not isolate uploaded websites on separate origins, so do not use it as
   a public multi-user hosting service without redesigning the security model.
6. The Express session store is in-memory for this starter. It is fine for local
   testing but is not suitable for a scaled production deployment.

LOCAL SETUP (VS CODE)
---------------------
1. Install Node.js 20 or newer.
2. Extract this ZIP and open the folder "sanchit-builds-hosting-fullstack" in VS Code.
3. Open a terminal in that folder.
4. Install dependencies:
      npm install
5. Copy .env.example to a new file named .env.
   Windows PowerShell:
      Copy-Item .env.example .env
   Command Prompt:
      copy .env.example .env
6. Open .env and set:
      ADMIN_PASSWORD=use-a-long-unique-password-here
      SESSION_SECRET=put-at-least-32-random-characters-here
      PORT=3000
      MAX_UPLOAD_MB=50
   ADMIN_PASSWORD must be at least 12 characters.
   SESSION_SECRET must be at least 32 characters.
7. Start the app:
      npm start
8. Open http://localhost:3000
9. Sign in using ADMIN_PASSWORD from your .env file.
10. Upload a ZIP containing index.html at the ZIP root, or inside one top-level
    folder. The uploaded site appears at /sites/<slug>/.

ZIP FILE EXAMPLE
----------------
ctcwise-site.zip
  index.html
  style.css
  script.js
  assets/
    logo.png

The ZIP should contain the site files directly, not another ZIP file.

RENDER DEPLOYMENT
-----------------
1. Create a private GitHub repository and upload the project files.
2. Do NOT commit .env. The .gitignore file excludes it.
3. In Render, create a new Web Service and connect your repository.
4. Use:
      Runtime: Node
      Build Command: npm install
      Start Command: npm start
5. In Render Environment Variables, add:
      ADMIN_PASSWORD = a long unique password (12+ characters)
      SESSION_SECRET = a random secret of 32+ characters
      NODE_ENV = production
      MAX_UPLOAD_MB = 50
6. Deploy and open the Render service URL. Sign in and test with a small static ZIP.
7. Before relying on uploaded projects, configure durable storage. A Render disk
   can preserve local files when mounted and your code is adjusted to use its mount
   path; alternatively use Cloudflare R2. Without that, uploaded files can be lost
   on redeploy/restart.
8. Custom subdomains like ctcwise.sanchitbuilds.com require additional DNS, TLS,
   and routing configuration. They are not provisioned automatically by this starter.

SECURITY CHECKLIST
------------------
- Use a unique password and secret; never paste real secrets into public chats.
- Keep .env private and never commit it to GitHub.
- Use private GitHub repository if you prefer not to publish source.
- Only upload your own trusted website files.
- Set upload limits appropriate to your plan.
- Add persistent storage and a durable session store before production use.
- Do not offer public signup until sites are isolated on separate origins and
  abuse/security protections have been implemented.

TROUBLESHOOTING
---------------
- "Missing ADMIN_PASSWORD or SESSION_SECRET": create .env and set both.
- "For safety...": ADMIN_PASSWORD must be 12+ chars and SESSION_SECRET 32+ chars.
- "npm is not recognized": install Node.js LTS, restart VS Code, run node -v and npm -v.
- Upload says index.html missing: make sure the ZIP contains index.html at root or
  inside one top-level folder.
- Project does not survive Render redeploy: configure a Render persistent disk or
  external object storage. This is expected with ephemeral local storage.
