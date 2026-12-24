import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

const BUCKET = 'valve-database-music';
const KV_NAMESPACE_ID = '2323d09c58d24a288af36bea9400dbf4';
const MANIFEST_FILE = 'C:\\ValveDatabase\\scripts\\private-soundtracks-manifest.json';
const COVER_CACHE_DIR = 'C:\\ValveDatabase\\scripts\\covers-cache';
const WRANGLER_CMD = path.join(process.env.APPDATA || '', 'npm', 'wrangler.cmd');

if (!fs.existsSync(COVER_CACHE_DIR)) fs.mkdirSync(COVER_CACHE_DIR, { recursive: true });

// Verified official Valve Steam AppIDs (preferring official Soundtrack apps where available)
const ALBUM_STEAM_MAP = {
  'Alien Swarm||Alien Swarm OST 2010': { appId: 630, kind: 'official-steam-game', name: 'Alien Swarm' },
  'Aperture Desk Job||Aperture Desk Job OST 2022': { appId: 1902490, kind: 'official-steam-game', name: 'Aperture Desk Job' },
  'Artifact||Artifact OST 2018': { appId: 583950, kind: 'official-steam-game', name: 'Artifact' },
  'Counter-Strike||Counter-Strike - Condition Zero Deleted Scenes OST 2004': { appId: 100, kind: 'official-steam-game', name: 'Counter-Strike: Condition Zero Deleted Scenes' },
  'Counter-Strike||Counter-Strike - Global Offensive OST 2012': { appId: 730, kind: 'official-steam-game', name: 'Counter-Strike: Global Offensive' },
  'Counter-Strike||Counter-Strike Neo - White Memories OST 2005': { appId: 10, kind: 'closest-official-valve', name: 'Counter-Strike (Neo fallback)' },
  'Counter-Strike||Counter-Strike OST 2000': { appId: 10, kind: 'official-steam-game', name: 'Counter-Strike' },
  'Day of Defeat||Day of Defeat Soundtrack 2005': { appId: 300, kind: 'official-steam-game', name: 'Day of Defeat: Source' },
  'Deadlock||Deadlock OST 2024': { appId: 1422450, kind: 'official-steam-game', name: 'Deadlock' },
  'Dota||Dota Underlords OST 2020': { appId: 1046930, kind: 'official-steam-game', name: 'Dota Underlords' },
  'Half-Life||Half Life Alyx OST 2020': { appId: 1310460, kind: 'official-steam-soundtrack', name: 'Half-Life: Alyx Soundtrack' },
  'Half-Life||Half_Life 2 OST 2004': { appId: 323140, kind: 'official-steam-soundtrack', name: 'Half-Life 2 Soundtrack' },
  'Half-Life||Half_Life 2_EP1_OST 2006': { appId: 323150, kind: 'official-steam-soundtrack', name: 'Half-Life 2: Episode One Soundtrack' },
  'Half-Life||Half_Life 2_EP2_OST 2007': { appId: 323160, kind: 'official-steam-soundtrack', name: 'Half-Life 2: Episode Two Soundtrack' },
  'Half-Life||Half-Life - Blue Shift OST 2001': { appId: 130, kind: 'official-steam-game', name: 'Half-Life: Blue Shift' },
  'Half-Life||Half-Life Blue Shift OST 2001': { appId: 130, kind: 'official-steam-game', name: 'Half-Life: Blue Shift' },
  'Half-Life||Half-Life 2_ Survivor OST 2006': { appId: 220, kind: 'closest-official-valve', name: 'Half-Life 2 (Survivor fallback)' },
  'Half-Life||Half-Life Opposing Force OST 1999': { appId: 50, kind: 'official-steam-game', name: 'Half-Life: Opposing Force' },
  'Half-Life||HalfLife OST 1998': { appId: 323130, kind: 'official-steam-soundtrack', name: 'Half-Life Soundtrack' },
  'Left 4 Dead||Left 4 Dead 2 Essential Soundtrack 2009': { appId: 550, kind: 'official-steam-game', name: 'Left 4 Dead 2' },
  'Left 4 Dead||Left_4_Dead_2_Soundtrack 2009': { appId: 550, kind: 'official-steam-game', name: 'Left 4 Dead 2' },
  'Left 4 Dead||Left_4_Dead_Soundtrack 2008': { appId: 500, kind: 'official-steam-game', name: 'Left 4 Dead' },
  'Portal||Portal 1 OST': { appId: 323170, kind: 'official-steam-soundtrack', name: 'Portal Soundtrack' },
  'Portal||Portal 2 OST': { appId: 323180, kind: 'official-steam-soundtrack', name: 'Portal 2 Soundtrack' },
  'Portal||Portal GLaDOS Quotes': { appId: 400, kind: 'closest-official-valve', name: 'Portal (GLaDOS Quotes)' },
  'Portal||Portal Turret Quotes': { appId: 400, kind: 'closest-official-valve', name: 'Portal (Turret Quotes)' },
  'Team Fortress||Team Fortress Classic OST 1999': { appId: 20, kind: 'official-steam-game', name: 'Team Fortress Classic' },
  'Team Fortress||The Music of Team Fortress 2 - Fight Songs OST 2017': { appId: 629330, kind: 'official-steam-soundtrack', name: 'Fight Songs: The Music of Team Fortress 2' },
  'The Orange Box||The Orange Box Soundtrack 2007': { appId: 323140, kind: 'closest-official-valve', name: 'The Orange Box (HL2 Soundtrack fallback)' }
};

