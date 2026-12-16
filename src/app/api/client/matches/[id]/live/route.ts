import { NextResponse } from "next/server";
import { authenticateClient, clientErrorResponse } from "@/lib/client-auth";
import { pushLiveTelemetry, type LiveTelemetry } from "@/lib/client-matches";

const UUID = /^[0-9a-f-]{36}$/i;

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await authenticateClient(req);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Invalid match id" }, { status: 400 });
  const body = (await req.json().catch(() => null)) as LiveTelemetry | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  try {
    const res = await pushLiveTelemetry(id, user, body);
    return NextResponse.json(res);
  } catch (err) {
    return clientErrorResponse(err);
  }
}
