-- RL Championship schema. Idempotent: safe to run on every deploy.

create extension if not exists pgcrypto;

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  password_hash text not null,
  display_name text not null,
  rl_nickname text not null,
  rl_id text not null,
  platform text not null check (platform in ('pc', 'playstation', 'xbox')),
  contact text not null default '',
  role text not null default 'participant' check (role in ('superadmin', 'admin', 'referee', 'participant')),
  created_at timestamptz not null default now()
);
-- One Rocket League account = one person on the platform.
create unique index if not exists users_rl_account_uniq on users (platform, lower(rl_id));
create unique index if not exists users_nickname_uniq on users (lower(rl_nickname));

create table if not exists competitions (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  kind text not null check (kind in ('league', 'cup')),
  mode text not null check (mode in ('1v1', '2v2')),
  format text not null check (format in ('groups_knockout', 'knockout', 'round_robin')),
  status text not null default 'draft' check (status in ('draft', 'registration', 'closed', 'in_progress', 'playoffs', 'finished')),
  season text not null default '',
  description text not null default '',
  capacity int not null default 32 check (capacity between 2 and 256),
  registration_deadline timestamptz,
  start_at timestamptz,
  timezone text not null default 'Asia/Tashkent',
  region text not null default 'Europe',
  platforms text[] not null default '{pc,playstation,xbox}',
  require_approval boolean not null default false,
  checkin_required boolean not null default false,
  checkin_open boolean not null default false,
  group_count int not null default 4 check (group_count between 1 and 16),
  qualifiers_per_group int not null default 2 check (qualifiers_per_group between 1 and 16),
  seeded_draw boolean not null default false,
  double_round_robin boolean not null default false,
  third_place boolean not null default true,
  group_best_of int not null default 3,
  playoff_best_of int not null default 5,
  final_best_of int not null default 7,
  points_win int not null default 3,
  points_loss int not null default 0,
  tiebreakers text[] not null default '{points,goal_diff,goals_for,head_to_head}',
  draw_seed bigint,
  draw_state text not null default 'none' check (draw_state in ('none', 'preview', 'published')),
  draw_published_at timestamptz,
  playoffs_generated boolean not null default false,
  prize_currency text not null default 'USD',
  prize_pool numeric(12, 2),
  prize_notes text not null default '',
  payout_status text not null default 'not_configured' check (payout_status in ('not_configured', 'pending', 'partially_paid', 'paid')),
  featured boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists entries (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references competitions(id) on delete cascade,
  number int not null,
  name text not null,
  captain_id uuid not null references users(id) on delete cascade,
  status text not null check (status in ('incomplete', 'pending', 'confirmed', 'waitlist', 'cancelled', 'rejected')),
  invite_code text unique,
  seed int,
  checked_in_at timestamptz,
  created_at timestamptz not null default now(),
  unique (competition_id, number)
);
create unique index if not exists entries_name_active_uniq on entries (competition_id, lower(name))
  where status not in ('cancelled', 'rejected');

create table if not exists entry_members (
  entry_id uuid not null references entries(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  competition_id uuid not null references competitions(id) on delete cascade,
  is_captain boolean not null default false,
  active boolean not null default true,
  joined_at timestamptz not null default now(),
  primary key (entry_id, user_id)
);
-- A player can be in only one active entry per competition.
create unique index if not exists entry_members_one_per_comp on entry_members (competition_id, user_id) where active;

create table if not exists groups (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references competitions(id) on delete cascade,
  name text not null,
  position int not null
);

create table if not exists group_entries (
  group_id uuid not null references groups(id) on delete cascade,
  entry_id uuid not null references entries(id) on delete cascade,
  competition_id uuid not null references competitions(id) on delete cascade,
  primary key (group_id, entry_id),
  unique (competition_id, entry_id)
);

create table if not exists matches (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references competitions(id) on delete cascade,
  number int not null,
  stage text not null check (stage in ('group', 'league', 'knockout', 'third_place')),
  group_id uuid references groups(id) on delete cascade,
  round int not null,
  bracket_index int,
  bracket_key text,
  home_entry_id uuid references entries(id),
  away_entry_id uuid references entries(id),
  best_of int not null default 1,
  scheduled_at timestamptz,
  status text not null default 'upcoming' check (status in ('upcoming', 'ready', 'live', 'completed', 'under_review', 'postponed')),
  games jsonb,
  home_wins int,
  away_wins int,
  home_goals int,
  away_goals int,
  winner_entry_id uuid references entries(id),
  is_bye boolean not null default false,
  forfeit boolean not null default false,
  next_match_id uuid references matches(id) on delete set null,
  next_side text check (next_side in ('home', 'away')),
  loser_next_match_id uuid references matches(id) on delete set null,
  loser_next_side text check (loser_next_side in ('home', 'away')),
  reminded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (competition_id, number),
  check (home_entry_id is null or away_entry_id is null or home_entry_id <> away_entry_id)
);
create index if not exists matches_comp_idx on matches (competition_id, stage, round);

create table if not exists match_reports (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references matches(id) on delete cascade,
  entry_id uuid not null references entries(id) on delete cascade,
  reporter_id uuid not null references users(id) on delete cascade,
  games jsonb not null,
  proof_url text not null default '',
  comment text not null default '',
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'disputed', 'superseded')),
  responded_by uuid references users(id) on delete set null,
  response_comment text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists match_events (
  id bigserial primary key,
  match_id uuid not null references matches(id) on delete cascade,
  actor_id uuid references users(id) on delete set null,
  text text not null,
  created_at timestamptz not null default now()
);

create table if not exists prizes (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references competitions(id) on delete cascade,
  place int,
  title text not null,
  amount numeric(12, 2),
  description text not null default '',
  recipient_entry_id uuid references entries(id) on delete set null,
  paid boolean not null default false,
  position int not null default 0
);

create table if not exists rules (
  id uuid primary key default gen_random_uuid(),
  category text not null,
  title text not null,
  body text not null,
  position int not null default 0,
  published boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists announcements (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid references competitions(id) on delete cascade,
  title text not null,
  body text not null,
  pinned boolean not null default false,
  author_id uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists notifications (
  id bigserial primary key,
  user_id uuid not null references users(id) on delete cascade,
  title text not null,
  body text not null default '',
  link text not null default '',
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on notifications (user_id, created_at desc);

create table if not exists activity_log (
  id bigserial primary key,
  actor_id uuid references users(id) on delete set null,
  action text not null,
  details text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists settings (
  key text primary key,
  value text not null
);

-- i18n: notifications and match history are stored as Russian templates + params
alter table notifications add column if not exists params jsonb not null default '{}';
alter table match_events add column if not exists params jsonb not null default '{}';

-- Discord integration
alter table users alter column password_hash drop not null;
alter table users add column if not exists discord_id text;
alter table users add column if not exists discord_username text;
alter table users add column if not exists discord_dm boolean not null default true;
alter table users add column if not exists locale text not null default 'ru';
create unique index if not exists users_discord_uniq on users (discord_id) where discord_id is not null;

create table if not exists discord_outbox (
  id bigserial primary key,
  kind text not null check (kind in ('channel', 'dm', 'role')),
  target text not null,
  payload jsonb not null,
  attempts int not null default 0,
  last_error text,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists discord_outbox_pending on discord_outbox (created_at) where sent_at is null;

-- ELO rating. A player's rating in a mode = 1000 + sum of deltas, so deleting
-- a competition (cascade through matches) cleanly takes its rating changes away.
alter table matches add column if not exists completed_at timestamptz;
update matches set completed_at = updated_at where status = 'completed' and completed_at is null;
create table if not exists rating_changes (
  id bigserial primary key,
  match_id uuid not null references matches(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  mode text not null check (mode in ('1v1', '2v2')),
  entry_id uuid not null references entries(id) on delete cascade,
  before int not null,
  delta int not null,
  created_at timestamptz not null default now(),
  unique (match_id, user_id)
);
create index if not exists rating_changes_user on rating_changes (user_id, mode, created_at);

-- Champions and titles (Discord roles, hall of fame).
alter table competitions add column if not exists champion_entry_id uuid references entries(id) on delete set null;
alter table competitions add column if not exists finished_at timestamptz;
update competitions c set finished_at = c.updated_at where c.status = 'finished' and c.finished_at is null;
update competitions c set champion_entry_id = p.recipient_entry_id
  from prizes p where p.competition_id = c.id and p.place = 1 and c.status = 'finished' and c.champion_entry_id is null and p.recipient_entry_id is not null;
-- Role keys the bot has given each linked user, so syncs only send differences.
alter table users add column if not exists discord_roles text[] not null default '{}';
alter table discord_outbox drop constraint if exists discord_outbox_kind_check;
alter table discord_outbox add constraint discord_outbox_kind_check check (kind in ('channel', 'dm', 'role', 'board'));

-- Match time negotiation, check-in and automatic forfeits.
alter table competitions add column if not exists noshow_minutes int not null default 15;
alter table competitions add column if not exists deadline_forfeit boolean not null default true;
alter table matches add column if not exists play_by timestamptz;
alter table matches add column if not exists time_confirmed boolean not null default false;
alter table matches add column if not exists home_checkin_at timestamptz;
alter table matches add column if not exists away_checkin_at timestamptz;
alter table matches add column if not exists remind60_at timestamptz;
alter table matches add column if not exists remind10_at timestamptz;
alter table matches add column if not exists auto_handled_at timestamptz;
create table if not exists match_proposals (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references matches(id) on delete cascade,
  entry_id uuid not null references entries(id) on delete cascade,
  proposed_by uuid references users(id) on delete set null,
  at timestamptz not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'withdrawn', 'expired')),
  responded_by uuid references users(id) on delete set null,
  responded_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists match_proposals_match on match_proposals (match_id, status);

-- Rules in three languages: title/body are Russian (the default), *_uz / *_en are optional translations.
alter table rules add column if not exists title_uz text not null default '';
alter table rules add column if not exists body_uz text not null default '';
alter table rules add column if not exists title_en text not null default '';
alter table rules add column if not exists body_en text not null default '';

-- Season length: when > 0, publishing the draw spreads the tours evenly over this many days
-- (each tour gets a deadline, like a football fixture calendar).
alter table competitions add column if not exists season_days int not null default 0;

-- Match referee: one of the competition's players (not playing in this match), assigned by an admin.
alter table matches add column if not exists referee_user_id uuid references users(id) on delete set null;
create index if not exists matches_referee on matches (referee_user_id) where referee_user_id is not null;
-- When on, players don't report scores themselves: the assigned referee (or staff) enters the result.
alter table competitions add column if not exists referee_only boolean not null default false;

-- Player of the tour: a 48-hour vote opens once a tour is played (or its deadline passes).
create table if not exists tour_polls (
  competition_id uuid not null references competitions(id) on delete cascade,
  stage text not null,
  round int not null,
  opened_at timestamptz not null default now(),
  closes_at timestamptz not null,
  closed_at timestamptz,
  winner_id uuid references users(id) on delete set null,
  winner_votes int not null default 0,
  primary key (competition_id, stage, round)
);
create table if not exists tour_votes (
  competition_id uuid not null,
  stage text not null,
  round int not null,
  voter_id uuid not null references users(id) on delete cascade,
  nominee_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (competition_id, stage, round, voter_id),
  foreign key (competition_id, stage, round) references tour_polls(competition_id, stage, round) on delete cascade
);

-- The predictions feature was removed.
drop table if exists predictions;

-- Result screenshots, stored compressed in the database (small WebP/JPEG, max ~1.5 MB).
create table if not exists match_files (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references matches(id) on delete cascade,
  uploader_id uuid references users(id) on delete set null,
  mime text not null check (mime in ('image/webp', 'image/jpeg', 'image/png')),
  bytes int not null,
  data bytea not null,
  created_at timestamptz not null default now()
);
create index if not exists match_files_match on match_files (match_id, created_at);

-- Achievements: earned once, kept forever.
create table if not exists user_achievements (
  user_id uuid not null references users(id) on delete cascade,
  key text not null,
  unlocked_at timestamptz not null default now(),
  primary key (user_id, key)
);

-- "Two days left and no agreed time" nudge, sent once per match.
alter table matches add column if not exists remind_deadline_at timestamptz;

-- Team of the round: the best performers of each league/group round (In-Form cards).
create table if not exists tour_team (
  competition_id uuid not null references competitions(id) on delete cascade,
  stage text not null,
  round int not null,
  user_id uuid not null references users(id) on delete cascade,
  rank int not null,
  score numeric not null,
  match_id uuid references matches(id) on delete set null,
  gf int not null default 0,
  ga int not null default 0,
  elo_delta int not null default 0,
  created_at timestamptz not null default now(),
  primary key (competition_id, stage, round, user_id)
);
create index if not exists tour_team_user on tour_team (user_id, created_at desc);

-- Duels: friendly 1v1 challenges outside competitions. One game, no draws; the other player confirms the score.
create table if not exists duels (
  id uuid primary key default gen_random_uuid(),
  challenger_id uuid not null references users(id) on delete cascade,
  opponent_id uuid not null references users(id) on delete cascade,
  message text not null default '',
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'cancelled', 'expired', 'reported', 'completed')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  reported_by uuid references users(id) on delete set null,
  reported_at timestamptz,
  ch_goals int,
  op_goals int,
  winner_id uuid references users(id) on delete set null,
  completed_at timestamptz,
  check (challenger_id <> opponent_id)
);
create index if not exists duels_challenger on duels (challenger_id, created_at desc);
create index if not exists duels_opponent on duels (opponent_id, created_at desc);
create index if not exists duels_open on duels (status, created_at) where status in ('pending', 'accepted', 'reported');

-- Cosmetic card frame the player picked (unlocked by level).
alter table users add column if not exists card_frame text not null default 'none';

-- Admin password resets: a temporary password forces a change at the next sign-in.
alter table users add column if not exists must_change_password boolean not null default false;

-- Economy: bought tags, coin bonuses (daily, admin gifts) and the badge shown next to a player's name.
create table if not exists purchases (
  user_id uuid not null references users(id) on delete cascade,
  item text not null,
  price int not null check (price >= 0),
  created_at timestamptz not null default now(),
  primary key (user_id, item)
);
create table if not exists coin_bonuses (
  id bigserial primary key,
  user_id uuid not null references users(id) on delete cascade,
  amount int not null,
  reason text not null,
  ref text not null,
  created_at timestamptz not null default now(),
  unique (user_id, reason, ref)
);
alter table users add column if not exists equipped_badge text;
alter table users add column if not exists name_color text;
alter table users add column if not exists banner text;
alter table users add column if not exists avatar text;
alter table users add column if not exists finisher text;
alter table users add column if not exists card_version text;
alter table users add column if not exists availability jsonb;

-- Season Pass: XP from quests (activity XP is computed from matches/duels inside the season window).
create table if not exists pass_xp (
  id bigserial primary key,
  user_id uuid not null references users(id) on delete cascade,
  season text not null,
  amount int not null,
  reason text not null,
  ref text not null,
  created_at timestamptz not null default now(),
  unique (user_id, reason, ref)
);
create index if not exists pass_xp_user on pass_xp (user_id, season);

-- Coin predictions on matches. Stakes and payouts are coin_bonuses rows (reason 'bet' / 'bet-win', ref = match id).
create table if not exists bets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  match_id uuid not null references matches(id) on delete cascade,
  pick text not null check (pick in ('home', 'away')),
  stake int not null,
  odds numeric(5, 2) not null,
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  won boolean,
  payout int not null default 0,
  unique (user_id, match_id)
);
create index if not exists bets_match on bets (match_id);
create index if not exists bets_open on bets (match_id) where settled_at is null;

-- Clubs: players band together under a tag and a crest; points come from members' season activity.
create table if not exists clubs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  tag text not null,
  motto text not null default '',
  crest_icon text not null,
  crest_color text not null,
  crest_shape text not null default 'shield',
  open boolean not null default true,
  invite_code text not null default encode(gen_random_bytes(6), 'hex'),
  owner_id uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists clubs_tag on clubs (lower(tag));
create unique index if not exists clubs_name on clubs (lower(name));
create table if not exists club_members (
  club_id uuid not null references clubs(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'officer', 'member')),
  joined_at timestamptz not null default now(),
  primary key (club_id, user_id)
);
create unique index if not exists club_members_one on club_members (user_id);

-- Web push (PWA): browser subscriptions and a small outbox flushed after actions / by cron.
create table if not exists push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user on push_subscriptions(user_id);
create table if not exists push_outbox (
  id bigserial primary key,
  user_id uuid not null references users(id) on delete cascade,
  payload jsonb not null,
  created_at timestamptz not null default now()
);

-- Telegram bot: linked chats, one-time link codes, notification outbox.
alter table users add column if not exists telegram_chat_id bigint;
alter table users add column if not exists telegram_username text;
create unique index if not exists users_telegram_uniq on users (telegram_chat_id) where telegram_chat_id is not null;
create table if not exists telegram_codes (
  code text primary key,
  user_id uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null
);
create table if not exists telegram_outbox (
  id bigserial primary key,
  chat_id bigint not null,
  payload jsonb not null,
  created_at timestamptz not null default now()
);

-- Referee recognition: one row per match a referee scored (speed, later corrections by staff).
create table if not exists referee_log (
  match_id uuid primary key references matches(id) on delete cascade,
  referee_id uuid not null references users(id) on delete cascade,
  scored_at timestamptz not null default now(),
  minutes int,
  corrected boolean not null default false
);
create index if not exists referee_log_ref on referee_log (referee_id);

-- Platform: allow Nintendo Switch alongside PC, PlayStation and Xbox.
alter table users drop constraint if exists users_platform_check;
alter table users add constraint users_platform_check check (platform in ('pc', 'playstation', 'xbox', 'switch'));
alter table competitions alter column platforms set default '{pc,playstation,xbox,switch}';

-- Epic Games verification + Rocket League companion client integration.
alter table users add column if not exists epic_id text;
alter table users add column if not exists epic_username text;
alter table users add column if not exists epic_verified_at timestamptz;
create unique index if not exists users_epic_uniq on users (epic_id) where epic_id is not null;

create table if not exists client_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  label text not null default 'Windows Client',
  token_hash text not null unique,
  last_used_at timestamptz,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists client_tokens_user on client_tokens (user_id, created_at desc);

alter table matches add column if not exists lobby_name text;
alter table matches add column if not exists lobby_password text;
alter table matches add column if not exists lobby_region text;
alter table matches add column if not exists live_state jsonb;
alter table matches add column if not exists live_updated_at timestamptz;

create table if not exists match_replays (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references matches(id) on delete cascade,
  uploader_id uuid references users(id) on delete set null,
  replay_guid text not null,
  game_number int,
  map_name text not null default '',
  duration_sec int,
  home_goals int not null,
  away_goals int not null,
  player_stats jsonb not null default '[]',
  raw_meta jsonb not null default '{}',
  created_at timestamptz not null default now(),
  unique (match_id, replay_guid)
);
create index if not exists match_replays_match on match_replays (match_id, created_at);
