import { MongoClient, type Db } from "mongodb";
import { randomUUID } from "crypto";

// ---------------------------------------------------------------------------
// Storage layer.
//
// If MONGODB_URI is set, data lives in MongoDB (collections: users, calls, messages, typing).
// If it is not set, everything runs in memory ("demo mode") so the app works
// immediately for testing — but all accounts/calls are lost on restart.
//
// The dataset is expected to be small (a personal calling app), so queries
// load a collection and filter in code. That keeps one code path for both
// backends.
// ---------------------------------------------------------------------------

export type CallType = "video" | "audio";
export type CallStatus =
  | "ringing"
  | "accepted"
  | "rejected"
  | "cancelled"
  | "missed"
  | "ended";

export interface UserDoc {
  _id: string;
  name: string;
  mobile: string; // canonical form, see lib/phone.ts
  passwordHash: string;
  createdAt: number;
  lastSeen: number;
}

export interface CallDoc {
  _id: string;
  callerId: string;
  calleeId: string;
  type: CallType;
  status: CallStatus;
  offer: string | null; // JSON-stringified RTCSessionDescriptionInit
  answer: string | null;
  callerIce: string[]; // JSON-stringified RTCIceCandidateInit
  calleeIce: string[];
  createdAt: number;
  answeredAt: number | null;
  endedAt: number | null;
  durationSec: number;
}

export type MessageKind = "text" | "image" | "voice" | "video";
export interface MessageDoc {
  _id: string;
  fromId: string;
  toId: string;
  kind: MessageKind;
  body: string; // text, or a data URL for image/voice/video
  durationSec: number; // voice/video messages only
  mime?: string; // media MIME type (video messages)
  createdAt: number;
  deliveredAt: number | null;
  readAt: number | null;
}
export interface TypingDoc { _id: string; peerId: string; updatedAt: number }

export const RING_TIMEOUT_MS = 45_000;
export const ONLINE_WINDOW_MS = 15_000;

export function isDemoMode(): boolean {
  return !process.env.MONGODB_URI;
}

// --- in-memory backend ------------------------------------------------------
type Mem = { users: Map<string, UserDoc>; calls: Map<string, CallDoc>; messages: Map<string, MessageDoc>; typing: Map<string, TypingDoc> };
const g = globalThis as unknown as { __callAppMem?: Mem };
function mem(): Mem {
  if (g.__callAppMem && !g.__callAppMem.messages) {
    g.__callAppMem.messages = new Map(); g.__callAppMem.typing = new Map();
  }
  if (!g.__callAppMem) g.__callAppMem = { users: new Map(), calls: new Map(), messages: new Map(), typing: new Map() };
  return g.__callAppMem;
}

// --- MongoDB backend --------------------------------------------------------
const gm = globalThis as unknown as { __callAppMongo?: Promise<Db> };
function mongoDb(): Promise<Db> {
  if (!gm.__callAppMongo) {
    const client = new MongoClient(process.env.MONGODB_URI as string);
    gm.__callAppMongo = client
      .connect()
      .then((c) => c.db(process.env.MONGODB_DB || "chatcall"));
  }
  return gm.__callAppMongo;
}

async function allUsers(): Promise<UserDoc[]> {
  if (isDemoMode()) return [...mem().users.values()];
  const db = await mongoDb();
  return (await db.collection("users").find({}).toArray()) as unknown as UserDoc[];
}

async function allCalls(): Promise<CallDoc[]> {
  if (isDemoMode()) return [...mem().calls.values()];
  const db = await mongoDb();
  return (await db.collection("calls").find({}).toArray()) as unknown as CallDoc[];
}

async function saveUser(u: UserDoc): Promise<void> {
  if (isDemoMode()) {
    mem().users.set(u._id, u);
    return;
  }
  const db = await mongoDb();
  await db
    .collection("users")
    .replaceOne({ _id: u._id as never }, u as never, { upsert: true });
}

async function saveCall(c: CallDoc): Promise<void> {
  if (isDemoMode()) {
    mem().calls.set(c._id, c);
    return;
  }
  const db = await mongoDb();
  await db
    .collection("calls")
    .replaceOne({ _id: c._id as never }, c as never, { upsert: true });
}

// --- users ------------------------------------------------------------------
export async function createUser(
  name: string,
  mobile: string,
  passwordHash: string
): Promise<UserDoc> {
  const user: UserDoc = {
    _id: randomUUID(),
    name,
    mobile,
    passwordHash,
    createdAt: Date.now(),
    lastSeen: Date.now(),
  };
  await saveUser(user);
  return user;
}

export async function getUserByMobile(mobile: string): Promise<UserDoc | null> {
  return (await allUsers()).find((u) => u.mobile === mobile) ?? null;
}

export async function getUserById(id: string): Promise<UserDoc | null> {
  return (await allUsers()).find((u) => u._id === id) ?? null;
}

export async function listUsers(): Promise<UserDoc[]> {
  return allUsers();
}

export async function touchUser(id: string): Promise<void> {
  const u = await getUserById(id);
  if (!u) return;
  u.lastSeen = Date.now();
  await saveUser(u);
}

