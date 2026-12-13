import { MongoClient, type Db } from "mongodb";
import { createHash, randomBytes, randomUUID } from "crypto";

// ---------------------------------------------------------------------------
// Storage layer (MatchCall dating app).
//
// If MONGODB_URI is set, data lives in MongoDB (collections: users, swipes,
// blocks, resets, calls, messages, typing). If it is not set, everything runs
// in memory ("demo mode") so the app works immediately for testing — but all
// accounts/data are lost on restart.
//
// The dataset is expected to be small, so queries load a collection and
// filter in code. That keeps one code path for both backends.
// ---------------------------------------------------------------------------

export type Gender = "male" | "female" | "other";
export type LookingFor = "male" | "female" | "everyone";

export interface UserDoc {
  _id: string;
  name: string;
  email: string; // lowercase; "" for legacy mobile-only accounts
  mobile?: string; // legacy (pre-dating version)
  passwordHash: string;
  gender: Gender | "";
  age: number; // 0 = unset (legacy accounts)
  lookingFor: LookingFor;
  bio: string;
  city: string;
  interests: string[];
  photo: string; // data URL or ""
  role: "user" | "admin";
  banned: boolean;
  /** Approximate location for the Discover map (rounded to ~1 km).
   *  null until the user shares their location. */
  lat: number | null;
  lng: number | null;
  /** Ghost mode: when false, the user is hidden from the map. */
  locationVisible: boolean;
  locationUpdatedAt: number;
  createdAt: number;
  lastSeen: number;
}

export interface SwipeDoc {
  _id: string; // `${fromId}->${toId}`
  fromId: string;
  toId: string;
  action: "like" | "pass";
  createdAt: number;
}

export interface BlockDoc {
  _id: string; // `${fromId}->${toId}`
  fromId: string;
  toId: string;
  createdAt: number;
}

export interface ResetDoc {
  _id: string;
  userId: string;
  tokenHash: string; // sha256 of the raw token sent by email
  expiresAt: number;
  usedAt: number | null;
}

export type CallType = "video" | "audio";
export type CallStatus =
  | "ringing"
  | "accepted"
  | "rejected"
  | "cancelled"
  | "missed"
  | "ended";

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

export type MessageKind = "text" | "image" | "voice" | "video" | "call" | "system";
export interface MessageDoc {
  _id: string;
  fromId: string;
  toId: string;
  kind: MessageKind;
  body: string; // text, a data URL for media, or JSON for call entries
  durationSec: number; // voice/video messages only
  mime?: string; // media MIME type (video messages)
  createdAt: number;
  deliveredAt: number | null;
  readAt: number | null;
}
export interface TypingDoc { _id: string; peerId: string; updatedAt: number }

export const RING_TIMEOUT_MS = 45_000;
export const ONLINE_WINDOW_MS = 15_000;
export const RESET_TTL_MS = 60 * 60 * 1000; // 1 hour

export function isDemoMode(): boolean {
  return !process.env.MONGODB_URI;
}

// --- backends ---------------------------------------------------------------
type Mem = {
  users: Map<string, UserDoc>;
  swipes: Map<string, SwipeDoc>;
  blocks: Map<string, BlockDoc>;
  resets: Map<string, ResetDoc>;
  calls: Map<string, CallDoc>;
  messages: Map<string, MessageDoc>;
  typing: Map<string, TypingDoc>;
};
const g = globalThis as unknown as { __matchCallMem?: Mem };
function mem(): Mem {
  if (!g.__matchCallMem) {
    g.__matchCallMem = {
      users: new Map(), swipes: new Map(), blocks: new Map(),
      resets: new Map(), calls: new Map(), messages: new Map(),
      typing: new Map(),
    };
  }
  return g.__matchCallMem;
}

const gm = globalThis as unknown as { __matchCallMongo?: Promise<Db> };
function mongoDb(): Promise<Db> {
  if (!gm.__matchCallMongo) {
    const client = new MongoClient(process.env.MONGODB_URI as string);
    gm.__matchCallMongo = client
      .connect()
      .then((c) => c.db(process.env.MONGODB_DB || "chatcall"));
  }
  return gm.__matchCallMongo;
}

type CollName = keyof Mem;
async function all<T extends { _id: string }>(name: CollName): Promise<T[]> {
  if (isDemoMode()) return [...(mem()[name] as unknown as Map<string, T>).values()];
  const db = await mongoDb();
  return (await db.collection(name).find({}).toArray()) as unknown as T[];
}
async function save<T extends { _id: string }>(name: CollName, doc: T): Promise<void> {
  if (isDemoMode()) {
    (mem()[name] as unknown as Map<string, T>).set(doc._id, doc);
    return;
  }
  const db = await mongoDb();
  await db.collection(name).replaceOne({ _id: doc._id as never }, doc as never, { upsert: true });
}
async function remove(name: CollName, id: string): Promise<void> {
  if (isDemoMode()) {
    (mem()[name] as Map<string, unknown>).delete(id);
    return;
  }
  const db = await mongoDb();
  await db.collection(name).deleteOne({ _id: id as never });
}

