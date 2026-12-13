import { NextResponse } from "next/server";
import {
  isBlockedEither, listMessagesForUser, listUsers, markDelivered, touchUser,
} from "@/lib/store";
import { currentUser, profileCard } from "@/lib/auth";

export const dynamic = "force-dynamic";

function callPreview(body: string): string {
  try {
    const c = JSON.parse(body);
    const label = c.type === "video" ? "🎥 Video call" : "📞 Audio call";
    if (c.status === "missed") return `${label} · Missed`;
    if (c.status === "rejected") return `${label} · Declined`;
    if (c.status === "cancelled") return `${label} · Cancelled`;
    return label;
  } catch {
    return "📞 Call";
  }
}

/** Chat list: one row per person I have messaged, newest first. */
export async function GET() {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "Not logged in." }, { status: 401 });
  await touchUser(me._id);
  await markDelivered(me._id);

  const [messages, users] = await Promise.all([listMessagesForUser(me._id), listUsers()]);
  const userOf = (id: string) => users.find((u) => u._id === id);

  const byPeer = new Map<string, { last: (typeof messages)[number]; unread: number }>();
  for (const m of messages) {
    const peerId = m.fromId === me._id ? m.toId : m.fromId;
    const entry = byPeer.get(peerId) ?? { last: m, unread: 0 };
    entry.last = m; // messages are sorted oldest -> newest
    if (m.toId === me._id && !m.readAt) entry.unread++;
    byPeer.set(peerId, entry);
  }

  const conversations = [];
  for (const [peerId, e] of byPeer.entries()) {
    if (await isBlockedEither(me._id, peerId)) continue;
    const u = userOf(peerId);
    conversations.push({
      peer: u
        ? profileCard(u)
        : { id: peerId, name: "Unknown", age: 0, gender: "", city: "", bio: "", interests: [], photo: "", online: false, lastSeen: 0 },
      lastMessage: {
        kind: e.last.kind,
        preview:
          e.last.kind === "image" ? "📷 Photo"
          : e.last.kind === "voice" ? "🎤 Voice message"
          : e.last.kind === "video" ? "🎥 Video"
          : e.last.kind === "call" ? callPreview(e.last.body)
          : e.last.body.slice(0, 120),
        fromMe: e.last.fromId === me._id,
        createdAt: e.last.createdAt,
        read: !!e.last.readAt,
        delivered: !!e.last.deliveredAt,
      },
      unread: e.unread,
    });
  }
  conversations.sort((a, b) => b.lastMessage.createdAt - a.lastMessage.createdAt);

  return NextResponse.json({ conversations });
}
