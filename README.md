# ChatCall — Chat, Voice Notes & Video Calls (Next.js)

A WhatsApp-style 1-to-1 messaging + calling web app (generic branding,
WhatsApp-like layout only — no WhatsApp name or logo):

- **Log in with your mobile number** + password (register: name + mobile +
  password). Bangladeshi numbers work in `01XXXXXXXXX`, `8801XXXXXXXXX` and
  `+8801XXXXXXXXX` form — they are normalized to one form, so the same
  number cannot register twice. Passwords are bcrypt-hashed; the session is
  a JWT in an httpOnly cookie. **There is no OTP/SMS verification** (that
  needs a paid SMS gateway) — it is password login only, so anyone could
  register a number they do not own. Fine for friends/family; add an SMS
  gateway (e.g. Twilio, BulkSMSBD) if you need real number verification.
- **Chats tab:** conversation list with avatar, last-message preview, time,
  unread badge, online dot, search by name or mobile number
- **Chat screen:** green/white bubbles, timestamps, date separators, emoji
  picker, Enter to send, typing indicator, online/last-seen, read receipts
  (✓ sent, ✓✓ delivered, blue ✓✓ read), video + audio call buttons in the
  header
- **Photos:** attach an image — it is compressed in the browser
  (max 1280px JPEG, target under ~1 MB) and stored in the database;
  tap to view full-size
- **Voice notes:** record with the mic button (max ~2 minutes), play inline
- **Videos:** attach an MP4/WebM/MOV video (**max 8 MB** — there is no
  compression, so longer clips must be trimmed first) and play it inline
  in the chat
- **Calls tab:** call history with call-back buttons
- **Contacts tab:** all registered users with online presence; tap to chat,
  or call directly
- **Video/audio calls:** incoming popup with Accept/Decline, ringing state,
  remote video full-screen + your preview, mute, camera on/off, screen
  share (desktop), end call, timer

Tech: Next.js (App Router) + TypeScript, WebRTC for call media, MongoDB for
accounts/messages/history/signaling. Mobile-responsive, iPhone-first,
bottom tab bar (Chats / Calls / Contacts).

**Design:** iOS 26 "Liquid Glass" theme — translucent blurred glass
surfaces with specular edge highlights over a colorful ambient gradient,
floating glass header/tab bar/composer, and liquid hover/press motion
(elements swell, brighten and sweep a shine with a springy curve, then
squish on press; respects `prefers-reduced-motion`). It is a CSS
approximation of Apple's material — true edge refraction would need SVG
displacement filters — and `backdrop-filter` works well on iPhone Safari
and modern Chrome/Edge.

## Quick start (local, no database needed)

```bash
npm install
npm run dev
```

Open http://localhost:3000 — create two accounts with two different mobile
numbers (use two browsers or a private window for the second one), then
chat and call between them.

Without a database the app runs in **demo mode**: accounts, messages and
history are kept in memory and are lost when the server restarts. A yellow
banner shows when demo mode is active. This is only for testing.

## Environment variables

Copy `.env.example` to `.env.local` and fill in:

| Variable | What it is |
| --- | --- |
| `MONGODB_URI` | MongoDB connection string. Empty = demo mode. |
| `MONGODB_DB` | Database name (default `chatcall`). |
| `JWT_SECRET` | Long random secret for login sessions. Generate: `openssl rand -base64 32` |
| `NEXT_PUBLIC_TURN_URL` | Optional TURN server URL, e.g. `turn:turn.example.com:3478` |
| `NEXT_PUBLIC_TURN_USERNAME` | Optional TURN username |
| `NEXT_PUBLIC_TURN_CREDENTIAL` | Optional TURN password |

Never commit `.env.local`. On Vercel, add the same variables in
Project → Settings → Environment Variables.

## MongoDB Atlas setup (free tier is fine)

1. Create an account at https://www.mongodb.com/atlas and create a free (M0) cluster.
2. **Database Access** → add a database user with a password.
3. **Network Access** → add IP address `0.0.0.0/0` (allow from anywhere —
   needed because Vercel's server IPs change; your database password still
   protects it).
