import { NextResponse } from "next/server";
import { listAllCalls, listAllMessages, listAllSwipes, listUsers } from "@/lib/store";
import { currentUser, isAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Admin dashboard numbers. */
export async function GET() {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "Not logged in." }, { status: 401 });
  if (!isAdmin(me)) return NextResponse.json({ error: "Admin only." }, { status: 403 });

  const [users, messages, calls, swipes] = await Promise.all([
    listUsers(),
    listAllMessages(),
    listAllCalls(),
    listAllSwipes(),
  ]);
  const likePairs = new Set(
    swipes.filter((s) => s.action === "like").map((s) => `${s.fromId}->${s.toId}`)
  );
  let matches = 0;
  for (const s of swipes) {
    if (s.action === "like" && likePairs.has(`${s.toId}->${s.fromId}`) && s.fromId < s.toId) {
      matches++;
    }
  }
  const chatPairs = new Set(
    messages.map((m) => [m.fromId, m.toId].sort().join("|"))
  );

  return NextResponse.json({
    stats: {
      users: users.length,
      bannedUsers: users.filter((u) => u.banned).length,
      matches,
      chats: chatPairs.size,
      messages: messages.length,
      calls: calls.length,
    },
  });
}