// --- users ------------------------------------------------------------------
/** Fill defaults for legacy documents created by older versions. */
function normalizeUser(u: UserDoc): UserDoc {
  return {
    ...u,
    email: u.email ?? "",
    gender: u.gender ?? "",
    age: u.age ?? 0,
    lookingFor: u.lookingFor ?? "everyone",
    bio: u.bio ?? "",
    city: u.city ?? "",
    interests: Array.isArray(u.interests) ? u.interests : [],
    photo: u.photo ?? "",
    role: u.role ?? "user",
    banned: u.banned ?? false,
    lat: u.lat ?? null,
    lng: u.lng ?? null,
    locationVisible: u.locationVisible ?? true,
    locationUpdatedAt: u.locationUpdatedAt ?? 0,
  };
}

export async function createUser(input: {
  name: string;
  email: string;
  passwordHash: string;
  gender: Gender;
  age: number;
}): Promise<UserDoc> {
  const user: UserDoc = {
    _id: randomUUID(),
    name: input.name,
    email: input.email,
    passwordHash: input.passwordHash,
    gender: input.gender,
    age: input.age,
    lookingFor: input.gender === "male" ? "female" : input.gender === "female" ? "male" : "everyone",
    bio: "",
    city: "",
    interests: [],
    photo: "",
    role: "user",
    banned: false,
    lat: null,
    lng: null,
    locationVisible: true,
    locationUpdatedAt: 0,
    createdAt: Date.now(),
    lastSeen: Date.now(),
  };
  await save("users", user);
  return user;
}

export async function getUserByEmail(email: string): Promise<UserDoc | null> {
  const e = email.trim().toLowerCase();
  const u = (await all<UserDoc>("users")).find((x) => (x.email ?? "") === e && e !== "");
  return u ? normalizeUser(u) : null;
}

export async function getUserById(id: string): Promise<UserDoc | null> {
  const u = (await all<UserDoc>("users")).find((x) => x._id === id);
  return u ? normalizeUser(u) : null;
}

export async function listUsers(): Promise<UserDoc[]> {
  return (await all<UserDoc>("users")).map(normalizeUser);
}

export async function saveUser(u: UserDoc): Promise<void> {
  await save("users", normalizeUser(u));
}

export async function touchUser(id: string): Promise<void> {
  const u = await getUserById(id);
  if (!u) return;
  u.lastSeen = Date.now();
  await saveUser(u);
}

// --- swipes / matches ---------------------------------------------------------
export async function listSwipesFrom(userId: string): Promise<SwipeDoc[]> {
  return (await all<SwipeDoc>("swipes")).filter((s) => s.fromId === userId);
}

export async function getSwipe(fromId: string, toId: string): Promise<SwipeDoc | null> {
  return (await all<SwipeDoc>("swipes")).find((s) => s._id === `${fromId}->${toId}`) ?? null;
}

export async function recordSwipe(
  fromId: string,
  toId: string,
  action: "like" | "pass"
): Promise<SwipeDoc> {
  const doc: SwipeDoc = {
    _id: `${fromId}->${toId}`,
    fromId,
    toId,
    action,
    createdAt: Date.now(),
  };
  await save("swipes", doc);
  return doc;
}

export async function hasLiked(fromId: string, toId: string): Promise<boolean> {
  const s = await getSwipe(fromId, toId);
  return s?.action === "like";
}

export async function areMatched(a: string, b: string): Promise<boolean> {
  const [ab, ba] = await Promise.all([hasLiked(a, b), hasLiked(b, a)]);
  return ab && ba;
}

/** IDs of everyone mutually matched with this user, with match time. */
export async function listMatches(userId: string): Promise<{ userId: string; matchedAt: number }[]> {
  const swipes = await all<SwipeDoc>("swipes");
  const myLikes = new Map(
    swipes.filter((s) => s.fromId === userId && s.action === "like").map((s) => [s.toId, s.createdAt])
  );
  const out: { userId: string; matchedAt: number }[] = [];
  for (const s of swipes) {
    if (s.toId === userId && s.action === "like" && myLikes.has(s.fromId)) {
      out.push({ userId: s.fromId, matchedAt: Math.max(s.createdAt, myLikes.get(s.fromId)!) });
    }
  }
  return out.sort((a, b) => b.matchedAt - a.matchedAt);
}

