import { NextResponse } from "next/server";
import {
  areMatched, createMessage, getUserById, isBlockedEither, isTyping,
  listMessagesBetween, markDelivered, touchUser, type MessageKind,
} from "@/lib/store";
import { currentUser, profileCard } from "@/lib/auth";

export const dynamic = "force-dynamic";

// Size caps (data-URL string length). Images are compressed in the browser
// to roughly <= 1 MB before sending; voice notes are capped too. Videos are
// capped at an 8 MB file: base64 inflates it ~33% to ~10.7 MB stored, safely
// under MongoDB's 16 MB document limit.
const CAPS: Partial<Record<MessageKind, number>> = {
  text: 4_000,
  image: 1_500_000, // ~1.1 MB binary
  voice: 3_000_000, // ~2.2 MB binary
  video: 11_300_000, // 8 MB file as base64 data URL
};

function shape(m: Awaited<ReturnType<typeof listMessagesBetween>>[number], meId: string) {
  return {
    id: m._id, fromMe: m.fromId === meId, kind: m.kind, body: m.body,
    durationSec: m.durationSec, mime: m.mime ?? "", createdAt: m.createdAt,
    delivered: !!m.deliveredAt, read: !!m.readAt,
  };
}

/** Messages with one match + peer presence/typing. Polled by the chat screen. */
export async function GET(req: Request) {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "Not logged in." }, { status: 401 });
  await touchUser(me._id);
  const peerId = new URL(req.url).searchParams.get("peerId") ?? "";
  const peer = await getUserById(peerId);
  if (!peer) return NextResponse.json({ error: "Profile not found." }, { status: 404 });
  if (await isBlockedEither(me._id, peerId))
    return NextResponse.json({ error: "This conversation is unavailable." }, { status: 403 });

  const [messages, typing, matched] = await Promise.all([
    listMessagesBetween(me._id, peerId),
    isTyping(peerId, me._id),
    areMatched(me._id, peerId),
  ]);
  if (!matched && messages.length === 0)
    return NextResponse.json(
      { error: "You can only chat with your matches." },
      { status: 403 }
    );

  await markDelivered(me._id);
  return NextResponse.json({
    peer: { ...profileCard(peer), typing },
    messages: messages.map((m) => shape(m, me._id)),
  });
}

/** Send a text / image / voice / video message to a match. */
export async function POST(req: Request) {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "Not logged in." }, { status: 401 });
  const body = await req.json().catch(() => null);
  const peerId = String(body?.peerId ?? "");
  const kind: MessageKind = ["text", "image", "voice", "video"].includes(body?.kind) ? body.kind : "text";
  const mime = String(body?.mime ?? "").slice(0, 100);
  const text = String(body?.body ?? "");
  const durationSec = Math.max(0, Math.min(600, Number(body?.durationSec) || 0));

  if (!peerId || peerId === me._id)
    return NextResponse.json({ error: "Invalid contact." }, { status: 400 });
  if (!(await getUserById(peerId)))
    return NextResponse.json({ error: "Profile not found." }, { status: 404 });
  if (await isBlockedEither(me._id, peerId))
    return NextResponse.json({ error: "This conversation is unavailable." }, { status: 403 });
  if (!(await areMatched(me._id, peerId)))
    return NextResponse.json(
      { error: "You can only message your matches." },
      { status: 403 }
    );
  if (!text.trim())
    return NextResponse.json({ error: "Message is empty." }, { status: 400 });
  if (text.length > (CAPS[kind] ?? 4_000))
    return NextResponse.json(
      {
        error:
          kind === "text" ? "Message is too long."
          : kind === "video" ? "Video is too large. Please send a video under 8 MB."
          : "File is too large to send.",
      },
      { status: 413 }
    );
  if (kind === "image" && !text.startsWith("data:image/"))
    return NextResponse.json({ error: "Invalid image." }, { status: 400 });
  if (kind === "voice" && !text.startsWith("data:audio/"))
    return NextResponse.json({ error: "Invalid voice message." }, { status: 400 });
  if (kind === "video" && !/^data:video\/(mp4|webm|quicktime|x-m4v|ogg);base64,/.test(text))
    return NextResponse.json({ error: "Invalid video. Please send an MP4, WebM or MOV video." }, { status: 400 });

  const m = await createMessage(me._id, peerId, kind, kind === "text" ? text.trim() : text, durationSec, kind === "video" ? mime : "");
  return NextResponse.json({ message: shape(m, me._id) });
}
