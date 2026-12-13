import { NextResponse } from "next/server";
import { deleteOwnMessage } from "@/lib/store";
import { currentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Delete (unsend) your own message. Only the sender can delete it. */
export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "Not logged in." }, { status: 401 });
  const { id } = await params;
  const ok = await deleteOwnMessage(id, me._id);
  if (!ok)
    return NextResponse.json(
      { error: "You can only delete your own messages." },
      { status: 403 }
    );
  return NextResponse.json({ ok: true });
}
