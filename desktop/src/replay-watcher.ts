import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { parseReplayHeader } from "./replay-parser";
import type { ParsedReplay } from "./types";

export function defaultReplayDir(): string {
  const docs = path.join(os.homedir(), "Documents", "My Games", "Rocket League", "TAGame");
  const epic = path.join(docs, "DemosEpic");
  return fs.existsSync(epic) ? epic : path.join(docs, "Demos");
}

/** Watches multiple existing `.replay` directories simultaneously and picks up new ones automatically. */
export class ReplayWatcher {
  private watchers = new Map<string, fs.FSWatcher>();
  private timers = new Map<string, NodeJS.Timeout>();
  private seenMtimes = new Map<string, number>();
  private rescanTimer: NodeJS.Timeout | null = null;
  private candidateDirs: string[] = [];
  private running = false;

  constructor(
    initialDirs: string[],
    private onReplay: (filePath: string, replay: ParsedReplay) => Promise<void>,
    private onLog: (level: "info" | "ok" | "warn" | "err", text: string) => void,
    private onState: (active: boolean, watchedDirs: string[]) => void,
  ) {
    this.candidateDirs = this.normalizeDirs(initialDirs);
  }

  private normalizeDirs(dirs: string[]): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const d of dirs) {
      const clean = d.trim();
      if (!clean) continue;
      const norm = path.normalize(clean);
      const key = norm.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(norm);
    }
    return out;
  }

  getWatchedDirs(): string[] {
    return Array.from(this.watchers.keys());
  }

  setCandidateDirs(dirs: string[]) {
    const next = this.normalizeDirs(dirs);
    if (JSON.stringify(next.map((x) => x.toLowerCase())) === JSON.stringify(this.candidateDirs.map((x) => x.toLowerCase()))) {
      return;
    }
    this.candidateDirs = next;
    if (this.running) this.syncWatchers(true);
  }

  start() {
    this.stop();
    this.running = true;
    this.syncWatchers(true);
    // Periodically check in case Rocket League creates Demos or DemosEpic after launch.
    this.rescanTimer = setInterval(() => {
      if (this.running) this.syncWatchers(false);
    }, 5000);
  }

  stop() {
    this.running = false;
    if (this.rescanTimer) {
      clearInterval(this.rescanTimer);
      this.rescanTimer = null;
    }
    for (const w of this.watchers.values()) w.close();
    this.watchers.clear();
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    this.onState(false, []);
  }

  private syncWatchers(logInitial: boolean) {
    const existingSet = new Set(this.candidateDirs.filter((d) => fs.existsSync(d)));
    let changed = false;

    for (const dir of Array.from(this.watchers.keys())) {
      if (!existingSet.has(dir)) {
        this.watchers.get(dir)?.close();
        this.watchers.delete(dir);
        changed = true;
      }
    }

    for (const dir of existingSet) {
      if (this.watchers.has(dir)) continue;
      try {
        // Snapshot existing files only when first attaching a watcher so old games aren't re-uploaded.
        for (const f of fs.readdirSync(dir)) {
          if (!f.toLowerCase().endsWith(".replay")) continue;
          const full = path.join(dir, f);
          try {
            if (!this.seenMtimes.has(full)) this.seenMtimes.set(full, fs.statSync(full).mtimeMs);
          } catch {
            // ignore
          }
        }
        const w = fs.watch(dir, (_event, filename) => {
          if (!filename || !filename.toLowerCase().endsWith(".replay")) return;
          const full = path.join(dir, filename);
          const prev = this.timers.get(full);
          if (prev) clearTimeout(prev);
          this.timers.set(
            full,
            setTimeout(() => {
              this.timers.delete(full);
              this.processFile(full).catch(() => {});
            }, 1500),
          );
        });
        this.watchers.set(dir, w);
        this.onLog("ok", `Мониторинг .replay включён: ${dir}`);
        changed = true;
      } catch (err) {
        this.onLog("warn", `Не удалось открыть папку ${dir}: ${(err as Error).message}`);
      }
    }

    const active = this.watchers.size > 0;
    if (logInitial && !active) {
      this.onLog("info", "Папка реплеев Demos/DemosEpic ещё не создана — программа подключит её автоматически после первой сохранённой игры.");
    }
    if (logInitial || changed) {
      this.onState(active, this.getWatchedDirs());
    }
  }

  async parseSingleFile(full: string): Promise<ParsedReplay> {
    const buf = fs.readFileSync(full);
    return parseReplayHeader(buf);
  }

  private async processFile(full: string) {
    if (!fs.existsSync(full)) return;
    const stat = fs.statSync(full);
    if (stat.size < 64) return;
    const prevMtime = this.seenMtimes.get(full);
    if (prevMtime && Math.abs(prevMtime - stat.mtimeMs) < 10) return;
    this.seenMtimes.set(full, stat.mtimeMs);
    try {
      const parsed = await this.parseSingleFile(full);
      await this.onReplay(full, parsed);
    } catch (err) {
      this.onLog("err", `Ошибка разбора ${path.basename(full)}: ${(err as Error).message}`);
    }
  }
}
