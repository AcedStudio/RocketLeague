import { NextResponse, after } from "next/server";
import { authenticateClient } from "@/lib/client-auth";
import { ensureMatchLobby } from "@/lib/client-matches";
import { FormError } from "@/lib/errors";
import { flushOutbox } from "@/lib/discord";
import { flushTelegram } from "@/lib/telegram";

const UUID = /^[0-9a-f-]{36}$/i;

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await authenticateClient(req);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Invalid match id" }, { status: 400 });
  const body = (await req.json().catch(() => ({}))) as { name?: string; password?: string; region?: string };
  try {
    const lobby = await ensureMatchLobby(id, user, body);
    after(() => Promise.all([flushOutbox(20), flushTelegram(20)]).catch(() => {}));
    return NextResponse.json({ ok: true, lobby });
  } catch (err) {
    if (err instanceof FormError) return NextResponse.json({ error: err.message }, { status: 400 });
    throw err;
  }
}
