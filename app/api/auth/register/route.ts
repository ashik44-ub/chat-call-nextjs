import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { createUser, getUserByEmail, isDemoMode, type Gender } from "@/lib/store";
import { createSession, publicUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const name = String(body?.name ?? "").trim();
  const email = String(body?.email ?? "").trim().toLowerCase();
  const password = String(body?.password ?? "");
  const gender = String(body?.gender ?? "") as Gender;
  const age = Math.floor(Number(body?.age) || 0);

  if (name.length < 2)
    return NextResponse.json({ error: "Please enter your name." }, { status: 400 });
  if (!EMAIL_RE.test(email))
    return NextResponse.json({ error: "Please enter a valid email address." }, { status: 400 });
  if (password.length < 6)
    return NextResponse.json(
      { error: "Password must be at least 6 characters." },
      { status: 400 }
    );
  if (!["male", "female", "other"].includes(gender))
    return NextResponse.json({ error: "Please select your gender." }, { status: 400 });
  if (age < 18 || age > 99)
    return NextResponse.json(
      { error: "You must be 18 or older to use MatchCall. Please enter your real age." },
      { status: 400 }
    );
  if (await getUserByEmail(email))
    return NextResponse.json(
      { error: "An account with this email already exists. Try logging in." },
      { status: 409 }
    );

  const passwordHash = await bcrypt.hash(password, 10);
  const user = await createUser({ name, email, passwordHash, gender, age });
  await createSession(user._id);
  return NextResponse.json({ user: publicUser(user), demoMode: isDemoMode() });
}
