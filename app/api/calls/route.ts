import { NextResponse } from "next/server";
import {
  areMatched, createCall, getUserById, isBlockedEither, isBusy, type CallType,
} from "@/lib/store";
import { currentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Start a call with a match: creates a "ringing" call the callee polls for. */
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
    return NextResponse.json({ error: "Profile not found." }, { status: 404 });
  if (await isBlockedEither(me._id, calleeId))
    return NextResponse.json({ error: "This person is unavailable." }, { status: 403 });
  if (!(await areMatched(me._id, calleeId)))
    return NextResponse.json(
      { error: "You can only call your matches." },
      { status: 403 }
    );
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
    callee: { id: callee._id, name: callee.name, photo: callee.photo },
  });
}
