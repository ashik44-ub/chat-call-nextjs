import { NextResponse } from "next/server";
import { setTyping } from "@/lib/store";
import { currentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Typing heartbeat: { peerId, typing } — expires after ~4s without refresh. */
export async function POST(req: Request) {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "Not logged in." }, { status: 401 });
  const body = await req.json().catch(() => null);
  const peerId = String(body?.peerId ?? "");
  if (!peerId) return NextResponse.json({ error: "Invalid contact." }, { status: 400 });
  await setTyping(me._id, peerId, body?.typing !== false);
  return NextResponse.json({ ok: true });
}