// --- blocks -------------------------------------------------------------------
export async function blockUser(fromId: string, toId: string): Promise<void> {
  await save("blocks", { _id: `${fromId}->${toId}`, fromId, toId, createdAt: Date.now() } as BlockDoc);
}
export async function unblockUser(fromId: string, toId: string): Promise<void> {
  await remove("blocks", `${fromId}->${toId}`);
}
export async function listBlocksFrom(userId: string): Promise<BlockDoc[]> {
  return (await all<BlockDoc>("blocks")).filter((b) => b.fromId === userId);
}
export async function isBlockedEither(a: string, b: string): Promise<boolean> {
  const blocks = await all<BlockDoc>("blocks");
  return blocks.some(
    (x) => (x.fromId === a && x.toId === b) || (x.fromId === b && x.toId === a)
  );
}

// --- password reset tokens ------------------------------------------------------
function hashToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

/** Create a reset token; returns the raw token to email to the user. */
export async function createResetToken(userId: string): Promise<string> {
  const raw = randomBytes(32).toString("hex");
  const doc: ResetDoc = {
    _id: randomUUID(),
    userId,
    tokenHash: hashToken(raw),
    expiresAt: Date.now() + RESET_TTL_MS,
    usedAt: null,
  };
  await save("resets", doc);
  return raw;
}

/** Consume a reset token. Returns the userId, or null if invalid/expired/used. */
export async function consumeResetToken(raw: string): Promise<string | null> {
  if (!raw) return null;
  const h = hashToken(raw);
  const doc = (await all<ResetDoc>("resets")).find((r) => r.tokenHash === h);
  if (!doc || doc.usedAt || doc.expiresAt < Date.now()) return null;
  doc.usedAt = Date.now();
  await save("resets", doc);
  return doc.userId;
}

