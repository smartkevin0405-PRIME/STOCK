import { chmodSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const FILE = /^stock-\d{4}-\d{2}-\d{2}\.db$/;

export interface BackupStatus {
  enabled: boolean;
  /** 백업 폴더 (서버 컴퓨터 안의 경로) */
  dir?: string;
  /** 마지막으로 성공한 백업 시각 (epoch ms) */
  lastAt?: number;
  count?: number;
  /** 마지막 시도가 실패했으면 이유 */
  error?: string;
}

export interface BackupOptions {
  db: DatabaseSync;
  dir: string;
  /** 며칠치를 남길지 */
  keep?: number;
  now?: () => number;
  log?: (msg: string) => void;
}

/** 한국시간 날짜 'YYYY-MM-DD' */
const kstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);

/**
 * 계좌 DB 자동 백업: 하루 한 파일(stock-날짜.db), 오래된 건 정리.
 * SQLite의 VACUUM INTO를 써서 서버를 끄지 않아도 깨지지 않은 복사본이 나옴.
 */
export class BackupService {
  private readonly keep: number;
  private readonly now: () => number;
  private timer: ReturnType<typeof setInterval> | undefined;
  private error: string | undefined;

  constructor(private readonly o: BackupOptions) {
    this.keep = o.keep ?? 14;
    this.now = o.now ?? Date.now;
  }

  /** 켜질 때 + 1시간마다 확인해서 오늘 백업이 없으면 만듦 */
  start(): void {
    const check = () => {
      const before = this.error;
      try {
        const file = this.runIfDue();
        if (file) this.o.log?.(`자동 백업 완료: ${file}`);
      } catch (e) {
        this.error = (e as Error).message;
        // 같은 이유로 계속 실패하면 한 번만 남김
        if (this.error !== before) this.o.log?.(`자동 백업 실패: ${this.error}`);
      }
    };
    check();
    this.timer ??= setInterval(check, 3_600_000);
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /** 오늘 백업이 없으면 만들고 파일 경로 반환. 이미 있으면 undefined */
  runIfDue(): string | undefined {
    const name = `stock-${kstDay(this.now())}.db`;
    if (this.files().includes(name)) return undefined;
    const file = join(this.o.dir, name);
    // 만들다 만 파일이 백업으로 보이지 않게 임시 이름으로 만든 뒤 확인하고 바꿈
    const tmp = `${file}.tmp`;
    mkdirSync(this.o.dir, { recursive: true });
    rmSync(tmp, { force: true });
    try {
      this.o.db.prepare('VACUUM INTO ?').run(tmp);
      try {
        chmodSync(tmp, 0o600);
      } catch {
        // 폰 공유 저장소처럼 권한을 못 바꾸는 곳도 있음
      }
      const copy = new DatabaseSync(tmp, { readOnly: true });
      try {
        const r = copy.prepare('PRAGMA quick_check').get() as { quick_check: string };
        if (r.quick_check !== 'ok') throw new Error(`백업 파일이 올바르지 않아요 (${r.quick_check})`);
      } finally {
        copy.close();
      }
      renameSync(tmp, file);
    } catch (e) {
      rmSync(tmp, { force: true });
      throw e;
    }
    this.error = undefined;
    for (const old of this.files().slice(0, -this.keep)) rmSync(join(this.o.dir, old), { force: true });
    return file;
  }

  status(): BackupStatus {
    const files = this.files();
    const last = files.at(-1);
    return {
      enabled: true,
      dir: this.o.dir,
      count: files.length,
      ...(last ? { lastAt: statSync(join(this.o.dir, last)).mtimeMs } : {}),
      ...(this.error ? { error: this.error } : {}),
    };
  }

  /** 자동 백업 파일 이름 (오래된 것부터). 폴더 안의 다른 파일은 건드리지 않음 */
  private files(): string[] {
    try {
      return readdirSync(this.o.dir).filter((f) => FILE.test(f)).sort();
    } catch {
      return [];
    }
  }
}

/** BACKUP=off로 끔, BACKUP_DIR 저장 위치, BACKUP_KEEP 보관 일수 */
export function backupFromEnv(db: DatabaseSync, dataDir: string, env: NodeJS.ProcessEnv = process.env): BackupService | undefined {
  if (env.BACKUP === 'off') return undefined;
  const keep = Number(env.BACKUP_KEEP);
  return new BackupService({
    db,
    dir: resolve(env.BACKUP_DIR || join(dataDir, 'backups')),
    ...(Number.isInteger(keep) && keep > 0 ? { keep } : {}),
    log: (m) => console.log(`[backup] ${m}`),
  });
}
