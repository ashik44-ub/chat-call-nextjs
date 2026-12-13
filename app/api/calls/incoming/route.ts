import { NextResponse } from "next/server";
import { findIncomingCall, getUserById, touchUser } from "@/lib/store";
import { currentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Polled by the client while idle to show the incoming-call popup. */
export async function GET() {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "Not logged in." }, { status: 401 });
  await touchUser(me._id);

  const call = await findIncomingCall(me._id);
  if (!call) return NextResponse.json({ incoming: null });
  const caller = await getUserById(call.callerId);
  return NextResponse.json({
    incoming: {
      callId: call._id,
      type: call.type,
      caller: {
        id: call.callerId,
        name: caller?.name ?? "Unknown",
        photo: caller?.photo ?? "",
      },
    },
  });
}
