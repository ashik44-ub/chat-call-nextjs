"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import MapView, { distanceKm, fmtDistance } from "@/components/MapView";

type CallType = "video" | "audio";
type Tab = "discover" | "matches" | "chats" | "profile" | "admin";
type AuthMode = "login" | "register" | "forgot" | "reset";

interface Me {
  id: string; name: string; email: string;
  gender: string; age: number; lookingFor: string;
  bio: string; city: string; interests: string[]; photo: string;
  isAdmin?: boolean;
  lat: number | null; lng: number | null; locationVisible: boolean;
}
interface Card {
  id: string; name: string; age: number; gender: string; city: string;
  bio: string; interests: string[]; photo: string;
  online: boolean; lastSeen?: number;
  lat: number | null; lng: number | null;
}
interface AdminUser {
  id: string; name: string; email: string; gender: string; age: number;
  city: string; bio: string; photo: string; role: string; isAdmin: boolean;
  banned: boolean; online: boolean; lastSeen: number; createdAt: number;
  hasLocation: boolean;
}
interface AdminChat {
  userA: { id: string; name: string; photo: string; email: string };
  userB: { id: string; name: string; photo: string; email: string };
  messageCount: number;
  lastMessage: { kind: string; preview: string; createdAt: number };
}
interface AdminThreadMsg {
  id: string; fromId: string; fromName: string; kind: string;
  body: string; durationSec: number; createdAt: number;
}
interface Match extends Card {
  matchedAt: number; unread: number;
  lastMessage: { kind: string; preview: string; fromMe: boolean; createdAt: number } | null;
}
interface Conversation {
  peer: Card;
  lastMessage: { kind: string; preview: string; fromMe: boolean; createdAt: number; read: boolean; delivered: boolean };
  unread: number;
}
interface Msg {
  id: string; fromMe: boolean;
  kind: "text" | "image" | "voice" | "video" | "call" | "system";
  body: string; durationSec: number; mime?: string;
  createdAt: number; delivered: boolean; read: boolean;
}
interface PeerInfo extends Card { typing: boolean }
interface Incoming { callId: string; type: CallType; caller: { id: string; name: string; photo: string } }
interface ActiveCall {
  callId: string; type: CallType; peerName: string; peerPhoto: string;
  role: "caller" | "callee";
  phase: "ringing" | "connecting" | "in-call";
}

const EMOJIS = ["😀","😂","🥰","😍","😘","😎","🤔","😢","😭","😡","👍","👎","🙏","👏","🔥","❤️","💔","🎉","😴","🤣","😊","🥳","😱","🤝","💯","🌹","☕","🍔","⚽","🎂","📱","✅"];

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
const AVATAR_COLORS = ["#e0245e","#ff5c8a","#c2185b","#8e24aa","#5e35b1","#3949ab","#00897b","#f4511e","#fb8c00","#7cb342"];
function avatarColor(name: string) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}
function Avatar({ name, photo, small, online }: { name: string; photo?: string; small?: boolean; online?: boolean }) {
  return (
    <div className={`avatar ${small ? "small" : ""}`} style={{ background: avatarColor(name) }}>
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo} alt={name} className="avatar-img" />
      ) : initials(name)}
      {online && <span className="dot" />}
    </div>
  );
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

/** Messenger-style label for a call-history entry inside the chat thread. */
function callEntryLabel(m: Msg): { text: string; missed: boolean } {
  try {
    const c = JSON.parse(m.body) as { type: CallType; status: string; durationSec: number };
    const icon = c.type === "video" ? "🎥" : "📞";
    const label = c.type === "video" ? "Video call" : "Audio call";
    switch (c.status) {
      case "ended":
        return { text: `${icon} ${label} · ${fmtDuration(c.durationSec || 0)}`, missed: false };
      case "missed":
        return m.fromMe
          ? { text: `${icon} ${label} · No answer`, missed: false }
          : { text: `${icon} Missed ${c.type} call`, missed: true };
      case "rejected":
        return m.fromMe
          ? { text: `${icon} ${label} · Declined`, missed: false }
          : { text: `${icon} You declined the ${c.type} call`, missed: false };
      case "cancelled":
        return m.fromMe
          ? { text: `${icon} You cancelled the ${c.type} call`, missed: false }
          : { text: `${icon} Cancelled ${c.type} call`, missed: true };
      default:
        return { text: `${icon} ${label}`, missed: false };
    }
  } catch {
    return { text: "📞 Call", missed: false };
  }
}

