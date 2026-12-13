import { NextResponse } from "next/server";
import {
  deleteUserCascade, getUserById, listUsers, saveUser, ONLINE_WINDOW_MS,
} from "@/lib/store";
import { currentUser, isAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

async function requireAdmin() {
  const me = await currentUser();
  if (!me) return { error: NextResponse.json({ error: "Not logged in." }, { status: 401 }) };
  if (!isAdmin(me)) return { error: NextResponse.json({ error: "Admin only." }, { status: 403 }) };
  return { me };
}

function adminUserView(u: Awaited<ReturnType<typeof listUsers>>[number]) {
  return {
    id: u._id,
    name: u.name,
    email: u.email,
    gender: u.gender,
    age: u.age,
    city: u.city,
    bio: u.bio,
    photo: u.photo,
    role: u.role,
    isAdmin: isAdmin(u),
    banned: u.banned,
    online: Date.now() - u.lastSeen < ONLINE_WINDOW_MS,
    lastSeen: u.lastSeen,
    createdAt: u.createdAt,
    hasLocation: u.lat !== null && u.lng !== null,
  };
}

/** All users (admin). Optional ?q= search by name/email/city. */
export async function GET(req: Request) {
  const { error } = await requireAdmin();
  if (error) return error;
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().toLowerCase();
  const users = (await listUsers())
    .filter(
      (u) =>
        !q ||
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.city.toLowerCase().includes(q)
    )
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(adminUserView);
  return NextResponse.json({ users });
}

/** Ban/unban or promote/demote a user: { userId, banned?, role? } */
export async function PATCH(req: Request) {
  const { me, error } = await requireAdmin();
  if (error) return error;
  const body = await req.json().catch(() => null);
  const userId = String(body?.userId ?? "");
  if (!userId) return NextResponse.json({ error: "Invalid user." }, { status: 400 });
  if (userId === me!._id)
    return NextResponse.json({ error: "You cannot ban or demote yourself." }, { status: 400 });
  const target = await getUserById(userId);
  if (!target) return NextResponse.json({ error: "User not found." }, { status: 404 });

  if (body?.banned !== undefined) target.banned = body.banned === true;
  if (body?.role !== undefined) {
    if (body.role !== "admin" && body.role !== "user")
      return NextResponse.json({ error: "Invalid role." }, { status: 400 });
    target.role = body.role;
  }
  await saveUser(target);
  return NextResponse.json({ user: adminUserView(target) });
}

/** Delete a user and all their chats/data: { userId } */
export async function DELETE(req: Request) {
  const { me, error } = await requireAdmin();
  if (error) return error;
  const body = await req.json().catch(() => null);
  const userId = String(body?.userId ?? "");
  if (!userId) return NextResponse.json({ error: "Invalid user." }, { status: 400 });
  if (userId === me!._id)
    return NextResponse.json({ error: "You cannot delete yourself." }, { status: 400 });
  if (!(await getUserById(userId)))
    return NextResponse.json({ error: "User not found." }, { status: 404 });
  await deleteUserCascade(userId);
  return NextResponse.json({ ok: true });
}
