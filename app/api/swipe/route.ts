import { NextResponse } from "next/server";
import {
  createMatchMessage, getSwipe, getUserById, hasLiked,
  isBlockedEither, recordSwipe,
} from "@/lib/store";
import { currentUser, profileCard } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Like or pass on a profile. A mutual like creates a match. */
export async function POST(req: Request) {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "Not logged in." }, { status: 401 });
  const body = await req.json().catch(() => null);
  const toId = String(body?.toId ?? "");
  const action = body?.action === "pass" ? "pass" : "like";

  if (!toId || toId === me._id)
    return NextResponse.json({ error: "Invalid profile." }, { status: 400 });
  const target = await getUserById(toId);
  if (!target) return NextResponse.json({ error: "Profile not found." }, { status: 404 });
  if (await isBlockedEither(me._id, toId))
    return NextResponse.json({ error: "This profile is unavailable." }, { status: 403 });

  const before = await getSwipe(me._id, toId);
  await recordSwipe(me._id, toId, action);

  let matched = false;
  if (action === "like" && before?.action !== "like" && (await hasLiked(toId, me._id))) {
    matched = true;
    await createMatchMessage(me._id, toId);
  }

  return NextResponse.json({
    ok: true,
    matched,
    match: matched ? profileCard(target) : null,
  });
}
