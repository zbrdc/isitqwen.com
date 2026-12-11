#!/usr/bin/env node
// Copy the archive and its state to a dated folder outside the app, check the
// copy against the source, and prune old copies. The archive cannot be
// re-fetched, so this runs every day.
//
//   node src/backup.mjs [destination]
//
// The default destination is ../../backups/isitqwen-archive, which suits an app
// kept at <home>/apps/<name>. BACKUP_KEEP_DAYS (default 30) sets how long
// copies are kept.
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEST = path.resolve(process.argv[2] || process.env.BACKUP_DIR || path.join(ROOT, '..', '..', 'backups', 'isitqwen-archive'));
const KEEP_DAYS = Number(process.env.BACKUP_KEEP_DAYS) || 30;
const SOURCES = ['releases.jsonl', 'stats.json', 'state.json', 'lineage.json'].map((name) => path.join(ROOT, 'data', name));

const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');
const countLines = (text) => text.split('\n').filter(Boolean).length;

async function main() {
  const folder = path.join(DEST, new Date().toISOString().slice(0, 10));
  await fs.mkdir(folder, { recursive: true });

  const files = [];
  for (const source of SOURCES) {
    let body;
    try {
      body = await fs.readFile(source);
    } catch (err) {
      if (err.code === 'ENOENT') continue;
      throw err;
    }
    const target = path.join(folder, path.basename(source));
    await fs.writeFile(`${target}.tmp`, body);
    await fs.rename(`${target}.tmp`, target);
    if (!(await fs.readFile(target)).equals(body)) {
      throw new Error(`the copy of ${path.basename(source)} does not match the source`);
    }
    const entry = { name: path.basename(source), bytes: body.length, sha256: sha256(body) };
    if (source.endsWith('.jsonl')) entry.records = countLines(body.toString('utf8'));
    files.push(entry);
  }
  const archive = files.find((file) => file.name === 'releases.jsonl');
  if (!archive) throw new Error('there is no archive to back up');

  await fs.writeFile(
    path.join(folder, 'manifest.json'),
    `${JSON.stringify({ createdAt: new Date().toISOString(), files }, null, 2)}\n`,
  );

  const cutoff = Date.now() - KEEP_DAYS * 24 * 3600e3;
  let pruned = 0;
  for (const entry of await fs.readdir(DEST, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^\d{4}-\d{2}-\d{2}$/.test(entry.name)) continue;
    if (Date.parse(`${entry.name}T00:00:00Z`) < cutoff) {
      await fs.rm(path.join(DEST, entry.name), { recursive: true, force: true });
      pruned += 1;
    }
  }
  console.log(`backed up ${files.length} files (${archive.records} releases) to ${folder}; pruned ${pruned} old copies`);
}

main().catch((err) => {
  console.error(`backup failed: ${err.stack || err}`);
  process.exitCode = 1;
});
