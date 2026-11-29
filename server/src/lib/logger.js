import fs from 'node:fs';
import path from 'node:path';
import { paths } from './db.js';
import { broadcast } from './events.js';

const MAX_MEM = 500;
const ring = [];

const file = path.join(paths.logs, 'app.log');
let stream = null;
try {
  stream = fs.createWriteStream(file, { flags: 'a' });
} catch {
  stream = null;
}

function line(level, msg, extra) {
  const ts = new Date().toISOString();
  const parts = [`[${ts}]`, level.toUpperCase().padEnd(5), msg];
  if (extra !== undefined) {
    try {
      parts.push(typeof extra === 'string' ? extra : JSON.stringify(extra));
    } catch {
      parts.push(String(extra));
    }
  }
  return parts.join(' ');
}

function push(level, msg, extra) {
  const text = line(level, msg, extra);
  const entry = { t: Date.now(), level, msg, extra: extra ?? null };
  ring.push(entry);
  if (ring.length > MAX_MEM) ring.shift();
  if (stream) stream.write(text + '\n');
  if (level !== 'debug') broadcast('log', entry);
  // eslint-disable-next-line no-console
  console.log(text);
}

export const log = {
  info: (msg, extra) => push('info', msg, extra),
  warn: (msg, extra) => push('warn', msg, extra),
  error: (msg, extra) => push('error', msg, extra),
  debug: (msg, extra) => {
    if (process.env.DEBUG) push('debug', msg, extra);
  },
  recent: (limit = 200) => ring.slice(-limit),
};