/** Compress an image file to a JPEG data URL. */
async function compressImage(file: File, maxDim = 1280, targetLen = 1_200_000): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    let { width, height } = img;
    if (width > maxDim || height > maxDim) {
      const scale = maxDim / Math.max(width, height);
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
    while (out.length > targetLen && quality > 0.35) {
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
  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [form, setForm] = useState({ name: "", email: "", password: "", gender: "", age: "" });
  const [resetToken, setResetToken] = useState("");
  const [authError, setAuthError] = useState("");
  const [authNote, setAuthNote] = useState("");
  const [authBusy, setAuthBusy] = useState(false);

  const [tab, setTab] = useState<Tab>("discover");
  const [discoverView, setDiscoverView] = useState<"cards" | "map">("cards");
  const [searchQ, setSearchQ] = useState("");
  const [locBusy, setLocBusy] = useState(false);
  const [adminStats, setAdminStats] = useState<{ users: number; bannedUsers: number; matches: number; chats: number; messages: number; calls: number } | null>(null);
  const [adminUsers, setAdminUsers] = useState<AdminUser[]>([]);
  const [adminChats, setAdminChats] = useState<AdminChat[]>([]);
  const [adminSection, setAdminSection] = useState<"users" | "chats">("users");
  const [adminQ, setAdminQ] = useState("");
  const [adminThread, setAdminThread] = useState<{ userA: { id: string; name: string }; userB: { id: string; name: string }; messages: AdminThreadMsg[] } | null>(null);
  const [cards, setCards] = useState<Card[]>([]);
  const [cardsLoading, setCardsLoading] = useState(false);
  const [swiping, setSwiping] = useState(false);
  const [matchModal, setMatchModal] = useState<Card | null>(null);
  const [matches, setMatches] = useState<Match[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [query, setQuery] = useState("");
  const [blocked, setBlocked] = useState<Card[]>([]);
  const [incoming, setIncoming] = useState<Incoming | null>(null);
  const [call, setCall] = useState<ActiveCall | null>(null);
  const [muted, setMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [toast, setToast] = useState("");

  // profile form
  const [profile, setProfile] = useState({
    name: "", age: "", gender: "", lookingFor: "everyone",
    bio: "", city: "", interests: "", photo: "",
  });
  const [profileBusy, setProfileBusy] = useState(false);
  const profilePhotoRef = useRef<HTMLInputElement | null>(null);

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

  const syncProfileForm = useCallback((u: Me) => {
    setProfile({
      name: u.name, age: u.age ? String(u.age) : "", gender: u.gender,
      lookingFor: u.lookingFor || "everyone", bio: u.bio, city: u.city,
      interests: (u.interests || []).join(", "), photo: u.photo,
    });
  }, []);

  // ---- session -------------------------------------------------------------
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const reset = params.get("reset");
    if (reset) {
      setResetToken(reset);
      setAuthMode("reset");
    }
    api("/api/auth/me")
      .then((d) => {
        setMe(d.user);
        setDemoMode(d.demoMode);
        if (d.user) syncProfileForm(d.user);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [syncProfileForm]);

  const loadCards = useCallback(async (q = "") => {
    setCardsLoading(true);
    try {
      const d = await api(`/api/discover${q ? `?q=${encodeURIComponent(q)}` : ""}`);
      setCards(d.cards);
    } catch { /* ignore */ } finally {
      setCardsLoading(false);
    }
  }, []);
  const loadMatches = useCallback(async () => {
    try {
      const d = await api("/api/matches");
      setMatches(d.matches);
    } catch { /* ignore */ }
  }, []);
  const loadConversations = useCallback(async () => {
    try {
      const d = await api("/api/conversations");
      setConversations(d.conversations);
    } catch { /* ignore */ }
  }, []);
  const loadBlocked = useCallback(async () => {
    try {
      const d = await api("/api/block");
      setBlocked(d.blocked);
    } catch { /* ignore */ }
  }, []);

  // ---- idle polling: incoming calls, matches, chats, presence ----------------
  useEffect(() => {
    if (!me) return;
    loadCards();
    loadMatches();
    loadConversations();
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
        loadMatches();
      }
    }, 4000);
    return () => { clearInterval(incomingTimer); clearInterval(listTimer); };
  }, [me, loadCards, loadMatches, loadConversations]);

  useEffect(() => {
    if (!me) return;
    if (tab === "discover") loadCards(searchQ);
    if (tab === "matches") loadMatches();
    if (tab === "profile") loadBlocked();
    if (tab === "admin") loadAdmin();
  }, [tab, me, loadCards, loadMatches, loadBlocked]);

  // ---- discover / swipe -------------------------------------------------------
  async function swipe(action: "like" | "pass") {
    const card = cards[0];
    if (!card || swiping) return;
    setSwiping(true);
    setCards((prev) => prev.slice(1));
    try {
      const d = await api("/api/swipe", {
        method: "POST",
        body: JSON.stringify({ toId: card.id, action }),
      });
      if (d.matched && d.match) {
        setMatchModal(d.match);
        loadMatches();
        loadConversations();
      }
    } catch (e) {
      showToast((e as Error).message);
    } finally {
      setSwiping(false);
    }
  }

  // ---- profile ----------------------------------------------------------------
  async function onPickProfilePhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const dataUrl = await compressImage(file, 800, 450_000);
      setProfile((p) => ({ ...p, photo: dataUrl }));
    } catch {
      showToast("Could not read that photo.");
    }
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setProfileBusy(true);
    try {
      const d = await api("/api/profile", {
        method: "PUT",
        body: JSON.stringify({
          name: profile.name,
          age: Number(profile.age) || 0,
          gender: profile.gender,
          lookingFor: profile.lookingFor,
          bio: profile.bio,
          city: profile.city,
          interests: profile.interests.split(",").map((s) => s.trim()).filter(Boolean),
          photo: profile.photo,
        }),
      });
      setMe(d.user);
      syncProfileForm(d.user);
      showToast("Profile saved 💘");
      loadCards();
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setProfileBusy(false);
    }
  }

  async function blockPeer(peer: { id: string; name: string }) {
    if (!window.confirm(`Block ${peer.name}? They will disappear from your matches and chats, and cannot message or call you.`)) return;
    try {
      await api("/api/block", {
        method: "POST",
        body: JSON.stringify({ userId: peer.id, action: "block" }),
      });
      showToast(`${peer.name} blocked.`);
      setOpenPeer(null);
      setMessages([]);
      loadMatches();
      loadConversations();
      loadCards();
      loadBlocked();
    } catch (e) {
      showToast((e as Error).message);
    }
  }

  async function unblockPeer(peer: { id: string; name: string }) {
    try {
      await api("/api/block", {
        method: "POST",
        body: JSON.stringify({ userId: peer.id, action: "unblock" }),
      });
      showToast(`${peer.name} unblocked.`);
      loadBlocked();
      loadMatches();
    } catch (e) {
      showToast((e as Error).message);
    }
  }

  // ---- location / map ---------------------------------------------------------
  async function shareLocation() {
    if (!navigator.geolocation) {
      showToast("Location is not supported on this device/browser.");
      return;
    }
    setLocBusy(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const d = await api("/api/profile", {
            method: "PUT",
            body: JSON.stringify({
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              locationVisible: true,
            }),
          });
          setMe(d.user);
          syncProfileForm(d.user);
          showToast("📍 Location shared — you are on the map now (approximate area).");
          loadCards(searchQ);
        } catch (e) {
          showToast((e as Error).message);
        } finally {
          setLocBusy(false);
        }
      },
      () => {
        setLocBusy(false);
        showToast("Location permission was denied. Allow location in your browser settings to appear on the map.");
      },
      { timeout: 15000 }
    );
  }

  async function toggleGhostMode() {
    if (!me) return;
    try {
      const d = await api("/api/profile", {
        method: "PUT",
        body: JSON.stringify({ locationVisible: !me.locationVisible }),
      });
      setMe(d.user);
      showToast(d.user.locationVisible ? "👻 Ghost mode OFF — you are visible on the map." : "👻 Ghost mode ON — you are hidden from the map.");
    } catch (e) {
      showToast((e as Error).message);
    }
  }

  async function likeFromMap(person: Card) {
    try {
      const d = await api("/api/swipe", {
        method: "POST",
        body: JSON.stringify({ toId: person.id, action: "like" }),
      });
      setCards((prev) => prev.filter((c) => c.id !== person.id));
      if (d.matched && d.match) {
        setMatchModal(d.match);
        loadMatches();
        loadConversations();
      } else {
        showToast(`❤️ You liked ${person.name}`);
      }
    } catch (e) {
      showToast((e as Error).message);
    }
  }

  // ---- admin ------------------------------------------------------------------
  const loadAdmin = useCallback(async () => {
    try {
      const [stats, users, chats] = await Promise.all([
        api("/api/admin/stats"),
        api(`/api/admin/users${adminQ ? `?q=${encodeURIComponent(adminQ)}` : ""}`),
        api("/api/admin/chats"),
      ]);
      setAdminStats(stats.stats);
      setAdminUsers(users.users);
      setAdminChats(chats.chats);
    } catch (e) {
      showToast((e as Error).message);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminQ]);

  async function adminPatchUser(user: AdminUser, patch: { banned?: boolean; role?: string }) {
    try {
      await api("/api/admin/users", {
        method: "PATCH",
        body: JSON.stringify({ userId: user.id, ...patch }),
      });
      showToast(
        patch.banned === true ? `🚫 ${user.name} banned.`
        : patch.banned === false ? `✅ ${user.name} unbanned.`
        : patch.role === "admin" ? `🛠️ ${user.name} is now an admin.`
        : `${user.name} is no longer an admin.`
      );
      loadAdmin();
    } catch (e) {
      showToast((e as Error).message);
    }
  }

  async function adminDeleteUser(user: AdminUser) {
    if (!window.confirm(`Delete ${user.name} (${user.email}) and ALL their chats, matches and data? This cannot be undone.`)) return;
    try {
      await api("/api/admin/users", {
        method: "DELETE",
        body: JSON.stringify({ userId: user.id }),
      });
      showToast(`🗑️ ${user.name} deleted.`);
      loadAdmin();
    } catch (e) {
      showToast((e as Error).message);
    }
  }

  async function adminOpenThread(chat: AdminChat) {
    try {
      const d = await api(`/api/admin/chats/messages?userA=${chat.userA.id}&userB=${chat.userB.id}`);
      setAdminThread(d);
    } catch (e) {
      showToast((e as Error).message);
    }
  }

  async function adminDeleteChat(userA: string, userB: string, label: string) {
    if (!window.confirm(`Delete the whole chat ${label}? All messages will be removed for both people.`)) return;
    try {
      const d = await api("/api/admin/chats", {
        method: "DELETE",
        body: JSON.stringify({ userA, userB }),
      });
      showToast(`🗑️ Chat deleted (${d.deleted} messages).`);
      setAdminThread(null);
      loadAdmin();
    } catch (e) {
      showToast((e as Error).message);
    }
  }

  async function deleteMyMessage(id: string) {
    if (!window.confirm("Delete this message? It will be removed for both of you.")) return;
    try {
      await api(`/api/messages/${id}`, { method: "DELETE" });
      setMessages((prev) => prev.filter((m) => m.id !== id));
      loadConversations();
    } catch (e) {
      showToast((e as Error).message);
    }
  }

  async function adminDeleteMessage(id: string) {
    try {
      await api(`/api/admin/messages/${id}`, { method: "DELETE" });
      setAdminThread((t) => (t ? { ...t, messages: t.messages.filter((m) => m.id !== id) } : t));
      showToast("🗑️ Message deleted.");
    } catch (e) {
      showToast((e as Error).message);
    }
  }

  // ---- chat polling ------------------------------------------------------------
  const loadMessages = useCallback(async (peerId: string) => {
    const d = await api(`/api/messages?peerId=${encodeURIComponent(peerId)}`);
    if (openPeerRef.current?.id !== peerId) return;
    setOpenPeer(d.peer);
    setMessages(d.messages);
    const hasUnread = (d.messages as Msg[]).some((m) => !m.fromMe && !m.read);
    if (hasUnread) {
      api("/api/messages/read", { method: "POST", body: JSON.stringify({ peerId }) })
        .then(() => { loadConversations(); loadMatches(); }).catch(() => {});
    }
  }, [loadConversations, loadMatches]);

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

  function openChat(peer: Card) {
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
    loadMatches();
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
    // refresh lists so the call-history entry shows in the thread / chat list
    loadConversations();
    loadMatches();
    if (openPeerRef.current) loadMessages(openPeerRef.current.id).catch(() => {});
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
  async function startCall(contact: { id: string; name: string; photo?: string }, type: CallType) {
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
      setCall({ callId: d.callId, type, peerName: contact.name, peerPhoto: contact.photo ?? "", role: "caller", phase: "ringing" });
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
    setCall({ callId: inc.callId, type: inc.type, peerName: inc.caller.name, peerPhoto: inc.caller.photo, role: "callee", phase: "connecting" });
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
    loadConversations();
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
    setAuthNote("");
    try {
      if (authMode === "forgot") {
        const d = await api("/api/auth/forgot", {
          method: "POST",
          body: JSON.stringify({ email: form.email }),
        });
        setAuthNote(d.message);
        return;
      }
      if (authMode === "reset") {
        await api("/api/auth/reset", {
          method: "POST",
          body: JSON.stringify({ token: resetToken, password: form.password }),
        });
        window.history.replaceState({}, "", window.location.pathname);
        setResetToken("");
        setAuthMode("login");
        setAuthNote("Password changed. Now log in with your new password.");
        setForm((f) => ({ ...f, password: "" }));
        return;
      }
      const d = await api(`/api/auth/${authMode}`, {
        method: "POST",
        body: JSON.stringify(
          authMode === "register"
            ? { name: form.name, email: form.email, password: form.password, gender: form.gender, age: Number(form.age) || 0 }
            : { email: form.email, password: form.password }
        ),
      });
      setMe(d.user);
      setDemoMode(d.demoMode);
      syncProfileForm(d.user);
      setTab("discover");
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
    setCards([]);
    setMatches([]);
    setConversations([]);
    setIncoming(null);
    setOpenPeer(null);
    setAuthMode("login");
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
            <div className="logo">💘 Match<span>Call</span></div>
            <p className="tagline">Meet, match, chat &amp; video call</p>

            {(authMode === "login" || authMode === "register") && (
              <div className="auth-tabs">
                <button type="button" className={authMode === "login" ? "active" : ""} onClick={() => { setAuthMode("login"); setAuthError(""); setAuthNote(""); }}>Log in</button>
                <button type="button" className={authMode === "register" ? "active" : ""} onClick={() => { setAuthMode("register"); setAuthError(""); setAuthNote(""); }}>Create account</button>
              </div>
            )}
            {authMode === "forgot" && <p className="auth-heading">Forgot your password?</p>}
            {authMode === "reset" && <p className="auth-heading">Choose a new password</p>}

            {authError && <div className="error">{authError}</div>}
            {authNote && <div className="success">{authNote}</div>}

            {authMode === "register" && (
              <div className="field">
                <label>Your name</label>
                <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Ashikur" autoComplete="name" />
              </div>
            )}
            {authMode !== "reset" && (
              <div className="field">
                <label>Email</label>
                <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@example.com" autoComplete="email" />
              </div>
            )}
            {authMode === "register" && (
              <>
                <div className="field">
                  <label>I am</label>
                  <div className="segmented">
                    {([["male", "♂ Male"], ["female", "♀ Female"], ["other", "Other"]] as const).map(([v, label]) => (
                      <button key={v} type="button" className={form.gender === v ? "active" : ""}
                        onClick={() => setForm({ ...form, gender: v })}>{label}</button>
                    ))}
                  </div>
                </div>
                <div className="field">
                  <label>Age (18+)</label>
                  <input type="number" min={18} max={99} inputMode="numeric" value={form.age}
                    onChange={(e) => setForm({ ...form, age: e.target.value })} placeholder="e.g. 25" />
                </div>
              </>
            )}
            {authMode !== "forgot" && (
              <div className="field">
                <label>{authMode === "reset" ? "New password" : "Password"}</label>
                <input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="At least 6 characters" autoComplete={authMode === "login" ? "current-password" : "new-password"} />
              </div>
            )}

            <button className="primary-btn" disabled={authBusy}>
              {authBusy ? "Please wait…"
                : authMode === "login" ? "Log in"
                : authMode === "register" ? "Create account"
                : authMode === "forgot" ? "Send reset link"
                : "Set new password"}
            </button>

            {authMode === "login" && (
              <p className="auth-note">
                <button type="button" className="link-btn" onClick={() => { setAuthMode("forgot"); setAuthError(""); setAuthNote(""); }}>
                  Forgot password?
                </button>
              </p>
            )}
            {(authMode === "forgot" || authMode === "reset") && (
              <p className="auth-note">
                <button type="button" className="link-btn" onClick={() => { setAuthMode("login"); setAuthError(""); setAuthNote(""); }}>
                  ← Back to log in
                </button>
              </p>
            )}
            {authMode === "register" && (
              <p className="auth-note">By creating an account you confirm you are 18 or older.</p>
            )}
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
    (c) => !q || c.peer.name.toLowerCase().includes(q)
  );
  const profileIncomplete = !me.photo && !me.bio;
  const topCard = cards[0];

  // group messages with date separators
  const msgRows: React.ReactNode[] = [];
  let lastDay = "";
  for (const m of messages) {
    const day = fmtDayLabel(m.createdAt);
    if (day !== lastDay) {
      lastDay = day;
      msgRows.push(<div className="day-sep" key={`d-${m.id}`}><span>{day}</span></div>);
    }
    if (m.kind === "system") {
      msgRows.push(
        <div className="system-entry" key={m.id}><span>{m.body}</span></div>
      );
      continue;
    }
    if (m.kind === "call") {
      const entry = callEntryLabel(m);
      msgRows.push(
        <div className="call-entry" key={m.id}>
          <span className={entry.missed ? "missed" : ""}>
            {entry.text} · {fmtTime(m.createdAt)}
          </span>
        </div>
      );
      continue;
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
            {m.fromMe && (
              <button
                className="bubble-del"
                title="Delete this message"
                aria-label="Delete this message"
                onClick={() => deleteMyMessage(m.id)}
              >
                🗑️
              </button>
            )}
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
            <div className="brand">💘 Match<span>Call</span></div>
            <button className="me-chip" onClick={() => setTab("profile")}>
              <Avatar name={me.name} photo={me.photo} small />
              <span className="me-name">{me.name}</span>
            </button>
          </header>
          {demoMode && (
            <div className="demo-banner">
              Demo mode: no database connected — accounts, matches &amp; messages are lost when the server restarts.
            </div>
          )}
          {profileIncomplete && tab !== "profile" && (
            <button className="complete-banner" onClick={() => setTab("profile")}>
              📸 Add a photo &amp; bio to your profile to get more matches →
            </button>
          )}

          {tab === "discover" && (
            <div className="discover-wrap">
              <div className="discover-tools">
                <div className="search discover-search">
                  <input
                    placeholder="🔍 Search name, city or interest…"
                    value={searchQ}
                    onChange={(e) => setSearchQ(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") loadCards(searchQ); }}
                  />
                  <button className="refresh-btn" onClick={() => loadCards(searchQ)}>Search</button>
                  {searchQ && (
                    <button className="refresh-btn" onClick={() => { setSearchQ(""); loadCards(""); }}>✕</button>
                  )}
                </div>
                <div className="segmented view-toggle">
                  <button type="button" className={discoverView === "cards" ? "active" : ""} onClick={() => setDiscoverView("cards")}>🃏 Cards</button>
                  <button type="button" className={discoverView === "map" ? "active" : ""} onClick={() => setDiscoverView("map")}>🗺️ Map</button>
                </div>
              </div>
              {discoverView === "map" ? (
                <>
                  {me.lat === null && (
                    <div className="map-share-banner">
                      <span>📍 Share your location to see who is near you and appear on the map.</span>
                      <button className="refresh-btn" disabled={locBusy} onClick={shareLocation}>
                        {locBusy ? "Locating…" : "Share my location"}
                      </button>
                    </div>
                  )}
                  <MapView
                    people={cards}
                    myLat={me.lat}
                    myLng={me.lng}
                    onLike={(p) => likeFromMap(p as Card)}
                  />
                </>
              ) : cardsLoading && !topCard ? (
                <div className="empty">Finding people near you…</div>
              ) : !topCard ? (
                <div className="empty">
                  No more profiles right now 💭<br />
                  Check back later, or widen your preference in <b>Profile</b> —
                  new people join all the time.
                  <br />
                  <button className="refresh-btn" onClick={() => loadCards(searchQ)}>↻ Refresh</button>
                </div>
              ) : (
                <>
                  <div className="profile-card" key={topCard.id}>
                    <div className="card-photo" style={{ background: avatarColor(topCard.name) }}>
                      {topCard.photo ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={topCard.photo} alt={topCard.name} />
                      ) : (
                        <span className="card-initials">{initials(topCard.name)}</span>
                      )}
                      {topCard.online && <span className="online-pill">● Online</span>}
                      <div className="card-gradient" />
                      <div className="card-info">
                        <h2>{topCard.name}{topCard.age ? `, ${topCard.age}` : ""}</h2>
                        {topCard.city && <p className="card-city">📍 {topCard.city}</p>}
                        {me.lat !== null && me.lng !== null && topCard.lat !== null && topCard.lng !== null && (
                          <p className="card-city">🧭 {fmtDistance(distanceKm(me.lat, me.lng, topCard.lat, topCard.lng))}</p>
                        )}
                        {topCard.bio && <p className="card-bio">{topCard.bio}</p>}
                        {topCard.interests.length > 0 && (
                          <div className="chips">
                            {topCard.interests.map((i) => <span className="chip" key={i}>{i}</span>)}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="swipe-btns">
                    <button className="swipe-btn pass" aria-label="Pass" disabled={swiping} onClick={() => swipe("pass")}>✕</button>
                    <button className="swipe-btn like" aria-label="Like" disabled={swiping} onClick={() => swipe("like")}>❤️</button>
                  </div>
                </>
              )}
            </div>
          )}

          {tab === "matches" && (
            <div className="list">
              {matches.length === 0 ? (
                <div className="empty">
                  No matches yet 💔<br />
                  Go to <b>Discover</b> and like people — when they like you back,
                  you match and can chat &amp; call.
                </div>
              ) : matches.map((m) => (
                <div className="row" key={m.id}>
                  <button className="row-main-btn" onClick={() => openChat(m)}>
                    <Avatar name={m.name} photo={m.photo} online={m.online} />
                    <div className="row-main">
                      <div className="row-top">
                        <span className="row-name">{m.name}{m.age ? `, ${m.age}` : ""}</span>
                        {m.lastMessage && (
                          <span className={`row-time ${m.unread ? "unread-time" : ""}`}>{fmtListTime(m.lastMessage.createdAt)}</span>
                        )}
                      </div>
                      <div className="row-top">
                        <span className={`row-sub ${m.unread ? "unread-sub" : ""}`}>
                          {m.lastMessage
                            ? `${m.lastMessage.fromMe ? "You: " : ""}${m.lastMessage.preview}`
                            : `💘 Matched ${fmtDayLabel(m.matchedAt).toLowerCase()} — say hello!`}
                        </span>
                        {m.unread > 0 && <span className="unread-badge">{m.unread}</span>}
                      </div>
                    </div>
                  </button>
                  <div className="call-btns">
                    <button className="icon-btn" title="Audio call" aria-label={`Audio call ${m.name}`} onClick={() => startCall(m, "audio")}>📞</button>
                    <button className="icon-btn" title="Video call" aria-label={`Video call ${m.name}`} onClick={() => startCall(m, "video")}>🎥</button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === "chats" && (
            <>
              <div className="search">
                <input placeholder="Search matches…" value={query} onChange={(e) => setQuery(e.target.value)} />
              </div>
              <div className="list">
                {shownChats.length === 0 ? (
                  <div className="empty">
                    No chats yet.<br />
                    Match with someone in <b>Discover</b>, then start chatting here.
                  </div>
                ) : shownChats.map((c) => (
                  <button className="row chat-row" key={c.peer.id} onClick={() => openChat(c.peer)}>
                    <Avatar name={c.peer.name} photo={c.peer.photo} online={c.peer.online} />
                    <div className="row-main">
                      <div className="row-top">
                        <span className="row-name">{c.peer.name}</span>
                        <span className={`row-time ${c.unread ? "unread-time" : ""}`}>{fmtListTime(c.lastMessage.createdAt)}</span>
                      </div>
                      <div className="row-top">
                        <span className={`row-sub ${c.unread ? "unread-sub" : ""}`}>
                          {c.lastMessage.fromMe && c.lastMessage.kind !== "call" && c.lastMessage.kind !== "system" && (
                            <Ticks delivered={c.lastMessage.delivered} read={c.lastMessage.read} />
                          )}{" "}
                          {c.lastMessage.preview}
                        </span>
                        {c.unread > 0 && <span className="unread-badge">{c.unread}</span>}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </>
          )}

          {tab === "profile" && (
            <div className="list profile-scroll">
              <form className="profile-form" onSubmit={saveProfile}>
                <div className="profile-photo-row">
                  <div className="profile-photo" style={{ background: avatarColor(profile.name || me.name) }}>
                    {profile.photo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={profile.photo} alt="Your profile" />
                    ) : (
                      <span>{initials(profile.name || me.name)}</span>
                    )}
                  </div>
                  <div>
                    <button type="button" className="refresh-btn" onClick={() => profilePhotoRef.current?.click()}>
                      📸 {profile.photo ? "Change photo" : "Add photo"}
                    </button>
                    <input ref={profilePhotoRef} type="file" accept="image/*" hidden onChange={onPickProfilePhoto} />
                    <p className="profile-email">{me.email}</p>
                  </div>
                </div>

                <div className="field">
                  <label>Name</label>
                  <input value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} />
                </div>
                <div className="field-row">
                  <div className="field">
                    <label>Age</label>
                    <input type="number" min={18} max={99} inputMode="numeric" value={profile.age}
                      onChange={(e) => setProfile({ ...profile, age: e.target.value })} />
                  </div>
                  <div className="field">
                    <label>City</label>
                    <input value={profile.city} onChange={(e) => setProfile({ ...profile, city: e.target.value })} placeholder="e.g. Dhaka" />
                  </div>
                </div>
                <div className="field">
                  <label>I am</label>
                  <div className="segmented">
                    {([["male", "♂ Male"], ["female", "♀ Female"], ["other", "Other"]] as const).map(([v, label]) => (
                      <button key={v} type="button" className={profile.gender === v ? "active" : ""}
                        onClick={() => setProfile({ ...profile, gender: v })}>{label}</button>
                    ))}
                  </div>
                </div>
                <div className="field">
                  <label>Show me</label>
                  <div className="segmented">
                    {([["female", "♀ Women"], ["male", "♂ Men"], ["everyone", "Everyone"]] as const).map(([v, label]) => (
                      <button key={v} type="button" className={profile.lookingFor === v ? "active" : ""}
                        onClick={() => setProfile({ ...profile, lookingFor: v })}>{label}</button>
                    ))}
                  </div>
                </div>
                <div className="field">
                  <label>Bio</label>
                  <textarea rows={3} maxLength={500} value={profile.bio}
                    onChange={(e) => setProfile({ ...profile, bio: e.target.value })}
                    placeholder="Tell people a little about yourself…" />
                </div>
                <div className="field">
                  <label>Interests (comma separated)</label>
                  <input value={profile.interests} onChange={(e) => setProfile({ ...profile, interests: e.target.value })}
                    placeholder="Music, Travel, Football, Movies" />
                </div>
                <button className="primary-btn" disabled={profileBusy}>
                  {profileBusy ? "Saving…" : "Save profile"}
                </button>
              </form>

              <div className="blocked-box">
                <h3>🗺️ Map location</h3>
                {me.lat === null ? (
                  <>
                    <p className="map-muted">Share your location to appear on the Discover map (Snapchat-style) and see who is near you. Only an approximate area (~1 km) is shown, never your exact spot.</p>
                    <button className="refresh-btn" disabled={locBusy} onClick={shareLocation}>
                      {locBusy ? "Locating…" : "📍 Share my location"}
                    </button>
                  </>
                ) : (
                  <>
                    <p className="map-muted">
                      {me.locationVisible
                        ? "✅ You are visible on the Discover map (approximate area)."
                        : "👻 Ghost mode is ON — nobody can see you on the map."}
                    </p>
                    <div className="admin-actions">
                      <button className="refresh-btn" disabled={locBusy} onClick={shareLocation}>
                        {locBusy ? "Locating…" : "📍 Update location"}
                      </button>
                      <button className="refresh-btn" onClick={toggleGhostMode}>
                        {me.locationVisible ? "👻 Ghost mode ON" : "👀 Become visible"}
                      </button>
                    </div>
                  </>
                )}
              </div>

              {blocked.length > 0 && (
                <div className="blocked-box">
                  <h3>Blocked people</h3>
                  {blocked.map((b) => (
                    <div className="row" key={b.id}>
                      <Avatar name={b.name} photo={b.photo} small />
                      <div className="row-main"><div className="row-name">{b.name}</div></div>
                      <button className="refresh-btn" onClick={() => unblockPeer(b)}>Unblock</button>
                    </div>
                  ))}
                </div>
              )}

              <button className="logout-wide" onClick={logout}>Log out</button>
            </div>
          )}

          {tab === "admin" && me.isAdmin && (
            <div className="list profile-scroll">
              <h2 className="admin-title">🛠️ Admin Panel</h2>
              {adminStats && (
                <div className="admin-stats">
                  <div className="admin-stat"><b>{adminStats.users}</b><span>Users</span></div>
                  <div className="admin-stat"><b>{adminStats.matches}</b><span>Matches</span></div>
                  <div className="admin-stat"><b>{adminStats.chats}</b><span>Chats</span></div>
                  <div className="admin-stat"><b>{adminStats.messages}</b><span>Messages</span></div>
                  <div className="admin-stat"><b>{adminStats.calls}</b><span>Calls</span></div>
                  <div className="admin-stat"><b>{adminStats.bannedUsers}</b><span>Banned</span></div>
                </div>
              )}
              <div className="segmented view-toggle">
                <button type="button" className={adminSection === "users" ? "active" : ""} onClick={() => setAdminSection("users")}>👥 Users</button>
                <button type="button" className={adminSection === "chats" ? "active" : ""} onClick={() => setAdminSection("chats")}>💬 All Chats</button>
                <button type="button" onClick={loadAdmin}>↻ Refresh</button>
              </div>

              {adminSection === "users" && (
                <>
                  <div className="search">
                    <input
                      placeholder="🔍 Search users by name, email or city…"
                      value={adminQ}
                      onChange={(e) => setAdminQ(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") loadAdmin(); }}
                    />
                    <button className="refresh-btn" onClick={loadAdmin}>Search</button>
                  </div>
                  {adminUsers.length === 0 ? (
                    <div className="empty">No users found.</div>
                  ) : adminUsers.map((u) => (
                    <div className="row admin-row" key={u.id}>
                      <Avatar name={u.name} photo={u.photo} online={u.online} />
                      <div className="row-main">
                        <div className="row-name">
                          {u.name}{u.age ? `, ${u.age}` : ""}
                          {u.isAdmin && <span className="admin-badge">ADMIN</span>}
                          {u.banned && <span className="admin-badge banned">BANNED</span>}
                        </div>
                        <div className="row-sub">{u.email}{u.city ? ` · 📍 ${u.city}` : ""}{u.hasLocation ? " · 🗺️ on map" : ""}</div>
                        {u.id !== me.id && (
                          <div className="admin-actions">
                            {u.banned ? (
                              <button className="refresh-btn" onClick={() => adminPatchUser(u, { banned: false })}>✅ Unban</button>
                            ) : (
                              <button className="refresh-btn danger" onClick={() => adminPatchUser(u, { banned: true })}>🚫 Ban</button>
                            )}
                            {u.role === "admin" ? (
                              <button className="refresh-btn" onClick={() => adminPatchUser(u, { role: "user" })}>Remove admin</button>
                            ) : (
                              <button className="refresh-btn" onClick={() => adminPatchUser(u, { role: "admin" })}>🛠️ Make admin</button>
                            )}
                            <button className="refresh-btn danger" onClick={() => adminDeleteUser(u)}>🗑️ Delete user</button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </>
              )}

              {adminSection === "chats" && (
                adminChats.length === 0 ? (
                  <div className="empty">No chats in the app yet.</div>
                ) : adminChats.map((c) => (
                  <div className="row admin-row" key={`${c.userA.id}|${c.userB.id}`}>
                    <div className="row-main">
                      <div className="row-name">{c.userA.name} 💬 {c.userB.name}</div>
                      <div className="row-sub">
                        {c.messageCount} messages · {fmtListTime(c.lastMessage.createdAt)} · {c.lastMessage.preview}
                      </div>
                      <div className="admin-actions">
                        <button className="refresh-btn" onClick={() => adminOpenThread(c)}>👁️ View chat</button>
                        <button
                          className="refresh-btn danger"
                          onClick={() => adminDeleteChat(c.userA.id, c.userB.id, `between ${c.userA.name} and ${c.userB.name}`)}
                        >
                          🗑️ Delete chat
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          <nav className="tabbar">
            <button className={tab === "discover" ? "active" : ""} onClick={() => setTab("discover")}>
              <span className="tab-icon">🔥</span>
              Discover
            </button>
            <button className={tab === "matches" ? "active" : ""} onClick={() => setTab("matches")}>
              <span className="tab-icon">💘</span>
              Matches
            </button>
            <button className={tab === "chats" ? "active" : ""} onClick={() => setTab("chats")}>
              <span className="tab-icon">💬{totalUnread > 0 && <span className="tab-badge">{totalUnread}</span>}</span>
              Chats
            </button>
            <button className={tab === "profile" ? "active" : ""} onClick={() => setTab("profile")}>
              <span className="tab-icon">👤</span>
              Profile
            </button>
            {me.isAdmin && (
              <button className={tab === "admin" ? "active" : ""} onClick={() => setTab("admin")}>
                <span className="tab-icon">🛠️</span>
                Admin
              </button>
            )}
          </nav>
        </>
      )}

      {openPeer && (
        <div className="chat-screen">
          <header className="chat-header">
            <button className="back-btn" aria-label="Back" onClick={closeChat}>←</button>
            <Avatar name={openPeer.name} photo={openPeer.photo} small online={openPeer.online} />
            <div className="row-main">
              <div className="row-name">{openPeer.name}{openPeer.age ? `, ${openPeer.age}` : ""}</div>
              <div className="chat-sub">
                {openPeer.typing ? <span className="typing">typing…</span>
                  : openPeer.online ? "online"
                  : fmtLastSeen(openPeer.lastSeen)}
              </div>
            </div>
            <div className="call-btns">
              <button className="icon-btn light" title="Audio call" aria-label="Audio call" onClick={() => startCall(openPeer, "audio")}>📞</button>
              <button className="icon-btn light" title="Video call" aria-label="Video call" onClick={() => startCall(openPeer, "video")}>🎥</button>
              <button className="icon-btn light" title="Block" aria-label="Block this person" onClick={() => blockPeer(openPeer)}>🚫</button>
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

      {adminThread && (
        <div className="overlay">
          <div className="admin-thread-card">
            <div className="admin-thread-head">
              <h3>💬 {adminThread.userA.name} ↔ {adminThread.userB.name}</h3>
              <button className="icon-btn" aria-label="Close" onClick={() => setAdminThread(null)}>✕</button>
            </div>
            <div className="admin-thread-msgs">
              {adminThread.messages.length === 0 ? (
                <div className="empty">No messages.</div>
              ) : adminThread.messages.map((m) => (
                <div className="admin-msg" key={m.id}>
                  <div className="admin-msg-main">
                    <b>{m.fromName}</b>{" "}
                    <span className="admin-msg-time">{new Date(m.createdAt).toLocaleString()}</span>
                    <div>
                      {m.kind === "image" ? "📷 Photo"
                        : m.kind === "voice" ? `🎤 Voice message (${fmtDuration(m.durationSec)})`
                        : m.kind === "video" ? "🎥 Video"
                        : m.body}
                    </div>
                  </div>
                  <button
                    className="refresh-btn danger"
                    title="Delete this message"
                    onClick={() => adminDeleteMessage(m.id)}
                  >
                    🗑️
                  </button>
                </div>
              ))}
            </div>
            <button
              className="logout-wide"
              onClick={() => adminDeleteChat(adminThread.userA.id, adminThread.userB.id, `between ${adminThread.userA.name} and ${adminThread.userB.name}`)}
            >
              🗑️ Delete this whole chat
            </button>
          </div>
        </div>
      )}

      {matchModal && (
        <div className="overlay">
          <div className="match-card">
            <h2>It&apos;s a Match! 💘</h2>
            <p>You and {matchModal.name} liked each other.</p>
            <div className="match-photos">
              <Avatar name={me.name} photo={me.photo} />
              <span className="match-heart">❤️</span>
              <Avatar name={matchModal.name} photo={matchModal.photo} />
            </div>
            <button className="primary-btn" onClick={() => { const m = matchModal; setMatchModal(null); openChat(m); }}>
              💬 Send a message
            </button>
            <button className="link-btn match-keep" onClick={() => setMatchModal(null)}>
              Keep discovering
            </button>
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
            <Avatar name={incoming.caller.name} photo={incoming.caller.photo} />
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
                <Avatar name={call.peerName} photo={call.peerPhoto} />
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
