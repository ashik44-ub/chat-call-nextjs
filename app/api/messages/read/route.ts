import { NextResponse } from "next/server";
import { markRead } from "@/lib/store";
import { currentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Mark all messages from peerId to me as read (blue ticks for them). */
export async function POST(req: Request) {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "Not logged in." }, { status: 401 });
  const body = await req.json().catch(() => null);
  const peerId = String(body?.peerId ?? "");
  if (!peerId) return NextResponse.json({ error: "Invalid contact." }, { status: 400 });
  const changed = await markRead(me._id, peerId);
  return NextResponse.json({ ok: true, changed });
}
