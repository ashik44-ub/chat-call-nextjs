import { NextResponse } from "next/server";
import {
  isBlockedEither, listMatches, listMessagesForUser, listUsers, touchUser,
} from "@/lib/store";
import { currentUser, profileCard } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** My matches, newest match first, with last-message preview + unread count. */
export async function GET() {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "Not logged in." }, { status: 401 });
  await touchUser(me._id);

  const [matches, users, messages] = await Promise.all([
    listMatches(me._id),
    listUsers(),
    listMessagesForUser(me._id),
  ]);
  const userOf = (id: string) => users.find((u) => u._id === id);

  const out = [];
  for (const m of matches) {
    const u = userOf(m.userId);
    if (!u) continue;
    if (await isBlockedEither(me._id, m.userId)) continue;
    const thread = messages.filter(
      (x) =>
        (x.fromId === me._id && x.toId === m.userId) ||
        (x.fromId === m.userId && x.toId === me._id)
    );
    const last = thread[thread.length - 1];
    const unread = thread.filter((x) => x.toId === me._id && !x.readAt).length;
    out.push({
      ...profileCard(u),
      matchedAt: m.matchedAt,
      unread,
      lastMessage: last
        ? {
            kind: last.kind,
            preview:
              last.kind === "image" ? "📷 Photo"
              : last.kind === "voice" ? "🎤 Voice message"
              : last.kind === "video" ? "🎥 Video"
              : last.kind === "call" ? "📞 Call"
              : last.body.slice(0, 120),
            fromMe: last.fromId === me._id,
            createdAt: last.createdAt,
          }
        : null,
    });
  }

  return NextResponse.json({ matches: out });
}
