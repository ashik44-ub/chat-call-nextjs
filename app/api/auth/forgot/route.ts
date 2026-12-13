import { NextResponse } from "next/server";
import { createResetToken, getUserByEmail, isDemoMode } from "@/lib/store";
import { isMailerConfigured, sendPasswordResetEmail } from "@/lib/mailer";

export const dynamic = "force-dynamic";

/**
 * Forgot password: email a reset link.
 * Always answers ok so nobody can probe which emails have accounts.
 */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const email = String(body?.email ?? "").trim().toLowerCase();

  const user = email ? await getUserByEmail(email) : null;
  if (user) {
    const token = await createResetToken(user._id);
    const host = req.headers.get("host") ?? "localhost:3000";
    const proto = host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https";
    const link = `${proto}://${host}/?reset=${token}`;
    try {
      const sent = await sendPasswordResetEmail(user.email, user.name, link);
      if (!sent && isDemoMode()) {
        // Demo mode has no mailbox configured — print the link for local testing.
        console.log(`[matchcall] Password reset link for ${user.email}: ${link}`);
      } else if (!sent) {
        console.warn("[matchcall] EMAIL_USER/EMAIL_PASS not set — reset email not sent.");
      }
    } catch (e) {
      console.error("[matchcall] Failed to send reset email:", e);
    }
  }
  return NextResponse.json({
    ok: true,
    mailConfigured: isMailerConfigured(),
    message:
      "If an account exists for that email, a password reset link has been sent. Check your inbox (and spam folder).",
  });
}
