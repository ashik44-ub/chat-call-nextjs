import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { consumeResetToken, getUserById, saveUser } from "@/lib/store";

export const dynamic = "force-dynamic";

/** Set a new password using the token from the reset email link. */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const token = String(body?.token ?? "");
  const password = String(body?.password ?? "");

  if (password.length < 6)
    return NextResponse.json(
      { error: "Password must be at least 6 characters." },
      { status: 400 }
    );

  const userId = await consumeResetToken(token);
  if (!userId)
    return NextResponse.json(
      { error: "This reset link is invalid or has expired. Please request a new one." },
      { status: 400 }
    );

  const user = await getUserById(userId);
  if (!user)
    return NextResponse.json({ error: "Account not found." }, { status: 404 });

  user.passwordHash = await bcrypt.hash(password, 10);
  await saveUser(user);
  return NextResponse.json({ ok: true });
}
