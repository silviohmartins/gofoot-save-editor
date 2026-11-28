/**
 * Byte-for-byte verification of the Godot variant codec against real saves.
 *
 * Usage:
 *   npm run verify:codec                      # every .gfsqlite in the default saves folder
 *   npm run verify:codec -- a.gfsqlite b.gfsqlite
 */
import zlib from 'node:zlib';
import path from 'node:path';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { decodeVariant, encodeVariant } from '../core/godotVariant.js';
import { computeXxHash3Signed, getDefaultSavesDir } from './saveRepository.js';

function resolveTargets(args: string[]): string[] {
  if (args.length > 0) return args.map((a) => path.resolve(a));
  const savesDir = getDefaultSavesDir();
  if (!fs.existsSync(savesDir)) return [];
  return fs
    .readdirSync(savesDir)
    .filter((f) => f.endsWith('.gfsqlite'))
    .map((f) => path.join(savesDir, f));
}

function verifySave(savePath: string): boolean {
  console.log(`\nVerifying save: ${savePath}`);
  const db = new DatabaseSync(savePath, { readOnly: true });
  let rows: Array<{ section: string; item_key: string; hash: bigint; codec: bigint; payload: Uint8Array }>;
  try {
    const stmt = db.prepare('SELECT section, item_key, hash, codec, payload FROM save_items;');
    stmt.setReadBigInts(true);
    rows = stmt.all() as typeof rows;
  } finally {
    db.close();
  }

  let byteMatches = 0;
  let hashMatches = 0;
  let failures = 0;

  for (const r of rows) {
    try {
      const raw =
        r.codec === 1n ? new Uint8Array(zlib.brotliDecompressSync(r.payload)) : new Uint8Array(r.payload);
      const reencoded = encodeVariant(decodeVariant(raw));
      const computedHash = computeXxHash3Signed(reencoded);
      const bytesEqual = Buffer.compare(Buffer.from(raw), Buffer.from(reencoded)) === 0;
      const hashEqual = computedHash === r.hash;
      if (bytesEqual) byteMatches++;
      if (hashEqual) hashMatches++;
      if (!bytesEqual || !hashEqual) {
        failures++;
        if (failures <= 5) {
          console.error(
            `MISMATCH ${r.section}/${r.item_key}: bytesEqual=${bytesEqual} (raw=${raw.length}, re=${reencoded.length}) hashEqual=${hashEqual} (stored=${r.hash}, calc=${computedHash})`
          );
        }
      }
    } catch (err) {
      failures++;
      if (failures <= 5) {
        console.error(`ERROR ${r.section}/${r.item_key}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  console.log(`Total items: ${rows.length}`);
  console.log(`Exact byte-for-byte round-trip: ${byteMatches}/${rows.length}`);
  console.log(`Exact XxHash3 64-bit match:     ${hashMatches}/${rows.length}`);
  return failures === 0;
}

const targets = resolveTargets(process.argv.slice(2));
if (targets.length === 0) {
  console.error('No .gfsqlite save found. Pass file paths as arguments or check', getDefaultSavesDir());
  process.exit(1);
}

let allOk = true;
for (const t of targets) {
  if (!fs.existsSync(t)) {
    console.error(`\nFile not found: ${t}`);
    allOk = false;
    continue;
  }
  allOk = verifySave(t) && allOk;
}
console.log(allOk ? `\nOK: ${targets.length} save(s) verified.` : '\nFAILED: see mismatches above.');
process.exit(allOk ? 0 : 1);
