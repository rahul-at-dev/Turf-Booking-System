# Tom & Jerry Sports Arena — Multi-Court Turf Booking & Split-Payment PWA

A production-ready Progressive Web App (PWA) for booking indoor box cricket and 5v5 futsal turf slots at **Tom & Jerry Sports Arena** (*195/12 Alampalayam, Pallipalayam, Erode, Tamil Nadu*).

Built with **React 19, TypeScript, Tailwind CSS v4, HTML5 Canvas, Vite PWA, and Supabase (PostgreSQL + Auth + Realtime + Row Level Security)**, the application solves real-world sports venue challenges: hierarchical half-pitch/full-ground double-booking prevention at the database layer, dynamic peak/off-peak multi-slot pricing, Splitwise-style live team bill splitting via shareable links (`?split=TJ-XXXX`), offline QR entry passes, and role-based arena administration.

---

## Key Features

- **Interactive 2.5D Isometric Arena Explorer (Custom HTML5 Canvas):**
  - Zero external 3D models — renders striped artificial turf (`110 × 55 ft`), Court A box-cricket strip with blue stumps, Court B 5v5 futsal goalposts, perimeter safety netting, toggleable overhead steel truss roof wireframe, and a smooth **Daylight / Floodlight Night Mode** transition.
  - Click directly on **Court A** or **Court B** on the canvas to pan/zoom and sync two-way with the booking panel.
- **Database-Enforced Half-Pitch & Full-Ground Conflict Prevention:**
  - Supports `Court A (Box Cricket)`, `Court B (5v5 Futsal)`, and `Full Ground (7v7 Merged)`.
  - Booking `Court A` at `06:00 PM` automatically blocks `Full Ground` for `06:00 PM` while keeping `Court B` open; booking `Full Ground` atomically locks both halves.
- **Dynamic Peak & Off-Peak Multi-Slot Pricing:**
  - Off-Peak (`06:00 AM – 04:00 PM`, default `₹600/hr`) and Evening Peak (`05:00 PM – 11:00 PM`, default `₹1,200/hr`) with live itemized multi-hour breakdowns and admin-editable court rates.
- **Splitwise-Style Team Split-Payments & QR Entry Tickets:**
  - Split any booking across `2–14` players, generate a crisp scannable **QR Entry Pass** (`TJ-XXXX`), and share a direct `/?split=TJ-XXXX` invite link (or 1-tap WhatsApp message).
  - Teammates opening `/?split=TJ-XXXX` can settle their share via **"Pay My Share"**, updating the `split_participants` table and broadcasting live progress bar updates over Supabase Realtime.
- **Supabase Authentication & Role-Based Access Control (RBAC):**
  - Real email/password sign-up and sign-in (`supabase.auth.signInWithPassword` / `signUp`), user-scoped **My Passes** (`eq('user_id', user.id)`), and an **Arena Admin Console** strictly gated by `profiles.role = 'admin'` in both the UI and PostgreSQL RLS.
- **Installable Offline-First PWA:**
  - Configured with `vite-plugin-pwa`, Web App Manifest (`manifest.json`), maskable & iOS icons, Workbox runtime caching, in-app install prompt, and offline pass availability.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, Vite 8, Tailwind CSS v4 |
| **2.5D Arena Viewer** | Custom HTML5 Canvas isometric projection engine (`requestAnimationFrame`) |
| **Database & Auth** | Supabase PostgreSQL, Supabase Auth, Row Level Security (RLS), Realtime |
| **Conflict Engine** | PostgreSQL `btree_gist` `EXCLUDE USING gist` constraints + atomic trigger |
| **PWA & Offline** | `vite-plugin-pwa`, Workbox Service Worker, `qrcode.react` |
| **Deployment** | GitHub + Vercel (`vercel.json` SPA rewrites & `no-cache` PWA headers) |

---

## PostgreSQL `btree_gist` Conflict Prevention Architecture