// --- calls ------------------------------------------------------------------
/** Lazily expire a ringing call that nobody answered. */
async function expireIfNeeded(c: CallDoc): Promise<CallDoc> {
  if (c.status === "ringing" && Date.now() - c.createdAt > RING_TIMEOUT_MS) {
    c.status = "missed";
    c.endedAt = c.createdAt + RING_TIMEOUT_MS;
    await saveCall(c);
  }
  return c;
}

export async function createCall(
  callerId: string,
  calleeId: string,
  type: CallType
): Promise<CallDoc> {
  const call: CallDoc = {
    _id: randomUUID(),
    callerId,
    calleeId,
    type,
    status: "ringing",
    offer: null,
    answer: null,
    callerIce: [],
    calleeIce: [],
    createdAt: Date.now(),
    answeredAt: null,
    endedAt: null,
    durationSec: 0,
  };
  await saveCall(call);
  return call;
}

export async function getCall(id: string): Promise<CallDoc | null> {
  const c = (await allCalls()).find((x) => x._id === id);
  return c ? expireIfNeeded(c) : null;
}

export async function updateCall(c: CallDoc): Promise<CallDoc> {
  await saveCall(c);
  return c;
}

/** A ringing call addressed to this user, if any. */
export async function findIncomingCall(userId: string): Promise<CallDoc | null> {
  const calls = await allCalls();
  for (const c of calls) {
    if (c.calleeId === userId && c.status === "ringing") {
      const fresh = await expireIfNeeded(c);
      if (fresh.status === "ringing") return fresh;
    }
  }
  return null;
}

/** True if the user is ringing or in an accepted call right now. */
export async function isBusy(userId: string): Promise<boolean> {
  const calls = await allCalls();
  for (const c of calls) {
    if (c.callerId !== userId && c.calleeId !== userId) continue;
    const fresh = await expireIfNeeded(c);
    if (fresh.status === "ringing" || fresh.status === "accepted") return true;
  }
  return false;
}

export async function listCallsForUser(userId: string): Promise<CallDoc[]> {
  const calls = await allCalls();
  const mine: CallDoc[] = [];
  for (const c of calls) {
    if (c.callerId === userId || c.calleeId === userId) {
      mine.push(await expireIfNeeded(c));
    }
  }
  return mine.sort((a, b) => b.createdAt - a.createdAt);
}

// --- messages -----------------------------------------------------------------
async function allMessages(): Promise<MessageDoc[]> {
  if (isDemoMode()) return [...mem().messages.values()];
  const db = await mongoDb();
  return (await db.collection("messages").find({}).toArray()) as unknown as MessageDoc[];
}
async function saveMessage(m: MessageDoc): Promise<void> {
  if (isDemoMode()) { mem().messages.set(m._id, m); return; }
  const db = await mongoDb();
  await db.collection("messages").replaceOne({ _id: m._id as never }, m as never, { upsert: true });
}
export async function createMessage(fromId: string, toId: string, kind: MessageKind, body: string, durationSec = 0, mime = ""): Promise<MessageDoc> {
  const m: MessageDoc = { _id: randomUUID(), fromId, toId, kind, body, durationSec, mime, createdAt: Date.now(), deliveredAt: null, readAt: null };
  await saveMessage(m);
  return m;
}
export async function listMessagesBetween(a: string, b: string, limit = 300): Promise<MessageDoc[]> {
  const all = await allMessages();
  return all.filter(m => (m.fromId===a&&m.toId===b)||(m.fromId===b&&m.toId===a))
    .sort((x,y)=>x.createdAt-y.createdAt).slice(-limit);
}
export async function listMessagesForUser(userId: string): Promise<MessageDoc[]> {
  const all = await allMessages();
  return all.filter(m => m.fromId===userId||m.toId===userId).sort((x,y)=>x.createdAt-y.createdAt);
}
/** Mark everything sent TO me as delivered (I polled the server). */
export async function markDelivered(userId: string): Promise<void> {
  const now = Date.now();
  for (const m of await allMessages()) {
    if (m.toId===userId && !m.deliveredAt) { m.deliveredAt = now; await saveMessage(m); }
  }
}
/** Mark everything from peer to me as read. Returns how many changed. */
export async function markRead(userId: string, peerId: string): Promise<number> {
  const now = Date.now(); let n = 0;
  for (const m of await allMessages()) {
    if (m.toId===userId && m.fromId===peerId && !m.readAt) {
      m.readAt = now; if (!m.deliveredAt) m.deliveredAt = now;
      await saveMessage(m); n++;
    }
  }
  return n;
}
// --- typing -------------------------------------------------------------------
export async function setTyping(userId: string, peerId: string, typing: boolean): Promise<void> {
  const doc: TypingDoc = { _id: userId, peerId: typing ? peerId : "", updatedAt: Date.now() };
  if (isDemoMode()) { mem().typing.set(userId, doc); return; }
  const db = await mongoDb();
  await db.collection("typing").replaceOne({ _id: userId as never }, doc as never, { upsert: true });
}
export async function isTyping(fromId: string, toId: string): Promise<boolean> {
  let doc: TypingDoc | undefined;
  if (isDemoMode()) doc = mem().typing.get(fromId);
  else {
    const db = await mongoDb();
    doc = (await db.collection("typing").findOne({ _id: fromId as never })) as unknown as TypingDoc | undefined;
  }
  return !!doc && doc.peerId===toId && Date.now()-doc.updatedAt < 4000;
}
