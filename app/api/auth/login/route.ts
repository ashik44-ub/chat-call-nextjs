import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { getUserByMobile, isDemoMode, touchUser } from "@/lib/store";
import { createSession, publicUser } from "@/lib/auth";
import { normalizeMobile } from "@/lib/phone";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const mobile = normalizeMobile(String(body?.mobile ?? ""));
  const password = String(body?.password ?? "");

  const user = mobile ? await getUserByMobile(mobile) : null;
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    return NextResponse.json(
      { error: "Wrong mobile number or password." },
      { status: 401 }
    );
  }
  await touchUser(user._id);
  await createSession(user._id);
  return NextResponse.json({ user: publicUser(user), demoMode: isDemoMode() });
}
