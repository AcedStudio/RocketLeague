import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { parseReplayHeader } from "./replay-parser";
import type { ParsedReplay } from "./types";

export function defaultReplayDir(): string {
  return path.join(os.homedir(), "Documents", "My Games", "Rocket League", "TAGame", "Demos");
}

export class ReplayWatcher {
  private watcher: fs.FSWatcher | null = null;
  private timers = new Map<string, NodeJS.Timeout>();
  private seenMtimes = new Map<string, number>();

  constructor(
    private dir: string,
    private onReplay: (filePath: string, replay: ParsedReplay) => Promise<void>,
    private onLog: (level: "info" | "ok" | "warn" | "err", text: string) => void,
    private onState: (active: boolean) => void,
  ) {}

  setDir(dir: string) {
    if (this.dir === dir) return;
    this.dir = dir;
    if (this.watcher) {
      this.stop();
      this.start();
    }
  }

  start() {
    this.stop();
    if (!this.dir || !fs.existsSync(this.dir)) {
      this.onLog("warn", `Папка реплеев не найдена: ${this.dir}`);
      this.onState(false);
      return;
    }
    // Snapshot existing files so we don't upload historical replays when starting up.
    for (const f of fs.readdirSync(this.dir)) {
      if (!f.toLowerCase().endsWith(".replay")) continue;
      const full = path.join(this.dir, f);
      try {
        this.seenMtimes.set(full, fs.statSync(full).mtimeMs);
      } catch {
        // ignore
      }
    }
    this.watcher = fs.watch(this.dir, (_event, filename) => {
      if (!filename || !filename.toLowerCase().endsWith(".replay")) return;
      const full = path.join(this.dir, filename);
      const prev = this.timers.get(full);
      if (prev) clearTimeout(prev);
      // Wait 1.5s after last FS write so Rocket League finishes writing the file.
      this.timers.set(
        full,
        setTimeout(() => {
          this.timers.delete(full);
          this.processFile(full).catch(() => {});
        }, 1500),
      );
    });
    this.onState(true);
    this.onLog("ok", `Мониторинг .replay включён: ${this.dir}`);
  }

  stop() {
    if (this.watcher) {
      this.watcher.close();
      this.watcher = null;
    }
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    this.onState(false);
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
