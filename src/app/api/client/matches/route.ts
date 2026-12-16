import { NextResponse } from "next/server";
import { authenticateClient } from "@/lib/client-auth";
import { getClientMatches } from "@/lib/client-matches";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await authenticateClient(req);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const matches = await getClientMatches(user);
  return NextResponse.json({ matches });
}
