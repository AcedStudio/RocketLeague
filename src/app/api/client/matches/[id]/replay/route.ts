import { NextResponse, after } from "next/server";
import { authenticateClient } from "@/lib/client-auth";
import { submitReplayResult, type ReplaySubmission } from "@/lib/client-matches";
import { FormError } from "@/lib/errors";
import { flushOutbox } from "@/lib/discord";
import { flushTelegram } from "@/lib/telegram";

const UUID = /^[0-9a-f-]{36}$/i;

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await authenticateClient(req);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Invalid match id" }, { status: 400 });
  const body = (await req.json().catch(() => null)) as ReplaySubmission | null;
  if (!body || typeof body.replayGuid !== "string") {
    return NextResponse.json({ error: "replayGuid and scores are required" }, { status: 400 });
  }
  try {
    const res = await submitReplayResult(id, user, body);
    after(() => Promise.all([flushOutbox(30), flushTelegram(30)]).catch(() => {}));
    return NextResponse.json(res);
  } catch (err) {
    if (err instanceof FormError) return NextResponse.json({ error: err.message }, { status: 400 });
    throw err;
  }
}
