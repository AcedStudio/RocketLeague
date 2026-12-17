import { NextResponse } from "next/server";
import { authenticateClient, clientErrorResponse } from "@/lib/client-auth";
import { claimDaily } from "@/lib/shop";

export async function POST(req: Request) {
  const user = await authenticateClient(req);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const res = await claimDaily(user.id);
    return NextResponse.json({ ok: true, amount: res.amount, streak: res.streak });
  } catch (err) {
    return clientErrorResponse(err);
  }
}
