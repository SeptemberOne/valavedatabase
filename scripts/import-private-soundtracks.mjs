import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

const SOURCE_DIR = 'C:\\ValveDatabase\\soundtracks';
const BUCKET = 'valve-database-music';
const KV_BINDING = 'NEWS_KV';
const KV_NAMESPACE_ID = '2323d09c58d24a288af36bea9400dbf4';
const STATE_FILE = path.join('C:\\ValveDatabase\\scripts', '.private-import-state.json');
const MANIFEST_FILE = path.join('C:\\ValveDatabase\\scripts', 'private-soundtracks-manifest.json');
const CONCURRENCY = 6;
const WRANGLER_CMD = process.env.APPDATA
  ? path.join(process.env.APPDATA, 'npm', 'wrangler.cmd')
  : 'wrangler.cmd';

const DUPLICATE_BLUE_SHIFT_FOLDERS = [
  'Half-Life/Half-Life - Blue Shift OST 2001',
  'Half-Life/Half-Life Blue Shift OST 2001'
];

function walkDir(dir) {
  const results = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkDir(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

function slugSegment(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'item';
}

function parseTrackTitleAndNumber(filename, fallbackIndex) {
  const base = filename.replace(/\.mp3$/i, '').trim();
  const numMatch = base.match(/^(?:#?(\d{1,3})\s*[-._)]\s*)(.+)$/);
  if (numMatch) {
    return { trackNumber: parseInt(numMatch[1], 10), title: numMatch[2].trim() };
  }
  const hashMatch = base.match(/#(\d{1,3})\s*[-–:]\s*(.+)$/);
  if (hashMatch) {
    return { trackNumber: parseInt(hashMatch[1], 10), title: hashMatch[2].trim() };
  }
  return { trackNumber: fallbackIndex, title: base };
}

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
      else reject(new Error(`wrangler exited ${code}: ${stderr.slice(-300)}`));
    });
  });
}

function loadState() {
  if (fs.existsSync(STATE_FILE)) {
    try {
      return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    } catch (_) {}
  }
  return { uploaded: {}, failed: {} };
}

function saveState(state) {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf8');
}

