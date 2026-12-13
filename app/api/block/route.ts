import { NextResponse } from "next/server";
import {
  blockUser, getUserById, listBlocksFrom, listUsers, unblockUser,
} from "@/lib/store";
import { currentUser, profileCard } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** People I have blocked. */
export async function GET() {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "Not logged in." }, { status: 401 });
  const [blocks, users] = await Promise.all([listBlocksFrom(me._id), listUsers()]);
  const blocked = blocks
    .map((b) => users.find((u) => u._id === b.toId))
    .filter(Boolean)
    .map((u) => profileCard(u!));
  return NextResponse.json({ blocked });
}

/** Block or unblock a user: { userId, action: "block" | "unblock" } */
export async function POST(req: Request) {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "Not logged in." }, { status: 401 });
  const body = await req.json().catch(() => null);
  const userId = String(body?.userId ?? "");
  const action = body?.action === "unblock" ? "unblock" : "block";

  if (!userId || userId === me._id)
    return NextResponse.json({ error: "Invalid user." }, { status: 400 });
  if (!(await getUserById(userId)))
    return NextResponse.json({ error: "User not found." }, { status: 404 });

  if (action === "block") await blockUser(me._id, userId);
  else await unblockUser(me._id, userId);
  return NextResponse.json({ ok: true });
}
