import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const BUCKET = 'valve-database-music';
const KV_NAMESPACE_ID = '2323d09c58d24a288af36bea9400dbf4';
const MANIFEST_FILE = 'C:\\ValveDatabase\\scripts\\private-soundtracks-manifest.json';
const COVER_FILE = 'C:\\ValveDatabase\\scripts\\covers-cache\\alyx-official-1310460.jpg';
const NEW_COVER_KEY = 'soundtracks/private/covers/steam/app-1310460.jpg';
const OLD_COVER_KEY = 'soundtracks/private/covers/steam/app-1409140.jpg';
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

function getChapterOrder(albumName) {
  const m = String(albumName || '').match(/Chapter\s*(\d+)/i);
  if (m) return parseInt(m[1], 10);
  return 99; // Full OST folder after chapters 01-11
}

function cleanChapterLabel(albumName) {
  const m = String(albumName || '').match(/\((Chapter\s*\d+[^)]*)\)/i);
  return m ? m[1].trim() : null;
}

async function main() {
  // 1. Upload real official Half-Life: Alyx Soundtrack cover to R2
  console.log('Uploading official Half-Life: Alyx cover (1310460) to R2...');
  await runWrangler([
    'r2', 'object', 'put',
    `${BUCKET}/${NEW_COVER_KEY}`,
    '--file', COVER_FILE,
    '--content-type', 'image/jpeg',
    '--remote'
  ]);

  // 2. Delete incorrect Desert Weapons Agency cover (1409140) from R2
  console.log('Removing incorrect cover (1409140) from R2...');
  try {
    await runWrangler([
      'r2', 'object', 'delete',
      `${BUCKET}/${OLD_COVER_KEY}`,
      '--remote'
    ]);
  } catch (err) {
    console.warn('Warning deleting old cover:', err.message);
  }

  // 3. Consolidate all Half-Life: Alyx tracks into one album
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_FILE, 'utf8'));
  const tracks = manifest.tracks || [];

  const alyxTracks = [];
  const otherTracks = [];

  for (const tr of tracks) {
    const isAlyx = /alyx/i.test(tr.album || '') || /alyx/i.test(tr.folderPath || '');
    if (isAlyx) alyxTracks.push(tr);
    else otherTracks.push(tr);
  }

  // Sort Alyx tracks: Chapter 01 -> 11, then Full OST; within each, original trackNumber then filename
  alyxTracks.sort((a, b) => {
    const ca = getChapterOrder(a.originalAlbum || a.album);
    const cb = getChapterOrder(b.originalAlbum || b.album);
    if (ca !== cb) return ca - cb;
    const na = typeof a.originalTrackNumber === 'number' ? a.originalTrackNumber : (typeof a.trackNumber === 'number' ? a.trackNumber : 999);
    const nb = typeof b.originalTrackNumber === 'number' ? b.originalTrackNumber : (typeof b.trackNumber === 'number' ? b.trackNumber : 999);
    if (na !== nb) return na - nb;
    return String(a.filename || '').localeCompare(String(b.filename || ''), undefined, { numeric: true, sensitivity: 'base' });
  });

  const consolidatedAlyx = alyxTracks.map((tr, idx) => {
    const origAlbum = tr.originalAlbum || tr.album;
    const origNum = typeof tr.originalTrackNumber === 'number' ? tr.originalTrackNumber : tr.trackNumber;
    const chapterLabel = cleanChapterLabel(origAlbum);
    return {
      ...tr,
      game: 'Half-Life',
      album: 'Half-Life: Alyx Original Soundtrack',
      originalAlbum: origAlbum,
      originalTrackNumber: origNum,
      chapter: chapterLabel || 'Complete OST',
      trackNumber: idx + 1,
      coverKey: NEW_COVER_KEY,
      coverSource: 'official-steam-soundtrack',
      updatedAt: Date.now()
    };
  });

  manifest.tracks = [...otherTracks, ...consolidatedAlyx];
  manifest.artworkUpdatedAt = Date.now();
  fs.writeFileSync(MANIFEST_FILE, JSON.stringify(manifest), 'utf8');

  // 4. Upload updated manifest to NEWS_KV
  console.log(`Consolidated ${consolidatedAlyx.length} Half-Life: Alyx tracks into 1 album. Uploading to NEWS_KV...`);
  await runWrangler([
    'kv', 'key', 'put',
    'soundtracks_private_library',
    '--path', MANIFEST_FILE,
    '--namespace-id', KV_NAMESPACE_ID,
    '--remote'
  ]);

  console.log('=== DONE ===');
  console.log(JSON.stringify({
    consolidatedTracks: consolidatedAlyx.length,
    otherTracksUnchanged: otherTracks.length,
    totalTracks: manifest.tracks.length,
    coverKey: NEW_COVER_KEY
  }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
