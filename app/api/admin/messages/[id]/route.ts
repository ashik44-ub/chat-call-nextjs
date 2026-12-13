import { NextResponse } from "next/server";
import { deleteMessageById } from "@/lib/store";
import { currentUser, isAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Delete a single message (admin). */
export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "Not logged in." }, { status: 401 });
  if (!isAdmin(me)) return NextResponse.json({ error: "Admin only." }, { status: 403 });
  const { id } = await params;
  const ok = await deleteMessageById(id);
  if (!ok) return NextResponse.json({ error: "Message not found." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