Client-side availability checks alone cannot prevent race conditions when two teams book overlapping slots simultaneously (or when one team books **Court A** while another books **Full Ground** for the same hour). This project enforces strict mutual exclusion atomically inside PostgreSQL (`supabase/schema.sql`):

```text
                       ┌─────────────────────────────┐
                       │       public.bookings       │
                       │  (court_id, booking_date,   │
                       │   slot_range INT4RANGE)     │
                       │  EXCLUDE USING gist         │
                       │  (same-court overlap check) │
                       └──────────────┬──────────────┘
                                      │
                  AFTER INSERT/UPDATE │ trg_sync_booking_pitch_locks
                                      ▼
               ┌─────────────────────────────────────────────┐
               │         public.booking_pitch_locks          │
               │                                             │
               │  • Court A booking     -> locks ['court-a'] │
               │  • Court B booking     -> locks ['court-b'] │
               │  • Full Ground booking -> locks ['court-a', │
               │                                  'court-b'] │
               │  • Cancelled booking   -> deletes locks     │
               │                                             │
               │  EXCLUDE USING gist (                       │
               │    physical_half_id WITH =,                 │
               │    booking_date     WITH =,                 │
               │    slot_range       WITH &&                 │
               │  )                                          │
               └─────────────────────────────────────────────┘
```

- `slot_range` is a PostgreSQL `GENERATED ALWAYS AS (int4range(start_minute, end_minute, '[)')) STORED` half-open minute range.
- Any overlapping insert or update triggers PostgreSQL error code `23P01` (`exclusion_violation`) atomically at transaction commit time, guaranteeing zero double-bookings and zero half-pitch vs. full-ground conflicts.

---

## Local Setup Instructions

### 1. Clone & Install Dependencies

```bash
git clone https://github.com/<your-username>/tom-and-jerry-sports-arena.git
cd tom-and-jerry-sports-arena
npm install
```

### 2. Configure Supabase Database & Auth

1. Create a free project at [supabase.com](https://supabase.com).
2. Open the **SQL Editor** in your Supabase Dashboard, paste the full contents of [`supabase/schema.sql`](supabase/schema.sql), and click **Run**.
3. Copy `.env.example` to `.env` and add your Supabase credentials from **Project Settings → API**:

```bash
cp .env.example .env
```

```env
VITE_SUPABASE_URL=https://your-project-id.supabase.co
VITE_SUPABASE_ANON_KEY=your-public-anon-key
```

### 3. Run Locally

```bash
npm run dev
```

Open `http://localhost:3000`.

### 4. Promote an Arena Admin Account

New accounts default to `role = 'player'` in `public.profiles` (enforced by a database trigger). After signing up through the UI, promote your account in the Supabase SQL Editor:

```sql
UPDATE public.profiles
SET role = 'admin'
WHERE email = 'your-email@example.com';
```

Reload the app to unlock the **Admin** tab (hourly pricing editor, rain/maintenance slot locks, booking cancellations, and QR gate check-in).

---

## Deploying to Vercel

1. Push this repository to GitHub (`.env` is excluded via `.gitignore`).
2. Import the repository in [Vercel](https://vercel.com/new) — Vercel automatically detects Vite and reads `vercel.json`.
3. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` under **Project Settings → Environment Variables**.
4. Deploy. `vercel.json` automatically configures:
   - SPA fallback rewrites to `/index.html` so deep links (`/?split=TJ-XXXX` and `/split/TJ-XXXX`) never 404.
   - Strict `Cache-Control: no-cache, no-store, must-revalidate` headers on `/sw.js`, `/registerSW.js`, and `/manifest.json` so PWA updates propagate immediately to installed devices.

---

## Scripts

- `npm run dev` — Start local Vite development server on port `3000`
- `npm run build` — Generate production bundle + Workbox service worker in `dist/`
- `npm run preview` — Preview the production build locally
- `npm run lint` — Run strict TypeScript type-checking (`tsc --noEmit`)
