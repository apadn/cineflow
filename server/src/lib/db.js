import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.resolve(process.cwd(), 'data');

fs.mkdirSync(DATA_DIR, { recursive: true });

export const paths = {
  data: DATA_DIR,
  cache: path.join(DATA_DIR, 'cache'),
  logs: path.join(DATA_DIR, 'logs'),
  db: path.join(DATA_DIR, 'cineflow.db'),
};
fs.mkdirSync(paths.cache, { recursive: true });
fs.mkdirSync(paths.logs, { recursive: true });

export const db = new Database(paths.db);
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');

db.exec(`
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL,
  status       TEXT NOT NULL DEFAULT 'pending',
  stage        TEXT,
  media_type   TEXT,
  source_path  TEXT NOT NULL,
  source_dir   TEXT,
  source_name  TEXT,
  file_size    INTEGER DEFAULT 0,
  title        TEXT,
  original_title TEXT,
  year         INTEGER,
  season       INTEGER,
  episode      INTEGER,
  episode_title TEXT,
  tmdb_id      INTEGER,
  confidence   REAL,
  dest_path    TEXT,
  dest_dir     TEXT,
  ai_used      INTEGER DEFAULT 0,
  attempts     INTEGER DEFAULT 0,
  progress     INTEGER DEFAULT 0,
  message      TEXT,
  steps        TEXT DEFAULT '[]'
);

CREATE INDEX IF NOT EXISTS idx_tasks_created ON tasks(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tasks_status  ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_tasks_source  ON tasks(source_path);

CREATE TABLE IF NOT EXISTS history (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id    INTEGER,
  created_at INTEGER NOT NULL,
  level      TEXT NOT NULL DEFAULT 'info',
  message    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_history_created ON history(created_at DESC);

CREATE TABLE IF NOT EXISTS seen_files (
  path       TEXT PRIMARY KEY,
  size       INTEGER,
  mtime      INTEGER,
  created_at INTEGER
);
`);

export const TS = () => Date.now();

export function getSettingRow(key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  if (!row) return undefined;
  try {
    return JSON.parse(row.value);
  } catch {
    return undefined;
  }
}

export function setSettingRow(key, value) {
  db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(key, JSON.stringify(value));
}
