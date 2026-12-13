import { NextResponse } from "next/server";
import { listMessagesForUser, listUsers, markDelivered, touchUser, ONLINE_WINDOW_MS } from "@/lib/store";
import { currentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Chat list: one row per person I have messaged, newest first. */
export async function GET() {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "Not logged in." }, { status: 401 });
  await touchUser(me._id);
  await markDelivered(me._id);

  const [messages, users] = await Promise.all([listMessagesForUser(me._id), listUsers()]);
  const userOf = (id: string) => users.find((u) => u._id === id);
  const now = Date.now();

  const byPeer = new Map<string, { last: (typeof messages)[number]; unread: number }>();
  for (const m of messages) {
    const peerId = m.fromId === me._id ? m.toId : m.fromId;
    const entry = byPeer.get(peerId) ?? { last: m, unread: 0 };
    entry.last = m; // messages are sorted oldest -> newest
    if (m.toId === me._id && !m.readAt) entry.unread++;
    byPeer.set(peerId, entry);
  }

  const conversations = [...byPeer.entries()]
    .map(([peerId, e]) => {
      const u = userOf(peerId);
      return {
        peer: {
          id: peerId,
          name: u?.name ?? "Unknown",
          mobile: u?.mobile ?? "",
          online: !!u && now - u.lastSeen < ONLINE_WINDOW_MS,
          lastSeen: u?.lastSeen ?? 0,
        },
        lastMessage: {
          kind: e.last.kind,
          preview:
            e.last.kind === "image" ? "📷 Photo"
            : e.last.kind === "voice" ? "🎤 Voice message"
            : e.last.kind === "video" ? "🎥 Video"
            : e.last.body.slice(0, 120),
          fromMe: e.last.fromId === me._id,
          createdAt: e.last.createdAt,
          read: !!e.last.readAt,
          delivered: !!e.last.deliveredAt,
        },
        unread: e.unread,
      };
    })
    .sort((a, b) => b.lastMessage.createdAt - a.lastMessage.createdAt);

  return NextResponse.json({ conversations });
}
