# CampusPulse AI

An academic, hackathon, and campus deadline copilot that turns college circulars, posters, PDFs, and notices into structured schedules with **Gemini AI** analysis, conflict detection, preparation checklists, and **Email / WhatsApp** reminders.

## Key Features
- **Gemini AI Deep Analysis:** Upload an image poster, PDF, or document (or paste notice text) to extract title, deadline date & time, organizer (`Hosted By`), domain/genre/tracks, prizes/perks, speaker/coordinator, venue/portal, optional submission link, and a tailored preparation checklist.
- **3-Phase Analysis Progress:** Shows real-time step progress while reading attachments and sending them to `/api/parse-notice`.
- **Conflict Detection:** Flags overlapping active schedules on the same date with a filterable conflict banner.
- **Smart Timeline & Edit Controls:** Light/dark mode, category & priority filters, search, pagination, inline checklist progress bars, CSV export, and full Edit/Delete controls on every schedule card.
- **Professional Dual-Template Reminders:** Sends cleanly formatted Email (Resend) and WhatsApp (Meta Cloud API) notifications—automatically including a direct submission link when present, or a clean reminder format when none is required.
- **Message Log with Undo:** View dispatched/generated reminders, delete individual entries, and restore accidental deletions within 5 seconds.

## Tech Stack
- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, Lucide React
- **Backend (Serverless):** Vercel Functions (`api/parse-notice.js`, `api/notify.js`)
- **AI Model:** Google Gemini API (`gemini-2.5-flash` via server-side `GEMINI_API_KEY`)
- **Optional Infrastructure:** Upstash Redis (distributed rate limiting), Resend (email), Meta WhatsApp Cloud API

## Project Structure
```text
├── api/
│   ├── notify.js          # Serverless email & WhatsApp dispatcher
│   └── parse-notice.js    # Serverless Gemini multimodal notice analyzer
├── public/
│   └── 404.html           # Custom 404 page
├── src/
│   ├── utils/
│   │   ├── parser.ts      # Gemini normalizer, text fallback & reminder templates
│   │   └── storage.ts     # localStorage, WebP conversion, PDF text, conflict & CSV helpers
│   ├── App.tsx            # Main application UI
│   ├── index.css          # Tailwind CSS styles
│   ├── main.tsx           # React entry point
│   └── types.ts           # TypeScript interfaces
├── index.html             # Vite entry HTML
├── package.json
├── postcss.config.js
├── tailwind.config.js
├── tsconfig.json
├── vercel.json
└── vite.config.ts
```

## Deploy on Vercel
1. Upload all project files and folders (`api/`, `public/`, `src/`, and root config files) to your GitHub repository.
2. Import the repository into **Vercel** (Framework Preset: **Vite**, Build Command: `vite build`, Output Directory: `dist`).
3. Add Environment Variables under **Project → Settings → Environment Variables**:
   - `GEMINI_API_KEY` *(required for image, PDF, and document analysis)*
   - `RESEND_API_KEY` *(optional — for live email alerts)*
   - `WHATSAPP_TOKEN` & `WHATSAPP_PHONE_ID` *(optional — for live WhatsApp alerts)*
   - `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN` *(optional — for distributed rate limiting)*
4. Trigger a **Redeploy** after saving environment variables.

## Local Development
```bash
npm install
npm run dev
```

## Privacy & Security
- API keys are kept strictly server-side inside Vercel Environment Variables.
- User schedules, preferences, and message logs are stored locally in the browser (`localStorage`).
