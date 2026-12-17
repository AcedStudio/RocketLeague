import { NextResponse } from "next/server";
import { authenticateClient } from "@/lib/client-auth";
import { signShort } from "@/lib/auth";
import { safeNext } from "@/lib/forms";

export async function POST(req: Request) {
  const user = await authenticateClient(req);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { next?: string };
  const next = safeNext(body?.next, "/");
  const ticket = await signShort({ kind: "client-web", uid: user.id, next }, "2m");
  return NextResponse.json({
    ok: true,
    url: `/api/client/web-session?ticket=${encodeURIComponent(ticket)}`,
  });
}
