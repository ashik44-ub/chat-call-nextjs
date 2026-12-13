import nodemailer from "nodemailer";

// Password-reset emails are sent through Gmail SMTP.
// Set these in Vercel → Settings → Environment Variables (or .env.local):
//   EMAIL_USER = your Gmail address, e.g. you@gmail.com
//   EMAIL_PASS = a Gmail App Password (Google Account → Security →
//                2-Step Verification → App passwords). NOT your normal
//                Gmail password.
// If they are not set, forgot-password requests are accepted but no email
// is sent (in demo mode the reset link is printed to the server console).

export function isMailerConfigured(): boolean {
  return !!(process.env.EMAIL_USER && process.env.EMAIL_PASS);
}

export async function sendPasswordResetEmail(
  to: string,
  name: string,
  resetLink: string
): Promise<boolean> {
  if (!isMailerConfigured()) return false;
  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
  });
  await transporter.sendMail({
    from: `"MatchCall" <${process.env.EMAIL_USER}>`,
    to,
    subject: "Reset your MatchCall password",
    text:
      `Hi ${name},\n\n` +
      `Someone asked to reset the password for your MatchCall account.\n` +
      `Open this link to choose a new password (valid for 1 hour):\n\n` +
      `${resetLink}\n\n` +
      `If you did not ask for this, you can ignore this email — your password stays the same.\n\n` +
      `— MatchCall`,
    html:
      `<p>Hi ${name},</p>` +
      `<p>Someone asked to reset the password for your MatchCall account.</p>` +
      `<p><a href="${resetLink}" style="display:inline-block;background:#e0245e;color:#fff;` +
      `padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:bold">` +
      `Reset my password</a></p>` +
      `<p>This link is valid for 1 hour. If you did not ask for this, ignore this email — ` +
      `your password stays the same.</p><p>— MatchCall</p>`,
  });
  return true;
}
