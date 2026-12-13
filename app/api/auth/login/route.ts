import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { getUserByEmail, isDemoMode, touchUser } from "@/lib/store";
import { createSession, publicUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const email = String(body?.email ?? "").trim().toLowerCase();
  const password = String(body?.password ?? "");

  const user = email ? await getUserByEmail(email) : null;
  if (user?.banned) {
    return NextResponse.json(
      { error: "This account has been banned by the admin." },
      { status: 403 }
    );
  }
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    return NextResponse.json(
      { error: "Wrong email or password." },
      { status: 401 }
    );
  }
  await touchUser(user._id);
  await createSession(user._id);
  return NextResponse.json({ user: publicUser(user), demoMode: isDemoMode() });
}
