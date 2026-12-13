import { NextResponse } from "next/server";
import { listMessagesBetween, listUsers } from "@/lib/store";
import { currentUser, isAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Read any chat thread (admin): ?userA=&userB= */
export async function GET(req: Request) {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "Not logged in." }, { status: 401 });
  if (!isAdmin(me)) return NextResponse.json({ error: "Admin only." }, { status: 403 });

  const params = new URL(req.url).searchParams;
  const userA = params.get("userA") ?? "";
  const userB = params.get("userB") ?? "";
  if (!userA || !userB)
    return NextResponse.json({ error: "Invalid chat." }, { status: 400 });

  const [messages, users] = await Promise.all([
    listMessagesBetween(userA, userB, 1000),
    listUsers(),
  ]);
  const nameOf = (id: string) => users.find((u) => u._id === id)?.name ?? "Deleted user";

  return NextResponse.json({
    userA: { id: userA, name: nameOf(userA) },
    userB: { id: userB, name: nameOf(userB) },
    messages: messages.map((m) => ({
      id: m._id,
      fromId: m.fromId,
      fromName: nameOf(m.fromId),
      kind: m.kind,
      // Media bodies are huge data URLs — admin list shows a placeholder
      body: m.kind === "text" || m.kind === "system" || m.kind === "call" ? m.body : "",
      durationSec: m.durationSec,
      createdAt: m.createdAt,
    })),
  });
}
