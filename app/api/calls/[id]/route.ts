import { NextResponse } from "next/server";
import { getCall } from "@/lib/store";
import { currentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * Call state for polling during ringing / setup / the call itself.
 * Returns the other side's SDP (offer for callee, answer for caller)
 * and the other side's ICE candidates.
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "Not logged in." }, { status: 401 });
  const { id } = await params;
  const call = await getCall(id);
  if (!call || (call.callerId !== me._id && call.calleeId !== me._id))
    return NextResponse.json({ error: "Call not found." }, { status: 404 });

  const iAmCaller = call.callerId === me._id;
  return NextResponse.json({
    callId: call._id,
    type: call.type,
    status: call.status,
    offer: iAmCaller ? null : call.offer,
    answer: iAmCaller ? call.answer : null,
    ice: iAmCaller ? call.calleeIce : call.callerIce,
    answeredAt: call.answeredAt,
  });
}
