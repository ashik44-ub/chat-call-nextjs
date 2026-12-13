import { NextResponse } from "next/server";
import { listUsers, touchUser, ONLINE_WINDOW_MS } from "@/lib/store";
import { currentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Contacts: every registered user except me. Also acts as a heartbeat. */
export async function GET(req: Request) {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "Not logged in." }, { status: 401 });
  await touchUser(me._id);

  const q = (new URL(req.url).searchParams.get("q") ?? "").toLowerCase();
  const now = Date.now();
  const users = (await listUsers())
    .filter((u) => u._id !== me._id)
    .filter(
      (u) =>
        !q ||
        u.name.toLowerCase().includes(q) ||
        u.mobile.includes(q.replace(/[\s\-()]/g, ""))
    )
    .map((u) => ({
      id: u._id,
      name: u.name,
      mobile: u.mobile,
      online: now - u.lastSeen < ONLINE_WINDOW_MS,
      lastSeen: u.lastSeen,
    }))
    .sort((a, b) =>
      a.online === b.online
        ? a.name.localeCompare(b.name)
        : a.online
          ? -1
          : 1
    );
  return NextResponse.json({ users });
}
