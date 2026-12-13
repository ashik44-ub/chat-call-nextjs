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

  if (body.lat !== undefined || body.lng !== undefined) {
    const lat = body.lat === null ? null : Number(body.lat);
    const lng = body.lng === null ? null : Number(body.lng);
    if (
      (lat !== null && (!Number.isFinite(lat) || lat < -90 || lat > 90)) ||
      (lng !== null && (!Number.isFinite(lng) || lng < -180 || lng > 180))
    ) {
      return NextResponse.json({ error: "Invalid location." }, { status: 400 });
    }
    // Round to ~1 km so the map shows an approximate area, not an exact spot
    me.lat = lat === null ? null : Math.round(lat * 100) / 100;
    me.lng = lng === null ? null : Math.round(lng * 100) / 100;
    me.locationUpdatedAt = Date.now();
  }
  if (body.locationVisible !== undefined) {
    me.locationVisible = body.locationVisible !== false;
  }

  await saveUser(me);
  return NextResponse.json({ user: publicUser(me) });
}