function mapAlbum(game, album) {
  const key = `${game}||${album}`;
  if (ALBUM_STEAM_MAP[key]) return ALBUM_STEAM_MAP[key];
  if (album.includes('Half-Life Alyx Soundtrack (Chapter')) {
    return { appId: 1310460, kind: 'official-steam-soundtrack', name: 'Half-Life: Alyx Soundtrack' };
  }
  return null;
}

async function fetchBestSteamImage(appId) {
  const candidates = [
    `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/library_600x900.jpg`,
    `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/capsule_616x353.jpg`,
    `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/header.jpg`
  ];
  for (const url of candidates) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > 5000) return { url, buf };
      }
    } catch (_) {}
  }
  // Fallback to Steam Store API header_image
  try {
    const apiRes = await fetch(`https://store.steampowered.com/api/appdetails?appids=${appId}`);
    if (apiRes.ok) {
      const json = await apiRes.json();
      const hdr = json?.[String(appId)]?.data?.header_image;
      if (hdr) {
        const imgRes = await fetch(hdr);
        if (imgRes.ok) {
          const buf = Buffer.from(await imgRes.arrayBuffer());
          if (buf.length > 5000) return { url: hdr, buf };
        }
      }
    }
  } catch (_) {}
  return null;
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
      else reject(new Error(`wrangler exited ${code}: ${stderr.slice(-250)}`));
    });
  });
}

async function main() {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_FILE, 'utf8'));
  const tracks = manifest.tracks || [];

  // Identify albums missing artwork
  const albumMap = new Map();
  for (const tr of tracks) {
    const k = `${tr.game}||${tr.album}`;
    if (!albumMap.has(k)) {
      albumMap.set(k, { key: k, game: tr.game, album: tr.album, hasCover: Boolean(tr.coverKey), coverKey: tr.coverKey || null });
    } else if (tr.coverKey) {
      albumMap.get(k).hasCover = true;
      albumMap.get(k).coverKey = tr.coverKey;
    }
  }

  const uploadedByAppId = new Map();
  const report = [];

  for (const alb of albumMap.values()) {
    if (alb.hasCover) {
      report.push({ game: alb.game, album: alb.album, status: 'kept-existing', source: 'local-original-jpg' });
      continue;
    }
    const mapping = mapAlbum(alb.game, alb.album);
    if (!mapping) {
      report.push({ game: alb.game, album: alb.album, status: 'unmatched' });
      continue;
    }
    if (!uploadedByAppId.has(mapping.appId)) {
      const img = await fetchBestSteamImage(mapping.appId);
      if (!img) {
        console.warn(`[MISS] Steam AppID ${mapping.appId} (${mapping.name}) returned no image`);
        report.push({ game: alb.game, album: alb.album, status: 'download-failed', appId: mapping.appId });
        continue;
      }
      const localPath = path.join(COVER_CACHE_DIR, `steam-${mapping.appId}.jpg`);
      fs.writeFileSync(localPath, img.buf);
      const r2Key = `soundtracks/private/covers/steam/app-${mapping.appId}.jpg`;
      await runWrangler([
        'r2', 'object', 'put',
        `${BUCKET}/${r2Key}`,
        '--file', localPath,
        '--content-type', 'image/jpeg',
        '--remote'
      ]);
      uploadedByAppId.set(mapping.appId, { r2Key, sourceUrl: img.url, bytes: img.buf.length });
      console.log(`[OK] Uploaded official cover for AppID ${mapping.appId} (${mapping.name}) -> ${r2Key}`);
    }
    const info = uploadedByAppId.get(mapping.appId);
    alb.newCoverKey = info.r2Key;
    alb.newCoverSource = mapping.kind;
    report.push({ game: alb.game, album: alb.album, status: 'assigned', source: mapping.kind, appId: mapping.appId, r2Key: info.r2Key });
  }

  // Update manifest tracks with new cover keys (never overwriting existing covers)
  let updatedTracksCount = 0;
  for (const tr of tracks) {
    if (tr.coverKey) continue;
    const alb = albumMap.get(`${tr.game}||${tr.album}`);
    if (alb && alb.newCoverKey) {
      tr.coverKey = alb.newCoverKey;
      tr.coverSource = alb.newCoverSource;
      updatedTracksCount++;
    }
  }

  manifest.artworkUpdatedAt = Date.now();
  manifest.artworkReport = report;
  fs.writeFileSync(MANIFEST_FILE, JSON.stringify(manifest), 'utf8');

  console.log(`Updated ${updatedTracksCount} tracks across ${uploadedByAppId.size} unique Steam covers. Uploading manifest to NEWS_KV...`);
  await runWrangler([
    'kv', 'key', 'put',
    'soundtracks_private_library',
    '--path', MANIFEST_FILE,
    '--namespace-id', KV_NAMESPACE_ID,
    '--remote'
  ]);

  console.log('=== SUMMARY ===');
  const counts = {};
  for (const r of report) counts[r.status] = (counts[r.status] || 0) + 1;
  console.log(JSON.stringify({ counts, uniqueUploaded: uploadedByAppId.size, updatedTracksCount }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
