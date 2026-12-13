"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type CallType = "video" | "audio";
type Tab = "chats" | "calls" | "contacts";
interface Me { id: string; name: string; mobile: string }
interface Contact { id: string; name: string; mobile: string; online: boolean; lastSeen?: number }
interface Conversation {
  peer: Contact;
  lastMessage: { kind: string; preview: string; fromMe: boolean; createdAt: number; read: boolean; delivered: boolean };
  unread: number;
}
interface Msg {
  id: string; fromMe: boolean; kind: "text" | "image" | "voice" | "video"; body: string;
  durationSec: number; mime?: string; createdAt: number; delivered: boolean; read: boolean;
}
interface PeerInfo extends Contact { typing: boolean }
interface Incoming { callId: string; type: CallType; caller: { id: string; name: string } }
interface HistoryItem {
  id: string; otherId: string; otherName: string; direction: string; type: CallType;
  status: string; startedAt: number; durationSec: number;
}
interface ActiveCall {
  callId: string; type: CallType; peerName: string;
  role: "caller" | "callee";
  phase: "ringing" | "connecting" | "in-call";
}

const EMOJIS = ["😀","😂","🥰","😍","😎","🤔","😢","😭","😡","👍","👎","🙏","👏","🔥","❤️","💔","🎉","😴","🤣","😊","😘","🥳","😱","🤝","💯","🌹","☕","🍔","⚽","🎂","📱","✅"];

function iceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [{ urls: "stun:stun.l.google.com:19302" }];
  const turnUrl = process.env.NEXT_PUBLIC_TURN_URL;
  if (turnUrl) {
    servers.push({
      urls: turnUrl,
      username: process.env.NEXT_PUBLIC_TURN_USERNAME || undefined,
      credential: process.env.NEXT_PUBLIC_TURN_CREDENTIAL || undefined,
    });
  }
  return servers;
}

async function api(path: string, init?: RequestInit) {
  const res = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || (res.status === 413 ? "File is too large to send." : `Request failed (${res.status})`));
  return data;
}

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?";
}
const AVATAR_COLORS = ["#008069","#25d366","#128c7e","#075e54","#34b7f1","#ff8a65","#ba68c8","#f06292","#7986cb","#4db6ac"];
function avatarColor(name: string) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}
function fmtDuration(sec: number) {
  const m = Math.floor(sec / 60), s = sec % 60;
  const h = Math.floor(m / 60);
  return h > 0
    ? `${h}:${String(m % 60).padStart(2, "0")}:${String(s).padStart(2, "0")}`
    : `${m}:${String(s).padStart(2, "0")}`;
}
function fmtTime(ts: number) {
  return new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}
function fmtListTime(ts: number) {
  const d = new Date(ts), now = new Date();
  if (d.toDateString() === now.toDateString()) return fmtTime(ts);
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  if (now.getTime() - ts < 7 * 86400_000)
    return d.toLocaleDateString([], { weekday: "short" });
  return d.toLocaleDateString([], { day: "2-digit", month: "2-digit", year: "2-digit" });
}
function fmtDayLabel(ts: number) {
  const d = new Date(ts), now = new Date();
  if (d.toDateString() === now.toDateString()) return "Today";
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { day: "numeric", month: "long", year: "numeric" });
}
function fmtLastSeen(ts?: number) {
  if (!ts) return "offline";
  return `last seen ${fmtDayLabel(ts).toLowerCase()} at ${fmtTime(ts)}`;
}
function Ticks({ delivered, read }: { delivered: boolean; read: boolean }) {
  if (read) return <span className="ticks read">✓✓</span>;
  if (delivered) return <span className="ticks">✓✓</span>;
  return <span className="ticks">✓</span>;
}

/** Compress an image file to a JPEG data URL (max 1280px, target < ~900KB). */
async function compressImage(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    let { width, height } = img;
    const max = 1280;
    if (width > max || height > max) {
      const scale = max / Math.max(width, height);
      width = Math.round(width * scale);
      height = Math.round(height * scale);
    }
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not process image.");
    ctx.drawImage(img, 0, 0, width, height);
    let quality = 0.82;
    let out = canvas.toDataURL("image/jpeg", quality);
    while (out.length > 1_200_000 && quality > 0.35) {
      quality -= 0.15;
      out = canvas.toDataURL("image/jpeg", quality);
    }
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const MAX_VIDEO_BYTES = 8 * 1024 * 1024; // 8 MB

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

/** Read a video file's duration in seconds (0 if it cannot be read). */
function videoDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    v.preload = "metadata";
    v.onloadedmetadata = () => {
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(v.duration) ? Math.round(v.duration) : 0);
    };
    v.onerror = () => { URL.revokeObjectURL(url); resolve(0); };
    v.src = url;
  });
}

