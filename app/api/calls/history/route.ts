import { NextResponse } from "next/server";
import { listCallsForUser, listUsers } from "@/lib/store";
import { currentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** My call history, newest first. */
export async function GET() {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "Not logged in." }, { status: 401 });

  const [calls, users] = await Promise.all([listCallsForUser(me._id), listUsers()]);
  const nameOf = (id: string) => users.find((u) => u._id === id)?.name ?? "Unknown";

  const history = calls
    .filter((c) => c.status !== "ringing" && c.status !== "accepted")
    .slice(0, 100)
    .map((c) => {
      const outgoing = c.callerId === me._id;
      return {
        id: c._id,
        otherId: outgoing ? c.calleeId : c.callerId,
        otherName: nameOf(outgoing ? c.calleeId : c.callerId),
        direction: outgoing ? "outgoing" : "incoming",
        type: c.type,
        status: c.status, // ended | rejected | cancelled | missed
        startedAt: c.createdAt,
        durationSec: c.durationSec,
      };
    });
  return NextResponse.json({ history });
}
