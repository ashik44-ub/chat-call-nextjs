import { NextResponse } from "next/server";
import { createCall, getUserById, isBusy, type CallType } from "@/lib/store";
import { currentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Start a call: creates a "ringing" call the callee will see by polling. */
export async function POST(req: Request) {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "Not logged in." }, { status: 401 });

  const body = await req.json().catch(() => null);
  const calleeId = String(body?.calleeId ?? "");
  const type: CallType = body?.type === "audio" ? "audio" : "video";

  if (!calleeId || calleeId === me._id)
    return NextResponse.json({ error: "Invalid contact." }, { status: 400 });
  const callee = await getUserById(calleeId);
  if (!callee)
    return NextResponse.json({ error: "Contact not found." }, { status: 404 });
  if (await isBusy(me._id))
    return NextResponse.json({ error: "You are already in a call." }, { status: 409 });
  if (await isBusy(calleeId))
    return NextResponse.json(
      { error: `${callee.name} is busy on another call.` },
      { status: 409 }
    );

  const call = await createCall(me._id, calleeId, type);
  return NextResponse.json({
    callId: call._id,
    type: call.type,
    callee: { id: callee._id, name: callee.name },
  });
}
