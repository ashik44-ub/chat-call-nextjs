import { NextResponse } from "next/server";
import { isDemoMode } from "@/lib/store";
import { currentUser, publicUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await currentUser();
  return NextResponse.json({
    user: user ? publicUser(user) : null,
    demoMode: isDemoMode(),
  });
}
