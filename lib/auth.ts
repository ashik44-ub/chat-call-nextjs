import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { getUserById, ONLINE_WINDOW_MS, type UserDoc } from "./store";

export const SESSION_COOKIE = "matchcall_session";
const MAX_AGE = 60 * 60 * 24 * 7; // 7 days

function secret(): Uint8Array {
  const s = process.env.JWT_SECRET;
  if (!s) {
    // Demo fallback so the app runs with zero config. Set JWT_SECRET in
    // production — anyone who knows this fallback could forge a session.
    console.warn(
      "[matchcall] JWT_SECRET is not set; using an insecure demo secret. Set JWT_SECRET in .env.local / Vercel env."
    );
    return new TextEncoder().encode("demo-only-insecure-secret-change-me");
  }
  return new TextEncoder().encode(s);
}

export async function createSession(userId: string): Promise<void> {
  const token = await new SignJWT({ sub: userId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(secret());
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
}

/** The logged-in user, or null. */
export async function currentUser(): Promise<UserDoc | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    if (!payload.sub) return null;
    return await getUserById(payload.sub);
  } catch {
    return null;
  }
}

/** My own account + profile (safe to send to me). */
export function publicUser(u: UserDoc) {
  return {
    id: u._id,
    name: u.name,
    email: u.email,
    gender: u.gender,
    age: u.age,
    lookingFor: u.lookingFor,
    bio: u.bio,
    city: u.city,
    interests: u.interests,
    photo: u.photo,
  };
}

/** Another person's dating profile card (never includes email/password). */
export function profileCard(u: UserDoc) {
  return {
    id: u._id,
    name: u.name,
    age: u.age,
    gender: u.gender,
    city: u.city,
    bio: u.bio,
    interests: u.interests,
    photo: u.photo,
    online: Date.now() - u.lastSeen < ONLINE_WINDOW_MS,
    lastSeen: u.lastSeen,
  };
}
