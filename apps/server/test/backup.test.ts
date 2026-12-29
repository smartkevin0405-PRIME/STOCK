import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BackupService, backupFromEnv } from '../src/backup';
import { openDb } from '../src/trading/db';
import { TradingRepo } from '../src/trading/repo';

const DAY = 86_400_000;
const T0 = Date.parse('2026-11-03T01:00:00Z');

describe('자동 백업', () => {
  let root: string;
  let db: DatabaseSync;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'backup-'));
    db = openDb(join(root, 'stock.db'));
  });
  afterEach(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });

  it('서버가 켜진 채로 하루 한 번, 복사본을 열면 내용이 그대로', () => {
    new TradingRepo(db).createAccount(1, 12_345, T0);
    let now = T0;
    const b = new BackupService({ db, dir: join(root, 'backups'), now: () => now });
    const file = b.runIfDue()!;
    expect(file.endsWith('stock-2026-11-03.db')).toBe(true);
    expect(b.runIfDue()).toBeUndefined();
    now += DAY;
    expect(b.runIfDue()).toContain('2026-11-04');

    const copy = openDb(file);
    expect(new TradingRepo(copy).activeAccount()?.seedKrw).toBe(12_345);
    copy.close();
    expect(b.status()).toMatchObject({ enabled: true, count: 2, lastAt: expect.any(Number) });
  });

  it('보관 일수가 지나면 오래된 자동 백업만 지움', () => {
    const dir = join(root, 'backups');
    let now = T0;
    const b = new BackupService({ db, dir, keep: 3, now: () => now });
    b.runIfDue();
    writeFileSync(join(dir, 'stock-내가복사.db'), 'x');
    for (let i = 0; i < 5; i++) {
      now += DAY;
      b.runIfDue();
    }
    expect(readdirSync(dir).sort()).toEqual(['stock-2026-11-06.db', 'stock-2026-11-07.db', 'stock-2026-11-08.db', 'stock-내가복사.db']);
  });

  it('저장할 수 없으면 서버는 계속 돌고 이유를 알려줌', () => {
    writeFileSync(join(root, 'not-a-dir'), '');
    const logs: string[] = [];
    const b = new BackupService({ db, dir: join(root, 'not-a-dir'), now: () => T0, log: (m) => logs.push(m) });
    b.start();
    b.stop();
    expect(logs[0]).toContain('자동 백업 실패');
    expect(b.status().error).toBeTruthy();
  });

  it('환경변수: 끄기, 위치', () => {
    expect(backupFromEnv(db, root, { BACKUP: 'off' })).toBeUndefined();
    const b = backupFromEnv(db, root, { BACKUP_DIR: join(root, 'cloud') })!;
    b.runIfDue();
    expect(existsSync(join(root, 'cloud'))).toBe(true);
  });
});
