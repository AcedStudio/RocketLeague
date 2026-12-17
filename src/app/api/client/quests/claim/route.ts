import { NextResponse } from "next/server";
import { authenticateClient, clientErrorResponse } from "@/lib/client-auth";
import { claimQuest } from "@/lib/pass";
import { FormError } from "@/lib/errors";
import { interpolate } from "@/lib/i18n/core";

export async function POST(req: Request) {
  const user = await authenticateClient(req);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { ref?: string } | null;
  try {
    const ref = String(body?.ref ?? "").trim();
    if (!ref) throw new FormError("Задание не указано");
    const q = await claimQuest(user.id, ref);
    return NextResponse.json({
      ok: true,
      xp: q.xp,
      coins: q.coins,
      title: interpolate(q.desc, { n: q.target }),
    });
  } catch (err) {
    return clientErrorResponse(err);
  }
}