async function main() {
  const allFiles = walkDir(SOURCE_DIR).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  const mp3Files = [];
  const jpgFiles = [];
  const skippedSfk = [];
  const skippedOther = [];

  for (const full of allFiles) {
    const ext = path.extname(full).toLowerCase();
    if (ext === '.mp3') mp3Files.push(full);
    else if (ext === '.jpg' || ext === '.jpeg' || ext === '.png' || ext === '.webp') jpgFiles.push(full);
    else if (ext === '.sfk') skippedSfk.push(full);
    else skippedOther.push(full);
  }

  console.log(`Scanned ${allFiles.length} files: ${mp3Files.length} MP3, ${jpgFiles.length} artwork, ${skippedSfk.length} .sfk skipped, ${skippedOther.length} other skipped.`);

  // Build artwork records
  const artworks = jpgFiles.map((full) => {
    const rel = path.relative(SOURCE_DIR, full).replace(/\\/g, '/');
    const dirRel = path.posix.dirname(rel);
    const parts = dirRel.split('/');
    const game = parts.length > 1 ? parts[0] : parts[0].replace(/\s*(OST|Soundtrack).*$/i, '').trim() || parts[0];
    const album = parts[parts.length - 1];
    const hash = crypto.createHash('sha1').update(rel).digest('hex').slice(0, 10);
    const ext = path.extname(full).toLowerCase();
    const r2Key = `soundtracks/private/covers/${slugSegment(game)}/${slugSegment(album)}-${hash}${ext}`;
    const stat = fs.statSync(full);
    return {
      full,
      rel,
      dirRel,
      game,
      album,
      filename: path.basename(full),
      size: stat.size,
      r2Key,
      contentType: ext === '.png' ? 'image/png' : (ext === '.webp' ? 'image/webp' : 'image/jpeg')
    };
  });

  const artworkByDir = new Map();
  for (const art of artworks) {
    if (!artworkByDir.has(art.dirRel)) artworkByDir.set(art.dirRel, art.r2Key);
  }

  // Build track records preserving Game -> Album -> Track hierarchy
  const folderCounts = new Map();
  const tracks = mp3Files.map((full) => {
    const rel = path.relative(SOURCE_DIR, full).replace(/\\/g, '/');
    const dirRel = path.posix.dirname(rel);
    const parts = dirRel.split('/');
    const game = parts.length > 1
      ? parts[0]
      : parts[0].replace(/\s*(OST|Soundtrack).*$/i, '').trim() || parts[0];
    const album = parts[parts.length - 1];
    const idx = (folderCounts.get(dirRel) || 0) + 1;
    folderCounts.set(dirRel, idx);

    const filename = path.basename(full);
    const parsed = parseTrackTitleAndNumber(filename, idx);
    const hash = crypto.createHash('sha1').update(rel).digest('hex').slice(0, 12);
    const id = `priv-${hash}`;
    const r2Key = `soundtracks/private/audio/${slugSegment(game)}/${slugSegment(album)}/${hash}-${slugSegment(filename)}`;
    const stat = fs.statSync(full);
    const duplicateWarning = DUPLICATE_BLUE_SHIFT_FOLDERS.includes(dirRel);

    return {
      id,
      game,
      album,
      folderPath: dirRel,
      trackNumber: parsed.trackNumber,
      title: parsed.title,
      filename,
      size: stat.size,
      r2Key,
      coverKey: artworkByDir.get(dirRel) || null,
      duplicateWarning,
      duplicateGroup: duplicateWarning ? 'half-life-blue-shift' : null,
      publicEligible: false,
      sourcePath: rel
    };
  });

  // Upload queue (artworks first, then MP3s)
  const uploadItems = [
    ...artworks.map((a) => ({ kind: 'artwork', localPath: a.full, r2Key: a.r2Key, contentType: a.contentType, size: a.size })),
    ...tracks.map((t) => ({ kind: 'mp3', localPath: path.join(SOURCE_DIR, t.sourcePath), r2Key: t.r2Key, contentType: 'audio/mpeg', size: t.size }))
  ];

  const state = loadState();
  let uploadedNow = 0;
  let skippedResume = 0;
  let failedNow = 0;
  let cursor = 0;
  let totalBytesUploaded = 0;

  async function worker(workerId) {
    while (true) {
      const i = cursor++;
      if (i >= uploadItems.length) return;
      const item = uploadItems[i];
      if (state.uploaded[item.r2Key] && state.uploaded[item.r2Key].size === item.size) {
        skippedResume++;
        totalBytesUploaded += item.size;
        continue;
      }
      let ok = false;
      let lastErr = '';
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          await runWrangler([
            'r2', 'object', 'put',
            `${BUCKET}/${item.r2Key}`,
            '--file', item.localPath,
            '--content-type', item.contentType,
            '--remote'
          ]);
          ok = true;
          break;
        } catch (err) {
          lastErr = err.message;
          await new Promise((r) => setTimeout(r, 800 * attempt));
        }
      }
      if (ok) {
        state.uploaded[item.r2Key] = { size: item.size, at: Date.now() };
        delete state.failed[item.r2Key];
        uploadedNow++;
        totalBytesUploaded += item.size;
      } else {
        state.failed[item.r2Key] = { error: lastErr, localPath: item.localPath };
        failedNow++;
        console.error(`[FAIL] ${item.r2Key}: ${lastErr}`);
      }
      const done = uploadedNow + skippedResume + failedNow;
      if (done % 25 === 0 || done === uploadItems.length) {
        saveState(state);
        console.log(`Progress: ${done}/${uploadItems.length} (uploaded=${uploadedNow}, resumed=${skippedResume}, failed=${failedNow})`);
      }
    }
  }

  const workers = [];
  for (let w = 0; w < CONCURRENCY; w++) workers.push(worker(w));
  await Promise.all(workers);
  saveState(state);

  const summary = {
    sourceDir: SOURCE_DIR,
    bucket: BUCKET,
    prefix: 'soundtracks/private/',
    totalScanned: allFiles.length,
    totalMp3: mp3Files.length,
    totalArtwork: artworks.length,
    skippedSfk: skippedSfk.length,
    skippedOther: skippedOther.length,
    uploadedNow,
    resumedFromState: skippedResume,
    failedCount: failedNow,
    totalBytes: totalBytesUploaded,
    totalMB: Number((totalBytesUploaded / (1024 * 1024)).toFixed(2))
  };

  const manifest = {
    importedAt: Date.now(),
    summary,
    duplicateFolders: DUPLICATE_BLUE_SHIFT_FOLDERS,
    artworks: artworks.map(({ full, ...rest }) => rest),
    tracks: tracks.map(({ sourcePath, ...rest }) => rest)
  };
  fs.writeFileSync(MANIFEST_FILE, JSON.stringify(manifest), 'utf8');

  console.log('Uploading private metadata manifest to NEWS_KV...');
  await runWrangler([
    'kv', 'key', 'put',
    'soundtracks_private_library',
    '--path', MANIFEST_FILE,
    '--namespace-id', KV_NAMESPACE_ID,
    '--remote'
  ]);

  console.log('=== IMPORT SUMMARY ===');
  console.log(JSON.stringify(summary, null, 2));
}

main().catch((err) => {
  console.error('Importer fatal error:', err);
  process.exit(1);
});
