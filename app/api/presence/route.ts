import { NextResponse } from "next/server";
import { touchUser } from "@/lib/store";
import { currentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Heartbeat so other users can see me as online. */
export async function POST() {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "Not logged in." }, { status: 401 });
  await touchUser(me._id);
  return NextResponse.json({ ok: true });
}