// --- calls ------------------------------------------------------------------
/** Lazily expire a ringing call that nobody answered. */
async function expireIfNeeded(c: CallDoc): Promise<CallDoc> {
  if (c.status === "ringing" && Date.now() - c.createdAt > RING_TIMEOUT_MS) {
    c.status = "missed";
    c.endedAt = c.createdAt + RING_TIMEOUT_MS;
    await save("calls", c);
    await createCallMessage(c);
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
  await save("calls", call);
  return call;
}

export async function getCall(id: string): Promise<CallDoc | null> {
  const c = (await all<CallDoc>("calls")).find((x) => x._id === id);
  return c ? expireIfNeeded(c) : null;
}

export async function updateCall(c: CallDoc): Promise<CallDoc> {
  await save("calls", c);
  return c;
}

/** A ringing call addressed to this user, if any. */
export async function findIncomingCall(userId: string): Promise<CallDoc | null> {
  const calls = await all<CallDoc>("calls");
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
  const calls = await all<CallDoc>("calls");
  for (const c of calls) {
    if (c.callerId !== userId && c.calleeId !== userId) continue;
    const fresh = await expireIfNeeded(c);
    if (fresh.status === "ringing" || fresh.status === "accepted") return true;
  }
  return false;
}

export async function listCallsForUser(userId: string): Promise<CallDoc[]> {
  const calls = await all<CallDoc>("calls");
  const mine: CallDoc[] = [];
  for (const c of calls) {
    if (c.callerId === userId || c.calleeId === userId) {
      mine.push(await expireIfNeeded(c));
    }
  }
  return mine.sort((a, b) => b.createdAt - a.createdAt);
}

// --- messages -----------------------------------------------------------------
export async function createMessage(
  fromId: string,
  toId: string,
  kind: MessageKind,
  body: string,
  durationSec = 0,
  mime = ""
): Promise<MessageDoc> {
  const m: MessageDoc = {
    _id: randomUUID(), fromId, toId, kind, body, durationSec, mime,
    createdAt: Date.now(), deliveredAt: null, readAt: null,
  };
  await save("messages", m);
  return m;
}

/**
 * Messenger-style call history entry inside the chat thread.
 * Inserted once when a call reaches a terminal state
 * (ended / rejected / cancelled / missed).
 */
export async function createCallMessage(call: CallDoc): Promise<void> {
  const existing = (await all<MessageDoc>("messages")).some((m) => {
    if (m.kind !== "call") return false;
    try { return JSON.parse(m.body)?.callId === call._id; } catch { return false; }
  });
  if (existing) return;
  const body = JSON.stringify({
    callId: call._id,
    type: call.type,
    status: call.status,
    durationSec: call.durationSec,
  });
  const m: MessageDoc = {
    _id: randomUUID(),
    fromId: call.callerId,
    toId: call.calleeId,
    kind: "call",
    body,
    durationSec: call.durationSec,
    createdAt: call.endedAt ?? Date.now(),
    deliveredAt: Date.now(),
    readAt: Date.now(), // history entries never count as unread
  };
  await save("messages", m);
}

/** "You matched 💘" entry at the top of a new match's thread. */
export async function createMatchMessage(a: string, b: string): Promise<void> {
  await createMessage(a, b, "system", "You matched! Say hello 💘");
}

export async function listMessagesBetween(a: string, b: string, limit = 300): Promise<MessageDoc[]> {
  const allMsgs = await all<MessageDoc>("messages");
  return allMsgs
    .filter((m) => (m.fromId === a && m.toId === b) || (m.fromId === b && m.toId === a))
    .sort((x, y) => x.createdAt - y.createdAt)
    .slice(-limit);
}
export async function listMessagesForUser(userId: string): Promise<MessageDoc[]> {
  const allMsgs = await all<MessageDoc>("messages");
  return allMsgs
    .filter((m) => m.fromId === userId || m.toId === userId)
    .sort((x, y) => x.createdAt - y.createdAt);
}
/** Mark everything sent TO me as delivered (I polled the server). */
export async function markDelivered(userId: string): Promise<void> {
  const now = Date.now();
  for (const m of await all<MessageDoc>("messages")) {
    if (m.toId === userId && !m.deliveredAt) {
      m.deliveredAt = now;
      await save("messages", m);
    }
  }
}
/** Mark everything from peer to me as read. Returns how many changed. */
export async function markRead(userId: string, peerId: string): Promise<number> {
  const now = Date.now();
  let n = 0;
  for (const m of await all<MessageDoc>("messages")) {
    if (m.toId === userId && m.fromId === peerId && !m.readAt) {
      m.readAt = now;
      if (!m.deliveredAt) m.deliveredAt = now;
      await save("messages", m);
      n++;
    }
  }
  return n;
}

// --- typing -------------------------------------------------------------------
export async function setTyping(userId: string, peerId: string, typing: boolean): Promise<void> {
  const doc: TypingDoc = { _id: userId, peerId: typing ? peerId : "", updatedAt: Date.now() };
  await save("typing", doc);
}
export async function isTyping(fromId: string, toId: string): Promise<boolean> {
  const doc = (await all<TypingDoc>("typing")).find((t) => t._id === fromId);
  return !!doc && doc.peerId === toId && Date.now() - doc.updatedAt < 4000;
}


// --- admin --------------------------------------------------------------------
/** Delete every doc in a collection matching a predicate. Returns count. */
export async function deleteWhere<T extends { _id: string }>(
  name: CollName,
  predicate: (doc: T) => boolean
): Promise<number> {
  const docs = await all<T>(name);
  let n = 0;
  for (const doc of docs) {
    if (predicate(doc)) {
      await remove(name, doc._id);
      n++;
    }
  }
  return n;
}

export async function listAllMessages(): Promise<MessageDoc[]> {
  return (await all<MessageDoc>("messages")).sort((a, b) => a.createdAt - b.createdAt);
}

export async function listAllCalls(): Promise<CallDoc[]> {
  return all<CallDoc>("calls");
}

export async function listAllSwipes(): Promise<SwipeDoc[]> {
  return all<SwipeDoc>("swipes");
}

/** Delete a whole chat thread (all messages between two users). */
export async function deleteChatBetween(a: string, b: string): Promise<number> {
  return deleteWhere<MessageDoc>(
    "messages",
    (m) => (m.fromId === a && m.toId === b) || (m.fromId === b && m.toId === a)
  );
}

export async function deleteMessageById(id: string): Promise<boolean> {
  const exists = (await all<MessageDoc>("messages")).some((m) => m._id === id);
  if (!exists) return false;
  await remove("messages", id);
  return true;
}

/** Delete a user and everything tied to them. */
export async function deleteUserCascade(userId: string): Promise<void> {
  await deleteWhere<MessageDoc>("messages", (m) => m.fromId === userId || m.toId === userId);
  await deleteWhere<CallDoc>("calls", (c) => c.callerId === userId || c.calleeId === userId);
  await deleteWhere<SwipeDoc>("swipes", (x) => x.fromId === userId || x.toId === userId);
  await deleteWhere<BlockDoc>("blocks", (x) => x.fromId === userId || x.toId === userId);
  await deleteWhere<ResetDoc>("resets", (x) => x.userId === userId);
  await remove("typing", userId);
  await remove("users", userId);
}

/** Delete a message only if it belongs to the sender (unsend). */
export async function deleteOwnMessage(id: string, userId: string): Promise<boolean> {
  const msg = (await all<MessageDoc>("messages")).find((m) => m._id === id);
  if (!msg || msg.fromId !== userId) return false;
  if (msg.kind === "system" || msg.kind === "call") return false;
  await remove("messages", id);
  return true;
}
