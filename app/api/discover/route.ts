import { NextResponse } from "next/server";
import {
  listBlocksFrom, listSwipesFrom, listUsers, touchUser, ONLINE_WINDOW_MS,
} from "@/lib/store";
import { currentUser, profileCard } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * Discover feed: profiles matching my preference (and whose preference
 * includes me), excluding people I already liked/passed or blocked.
 */
export async function GET(req: Request) {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "Not logged in." }, { status: 401 });
  await touchUser(me._id);

  const [users, mySwipes, myBlocks] = await Promise.all([
    listUsers(),
    listSwipesFrom(me._id),
    listBlocksFrom(me._id),
  ]);
  const swiped = new Set(mySwipes.map((s) => s.toId));
  const blockedByMe = new Set(myBlocks.map((b) => b.toId));

  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().toLowerCase();
  const now = Date.now();
  const cards = users
    .filter((u) => u._id !== me._id && !u.banned)
    .filter((u) => u.email && u.gender && u.age >= 18) // complete dating profiles only
    .filter(
      (u) =>
        !q ||
        u.name.toLowerCase().includes(q) ||
        u.city.toLowerCase().includes(q) ||
        u.interests.some((i) => i.toLowerCase().includes(q))
    )
    .filter((u) => !swiped.has(u._id) && !blockedByMe.has(u._id))
    .filter((u) => me.lookingFor === "everyone" || u.gender === me.lookingFor)
    .filter((u) => u.lookingFor === "everyone" || !me.gender || u.lookingFor === me.gender)
    .sort((a, b) => {
      const ao = now - a.lastSeen < ONLINE_WINDOW_MS;
      const bo = now - b.lastSeen < ONLINE_WINDOW_MS;
      if (ao !== bo) return ao ? -1 : 1;
      return b.lastSeen - a.lastSeen;
    })
    .slice(0, 30)
    .map(profileCard);

  return NextResponse.json({ cards });
}
