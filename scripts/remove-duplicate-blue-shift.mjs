import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const BUCKET = 'valve-database-music';
const KV_NAMESPACE_ID = '2323d09c58d24a288af36bea9400dbf4';
const MANIFEST_FILE = 'C:\\ValveDatabase\\scripts\\private-soundtracks-manifest.json';
const REMOVE_FOLDER = 'Half-Life/Half-Life - Blue Shift OST 2001';
const KEEP_FOLDER = 'Half-Life/Half-Life Blue Shift OST 2001';
const WRANGLER_CMD = path.join(process.env.APPDATA || '', 'npm', 'wrangler.cmd');

function runWrangler(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn('cmd.exe', ['/c', WRANGLER_CMD, ...args], {
      cwd: 'C:\\ValveDatabase',
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    });
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`wrangler exited ${code}: ${stderr.slice(-250)}`));
    });
  });
}

async function main() {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_FILE, 'utf8'));
  const tracks = manifest.tracks || [];

  const toRemove = tracks.filter((t) => t.folderPath === REMOVE_FOLDER);
  const toKeep = tracks.filter((t) => t.folderPath !== REMOVE_FOLDER);
  const keptKeys = new Set(toKeep.map((t) => t.r2Key));
  const keptCoverKeys = new Set(toKeep.map((t) => t.coverKey).filter(Boolean));

  const keptBlueShift = toKeep.filter((t) => t.folderPath === KEEP_FOLDER);
  console.log(`Keeping "${KEEP_FOLDER}" (${keptBlueShift.length} tracks). Removing "${REMOVE_FOLDER}" (${toRemove.length} tracks).`);

  // Verify zero R2 key overlap before deleting anything
  const safeDeleteKeys = [];
  for (const t of toRemove) {
    if (t.r2Key && !keptKeys.has(t.r2Key)) {
      safeDeleteKeys.push(t.r2Key);
    } else if (t.r2Key) {
      console.warn(`[SKIP] Key still referenced by retained track: ${t.r2Key}`);
    }
    if (t.coverKey && !keptCoverKeys.has(t.coverKey)) {
      safeDeleteKeys.push(t.coverKey);
    }
  }

  // Clear duplicate flags on retained album and manifest
  manifest.tracks = toKeep.map((t) => {
    if (t.folderPath === KEEP_FOLDER) {
      return { ...t, duplicateWarning: false, duplicateGroup: null };
    }
    return t;
  });
  manifest.duplicateFolders = [];
  manifest.updatedAt = Date.now();
  fs.writeFileSync(MANIFEST_FILE, JSON.stringify(manifest), 'utf8');

  // Update NEWS_KV first
  console.log('Updating NEWS_KV soundtracks_private_library...');
  await runWrangler([
    'kv', 'key', 'put',
    'soundtracks_private_library',
    '--path', MANIFEST_FILE,
    '--namespace-id', KV_NAMESPACE_ID,
    '--remote'
  ]);

  // Delete confirmed-unused redundant R2 audio objects
  let deleted = 0;
  for (const key of safeDeleteKeys) {
    await runWrangler(['r2', 'object', 'delete', `${BUCKET}/${key}`, '--remote']);
    deleted++;
  }

  console.log(JSON.stringify({
    keptAlbum: KEEP_FOLDER,
    keptTracks: keptBlueShift.length,
    removedAlbum: REMOVE_FOLDER,
    removedMetadataEntries: toRemove.length,
    deletedUnusedR2Objects: deleted,
    totalTracksRemaining: manifest.tracks.length
  }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
