// Small file helpers. Everything is written atomically (temp file, then rename)
// so a crashed run never leaves half a file behind.
import fs from 'node:fs/promises';
import path from 'node:path';

export async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw err;
  }
}

export async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, `${JSON.stringify(value)}\n`);
  await fs.rename(tmp, file);
}

export async function readJsonl(file) {
  let text;
  try {
    text = await fs.readFile(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  const records = [];
  for (const line of text.split('\n')) {
    if (!line) continue;
    try {
      records.push(JSON.parse(line));
    } catch {
      // A line torn by a crash is skipped; the next append starts on a fresh line.
    }
  }
  return records;
}

export async function appendJsonl(file, records) {
  if (records.length === 0) return;
  await fs.mkdir(path.dirname(file), { recursive: true });
  let prefix = '';
  try {
    const stat = await fs.stat(file);
    if (stat.size > 0) {
      const handle = await fs.open(file, 'r');
      const { buffer, bytesRead } = await handle.read(Buffer.alloc(1), 0, 1, stat.size - 1);
      await handle.close();
      if (bytesRead === 1 && buffer[0] !== 0x0a) prefix = '\n';
    }
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  await fs.appendFile(file, `${prefix}${records.map((r) => JSON.stringify(r)).join('\n')}\n`);
}

/** Rewrite a JSONL file atomically. */
export async function writeJsonl(file, records) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  const handle = await fs.open(tmp, 'w');
  try {
    for (const record of records) await handle.write(`${JSON.stringify(record)}\n`);
  } finally {
    await handle.close();
  }
  await fs.rename(tmp, file);
}
