import { NextResponse } from "next/server";
import { createCallMessage, getCall, updateCall } from "@/lib/store";
import { currentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

type Kind = "offer" | "answer" | "ice" | "accept" | "reject" | "cancel" | "end";

/**
 * Signaling channel (polling-based, works on serverless):
 *   caller -> offer, ice, cancel (while ringing), end
 *   callee -> accept, reject, answer, ice, end
 * When a call reaches a terminal state, a Messenger-style call-history
 * entry is inserted into the chat thread.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "Not logged in." }, { status: 401 });
  const { id } = await params;
  const call = await getCall(id);
  if (!call || (call.callerId !== me._id && call.calleeId !== me._id))
    return NextResponse.json({ error: "Call not found." }, { status: 404 });

  const body = await req.json().catch(() => null);
  const kind = String(body?.kind ?? "") as Kind;
  const iAmCaller = call.callerId === me._id;
  const now = Date.now();
  const done = ["rejected", "cancelled", "missed", "ended"].includes(call.status);

  switch (kind) {
    case "offer":
      if (!iAmCaller || done) break;
      call.offer = JSON.stringify(body.sdp ?? null);
      break;
    case "answer":
      if (iAmCaller || done) break;
      call.answer = JSON.stringify(body.sdp ?? null);
      break;
    case "ice": {
      if (done) break;
      const candidate = JSON.stringify(body.candidate ?? null);
      const list = iAmCaller ? call.callerIce : call.calleeIce;
      if (!list.includes(candidate) && list.length < 100) list.push(candidate);
      break;
    }
    case "accept":
      if (iAmCaller || call.status !== "ringing") break;
      call.status = "accepted";
      call.answeredAt = now;
      break;
    case "reject":
      if (iAmCaller || call.status !== "ringing") break;
      call.status = "rejected";
      call.endedAt = now;
      break;
    case "cancel":
      if (!iAmCaller || call.status !== "ringing") break;
      call.status = "cancelled";
      call.endedAt = now;
      break;
    case "end":
      if (done) break;
      call.status = "ended";
      call.endedAt = now;
      call.durationSec = call.answeredAt
        ? Math.max(0, Math.round((now - call.answeredAt) / 1000))
        : 0;
      break;
    default:
      return NextResponse.json({ error: "Unknown signal kind." }, { status: 400 });
  }

  await updateCall(call);
  if (["rejected", "cancelled", "ended"].includes(call.status)) {
    await createCallMessage(call);
  }
  return NextResponse.json({ ok: true, status: call.status });
}
