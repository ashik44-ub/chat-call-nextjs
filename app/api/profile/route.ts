import { NextResponse } from "next/server";
import { saveUser, type Gender, type LookingFor } from "@/lib/store";
import { currentUser, publicUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "Not logged in." }, { status: 401 });
  return NextResponse.json({ user: publicUser(me) });
}

/** Update my dating profile. */
export async function PUT(req: Request) {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "Not logged in." }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (!body) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  if (body.name !== undefined) {
    const name = String(body.name).trim();
    if (name.length < 2)
      return NextResponse.json({ error: "Please enter your name." }, { status: 400 });
    me.name = name.slice(0, 60);
  }
  if (body.age !== undefined) {
    const age = Math.floor(Number(body.age) || 0);
    if (age < 18 || age > 99)
      return NextResponse.json({ error: "Age must be between 18 and 99." }, { status: 400 });
    me.age = age;
  }
  if (body.gender !== undefined) {
    const gender = String(body.gender) as Gender;
    if (!["male", "female", "other"].includes(gender))
      return NextResponse.json({ error: "Please select your gender." }, { status: 400 });
    me.gender = gender;
  }
  if (body.lookingFor !== undefined) {
    const lookingFor = String(body.lookingFor) as LookingFor;
    if (!["male", "female", "everyone"].includes(lookingFor))
      return NextResponse.json({ error: "Invalid preference." }, { status: 400 });
    me.lookingFor = lookingFor;
  }
  if (body.bio !== undefined) me.bio = String(body.bio).trim().slice(0, 500);
  if (body.city !== undefined) me.city = String(body.city).trim().slice(0, 60);
  if (body.interests !== undefined) {
    const list = Array.isArray(body.interests) ? body.interests : [];
    me.interests = list
      .map((x: unknown) => String(x).trim().slice(0, 30))
      .filter(Boolean)
      .slice(0, 10);
  }
  if (body.photo !== undefined) {
    const photo = String(body.photo);
    if (photo !== "" && !photo.startsWith("data:image/"))
      return NextResponse.json({ error: "Invalid photo." }, { status: 400 });
    if (photo.length > 700_000)
      return NextResponse.json(
        { error: "Photo is too large. Please choose a smaller photo." },
        { status: 413 }
      );
    me.photo = photo;
  }

  await saveUser(me);
  return NextResponse.json({ user: publicUser(me) });
}
