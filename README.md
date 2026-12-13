# MatchCall — Dating, Chat & Video Calls (Next.js)

A dating web app with chat and calling built in:

- **Email login** — register with name, email, password, gender and age
  (18+ only). Passwords are bcrypt-hashed; the session is a JWT in an
  httpOnly cookie.
- **Forgot password** — "Forgot password?" emails a reset link (valid
  1 hour) via Gmail SMTP (`EMAIL_USER` / `EMAIL_PASS` env vars — use a
  Gmail App Password, not your normal password).
- **Profile** — photo upload (compressed in the browser), bio, city,
  interests, and who you want to see (Women / Men / Everyone).
- **Discover** — profile cards matching your preference; ❤️ Like or
  ✕ Pass. People you already swiped on don't reappear.
- **Matches** — when two people like each other it's a match 💘 and they
  can chat and call. Only matches can message/call each other
  (enforced on the server). Block anyone from the chat header;
  unblock from Profile.
- **Chat** — text, emoji, photos, voice notes (max ~2 min), videos
  (max 8 MB), typing indicator, online/last-seen, read receipts
  (✓ sent, ✓✓ delivered, blue ✓✓ read).
- **Call history inside the chat** — Messenger-style entries in the
  thread: "🎥 Video call · 5:32", "📞 Missed audio call", "Declined",
  "No answer", with the time.
- **Video/audio calls** — incoming popup with Accept/Decline, ringing
  state, remote video full-screen + your preview, mute, camera on/off,
  screen share (desktop), end call, timer.

Tech: Next.js (App Router) + TypeScript, WebRTC for call media, MongoDB
for accounts/profiles/swipes/messages/signaling, nodemailer for reset
emails. Mobile-responsive, bottom tab bar (Discover / Matches / Chats /
Profile), iOS 26 "Liquid Glass" rose theme.

## Quick start (local, no database needed)

```bash
npm install
npm run dev
```

Open http://localhost:3000 — create two accounts (e.g. one male, one
female, in two browsers or a private window), like each other in
Discover to match, then chat and call.

Without a database the app runs in **demo mode**: everything is kept in
memory and lost on restart. A yellow banner shows when demo mode is
active. In demo mode, password-reset links are printed to the server
console instead of emailed.

## Environment variables

Copy `.env.example` to `.env.local` and fill in:

| Variable | What it is |
| --- | --- |
| `MONGODB_URI` | MongoDB connection string. Empty = demo mode. |
| `MONGODB_DB` | Database name (default `chatcall`). |
| `JWT_SECRET` | Long random secret for login sessions. Generate: `openssl rand -base64 32` |
| `EMAIL_USER` | Gmail address used to send password-reset emails. |
| `EMAIL_PASS` | Gmail **App Password** (Google Account → Security → 2-Step Verification → App passwords). |
| `NEXT_PUBLIC_TURN_URL` | Optional TURN server URL, e.g. `turns:global.relay.metered.ca:443?transport=tcp` |
| `NEXT_PUBLIC_TURN_USERNAME` | Optional TURN username |
| `NEXT_PUBLIC_TURN_CREDENTIAL` | Optional TURN password |

Never commit `.env.local`. On Vercel, add the same variables in
Project → Settings → Environment Variables, then redeploy.

## MongoDB Atlas setup (free tier is fine)

1. Create an account at https://www.mongodb.com/atlas and a free (M0) cluster.
2. **Database Access** → add a database user with a password.
3. **Network Access** → add IP address `0.0.0.0/0` (needed because
   Vercel's server IPs change; the database password still protects it).
4. **Connect** → **Drivers** → copy the connection string and put it in
   `MONGODB_URI`.

Collections (`users`, `swipes`, `blocks`, `resets`, `calls`, `messages`,
`typing`) are created automatically. Photos and chat media are stored as
data URLs inside documents, so heavy media use fills the free 512 MB
Atlas tier — move media to object storage (Cloudinary/S3) if it grows.

## Deploy on Vercel

1. Push this folder to a GitHub repo (`.env.local` is gitignored).
2. Vercel → **Add New → Project** → import the repo (Next.js preset).
3. Add the environment variables above, then deploy. Later pushes to
   `main` redeploy automatically.

## Important notes & honest limitations

- **No push notifications.** The app must be open in the browser to
  receive messages/calls in real time. Messages arrive when the person
  next opens the app (unread badges); a call only rings while online.
- **Polling, not WebSockets.** Chat polls ~1.5 s, lists ~4 s, call
  signaling ~1 s. Works on Vercel serverless; delivery can lag 1–2 s.
- **HTTPS required for camera/microphone** (Vercel provides it).
- **STUN only by default.** On strict networks calls may fail without a
  **TURN** server (e.g. Metered.ca free tier) in the `NEXT_PUBLIC_TURN_*`
  env vars.
- **No email verification on signup** (only password reset uses email),
  no report/moderation tools, no end-to-end encryption. Add those before
  opening to the public at scale.
- **Size caps:** text 4,000 chars; profile photo compressed to ~450 KB;
  chat photos ~1 MB; voice notes ~2 min / 2.2 MB; videos 8 MB (on
  Vercel, request bodies cap at ~4.5 MB, so videos above ~3 MB may fail
  there — the full 8 MB works when self-hosting).
- Presence is heartbeat-based (online = seen in the last 15 seconds);
  a call rings for 45 seconds before it is marked missed.

## Scripts

```bash
npm run dev     # development server
npm run build   # production build
npm run start   # run the production build
```

<!-- admin + map release -->
