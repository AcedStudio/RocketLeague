export type ClientConfig = {
  serverUrl: string;
  token: string | null;
  replayDir: string;
  sosUrl: string;
  rconUrl: string;
  rconPassword: string;
  autoUploadReplays: boolean;
  autoStreamSos: boolean;
  selectedMatchId: string | null;
  uploadedGuids: string[];
};

export type ClientUser = {
  id: string;
  display_name?: string;
  rl_nickname: string;
  rl_id: string;
  platform: string;
  role: string;
  epic_id: string | null;
  epic_username: string | null;
  epic_verified_at?: string | null;
};

export type ClientPlayerInfo = {
  user_id: string;
  entry_id: string;
  rl_nickname: string;
  rl_id: string;
  epic_id: string | null;
  epic_username: string | null;
  platform: string;
};

export type ClientMatch = {
  id: string;
  competition_id: string;
  competition_name: string;
  competition_slug: string;
  competition_region: string;
  mode: "1v1" | "2v2";
  number: number;
  round: number;
  stage: string;
  best_of: number;
  status: string;
  scheduled_at: string | null;
  play_by: string | null;
  home_entry_id: string | null;
  away_entry_id: string | null;
  home_name: string | null;
  away_name: string | null;
  home_wins: number | null;
  away_wins: number | null;
  lobby_name: string | null;
  lobby_password: string | null;
  lobby_region: string | null;
  replays_count: number;
  my_side: "home" | "away" | null;
  can_referee: boolean;
  home_players: ClientPlayerInfo[];
  away_players: ClientPlayerInfo[];
};

export type ReplayPlayerStat = {
  name: string;
  platform: string;
  onlineId: string;
  team: number;
  score: number;
  goals: number;
  assists: number;
  saves: number;
  shots: number;
  bBot: boolean;
};

export type ParsedReplay = {
  replayGuid: string;
  mapName: string;
  matchType: string;
  date: string;
  team0Score: number;
  team1Score: number;
  durationSec: number;
  teamSize: number;
  players: ReplayPlayerStat[];
  rawProps: Record<string, unknown>;
};

export type LiveTelemetry = {
  gameNumber?: number;
  clock?: string;
  isOT?: boolean;
  homeGoals: number;
  awayGoals: number;
  arena?: string;
  state?: "playing" | "goal" | "ended";
  lastEvent?: string;
  players?: {
    name: string;
    team: number;
    score?: number;
    goals?: number;
    assists?: number;
    saves?: number;
    shots?: number;
    boost?: number;
  }[];
};

export type RuntimeStatus = {
  rocketLeagueRunning: boolean;
  bakkesModRunning: boolean;
  sosConnected: boolean;
  rconConnected: boolean;
  watcherActive: boolean;
  lastTelemetry: LiveTelemetry | null;
  logs: { at: string; level: "info" | "ok" | "warn" | "err"; text: string }[];
};
