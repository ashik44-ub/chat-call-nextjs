import { NextResponse } from "next/server";
import { isBlockedEither, listMatches, listUsers, touchUser } from "@/lib/store";
import { currentUser, profileCard } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Contacts = my matches only. Also acts as a heartbeat. */
export async function GET(req: Request) {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "Not logged in." }, { status: 401 });
  await touchUser(me._id);

  const q = (new URL(req.url).searchParams.get("q") ?? "").toLowerCase();
  const [matches, users] = await Promise.all([listMatches(me._id), listUsers()]);
  const matchIds = new Set(matches.map((m) => m.userId));

  const out = [];
  for (const u of users) {
    if (!matchIds.has(u._id)) continue;
    if (q && !u.name.toLowerCase().includes(q)) continue;
    if (await isBlockedEither(me._id, u._id)) continue;
    out.push(profileCard(u));
  }
  out.sort((a, b) =>
    a.online === b.online ? a.name.localeCompare(b.name) : a.online ? -1 : 1
  );
  return NextResponse.json({ users: out });
}