4. **Connect** → **Drivers** → copy the connection string. It looks like
   `mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/?retryWrites=true&w=majority`
   — replace `USER`/`PASSWORD` with your database user.
5. Put it in `.env.local` as `MONGODB_URI=...` (and in Vercel env vars).

The app creates the `users`, `calls`, `messages` and `typing` collections
automatically. Note: photos, voice notes and videos are stored as data URLs
inside message documents, so media use fills the free 512 MB Atlas tier
fast — one 8 MB video takes ~10.7 MB of database space (base64 overhead),
so ~45 max-size videos fill the whole free tier.

## Deploy on Vercel

1. Push this folder to a GitHub repo (make sure `.env.local` is **not** included —
   `.gitignore` already excludes it).
2. On https://vercel.com → **Add New → Project** → import the repo.
   Framework preset "Next.js" is detected automatically; no build settings to change.
3. Before deploying, open **Environment Variables** and add:
   `MONGODB_URI`, `MONGODB_DB`, `JWT_SECRET` (and TURN vars if you have them).
4. Deploy. Share the `https://your-app.vercel.app` link — friends create
   accounts with their mobile numbers and appear in each other's contacts.

## Important notes & honest limitations

- **No push notifications.** The app must be open in the browser to receive
  messages/calls in real time. Messages still arrive when the person next
  opens the app (unread badges), but a call only rings while they are online.
- **Polling, not WebSockets.** Chat polls about every 1.5 s, the chat list
  every 4 s, call signaling every 1 s. This works on Vercel serverless
  without a separate socket server, but delivery/ringing can lag 1–2 s.
  For instant delivery at scale, add a WebSocket/Socket.io server or a
  service like Pusher/Ably.
- **HTTPS required for camera/microphone** (calls and voice notes).
  Browsers only allow `getUserMedia` on HTTPS pages or `localhost`.
  Vercel gives you HTTPS automatically.
- **STUN only by default.** Calls use Google's public STUN server
  (`stun:stun.l.google.com:19302`), which works on most home/mobile networks.
  On some strict networks the call may fail to connect — that needs a
  **TURN** server (Metered.ca, Twilio Network Traversal, or self-hosted
  coturn). Put its URL/username/password in the `NEXT_PUBLIC_TURN_*` env
  vars and redeploy; no code change needed.
- **1-to-1 only.** No group chats or group calls, no message editing/deleting,
  no end-to-end encryption (messages are stored in your MongoDB as-is).
- **Size caps:** text 4,000 characters; photos compressed to roughly
  ≤ 1 MB; voice notes up to ~2 minutes / ~2.2 MB; **videos up to 8 MB**
  (no compression/transcoding — bigger files are rejected with a message).
  The 8 MB cap keeps the stored document (~10.7 MB after base64) safely
  under MongoDB's 16 MB document limit. Note Vercel serverless functions
  also cap request bodies at ~4.5 MB, so on Vercel videos above roughly
  3 MB may fail to upload even though the app allows 8 MB — the full 8 MB
  works when self-hosting (e.g. `npm run start` on your own server).
  For lots of video, move media to object storage (Cloudinary/S3) later.
- **Screen share** works on desktop Chrome/Edge/Firefox. iPhone Safari does
  not support `getDisplayMedia`, so the button shows a "not supported"
  message there. Voice-note recording needs `MediaRecorder` (modern
  Chrome/Edge/Firefox and recent iOS Safari).
- Presence is heartbeat-based (online = seen in the last 15 seconds), and a
  call rings for 45 seconds before it is marked missed.
- This is a personal/small-group app: the contacts list shows every
  registered user (name + mobile number) to every other user, and queries
  are simple full-collection reads. Fine for friends/family; not built for
  thousands of users or public sign-up at scale.

## Scripts

```bash
npm run dev     # development server
npm run build   # production build
npm run start   # run the production build
```
