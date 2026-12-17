import { NextResponse } from "next/server";
import { authenticateClient } from "@/lib/client-auth";
import { wallet } from "@/lib/shop";
import { passState, questsState, streakNow } from "@/lib/pass";
import { playerLevel } from "@/lib/levels";
import { getPlayerCard } from "@/lib/cards";
import { leaderboard } from "@/lib/rating";
import { listCompetitions } from "@/lib/data";
import { one } from "@/lib/db";
import { interpolate } from "@/lib/i18n/core";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await authenticateClient(req);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const [w, pass, quests, streak, lvl, card, comps, topPlayers, duelsRow] = await Promise.all([
    wallet(user.id),
    passState(user.id),
    questsState(user.id),
    streakNow(user.id),
    playerLevel(user.id),
    getPlayerCard(user.id),
    listCompetitions(),
    leaderboard("1v1", "", 5),
    one<{ n: number }>(
      "select count(*)::int as n from duels where (challenger_id = $1 or opponent_id = $1) and status in ('pending', 'accepted')",
      [user.id],
    ),
  ]);

  const featuredComps = comps
    .filter((c) => ["registration", "in_progress", "playoffs"].includes(c.status))
    .slice(0, 4)
    .map((c) => ({
      id: c.id,
      slug: c.slug,
      name: c.name,
      kind: c.kind,
      mode: c.mode,
      status: c.status,
      registration_deadline: c.registration_deadline ? new Date(c.registration_deadline).toISOString() : null,
      prize_pool: c.prize_pool,
      prize_currency: c.prize_currency,
      capacity: c.capacity,
    }));

  const mapQuest = (qItem: (typeof quests.daily)[number]) => ({
    key: qItem.key,
    ref: qItem.ref,
    period: qItem.period,
    title: interpolate(qItem.desc, { n: qItem.target }),
    value: qItem.value,
    target: qItem.target,
    xp: qItem.xp,
    coins: qItem.coins,
    done: qItem.done,
    claimed: qItem.claimed,
  });

  return NextResponse.json({
    wallet: {
      balance: w.balance,
      dailyClaimed: w.dailyClaimed,
      streak,
    },
    level: {
      level: lvl.level,
      xp: lvl.xp,
      from: lvl.from,
      to: lvl.to,
      progress: lvl.progress,
    },
    pass: {
      seasonKey: pass.season.key,
      seasonName: pass.season.name,
      tier: pass.tier,
      xp: pass.xp,
      into: pass.into,
      progress: pass.progress,
      elite: pass.elite,
      endsInDays: pass.endsInDays,
    },
    quests: {
      daily: quests.daily.map(mapQuest),
      weekly: quests.weekly.map(mapQuest),
    },
    card: card
      ? {
          ovr: card.stats.ovr,
          rating: card.rating,
          ratedGames: card.ratedGames,
          tierName: card.tier?.name ?? null,
          mode: card.mode,
          wins: card.stats.wins,
          played: card.stats.played,
          winRate: card.stats.played ? Math.round((card.stats.wins / card.stats.played) * 100) : 0,
          goalsFor: card.stats.goalsFor,
          bestStreak: card.stats.bestStreak,
          inForm: !!card.inForm,
        }
      : null,
    activeDuels: duelsRow?.n ?? 0,
    competitions: featuredComps,
    leaderboard: topPlayers.map((p) => ({
      id: p.id,
      rl_nickname: p.rl_nickname,
      platform: p.platform,
      club_tag: p.club_tag,
      rating: p.rating,
      wins: p.wins,
      games: p.games,
    })),
  });
}