export default function Home() {
  const [loading, setLoading] = useState(true);
  const [me, setMe] = useState<Me | null>(null);
  const [demoMode, setDemoMode] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [form, setForm] = useState({ name: "", mobile: "", password: "" });
  const [authError, setAuthError] = useState("");
  const [authBusy, setAuthBusy] = useState(false);

  const [tab, setTab] = useState<Tab>("chats");
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [query, setQuery] = useState("");
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [incoming, setIncoming] = useState<Incoming | null>(null);
  const [call, setCall] = useState<ActiveCall | null>(null);
  const [muted, setMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [toast, setToast] = useState("");

  // chat state
  const [openPeer, setOpenPeer] = useState<PeerInfo | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [draft, setDraft] = useState("");
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [mediaBusy, setMediaBusy] = useState("");
  const [recordSec, setRecordSec] = useState(0);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const callRef = useRef<ActiveCall | null>(null);
  const iceAppliedRef = useRef(0);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const remoteDescSetRef = useRef(false);
  const connectedAtRef = useRef<number | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const msgScrollRef = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const openPeerRef = useRef<PeerInfo | null>(null);
  const typingSentRef = useRef(0);
  const typingStopRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordStartRef = useRef(0);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastMsgCountRef = useRef(0);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 4500);
  }, []);

  useEffect(() => { callRef.current = call; }, [call]);
  useEffect(() => { openPeerRef.current = openPeer; }, [openPeer]);

  // ---- session -------------------------------------------------------------
  useEffect(() => {
    api("/api/auth/me")
      .then((d) => { setMe(d.user); setDemoMode(d.demoMode); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const loadContacts = useCallback(async (q = "") => {
    try {
      const d = await api(`/api/users?q=${encodeURIComponent(q)}`);
      setContacts(d.users);
    } catch { /* ignore */ }
  }, []);
  const loadConversations = useCallback(async () => {
    try {
      const d = await api("/api/conversations");
      setConversations(d.conversations);
    } catch { /* ignore */ }
  }, []);
  const loadHistory = useCallback(async () => {
    try {
      const d = await api("/api/calls/history");
      setHistory(d.history);
    } catch { /* ignore */ }
  }, []);

  // ---- idle polling: incoming calls, chats, contacts, presence --------------
  useEffect(() => {
    if (!me) return;
    loadContacts(query);
    loadConversations();
    loadHistory();
    const incomingTimer = setInterval(async () => {
      if (callRef.current) return;
      try {
        const d = await api("/api/calls/incoming");
        setIncoming(d.incoming);
      } catch { /* ignore */ }
    }, 2000);
    const listTimer = setInterval(() => {
      if (callRef.current) {
        api("/api/presence", { method: "POST" }).catch(() => {});
      } else {
        loadConversations();
        loadContacts(query);
      }
    }, 4000);
    return () => { clearInterval(incomingTimer); clearInterval(listTimer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, query]);

  useEffect(() => { if (tab === "calls" && me) loadHistory(); }, [tab, me, loadHistory]);

  // ---- chat polling ------------------------------------------------------------
  const loadMessages = useCallback(async (peerId: string) => {
    const d = await api(`/api/messages?peerId=${encodeURIComponent(peerId)}`);
    if (openPeerRef.current?.id !== peerId) return;
    setOpenPeer(d.peer);
    setMessages(d.messages);
    const hasUnread = (d.messages as Msg[]).some((m) => !m.fromMe && !m.read);
    if (hasUnread) {
      api("/api/messages/read", { method: "POST", body: JSON.stringify({ peerId }) })
        .then(() => loadConversations()).catch(() => {});
    }
  }, [loadConversations]);

  useEffect(() => {
    if (!openPeer) return;
    const peerId = openPeer.id;
    loadMessages(peerId).catch(() => {});
    const t = setInterval(() => loadMessages(peerId).catch(() => {}), 1500);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openPeer?.id]);

  useEffect(() => {
    if (messages.length !== lastMsgCountRef.current) {
      lastMsgCountRef.current = messages.length;
      const el = msgScrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    }
  }, [messages]);

  function openChat(peer: Contact) {
    setMessages([]);
    lastMsgCountRef.current = 0;
    setDraft("");
    setEmojiOpen(false);
    setOpenPeer({ ...peer, typing: false });
  }
  function closeChat() {
    if (openPeer) {
      api("/api/typing", { method: "POST", body: JSON.stringify({ peerId: openPeer.id, typing: false }) }).catch(() => {});
    }
    setOpenPeer(null);
    setMessages([]);
    loadConversations();
  }

  function onDraftChange(v: string) {
    setDraft(v);
    if (!openPeer) return;
    const now = Date.now();
    if (v && now - typingSentRef.current > 2000) {
      typingSentRef.current = now;
      api("/api/typing", { method: "POST", body: JSON.stringify({ peerId: openPeer.id, typing: true }) }).catch(() => {});
    }
    if (typingStopRef.current) clearTimeout(typingStopRef.current);
    typingStopRef.current = setTimeout(() => {
      if (openPeerRef.current)
        api("/api/typing", { method: "POST", body: JSON.stringify({ peerId: openPeerRef.current.id, typing: false }) }).catch(() => {});
    }, 3000);
  }

  async function sendMessage(kind: Msg["kind"], body: string, durationSec = 0, mime = "") {
    if (!openPeer || sending) return;
    setSending(true);
    try {
      const d = await api("/api/messages", {
        method: "POST",
        body: JSON.stringify({ peerId: openPeer.id, kind, body, durationSec, mime }),
      });
      setMessages((prev) => [...prev, d.message]);
      loadConversations();
    } catch (e) {
      showToast((e as Error).message);
    } finally {
      setSending(false);
    }
  }

  async function sendText() {
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    setEmojiOpen(false);
    if (openPeer)
      api("/api/typing", { method: "POST", body: JSON.stringify({ peerId: openPeer.id, typing: false }) }).catch(() => {});
    await sendMessage("text", text);
  }

  async function onPickMedia(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || mediaBusy) return;
    const isVideo = file.type.startsWith("video/") || /\.(mp4|webm|mov|m4v)$/i.test(file.name);
    if (isVideo) {
      if (file.size > MAX_VIDEO_BYTES) {
        showToast(`Video is ${(file.size / 1024 / 1024).toFixed(1)} MB — too large. Please send a video under 8 MB (a shorter clip works best).`);
        return;
      }
      setMediaBusy("Sending video…");
      try {
        const [dataUrl, secs] = await Promise.all([fileToDataUrl(file), videoDuration(file)]);
        await sendMessage("video", dataUrl, secs, file.type || "video/mp4");
      } catch {
        showToast("Could not read that video.");
      } finally {
        setMediaBusy("");
      }
      return;
    }
    setMediaBusy("Sending photo…");
    try {
      const dataUrl = await compressImage(file);
      await sendMessage("image", dataUrl);
    } catch {
      showToast("Could not read that image.");
    } finally {
      setMediaBusy("");
    }
  }

  async function toggleRecording() {
    if (recording) {
      recorderRef.current?.stop();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      showToast("Voice recording is not supported on this device/browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"]
        .find((m) => MediaRecorder.isTypeSupported(m));
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      recordChunksRef.current = [];
      rec.ondataavailable = (ev) => { if (ev.data.size) recordChunksRef.current.push(ev.data); };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (recordTimerRef.current) clearInterval(recordTimerRef.current);
        setRecording(false);
        const secs = Math.max(1, Math.round((Date.now() - recordStartRef.current) / 1000));
        setRecordSec(0);
        const blob = new Blob(recordChunksRef.current, { type: rec.mimeType || "audio/webm" });
        if (blob.size < 500) { showToast("Recording was too short."); return; }
        if (blob.size > 2_200_000) { showToast("Voice message is too long. Keep it under about 2 minutes."); return; }
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(String(r.result));
          r.onerror = reject;
          r.readAsDataURL(blob);
        });
        await sendMessage("voice", dataUrl, secs);
      };
      recorderRef.current = rec;
      recordStartRef.current = Date.now();
      rec.start();
      setRecording(true);
      setRecordSec(0);
      recordTimerRef.current = setInterval(() => {
        const s = Math.floor((Date.now() - recordStartRef.current) / 1000);
        setRecordSec(s);
        if (s >= 120) recorderRef.current?.stop();
      }, 500);
    } catch {
      showToast("Microphone permission was denied.");
    }
  }

  // ---- call timer ------------------------------------------------------------
  useEffect(() => {
    if (call?.phase !== "in-call") return;
    const t = setInterval(() => {
      if (connectedAtRef.current)
        setElapsed(Math.floor((Date.now() - connectedAtRef.current) / 1000));
    }, 500);
    return () => clearInterval(t);
  }, [call?.phase]);

  // ---- media / peer setup ----------------------------------------------------
  async function getMedia(type: CallType): Promise<MediaStream> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Camera/microphone is not available here. Calls need HTTPS (or localhost) and a modern browser.");
    }
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: type === "video" ? { facingMode: "user" } : false,
      });
    } catch (e) {
      const name = (e as DOMException)?.name;
      if (name === "NotAllowedError" || name === "SecurityError")
        throw new Error("Camera/microphone permission was denied. Please allow access in your browser settings and try again.");
      if (name === "NotFoundError")
        throw new Error(type === "video" ? "No camera or microphone was found on this device." : "No microphone was found on this device.");
      throw new Error("Could not access camera/microphone.");
    }
  }

  function signal(callId: string, body: Record<string, unknown>) {
    return api(`/api/calls/${callId}/signal`, {
      method: "POST",
      body: JSON.stringify(body),
    }).catch(() => {});
  }

  function setupPeer(callId: string, stream: MediaStream): RTCPeerConnection {
    const pc = new RTCPeerConnection({ iceServers: iceServers() });
    pcRef.current = pc;
    stream.getTracks().forEach((t) => pc.addTrack(t, stream));
    pc.ontrack = (ev) => {
      if (remoteVideoRef.current && ev.streams[0]) {
        remoteVideoRef.current.srcObject = ev.streams[0];
        remoteVideoRef.current.play().catch(() => {});
      }
    };
    pc.onicecandidate = (ev) => {
      if (ev.candidate) signal(callId, { kind: "ice", candidate: ev.candidate.toJSON() });
    };
    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      if (st === "connected") {
        if (!connectedAtRef.current) connectedAtRef.current = Date.now();
        setCall((c) => (c ? { ...c, phase: "in-call" } : c));
      } else if (st === "failed") {
        showToast("Connection failed. This network may need a TURN server (see README).");
        signal(callId, { kind: "end" });
        teardown();
      }
    };
    return pc;
  }

  async function applyRemoteIce(candidates: string[]) {
    const pc = pcRef.current;
    if (!pc) return;
    const fresh = candidates.slice(iceAppliedRef.current);
    iceAppliedRef.current = candidates.length;
    for (const raw of fresh) {
      try {
        const cand = JSON.parse(raw) as RTCIceCandidateInit | null;
        if (!cand) continue;
        if (remoteDescSetRef.current) await pc.addIceCandidate(cand).catch(() => {});
        else pendingIceRef.current.push(cand);
      } catch { /* ignore bad candidate */ }
    }
  }

  async function flushPendingIce() {
    const pc = pcRef.current;
    if (!pc) return;
    const queued = pendingIceRef.current;
    pendingIceRef.current = [];
    for (const cand of queued) await pc.addIceCandidate(cand).catch(() => {});
  }

  function startPolling(callId: string, role: "caller" | "callee") {
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = setInterval(async () => {
      let d;
      try { d = await api(`/api/calls/${callId}`); } catch { return; }
      const pc = pcRef.current;
      if (!pc) return;

      if (d.status === "rejected") { showToast("Call declined."); teardown(); return; }
      if (d.status === "cancelled") { showToast("Caller cancelled the call."); teardown(); return; }
      if (d.status === "missed") { showToast("No answer."); teardown(); return; }
      if (d.status === "ended") { showToast("Call ended."); teardown(); return; }

      if (role === "caller") {
        if (d.status === "accepted")
          setCall((c) => (c && c.phase === "ringing" ? { ...c, phase: "connecting" } : c));
        if (d.answer && !remoteDescSetRef.current) {
          try {
            await pc.setRemoteDescription(JSON.parse(d.answer));
            remoteDescSetRef.current = true;
            await flushPendingIce();
          } catch { /* ignore */ }
        }
      } else {
        if (d.offer && !remoteDescSetRef.current) {
          try {
            await pc.setRemoteDescription(JSON.parse(d.offer));
            remoteDescSetRef.current = true;
            await flushPendingIce();
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await signal(callId, { kind: "answer", sdp: pc.localDescription });
            setCall((c) => (c ? { ...c, phase: "connecting" } : c));
          } catch { /* ignore */ }
        }
      }
      await applyRemoteIce(d.ice ?? []);
    }, 1000);
  }

  function teardown() {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
    pcRef.current?.close();
    pcRef.current = null;
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current = null;
    iceAppliedRef.current = 0;
    pendingIceRef.current = [];
    remoteDescSetRef.current = false;
    connectedAtRef.current = null;
    setMuted(false); setCamOff(false); setSharing(false); setElapsed(0);
    setCall(null);
    setIncoming(null);
    loadHistory();
  }

  function attachLocal(stream: MediaStream) {
    localStreamRef.current = stream;
    setTimeout(() => {
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
        localVideoRef.current.play().catch(() => {});
      }
    }, 50);
  }

  // ---- call actions ----------------------------------------------------------
  async function startCall(contact: { id: string; name: string }, type: CallType) {
    if (call) return;
    let stream: MediaStream;
    try {
      stream = await getMedia(type);
    } catch (e) {
      showToast((e as Error).message);
      return;
    }
    try {
      const d = await api("/api/calls", {
        method: "POST",
        body: JSON.stringify({ calleeId: contact.id, type }),
      });
      setCall({ callId: d.callId, type, peerName: contact.name, role: "caller", phase: "ringing" });
      attachLocal(stream);
      const pc = setupPeer(d.callId, stream);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await signal(d.callId, { kind: "offer", sdp: pc.localDescription });
      startPolling(d.callId, "caller");
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop());
      showToast((e as Error).message);
    }
  }

  async function acceptCall() {
    if (!incoming || call) return;
    const inc = incoming;
    setIncoming(null);
    let stream: MediaStream;
    try {
      stream = await getMedia(inc.type);
    } catch (e) {
      await signal(inc.callId, { kind: "reject" });
      showToast((e as Error).message);
      return;
    }
    setCall({ callId: inc.callId, type: inc.type, peerName: inc.caller.name, role: "callee", phase: "connecting" });
    attachLocal(stream);
    setupPeer(inc.callId, stream);
    await signal(inc.callId, { kind: "accept" });
    startPolling(inc.callId, "callee");
  }

  async function rejectCall() {
    if (!incoming) return;
    const inc = incoming;
    setIncoming(null);
    await signal(inc.callId, { kind: "reject" });
    loadHistory();
  }

  async function endCall() {
    if (!call) return;
    const c = call;
    await signal(c.callId, {
      kind: c.role === "caller" && c.phase === "ringing" ? "cancel" : "end",
    });
    teardown();
  }

  function toggleMute() {
    const track = localStreamRef.current?.getAudioTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    setMuted(!track.enabled);
  }

  function toggleCamera() {
    const track = localStreamRef.current?.getVideoTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    setCamOff(!track.enabled);
  }

  async function toggleScreenShare() {
    const pc = pcRef.current;
    if (!pc) return;
    const sender = pc.getSenders().find((s) => s.track?.kind === "video");
    if (!sender) { showToast("Screen share needs a video call."); return; }
    if (sharing) {
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      const cam = localStreamRef.current?.getVideoTracks()[0];
      if (cam) await sender.replaceTrack(cam).catch(() => {});
      setSharing(false);
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      showToast("Screen share is not supported on this device/browser.");
      return;
    }
    try {
      const screen = await navigator.mediaDevices.getDisplayMedia({ video: true });
      screenStreamRef.current = screen;
      const track = screen.getVideoTracks()[0];
      await sender.replaceTrack(track);
      setSharing(true);
      track.onended = () => { toggleScreenShareRef.current(); };
    } catch {
      showToast("Screen share was cancelled or denied.");
    }
  }
  const toggleScreenShareRef = useRef(toggleScreenShare);
  toggleScreenShareRef.current = toggleScreenShare;

  // ---- auth actions ----------------------------------------------------------
  async function submitAuth(e: React.FormEvent) {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError("");
    try {
      const d = await api(`/api/auth/${authMode}`, {
        method: "POST",
        body: JSON.stringify(form),
      });
      setMe(d.user);
      setDemoMode(d.demoMode);
    } catch (err) {
      setAuthError((err as Error).message);
    } finally {
      setAuthBusy(false);
    }
  }

  async function logout() {
    if (call) await endCall();
    await api("/api/auth/logout", { method: "POST" }).catch(() => {});
    setMe(null);
    setContacts([]);
    setConversations([]);
    setHistory([]);
    setIncoming(null);
    setOpenPeer(null);
  }

  // ---- render ----------------------------------------------------------------
  if (loading) return <div className="shell"><div className="center-note">Loading…</div></div>;

  if (!me) {
    return (
      <div className="shell">
        {demoMode && (
          <div className="demo-banner">
            Demo mode: no database connected — accounts &amp; messages are stored in memory and lost when the server restarts.
          </div>
        )}
        <div className="auth-wrap">
          <form className="auth-card" onSubmit={submitAuth}>
            <div className="logo">💬 Chat<span>Call</span></div>
            <p className="tagline">Chat, voice notes &amp; video calls in your browser</p>
            <div className="auth-tabs">
              <button type="button" className={authMode === "login" ? "active" : ""} onClick={() => setAuthMode("login")}>Log in</button>
              <button type="button" className={authMode === "register" ? "active" : ""} onClick={() => setAuthMode("register")}>Create account</button>
            </div>
            {authError && <div className="error">{authError}</div>}
            {authMode === "register" && (
              <div className="field">
                <label>Your name</label>
                <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Ashikur" autoComplete="name" />
              </div>
            )}
            <div className="field">
              <label>Mobile number</label>
              <input type="tel" inputMode="tel" value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} placeholder="01XXXXXXXXX" autoComplete="tel" />
            </div>
            <div className="field">
              <label>Password</label>
              <input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="At least 6 characters" autoComplete={authMode === "register" ? "new-password" : "current-password"} />
            </div>
            <button className="primary-btn" disabled={authBusy}>
              {authBusy ? "Please wait…" : authMode === "login" ? "Log in" : "Create account"}
            </button>
            <p className="auth-note">Log in with your mobile number and password. No OTP code is sent.</p>
          </form>
        </div>
        {toast && <div className="toast">{toast}</div>}
      </div>
    );
  }

  const phaseText =
    call?.phase === "ringing" ? "Ringing…"
    : call?.phase === "connecting" ? "Connecting…"
    : call ? fmtDuration(elapsed) : "";

  const totalUnread = conversations.reduce((n, c) => n + c.unread, 0);
  const q = query.trim().toLowerCase();
  const shownChats = conversations.filter(
    (c) => !q || c.peer.name.toLowerCase().includes(q) || c.peer.mobile.includes(q.replace(/[\s\-()]/g, ""))
  );

  // group messages with date separators
  const msgRows: React.ReactNode[] = [];
  let lastDay = "";
  for (const m of messages) {
    const day = fmtDayLabel(m.createdAt);
    if (day !== lastDay) {
      lastDay = day;
      msgRows.push(<div className="day-sep" key={`d-${m.id}`}><span>{day}</span></div>);
    }
    msgRows.push(
      <div className={`bubble-row ${m.fromMe ? "mine" : "theirs"}`} key={m.id}>
        <div className={`bubble ${m.kind}`}>
          {m.kind === "text" && <span className="bubble-text">{m.body}</span>}
          {m.kind === "image" && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={m.body} alt="Shared photo" className="bubble-img" onClick={() => setLightbox(m.body)} />
          )}
          {m.kind === "video" && (
            <span className="video-wrap">
              <video controls playsInline preload="metadata" src={m.body} className="bubble-video" />
              {m.durationSec > 0 && <small className="video-dur">🎥 {fmtDuration(m.durationSec)}</small>}
            </span>
          )}
          {m.kind === "voice" && (
            <span className="voice-wrap">
              <audio controls src={m.body} preload="metadata" />
              <small>{fmtDuration(m.durationSec)}</small>
            </span>
          )}
          <span className="bubble-meta">
            {fmtTime(m.createdAt)}
            {m.fromMe && <Ticks delivered={m.delivered} read={m.read} />}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="shell">
      {!openPeer && (
        <>
          <header className="topbar">
            <div className="brand">Chat<span>Call</span></div>
            <div className="me">
              <span className="me-name">{me.name} · {me.mobile}</span>
              <button className="logout-btn" onClick={logout}>Log out</button>
            </div>
          </header>
          {demoMode && (
            <div className="demo-banner">
              Demo mode: no database connected — accounts, messages &amp; history are lost when the server restarts.
            </div>
          )}
          <div className="search">
            <input placeholder="Search name or mobile number…" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>

          {tab === "chats" && (
            <div className="list">
              {shownChats.length === 0 ? (
                <div className="empty">
                  No chats yet.<br />
                  Go to <b>Contacts</b>, tap a person and say hello — or ask a friend
                  to open this site and create an account with their mobile number.
                </div>
              ) : shownChats.map((c) => (
                <button className="row chat-row" key={c.peer.id} onClick={() => openChat(c.peer)}>
                  <div className="avatar" style={{ background: avatarColor(c.peer.name) }}>
                    {initials(c.peer.name)}
                    {c.peer.online && <span className="dot" />}
                  </div>
                  <div className="row-main">
                    <div className="row-top">
                      <span className="row-name">{c.peer.name}</span>
                      <span className={`row-time ${c.unread ? "unread-time" : ""}`}>{fmtListTime(c.lastMessage.createdAt)}</span>
                    </div>
                    <div className="row-top">
                      <span className={`row-sub ${c.unread ? "unread-sub" : ""}`}>
                        {c.lastMessage.fromMe && <Ticks delivered={c.lastMessage.delivered} read={c.lastMessage.read} />}{" "}
                        {c.lastMessage.preview}
                      </span>
                      {c.unread > 0 && <span className="unread-badge">{c.unread}</span>}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}

          {tab === "contacts" && (
            <div className="list">
              {contacts.length === 0 ? (
                <div className="empty">
                  No contacts yet.<br />
                  Ask a friend to open this site and create an account — they will appear here.
                </div>
              ) : contacts.map((c) => (
                <div className="row" key={c.id}>
                  <button className="row-main-btn" onClick={() => openChat(c)}>
                    <div className="avatar" style={{ background: avatarColor(c.name) }}>
                      {initials(c.name)}
                      {c.online && <span className="dot" />}
                    </div>
                    <div className="row-main">
                      <div className="row-name">{c.name}</div>
                      <div className="row-sub">
                        {c.online ? <span className="on">online</span> : fmtLastSeen(c.lastSeen)} · {c.mobile}
                      </div>
                    </div>
                  </button>
                  <div className="call-btns">
                    <button className="icon-btn" title="Audio call" aria-label={`Audio call ${c.name}`} onClick={() => startCall(c, "audio")}>📞</button>
                    <button className="icon-btn" title="Video call" aria-label={`Video call ${c.name}`} onClick={() => startCall(c, "video")}>🎥</button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === "calls" && (
            <div className="list">
              {history.length === 0 ? (
                <div className="empty">No calls yet. Your call history will appear here.</div>
              ) : history.map((h) => (
                <div className="row" key={h.id}>
                  <div className="avatar" style={{ background: avatarColor(h.otherName) }}>{initials(h.otherName)}</div>
                  <div className="row-main">
                    <div className="row-name">{h.otherName}</div>
                    <div className="row-sub">
                      {h.direction === "outgoing" ? "↗ Outgoing" : "↙ Incoming"} · {h.type === "video" ? "🎥 Video" : "📞 Audio"} · {fmtDayLabel(h.startedAt)}, {fmtTime(h.startedAt)}
                    </div>
                  </div>
                  <div className={`hist-status ${h.status}`}>
                    {h.status === "ended" ? fmtDuration(h.durationSec)
                      : h.status === "missed" ? "Missed"
                      : h.status === "rejected" ? "Declined"
                      : "Cancelled"}
                  </div>
                  <div className="call-btns">
                    <button className="icon-btn" title="Call back" aria-label={`Call ${h.otherName}`}
                      onClick={() => startCall({ id: h.otherId, name: h.otherName }, h.type)}>
                      {h.type === "video" ? "🎥" : "📞"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <nav className="tabbar">
            <button className={tab === "chats" ? "active" : ""} onClick={() => setTab("chats")}>
              <span className="tab-icon">💬{totalUnread > 0 && <span className="tab-badge">{totalUnread}</span>}</span>
              Chats
            </button>
            <button className={tab === "calls" ? "active" : ""} onClick={() => setTab("calls")}>
              <span className="tab-icon">📞</span>
              Calls
            </button>
            <button className={tab === "contacts" ? "active" : ""} onClick={() => setTab("contacts")}>
              <span className="tab-icon">👥</span>
              Contacts
            </button>
          </nav>
        </>
      )}

      {openPeer && (
        <div className="chat-screen">
          <header className="chat-header">
            <button className="back-btn" aria-label="Back" onClick={closeChat}>←</button>
            <div className="avatar small" style={{ background: avatarColor(openPeer.name) }}>
              {initials(openPeer.name)}
              {openPeer.online && <span className="dot" />}
            </div>
            <div className="row-main">
              <div className="row-name">{openPeer.name}</div>
              <div className="chat-sub">
                {openPeer.typing ? <span className="typing">typing…</span>
                  : openPeer.online ? "online"
                  : fmtLastSeen(openPeer.lastSeen)}
              </div>
            </div>
            <div className="call-btns">
              <button className="icon-btn light" title="Audio call" aria-label="Audio call" onClick={() => startCall(openPeer, "audio")}>📞</button>
              <button className="icon-btn light" title="Video call" aria-label="Video call" onClick={() => startCall(openPeer, "video")}>🎥</button>
            </div>
          </header>

          <div className="msg-area" ref={msgScrollRef}>
            {messages.length === 0 ? (
              <div className="empty">No messages yet. Say hello 👋</div>
            ) : msgRows}
          </div>

          {emojiOpen && (
            <div className="emoji-grid">
              {EMOJIS.map((e) => (
                <button key={e} onClick={() => onDraftChange(draft + e)}>{e}</button>
              ))}
            </div>
          )}

          <div className="composer">
            <button className="composer-btn" aria-label="Emoji" onClick={() => setEmojiOpen((v) => !v)}>😊</button>
            <input
              className="composer-input"
              placeholder={recording ? `Recording… ${fmtDuration(recordSec)}` : mediaBusy || "Message"}
              value={draft}
              disabled={recording}
              onChange={(e) => onDraftChange(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") sendText(); }}
            />
            <button className="composer-btn" aria-label="Send photo or video (video max 8 MB)" title="Send photo or video (max 8 MB)" disabled={!!mediaBusy} onClick={() => fileRef.current?.click()}>📎</button>
            <input ref={fileRef} type="file" accept="image/*,video/mp4,video/webm,video/quicktime,.mov,.m4v" hidden onChange={onPickMedia} />
            {draft.trim() ? (
              <button className="send-btn" aria-label="Send" disabled={sending} onClick={sendText}>➤</button>
            ) : (
              <button className={`send-btn ${recording ? "recording" : ""}`}
                aria-label={recording ? "Stop and send voice message" : "Record voice message"}
                onClick={toggleRecording}>
                {recording ? "⏹" : "🎤"}
              </button>
            )}
          </div>
        </div>
      )}

      {lightbox && (
        <div className="lightbox" onClick={() => setLightbox(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={lightbox} alt="Shared photo, full size" />
        </div>
      )}

      {incoming && !call && (
        <div className="overlay">
          <div className="incoming-card">
            <div className="avatar" style={{ background: avatarColor(incoming.caller.name) }}>{initials(incoming.caller.name)}</div>
            <h2>{incoming.caller.name}</h2>
            <p>Incoming {incoming.type} call…</p>
            <div className="incoming-actions">
              <div>
                <button className="big-round reject" aria-label="Decline" onClick={rejectCall}>📞</button>
                <small>Decline</small>
              </div>
              <div>
                <button className="big-round accept" aria-label="Accept" onClick={acceptCall}>
                  {incoming.type === "video" ? "🎥" : "📞"}
                </button>
                <small>Accept</small>
              </div>
            </div>
          </div>
        </div>
      )}

      {call && (
        <div className="call-screen">
          {call.type === "video" ? (
            <video ref={remoteVideoRef} className="remote-video" autoPlay playsInline />
          ) : (
            <>
              <video ref={remoteVideoRef} autoPlay playsInline style={{ display: "none" }} />
              <div className="audio-stage">
                <div className="avatar" style={{ background: avatarColor(call.peerName) }}>{initials(call.peerName)}</div>
              </div>
            </>
          )}
          {call.type === "video" && (
            <video ref={localVideoRef} className="local-video" autoPlay playsInline muted />
          )}
          <div className="call-info">
            <h2>{call.peerName}</h2>
            <p>{call.type === "video" ? "Video call" : "Audio call"} · {phaseText}</p>
          </div>
          <div className="call-controls">
            <button className={`ctl ${muted ? "off" : ""}`} title={muted ? "Unmute" : "Mute"} aria-label="Toggle microphone" onClick={toggleMute}>
              {muted ? "🔇" : "🎤"}
            </button>
            {call.type === "video" && (
              <button className={`ctl ${camOff ? "off" : ""}`} title={camOff ? "Camera on" : "Camera off"} aria-label="Toggle camera" onClick={toggleCamera}>
                {camOff ? "🚫" : "🎥"}
              </button>
            )}
            {call.type === "video" && (
              <button className={`ctl ${sharing ? "off" : ""}`} title="Share screen" aria-label="Share screen" onClick={toggleScreenShare}>
                🖥️
              </button>
            )}
            <button className="ctl end" title="End call" aria-label="End call" onClick={endCall}>📞</button>
          </div>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
