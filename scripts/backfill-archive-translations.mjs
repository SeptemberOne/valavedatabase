import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const LIVE_FILE = 'C:\\ValveDatabase\\scripts\\archive-items-live.json';
const OUT_FILE = 'C:\\ValveDatabase\\scripts\\archive-items-translated.json';
const KV_NAMESPACE_ID = '2323d09c58d24a288af36bea9400dbf4';
const WRANGLER_CMD = path.join(process.env.APPDATA || '', 'npm', 'wrangler.cmd');

function detectLanguage(text) {
  const s = String(text || '');
  const huDiacritics = (s.match(/[áéíóöőúüűÁÉÍÓÖŐÚÜŰ]/g) || []).length;
  const huWords = (s.match(/\b(és|az|egy|hogy|nem|van|volt|ezt|amely|között|szerint|vagy|már|még|által|mint|csak|után|előtt|korai|fejlesztés|változat)\b/gi) || []).length;
  const enWords = (s.match(/\b(the|and|that|with|from|this|for|was|were|which|into|early|build|game|version|project|valve|never|around|before|after)\b/gi) || []).length;
  if (huDiacritics >= 3 || huWords > enWords) return 'hu';
  return 'en';
}

async function translateChunk(text, sl, tl) {
  const trimmed = text.trim();
  if (!trimmed) return text;
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${sl}&tl=${tl}&dt=t&q=${encodeURIComponent(trimmed)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (!Array.isArray(data) || !Array.isArray(data[0])) throw new Error('Unexpected response');
  return data[0].map((seg) => (Array.isArray(seg) ? seg[0] : '')).join('');
}

async function translatePreserveFormatting(text, sl, tl) {
  const lines = String(text || '').split(/\r?\n/);
  const out = [];
  for (const line of lines) {
    if (!line.trim()) {
      out.push('');
      continue;
    }
    // Preserve leading bullet symbol if present
    const bulletMatch = line.match(/^(\s*[•\-–—*]\s+)(.*)$/);
    if (bulletMatch) {
      const translatedBody = await translateChunk(bulletMatch[2], sl, tl);
      out.push(bulletMatch[1] + translatedBody);
    } else {
      out.push(await translateChunk(line, sl, tl));
    }
  }
  return out.join('\n');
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
  const items = JSON.parse(fs.readFileSync(LIVE_FILE, 'utf8'));
  let translatedCount = 0;
  let alreadyDone = 0;
  let failedCount = 0;

  for (const it of items) {
    const hu = String(it.info || '').trim();
    const en = String(it.info_en || '').trim();
    if (hu && en && hu !== en) {
      alreadyDone++;
      continue;
    }
    const sourceText = hu || en;
    if (!sourceText) continue;
    const srcLang = detectLanguage(sourceText);
    const dstLang = srcLang === 'hu' ? 'en' : 'hu';
    try {
      const translated = await translatePreserveFormatting(sourceText, srcLang, dstLang);
      if (srcLang === 'en') {
        it.info_en = sourceText;
        it.info = translated;
      } else {
        it.info = sourceText;
        it.info_en = translated;
      }
      it.translationStatus = 'ok';
      it.translatedAt = Date.now();
      translatedCount++;
      console.log(`[OK] ${it.title} (${srcLang} -> ${dstLang})`);
    } catch (err) {
      it.translationStatus = 'pending';
      failedCount++;
      console.error(`[FAIL] ${it.title}: ${err.message}`);
    }
  }

  fs.writeFileSync(OUT_FILE, JSON.stringify(items), 'utf8');
  console.log(`Uploading updated archive_items (${items.length} items) to NEWS_KV...`);
  await runWrangler([
    'kv', 'key', 'put',
    'archive_items',
    '--path', OUT_FILE,
    '--namespace-id', KV_NAMESPACE_ID,
    '--remote'
  ]);
  console.log(JSON.stringify({ total: items.length, alreadyDone, translatedCount, failedCount }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
