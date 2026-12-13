import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { createUser, getUserByMobile, isDemoMode } from "@/lib/store";
import { createSession, publicUser } from "@/lib/auth";
import { normalizeMobile } from "@/lib/phone";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const name = String(body?.name ?? "").trim();
  const mobile = normalizeMobile(String(body?.mobile ?? ""));
  const password = String(body?.password ?? "");

  if (name.length < 2)
    return NextResponse.json({ error: "Please enter your name." }, { status: 400 });
  if (!mobile)
    return NextResponse.json(
      { error: "Please enter a valid mobile number, e.g. 01XXXXXXXXX." },
      { status: 400 }
    );
  if (password.length < 6)
    return NextResponse.json(
      { error: "Password must be at least 6 characters." },
      { status: 400 }
    );
  if (await getUserByMobile(mobile))
    return NextResponse.json(
      { error: "An account with this mobile number already exists. Try logging in." },
      { status: 409 }
    );

  const passwordHash = await bcrypt.hash(password, 10);
  const user = await createUser(name, mobile, passwordHash);
  await createSession(user._id);
  return NextResponse.json({ user: publicUser(user), demoMode: isDemoMode() });
}
