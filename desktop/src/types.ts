export type ClientConfig = {
  serverUrl: string;
  token: string | null;
  replayDir: string;
  sosUrl: string;
  rconUrl: string;
  rconPassword: string;
  autoUploadReplays: boolean;
  autoStreamSos: boolean;
  soundEnabled: boolean;
  notificationsEnabled: boolean;
  minimizeToTray: boolean;
  festiveTheme: boolean;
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

export type ClientMatchReplay = {
  replay_guid: string;
  game_number: number | null;
  map_name: string;
  duration_sec: number | null;
  home_goals: number;
  away_goals: number;
  created_at: string;
};

export type ClientMatchEvent = {
  id: string;
  actor: string | null;
  text: string;
  created_at: string;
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
  home_checkin_at: string | null;
  away_checkin_at: string | null;
  checkin_opens_at: string | null;
  checkin_closes_at: string | null;
  noshow_minutes: number;
  referee_only: boolean;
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
  replays?: ClientMatchReplay[];
  events?: ClientMatchEvent[];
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
  homeSeries?: number;
  awaySeries?: number;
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

export type ReplayDirProbe = {
  path: string;
  exists: boolean;
  fileCount: number;
  source: "custom" | "epic" | "steam" | "onedrive";
};

export type DiagnosticsInfo = {
  replayDirs: ReplayDirProbe[];
  watchedDirs: string[];
  rlInstallMethod: "epic" | "steam" | "exe" | null;
  rlLaunchTarget: string | null;
  bakkesModDir: string | null;
  sosPluginInstalled: boolean;
  sosCfgPresent: boolean;
  rconEnabledGuess: boolean | null;
};

export type DetectedReplaySummary = {
  filePath: string;
  fileName: string;
  replayGuid: string;
  mapName: string;
  mapLabel: string;
  matchType: string;
  date: string;
  durationSec: number;
  team0Score: number;
  team1Score: number;
  detectedAt: number;
  matchedMatchId?: string;
  status: "uploaded" | "needs_side" | "skipped_non_private" | "skipped_draw" | "error";
  statusNote: string;
  players: { name: string; team: number; goals: number; assists: number; saves: number; shots: number; score: number }[];
};

export type LocalReplayHistoryItem = {
  filePath: string;
  fileName: string;
  replayGuid: string;
  mapLabel: string;
  matchType: string;
  dateLabel: string;
  mtimeMs: number;
  durationSec: number;
  team0Score: number;
  team1Score: number;
  myTeam: number | null;
  won: boolean | null;
  myStats: { goals: number; assists: number; saves: number; shots: number; score: number } | null;
  players: { name: string; team: number; goals: number; assists: number; saves: number; shots: number; score: number }[];
};

export type LocalReplayAnalytics = {
  total: number;
  withResult: number;
  wins: number;
  winRate: number;
  avgGoals: number;
  avgSaves: number;
  avgShots: number;
  favoriteMap: string | null;
  items: LocalReplayHistoryItem[];
};

export type DashboardQuest = {
  key: string;
  ref: string;
  period: "day" | "week";
  title: string;
  value: number;
  target: number;
  xp: number;
  coins: number;
  done: boolean;
  claimed: boolean;
};

export type DashboardData = {
  wallet: { balance: number; dailyClaimed: boolean; streak: number };
  level: { level: number; xp: number; from: number; to: number; progress: number };
  pass: {
    seasonKey: string;
    seasonName: string;
    tier: number;
    xp: number;
    into: number;
    progress: number;
    elite: boolean;
    endsInDays: number;
  };
  quests: { daily: DashboardQuest[]; weekly: DashboardQuest[] };
  card: {
    ovr: number;
    rating: number;
    ratedGames: number;
    tierName: string | null;
    mode: string;
    wins: number;
    played: number;
    winRate: number;
    goalsFor: number;
    bestStreak: number;
    inForm: boolean;
  } | null;
  activeDuels: number;
  competitions: {
    id: string;
    slug: string;
    name: string;
    kind: string;
    mode: string;
    status: string;
    registration_deadline: string | null;
    prize_pool: number;
    prize_currency: string;
    capacity: number;
  }[];
  leaderboard: {
    id: string;
    rl_nickname: string;
    platform: string;
    club_tag: string | null;
    rating: number;
    wins: number;
    games: number;
  }[];
};

export type RuntimeStatus = {
  rocketLeagueRunning: boolean;
  bakkesModRunning: boolean;
  sosConnected: boolean;
  rconConnected: boolean;
  watcherActive: boolean;
  authPending: boolean;
  miniMode: boolean;
  lastSyncedAt: string | null;
  syncError: string | null;
  lastTelemetry: LiveTelemetry | null;
  diagnostics: DiagnosticsInfo;
  recentReplays: DetectedReplaySummary[];
  replayHistory: LocalReplayAnalytics | null;
  logs: { at: string; level: "info" | "ok" | "warn" | "err"; text: string }[];
};
