import { NextResponse } from "next/server";
import { deleteChatBetween, listAllMessages, listUsers } from "@/lib/store";
import { currentUser, isAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

async function requireAdmin() {
  const me = await currentUser();
  if (!me) return { error: NextResponse.json({ error: "Not logged in." }, { status: 401 }) };
  if (!isAdmin(me)) return { error: NextResponse.json({ error: "Admin only." }, { status: 403 }) };
  return { me };
}

function preview(kind: string, body: string): string {
  if (kind === "image") return "📷 Photo";
  if (kind === "voice") return "🎤 Voice message";
  if (kind === "video") return "🎥 Video";
  if (kind === "call") return "📞 Call";
  return body.slice(0, 100);
}

/** Every chat in the app (admin): pair, message count, last message. */
export async function GET() {
  const { error } = await requireAdmin();
  if (error) return error;
  const [messages, users] = await Promise.all([listAllMessages(), listUsers()]);
  const userOf = (id: string) => users.find((u) => u._id === id);

  const byPair = new Map<string, { a: string; b: string; count: number; last: (typeof messages)[number] }>();
  for (const m of messages) {
    const [a, b] = [m.fromId, m.toId].sort();
    const key = `${a}|${b}`;
    const entry = byPair.get(key) ?? { a, b, count: 0, last: m };
    entry.count++;
    entry.last = m; // messages sorted oldest -> newest
    byPair.set(key, entry);
  }

  const chats = [...byPair.values()]
    .map((e) => {
      const ua = userOf(e.a);
      const ub = userOf(e.b);
      return {
        userA: { id: e.a, name: ua?.name ?? "Deleted user", photo: ua?.photo ?? "", email: ua?.email ?? "" },
        userB: { id: e.b, name: ub?.name ?? "Deleted user", photo: ub?.photo ?? "", email: ub?.email ?? "" },
        messageCount: e.count,
        lastMessage: {
          kind: e.last.kind,
          preview: preview(e.last.kind, e.last.body),
          createdAt: e.last.createdAt,
        },
      };
    })
    .sort((x, y) => y.lastMessage.createdAt - x.lastMessage.createdAt);

  return NextResponse.json({ chats });
}

/** Delete a whole chat between two users: { userA, userB } */
export async function DELETE(req: Request) {
  const { error } = await requireAdmin();
  if (error) return error;
  const body = await req.json().catch(() => null);
  const userA = String(body?.userA ?? "");
  const userB = String(body?.userB ?? "");
  if (!userA || !userB)
    return NextResponse.json({ error: "Invalid chat." }, { status: 400 });
  const deleted = await deleteChatBetween(userA, userB);
  return NextResponse.json({ ok: true, deleted });
}
