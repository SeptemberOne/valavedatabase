import { ARCHIVE_SEED } from './archive-seed.js';

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'access-control-allow-headers': 'Content-Type, x-admin-pin',
};

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store, no-cache, must-revalidate',
  ...CORS_HEADERS
};

const ADMIN_JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store, no-cache, must-revalidate'
};

const ADMIN_COOKIE_NAME = 'valve_admin_session';
const ADMIN_SESSION_TTL = 86400; // 24 hours
const ADMIN_RATE_LIMIT_MAX = 5;
const ADMIN_RATE_LIMIT_WINDOW = 900; // 15 minutes

const DEFAULT_WINTER_SETTINGS = {
  snowfallEnabled: true,
  snowAccumulationEnabled: true,
  publicSnowToggleEnabled: true,
  updatedAt: 0
};

const DEFAULT_MUSIC_SETTINGS = {
  enabled: true,
  loop: true,
  updatedAt: 0,
  tracks: [
    {
      id: 'dead-of-winter',
      title: 'Dead of Winter',
      filename: 'Dead of Winter.mp3',
      source: 'static',
      url: '/audio/Dead%20of%20Winter.mp3',
      enabled: true,
      protected: true,
      createdAt: 1700000002000
    },
    {
      id: 'the-holiday-spirit',
      title: 'The Holiday Spirit',
      filename: 'The Holiday Spirit.mp3',
      source: 'static',
      url: '/audio/The%20Holiday%20Spirit.mp3',
      enabled: true,
      protected: true,
      createdAt: 1700000001000
    },
    {
      id: 'bgm-default',
      title: 'Existing BGM',
      filename: 'bgm.mp3',
      source: 'static',
      url: '/audio/bgm.mp3',
      enabled: false,
      protected: true,
      createdAt: 1700000000000
    }
  ]
};

async function getMusicSettings(env) {
  if (env && env.NEWS_KV) {
    try {
      const raw = await env.NEWS_KV.get('music_settings');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.tracks)) {
          return {
            enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
            loop: typeof parsed.loop === 'boolean' ? parsed.loop : true,
            updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
            tracks: parsed.tracks
          };
        }
      }
      await env.NEWS_KV.put('music_settings', JSON.stringify(DEFAULT_MUSIC_SETTINGS));
      return {
        ...DEFAULT_MUSIC_SETTINGS,
        tracks: DEFAULT_MUSIC_SETTINGS.tracks.map((t) => ({ ...t }))
      };
    } catch (_) {}
  }
  return {
    ...DEFAULT_MUSIC_SETTINGS,
    tracks: DEFAULT_MUSIC_SETTINGS.tracks.map((t) => ({ ...t }))
  };
}

function buildPublicMusicPayload(settings) {
  const tracks = Array.isArray(settings.tracks) ? settings.tracks : [];
  const playlist = tracks.filter((t) => t && t.enabled);
  return {
    enabled: Boolean(settings.enabled),
    loop: Boolean(settings.loop),
    updatedAt: settings.updatedAt || 0,
    tracks,
    playlist
  };
}

async function getComicsLibrary(env) {
  if (env && env.NEWS_KV) {
    try {
      const raw = await env.NEWS_KV.get('comics_library');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (_) {}
  }
  return [];
}

async function getSoundtracksLibrary(env) {
  if (env && env.NEWS_KV) {
    try {
      const raw = await env.NEWS_KV.get('soundtracks_library');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (_) {}
  }
  return [];
}

async function getPrivateSoundtracksLibrary(env) {
  if (env && env.NEWS_KV) {
    try {
      const raw = await env.NEWS_KV.get('soundtracks_private_library');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.tracks)) return parsed;
      }
    } catch (_) {}
  }
  return { importedAt: null, summary: null, duplicateFolders: [], tracks: [], artworks: [] };
}

function sortSoundtracksList(tracks) {
  return [...tracks].sort((a, b) => {
    const ga = String(a.game || '').localeCompare(String(b.game || ''), undefined, { sensitivity: 'base' });
    if (ga !== 0) return ga;
    const aa = String(a.album || '').localeCompare(String(b.album || ''), undefined, { sensitivity: 'base' });
    if (aa !== 0) return aa;
    const oa = typeof a.order === 'number' ? a.order : 999999;
    const ob = typeof b.order === 'number' ? b.order : 999999;
    if (oa !== ob) return oa - ob;
    return (a.createdAt || 0) - (b.createdAt || 0);
  });
}

function sanitizeComicFileExt(filename) {
  const lower = String(filename || '').toLowerCase();
  if (lower.endsWith('.cbz')) return 'cbz';
  if (lower.endsWith('.cbr')) return 'cbr';
  return null;
}

function sanitizeCoverExt(filename, mimeType) {
  const lower = String(filename || '').toLowerCase();
  const mime = String(mimeType || '').toLowerCase();
  if (lower.endsWith('.webp') || mime === 'image/webp') return { ext: 'webp', contentType: 'image/webp' };
  if (lower.endsWith('.png') || mime === 'image/png') return { ext: 'png', contentType: 'image/png' };
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg') || mime === 'image/jpeg') return { ext: 'jpg', contentType: 'image/jpeg' };
  return null;
}

function sortComicsList(comics) {
  return [...comics].sort((a, b) => {
    const oa = typeof a.order === 'number' ? a.order : 999999;
    const ob = typeof b.order === 'number' ? b.order : 999999;
    if (oa !== ob) return oa - ob;
    return (b.createdAt || 0) - (a.createdAt || 0);
  });
}

async function streamR2Object(bucket, r2Key, request, fallbackContentType, cacheControl) {
  const rangeHeader = request.headers.get('range');
  let object;
  try {
    object = rangeHeader
      ? await bucket.get(r2Key, { range: request.headers })
      : await bucket.get(r2Key);
  } catch (_) {
    object = await bucket.get(r2Key);
  }
  if (!object) {
    return new Response('Not found', { status: 404 });
  }
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  if (!headers.get('content-type')) headers.set('content-type', fallbackContentType);
  headers.set('etag', object.httpEtag);
  headers.set('accept-ranges', 'bytes');
  headers.set('cache-control', cacheControl);
  headers.set('access-control-allow-origin', '*');

  if (object.range && rangeHeader) {
    const offset = object.range.offset ?? 0;
    const length = object.range.length ?? object.size;
    const end = offset + length - 1;
    headers.set('content-range', `bytes ${offset}-${end}/${object.size}`);
    headers.set('content-length', String(length));
    return new Response(request.method === 'HEAD' ? null : object.body, {
      status: 206,
      headers
    });
  }
  headers.set('content-length', String(object.size));
  return new Response(request.method === 'HEAD' ? null : object.body, {
    status: 200,
    headers
  });
}

const PROTECTED_SYSTEM_CATEGORY = {
  id: 'all',
  name: 'Összes',
  name_en: 'All',
  icon: '🌐',
  system: true
};

const DEFAULT_ARCHIVE_CATEGORIES = [
  { id: 'Half-Life', name: 'Half-Life', icon: '☢️' },
  { id: 'Counter-Strike', name: 'Counter-Strike', icon: '💣' },
  { id: 'Steam2 Teraleak', name: 'Steam2 Teraleak', icon: '💾' },
  { id: 'Portal', name: 'Portal', icon: '🌀' },
  { id: 'Left 4 Dead', name: 'Left 4 Dead', icon: '🧟' },
  { id: 'Team Fortress', name: 'Team Fortress', icon: '🎯' },
  { id: 'Dota 2', name: 'Dota 2', icon: '🛡️' },
  { id: 'Deadlock', name: 'Deadlock', icon: '⚡' },
  { id: 'Eszközök', name: 'Eszközök', name_en: 'Tools', icon: '🛠️' },
  { id: 'Média & Könyv', name: 'Média & Könyvek', name_en: 'Media & Books', icon: '📚' }
];

function slugifyCategoryId(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function isReservedCategoryId(id) {
  const norm = String(id || '').trim().toLowerCase();
  return norm === 'all' || norm === 'osszes' || norm === 'összes';
}

async function getArchiveCategories(env) {
  if (env && env.NEWS_KV) {
    try {
      const raw = await env.NEWS_KV.get('archive_categories');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
      await env.NEWS_KV.put('archive_categories', JSON.stringify(DEFAULT_ARCHIVE_CATEGORIES));
      return DEFAULT_ARCHIVE_CATEGORIES;
    } catch (_) {}
  }
  return DEFAULT_ARCHIVE_CATEGORIES;
}

function getCategoryDefaultIcon(category) {
  switch (category) {
    case 'Eszközök': return 'https://img.icons8.com/fluency/48/maintenance.png';
    case 'Média & Könyv': return 'https://img.icons8.com/fluency/48/book.png';
    case 'Steam2 Teraleak': return 'https://img.icons8.com/fluency/48/database.png';
    default: return 'https://img.icons8.com/fluency/48/xbox-controller--v1.png';
  }
}

function validateHttpUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') ? parsed.href : null;
  } catch (_) {
    return null;
  }
}

function normalizeHexColor(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(s)) {
    return ('#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toLowerCase();
  }
  return null;
}

function deriveTitleFromDossier(info, category) {
  const firstLine = String(info || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.length > 0) || '';
  if (!firstLine) return `${category} Archive Entry`;
  if (firstLine.length <= 76) return firstLine;
  const cut = firstLine.slice(0, 72);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > 35 ? cut.slice(0, lastSpace) : cut) + '…';
}

function extractYearFromText(text) {
  const match = String(text || '').match(/\b(199\d|20[0-2]\d)\b/);
  return match ? match[1] : '';
}

function detectDossierLanguage(text) {
  const s = String(text || '');
  const huDiacritics = (s.match(/[áéíóöőúüűÁÉÍÓÖŐÚÜŰ]/g) || []).length;
  const huWords = (s.match(/\b(és|az|egy|hogy|nem|van|volt|ezt|amely|között|szerint|vagy|már|még|által|mint|csak|után|előtt|korai|fejlesztés|változat)\b/gi) || []).length;
  const enWords = (s.match(/\b(the|and|that|with|from|this|for|was|were|which|into|early|build|game|version|project|valve|never|around|before|after)\b/gi) || []).length;
  if (huDiacritics >= 3 || huWords > enWords) return 'hu';
  return 'en';
}

async function translateDossierChunk(text, sl, tl) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return text;
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${sl}&tl=${tl}&dt=t&q=${encodeURIComponent(trimmed)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (!Array.isArray(data) || !Array.isArray(data[0])) throw new Error('Invalid translate response');
  return data[0].map((seg) => (Array.isArray(seg) ? seg[0] : '')).join('');
}

async function autoTranslateDossier(text) {
  const srcLang = detectDossierLanguage(text);
  const dstLang = srcLang === 'hu' ? 'en' : 'hu';
  try {
    const lines = String(text || '').split(/\r?\n/);
    const out = [];
    for (const line of lines) {
      if (!line.trim()) {
        out.push('');
        continue;
      }
      const bullet = line.match(/^(\s*[•\-–—*]\s+)(.*)$/);
      if (bullet) {
        out.push(bullet[1] + await translateDossierChunk(bullet[2], srcLang, dstLang));
      } else {
        out.push(await translateDossierChunk(line, srcLang, dstLang));
      }
    }
    const translated = out.join('\n');
    return {
      ok: true,
      srcLang,
      info: srcLang === 'hu' ? text : translated,
      info_en: srcLang === 'en' ? text : translated
    };
  } catch (err) {
    return {
      ok: false,
      srcLang,
      error: err && err.message ? err.message : 'Translation failed',
      info: srcLang === 'hu' ? text : text,
      info_en: srcLang === 'en' ? text : text
    };
  }
}

function computeArchiveCounts(items, categoriesList) {
  const cats = Array.isArray(categoriesList) ? categoriesList : DEFAULT_ARCHIVE_CATEGORIES;
  const counts = {};
  cats.forEach((c) => {
    if (c && c.id && c.id !== 'all') counts[c.id] = 0;
  });

  items.forEach((item) => {
    if (!item) return;
    if (item.category && Object.prototype.hasOwnProperty.call(counts, item.category)) {
      counts[item.category] += 1;
    }
    if (item.subCategory === 'Steam2 Teraleak' && item.category !== 'Steam2 Teraleak' && Object.prototype.hasOwnProperty.call(counts, 'Steam2 Teraleak')) {
      counts['Steam2 Teraleak'] += 1;
    }
  });

  return {
    total: items.length,
    categories: counts
  };
}

async function getArchiveItems(env) {
  if (env && env.NEWS_KV) {
    try {
      const raw = await env.NEWS_KV.get('archive_items');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
      // One-time safe migration from ARCHIVE_SEED if KV key does not exist yet
      await env.NEWS_KV.put('archive_items', JSON.stringify(ARCHIVE_SEED));
      return ARCHIVE_SEED;
    } catch (_) {}
  }
  return ARCHIVE_SEED;
}

function parseCookies(request) {
  const header = request.headers.get('cookie') || '';
  const cookies = {};
  header.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx > -1) {
      const key = part.slice(0, idx).trim();
      const val = part.slice(idx + 1).trim();
      if (key) cookies[key] = decodeURIComponent(val);
    }
  });
  return cookies;
}

async function constantTimeEqual(a, b) {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(String(a || ''))),
    crypto.subtle.digest('SHA-256', enc.encode(String(b || '')))
  ]);
  const ba = new Uint8Array(ha);
  const bb = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < ba.length; i++) {
    diff |= ba[i] ^ bb[i];
  }
  return diff === 0;
}

function generateSessionToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function buildSessionCookie(token, maxAge, isHttps) {
  const parts = [
    `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

async function verifyAdminSession(request, env) {
  if (!env || !env.NEWS_KV) return null;
  const cookies = parseCookies(request);
  const token = cookies[ADMIN_COOKIE_NAME];
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;

  const raw = await env.NEWS_KV.get(`admin_session:${token}`);
  if (!raw) return null;
  try {
    const session = JSON.parse(raw);
    if (!session || typeof session.expiresAt !== 'number' || session.expiresAt <= Date.now()) {
      await env.NEWS_KV.delete(`admin_session:${token}`);
      return null;
    }
    return { token, session };
  } catch (_) {
    return null;
  }
}

async function getWinterSettings(env) {
  if (env && env.NEWS_KV) {
    try {
      const raw = await env.NEWS_KV.get('winter_settings');
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          snowfallEnabled: typeof parsed.snowfallEnabled === 'boolean' ? parsed.snowfallEnabled : DEFAULT_WINTER_SETTINGS.snowfallEnabled,
          snowAccumulationEnabled: typeof parsed.snowAccumulationEnabled === 'boolean' ? parsed.snowAccumulationEnabled : DEFAULT_WINTER_SETTINGS.snowAccumulationEnabled,
          publicSnowToggleEnabled: typeof parsed.publicSnowToggleEnabled === 'boolean' ? parsed.publicSnowToggleEnabled : DEFAULT_WINTER_SETTINGS.publicSnowToggleEnabled,
          updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0
        };
      }
    } catch (_) {}
  }
  return { ...DEFAULT_WINTER_SETTINGS };
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const pathname = url.pathname.toLowerCase();

    // 0. BLOCK SENSITIVE DOTFILES & INTERNAL SOURCE/CONFIG FILES
    if (
      pathname.startsWith('/.') ||
      pathname === '/worker.js' ||
      pathname === '/wrangler.toml' ||
      pathname === '/archive-seed.js' ||
      pathname.endsWith('.backup')
    ) {
      return new Response('Not Found', { status: 404 });
    }

    // 1. HARDCODED ADS.TXT OVERRIDE FOR GOOGLE CRAWLER & ADSENSET
    if (pathname === '/ads.txt' || pathname.endsWith('/ads.txt')) {
      return new Response('google.com, pub-2562283179698931, DIRECT, f08c47fec0942fa0\n', {
        status: 200,
        headers: { 
          'content-type': 'text/plain; charset=utf-8',
          'cache-control': 'public, max-age=3600',
          'access-control-allow-origin': '*'
        }
      });
    }

    // 2. NEWS API ENDPOINTS (/api/news)
    if (pathname === '/api/news') {
      // CORS Preflight
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }

      const adminPin = (env && env.ADMIN_PIN) || 'valve2026';

      // GET /api/news: Return all saved news articles from KV
      if (request.method === 'GET') {
        try {
          let articles = [];
          if (env && env.NEWS_KV) {
            const raw = await env.NEWS_KV.get('articles');
            if (raw) {
              articles = JSON.parse(raw);
            }
          }
          return new Response(JSON.stringify(articles), {
            status: 200,
            headers: JSON_HEADERS
          });
        } catch (err) {
          return new Response(JSON.stringify({ error: 'Failed to read news', details: err.message }), {
            status: 500,
            headers: JSON_HEADERS
          });
        }
      }

      // POST /api/news: Add a new article (protected by Admin PIN)
      if (request.method === 'POST') {
        try {
          const body = await request.json();
          const providedPin = (body.pin || request.headers.get('x-admin-pin') || '').trim();

          if (providedPin !== adminPin) {
            return new Response(JSON.stringify({ error: 'Invalid Admin PIN' }), {
              status: 401,
              headers: JSON_HEADERS
            });
          }

          if (!body.title || !body.title.trim()) {
            return new Response(JSON.stringify({ error: 'Article title is required' }), {
              status: 400,
              headers: JSON_HEADERS
            });
          }
          if (!body.image || !body.image.trim()) {
            return new Response(JSON.stringify({ error: 'Article image URL is required' }), {
              status: 400,
              headers: JSON_HEADERS
            });
          }

          const newArticle = {
            id: 'news-' + Date.now(),
            title: body.title.trim(),
            title_en: (body.title_en || body.title).trim(),
            date: (body.date || '').trim(),
            date_en: (body.date_en || body.date || '').trim(),
            tag: (body.tag || 'Valve').trim(),
            tag_en: (body.tag_en || body.tag || 'Valve').trim(),
            image: body.image.trim(),
            url: (body.url || '#').trim(),
            desc: (body.desc || '').trim(),
            desc_en: (body.desc_en || body.desc || '').trim(),
            createdAt: Date.now()
          };

          let articles = [];
          if (env && env.NEWS_KV) {
            const raw = await env.NEWS_KV.get('articles');
            if (raw) {
              articles = JSON.parse(raw);
            }
          }

          articles.unshift(newArticle);

          if (env && env.NEWS_KV) {
            await env.NEWS_KV.put('articles', JSON.stringify(articles));
          }

          return new Response(JSON.stringify({ success: true, article: newArticle, articles }), {
            status: 201,
            headers: JSON_HEADERS
          });
        } catch (err) {
          return new Response(JSON.stringify({ error: 'Failed to save news', details: err.message }), {
            status: 500,
            headers: JSON_HEADERS
          });
        }
      }

      // DELETE /api/news: Delete an article by ID (protected by Admin PIN)
      if (request.method === 'DELETE') {
        try {
          const providedPin = (request.headers.get('x-admin-pin') || url.searchParams.get('pin') || '').trim();

          if (providedPin !== adminPin) {
            return new Response(JSON.stringify({ error: 'Invalid Admin PIN' }), {
              status: 401,
              headers: JSON_HEADERS
            });
          }

          const idToDelete = url.searchParams.get('id');
          if (!idToDelete) {
            return new Response(JSON.stringify({ error: 'Missing article id parameter' }), {
              status: 400,
              headers: JSON_HEADERS
            });
          }

          let articles = [];
          if (env && env.NEWS_KV) {
            const raw = await env.NEWS_KV.get('articles');
            if (raw) {
              articles = JSON.parse(raw);
            }
          }

          articles = articles.filter(a => a.id !== idToDelete);

          if (env && env.NEWS_KV) {
            await env.NEWS_KV.put('articles', JSON.stringify(articles));
          }

          return new Response(JSON.stringify({ success: true, deleted: idToDelete, articles }), {
            status: 200,
            headers: JSON_HEADERS
          });
        } catch (err) {
          return new Response(JSON.stringify({ error: 'Failed to delete news', details: err.message }), {
            status: 500,
            headers: JSON_HEADERS
          });
        }
      }

      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: JSON_HEADERS
      });
    }

    // 3. HIGH SCORE API ENDPOINTS (/api/highscore)
    if (pathname === '/api/highscore') {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }

      // GET /api/highscore: Return current global high score
      if (request.method === 'GET') {
        try {
          let score = 14520;
          if (env && env.NEWS_KV) {
            const stored = await env.NEWS_KV.get('highscore');
            if (stored !== null) {
              score = parseInt(stored, 10) || 0;
            } else {
              await env.NEWS_KV.put('highscore', '14520');
            }
          }
          return new Response(JSON.stringify({ highscore: score }), {
            status: 200,
            headers: JSON_HEADERS
          });
        } catch (err) {
          return new Response(JSON.stringify({ error: 'Failed to read highscore', highscore: 14520 }), {
            status: 500,
            headers: JSON_HEADERS
          });
        }
      }

      // POST /api/highscore: Submit a new score, update if higher
      if (request.method === 'POST') {
        try {
          const body = await request.json();
          const submittedScore = parseInt(body.score, 10);

          if (isNaN(submittedScore) || submittedScore < 0 || submittedScore > 1000000) {
            return new Response(JSON.stringify({ error: 'Invalid score value' }), {
              status: 400,
              headers: JSON_HEADERS
            });
          }

          let currentBest = 14520;
          if (env && env.NEWS_KV) {
            const stored = await env.NEWS_KV.get('highscore');
            if (stored !== null) {
              currentBest = parseInt(stored, 10) || 0;
            }
          }

          let isNewRecord = false;
          if (submittedScore > currentBest) {
            currentBest = submittedScore;
            isNewRecord = true;
            if (env && env.NEWS_KV) {
              await env.NEWS_KV.put('highscore', currentBest.toString());
            }
          }

          return new Response(JSON.stringify({ success: true, highscore: currentBest, isNewRecord }), {
            status: 200,
            headers: JSON_HEADERS
          });
        } catch (err) {
          return new Response(JSON.stringify({ error: 'Failed to update highscore', details: err.message }), {
            status: 500,
            headers: JSON_HEADERS
          });
        }
      }

      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: JSON_HEADERS
      });
    }

    // 3b. MULTI-GAME HIGH SCORE API (/api/minigames/highscore?game=<id>)
    if (pathname === '/api/minigames/highscore') {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }
      const gameParam = (url.searchParams.get('game') || 'sector17-sled').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'sector17-sled';
      if (request.method === 'GET') {
        try {
          let map = {};
          if (env && env.NEWS_KV) {
            const raw = await env.NEWS_KV.get('minigame_highscores');
            if (raw) { try { map = JSON.parse(raw) || {}; } catch (_) {} }
          }
          return new Response(JSON.stringify({ game: gameParam, highscore: parseInt(map[gameParam], 10) || 0 }), {
            status: 200,
            headers: JSON_HEADERS
          });
        } catch (err) {
          return new Response(JSON.stringify({ error: 'Failed to read highscore', game: gameParam, highscore: 0 }), {
            status: 500,
            headers: JSON_HEADERS
          });
        }
      }
      if (request.method === 'POST') {
        try {
          const body = await request.json();
          const gameId = (String(body.game || gameParam)).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'sector17-sled';
          const score = parseInt(body.score, 10);
          if (isNaN(score) || score < 0 || score > 2000000) {
            return new Response(JSON.stringify({ error: 'Invalid score value' }), {
              status: 400,
              headers: JSON_HEADERS
            });
          }
          let map = {};
          if (env && env.NEWS_KV) {
            const raw = await env.NEWS_KV.get('minigame_highscores');
            if (raw) { try { map = JSON.parse(raw) || {}; } catch (_) {} }
          }
          let currentBest = parseInt(map[gameId], 10) || 0;
          let isNewRecord = false;
          if (score > currentBest) {
            currentBest = score;
            map[gameId] = currentBest;
            isNewRecord = true;
            if (env && env.NEWS_KV) {
              await env.NEWS_KV.put('minigame_highscores', JSON.stringify(map));
            }
          }
          return new Response(JSON.stringify({ success: true, game: gameId, highscore: currentBest, isNewRecord }), {
            status: 200,
            headers: JSON_HEADERS
          });
        } catch (err) {
          return new Response(JSON.stringify({ error: 'Failed to save highscore' }), {
            status: 500,
            headers: JSON_HEADERS
          });
        }
      }
      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: JSON_HEADERS
      });
    }

    // 3c. REUSABLE MINI-GAME TOP 10 LEADERBOARD API (/api/minigames/leaderboard?game=<id>)
    if (pathname === '/api/minigames/leaderboard') {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }
      const sanitizeGameId = (raw) => String(raw || 'sector17-sled').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'sector17-sled';
      const MAX_ENTRIES = 10;
      const MAX_SCORE = 500000;
      const LB_RL_MAX = 6;
      const LB_RL_WINDOW = 60; // seconds

      const sortEntries = (list) => [...list].sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return (a.ts || 0) - (b.ts || 0);
      }).slice(0, MAX_ENTRIES);

      if (request.method === 'GET') {
        const gameId = sanitizeGameId(url.searchParams.get('game'));
        try {
          let map = {};
          if (env && env.NEWS_KV) {
            const raw = await env.NEWS_KV.get('minigame_leaderboards');
            if (raw) { try { map = JSON.parse(raw) || {}; } catch (_) {} }
          }
          const entries = Array.isArray(map[gameId]) ? sortEntries(map[gameId]) : [];
          return new Response(JSON.stringify({ game: gameId, entries }), {
            status: 200,
            headers: JSON_HEADERS
          });
        } catch (_) {
          return new Response(JSON.stringify({ error: 'Failed to load leaderboard', game: gameId, entries: [] }), {
            status: 500,
            headers: JSON_HEADERS
          });
        }
      }

      if (request.method === 'POST') {
        if (!env || !env.NEWS_KV) {
          return new Response(JSON.stringify({ error: 'Storage backend unavailable' }), {
            status: 503,
            headers: JSON_HEADERS
          });
        }

        // Per-IP rate limit to deter spam
        const clientIp = (request.headers.get('cf-connecting-ip') || 'local').replace(/[^a-zA-Z0-9_.:-]/g, '_');
        const rlKey = `lb_rl:${clientIp}`;
        let rl = { count: 0, resetAt: Date.now() + LB_RL_WINDOW * 1000 };
        try {
          const rawRl = await env.NEWS_KV.get(rlKey);
          if (rawRl) {
            const parsedRl = JSON.parse(rawRl);
            if (parsedRl && parsedRl.resetAt > Date.now()) rl = parsedRl;
          }
        } catch (_) {}
        if (rl.count >= LB_RL_MAX) {
          return new Response(JSON.stringify({ error: 'Too many submissions. Please wait a minute and try again.' }), {
            status: 429,
            headers: JSON_HEADERS
          });
        }

        let body = {};
        try {
          body = await request.json();
        } catch (_) {
          return new Response(JSON.stringify({ error: 'Invalid JSON payload' }), {
            status: 400,
            headers: JSON_HEADERS
          });
        }

        const gameId = sanitizeGameId(body.game || url.searchParams.get('game'));
        const score = parseInt(body.score, 10);
        const rawNick = typeof body.nickname === 'string' ? body.nickname.trim().replace(/\s+/g, ' ') : '';

        if (isNaN(score) || score <= 0 || score > MAX_SCORE) {
          return new Response(JSON.stringify({ error: 'Invalid score value.' }), {
            status: 400,
            headers: JSON_HEADERS
          });
        }
        if (rawNick.length < 2 || rawNick.length > 18) {
          return new Response(JSON.stringify({ error: 'Nickname must be between 2 and 18 characters.' }), {
            status: 400,
            headers: JSON_HEADERS
          });
        }
        if (!/^[\p{L}\p{N} _.\-]+$/u.test(rawNick)) {
          return new Response(JSON.stringify({ error: 'Nickname may only contain letters, numbers, spaces, hyphens, dots, or underscores.' }), {
            status: 400,
            headers: JSON_HEADERS
          });
        }

        rl.count += 1;
        await env.NEWS_KV.put(rlKey, JSON.stringify(rl), { expirationTtl: LB_RL_WINDOW });

        let map = {};
        const raw = await env.NEWS_KV.get('minigame_leaderboards');
        if (raw) { try { map = JSON.parse(raw) || {}; } catch (_) {} }
        const current = Array.isArray(map[gameId]) ? sortEntries(map[gameId]) : [];

        // Check Top 10 qualification
        const lowestTop = current.length >= MAX_ENTRIES ? current[current.length - 1].score : -1;
        if (current.length >= MAX_ENTRIES && score <= lowestTop) {
          return new Response(JSON.stringify({ error: 'Score does not qualify for the Top 10.', qualifies: false, entries: current }), {
            status: 409,
            headers: JSON_HEADERS
          });
        }

        // Duplicate submission guard (same nickname + score within 60 seconds)
        const now = Date.now();
        const dup = current.find((e) =>
          e &&
          String(e.nickname || '').toLowerCase() === rawNick.toLowerCase() &&
          e.score === score &&
          typeof e.ts === 'number' &&
          (now - e.ts) < 60000
        );
        if (dup) {
          return new Response(JSON.stringify({ success: true, duplicate: true, entryId: dup.id, game: gameId, entries: current }), {
            status: 200,
            headers: JSON_HEADERS
          });
        }

        const newEntry = {
          id: `lb-${now}-${Math.random().toString(36).slice(2, 7)}`,
          nickname: rawNick,
          score,
          date: new Date(now).toISOString().slice(0, 10),
          ts: now
        };
        const nextEntries = sortEntries([...current, newEntry]);
        map[gameId] = nextEntries;
        await env.NEWS_KV.put('minigame_leaderboards', JSON.stringify(map));

        // Keep minigame_highscores in sync without lowering historical best
        try {
          let hsMap = {};
          const hsRaw = await env.NEWS_KV.get('minigame_highscores');
          if (hsRaw) { try { hsMap = JSON.parse(hsRaw) || {}; } catch (_) {} }
          const prevBest = parseInt(hsMap[gameId], 10) || 0;
          if (score > prevBest) {
            hsMap[gameId] = score;
            await env.NEWS_KV.put('minigame_highscores', JSON.stringify(hsMap));
          }
        } catch (_) {}

        return new Response(JSON.stringify({
          success: true,
          qualifies: true,
          entryId: newEntry.id,
          game: gameId,
          entries: nextEntries
        }), {
          status: 201,
          headers: JSON_HEADERS
        });
      }

      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: JSON_HEADERS
      });
    }

    // 4. VISITORS API ENDPOINTS (/api/visitors)
    if (pathname === '/api/visitors') {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }

      // GET /api/visitors: Return current visitor count
      if (request.method === 'GET') {
        try {
          let count = 1006;
          if (env && env.NEWS_KV) {
            const stored = await env.NEWS_KV.get('visitors');
            if (stored !== null) {
              count = parseInt(stored, 10) || 1006;
            } else {
              await env.NEWS_KV.put('visitors', '1006');
            }
          }
          return new Response(JSON.stringify({ visitors: count }), {
            status: 200,
            headers: JSON_HEADERS
          });
        } catch (err) {
          return new Response(JSON.stringify({ error: 'Failed to read visitors', visitors: 1006 }), {
            status: 500,
            headers: JSON_HEADERS
          });
        }
      }

      // POST /api/visitors: Increment visitor count for a new session
      if (request.method === 'POST') {
        try {
          let count = 1006;
          if (env && env.NEWS_KV) {
            const stored = await env.NEWS_KV.get('visitors');
            if (stored !== null) {
              count = parseInt(stored, 10) || 1006;
            }
            count += 1;
            await env.NEWS_KV.put('visitors', count.toString());
          }
          return new Response(JSON.stringify({ success: true, visitors: count }), {
            status: 200,
            headers: JSON_HEADERS
          });
        } catch (err) {
          return new Response(JSON.stringify({ error: 'Failed to increment visitors', details: err.message }), {
            status: 500,
            headers: JSON_HEADERS
          });
        }
      }

      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: JSON_HEADERS
      });
    }

    // 5. GABEN SANCTUM HITS API ENDPOINTS (/api/gaben)
    if (pathname === '/api/gaben') {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }

      // GET /api/gaben: Return current global GabeN hits count
      if (request.method === 'GET') {
        try {
          let hits = 116;
          if (env && env.NEWS_KV) {
            const stored = await env.NEWS_KV.get('gaben_hits');
            if (stored !== null) {
              hits = parseInt(stored, 10) || 116;
            } else {
              await env.NEWS_KV.put('gaben_hits', '116');
            }
          }
          return new Response(JSON.stringify({ hits }), {
            status: 200,
            headers: JSON_HEADERS
          });
        } catch (err) {
          return new Response(JSON.stringify({ error: 'Failed to read hits', hits: 116 }), {
            status: 500,
            headers: JSON_HEADERS
          });
        }
      }

      // POST /api/gaben: Increment GabeN hits count (supports delta for batched clicks)
      if (request.method === 'POST') {
        try {
          let delta = 1;
          try {
            const body = await request.json();
            if (body && typeof body.delta === 'number') {
              delta = Math.max(1, Math.min(100, Math.floor(body.delta)));
            }
          } catch (_) {}

          let hits = 116;
          if (env && env.NEWS_KV) {
            const stored = await env.NEWS_KV.get('gaben_hits');
            if (stored !== null) {
              hits = parseInt(stored, 10) || 116;
            }
            hits += delta;
            await env.NEWS_KV.put('gaben_hits', hits.toString());
          }
          return new Response(JSON.stringify({ success: true, hits }), {
            status: 200,
            headers: JSON_HEADERS
          });
        } catch (err) {
          return new Response(JSON.stringify({ error: 'Failed to increment hits', details: err.message }), {
            status: 500,
            headers: JSON_HEADERS
          });
        }
      }

      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: JSON_HEADERS
      });
    }

    // 6. DOWNLOAD COUNTERS API ENDPOINTS (/api/downloads)
    if (pathname === '/api/downloads') {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }

      // GET /api/downloads: Return all download counts (or single if ?id=...)
      if (request.method === 'GET') {
        try {
          let counts = {};
          if (env && env.NEWS_KV) {
            const raw = await env.NEWS_KV.get('download_counts');
            if (raw) {
              try { counts = JSON.parse(raw) || {}; } catch (_) {}
            }
          }
          const singleId = url.searchParams.get('id');
          if (singleId) {
            return new Response(JSON.stringify({ id: singleId, count: counts[singleId] || 0 }), {
              status: 200,
              headers: JSON_HEADERS
            });
          }
          return new Response(JSON.stringify({ downloads: counts }), {
            status: 200,
            headers: JSON_HEADERS
          });
        } catch (err) {
          return new Response(JSON.stringify({ error: 'Failed to read downloads', details: err.message, downloads: {} }), {
            status: 500,
            headers: JSON_HEADERS
          });
        }
      }

      // POST /api/downloads: Increment download count for an item { id: "..." }
      if (request.method === 'POST') {
        try {
          let id = '';
          try {
            const body = await request.json();
            id = (body && body.id ? String(body.id) : '').trim();
          } catch (_) {}

          if (!id) {
            id = (url.searchParams.get('id') || '').trim();
          }

          if (!id) {
            return new Response(JSON.stringify({ error: 'Item id is required' }), {
              status: 400,
              headers: JSON_HEADERS
            });
          }

          // Sanitize key (safe alphanumeric + underscores/hyphens, max 100 chars)
          const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100);

          let counts = {};
          let newCount = 1;
          if (env && env.NEWS_KV) {
            const raw = await env.NEWS_KV.get('download_counts');
            if (raw) {
              try { counts = JSON.parse(raw) || {}; } catch (_) {}
            }
            newCount = (parseInt(counts[safeId], 10) || 0) + 1;
            counts[safeId] = newCount;
            await env.NEWS_KV.put('download_counts', JSON.stringify(counts));
          }

          return new Response(JSON.stringify({ success: true, id: safeId, count: newCount, downloads: counts }), {
            status: 200,
            headers: JSON_HEADERS
          });
        } catch (err) {
          return new Response(JSON.stringify({ error: 'Failed to increment download count', details: err.message }), {
            status: 500,
            headers: JSON_HEADERS
          });
        }
      }

      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: JSON_HEADERS
      });
    }

    // 6.5 PUBLIC WINTER SETTINGS ENDPOINT (/api/winter-settings)
    if (pathname === '/api/winter-settings') {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }
      if (request.method === 'GET') {
        const settings = await getWinterSettings(env);
        return new Response(JSON.stringify(settings), {
          status: 200,
          headers: JSON_HEADERS
        });
      }
      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: JSON_HEADERS
      });
    }

    // 6.5b PUBLIC MUSIC SETTINGS & R2 STREAMING (/api/music, /api/music/file/*)
    if (pathname === '/api/music') {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }
      if (request.method === 'GET') {
        const settings = await getMusicSettings(env);
        return new Response(JSON.stringify(buildPublicMusicPayload(settings)), {
          status: 200,
          headers: JSON_HEADERS
        });
      }
      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: JSON_HEADERS
      });
    }

    if (pathname.startsWith('/api/music/file/')) {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method not allowed', { status: 405 });
      }
      if (!env || !env.MUSIC_BUCKET) {
        return new Response('Music storage unavailable', { status: 503 });
      }
      const rawKey = decodeURIComponent(url.pathname.slice('/api/music/file/'.length));
      if (!/^[a-zA-Z0-9._-]+$/.test(rawKey) || rawKey.includes('..')) {
        return new Response('Invalid file key', { status: 400 });
      }
      const r2Key = `tracks/${rawKey}`;
      const rangeHeader = request.headers.get('range');
      let object;
      try {
        if (rangeHeader) {
          object = await env.MUSIC_BUCKET.get(r2Key, { range: request.headers });
        } else {
          object = await env.MUSIC_BUCKET.get(r2Key);
        }
      } catch (_) {
        object = await env.MUSIC_BUCKET.get(r2Key);
      }
      if (!object) {
        return new Response('Audio file not found', { status: 404 });
      }
      const headers = new Headers();
      object.writeHttpMetadata(headers);
      if (!headers.get('content-type')) headers.set('content-type', 'audio/mpeg');
      headers.set('etag', object.httpEtag);
      headers.set('accept-ranges', 'bytes');
      headers.set('cache-control', 'public, max-age=86400');
      headers.set('access-control-allow-origin', '*');

      if (object.range && rangeHeader) {
        const offset = object.range.offset ?? 0;
        const length = object.range.length ?? object.size;
        const end = offset + length - 1;
        headers.set('content-range', `bytes ${offset}-${end}/${object.size}`);
        headers.set('content-length', String(length));
        return new Response(request.method === 'HEAD' ? null : object.body, {
          status: 206,
          headers
        });
      }
      headers.set('content-length', String(object.size));
      return new Response(request.method === 'HEAD' ? null : object.body, {
        status: 200,
        headers
      });
    }

    // 6.5c ADMIN MUSIC MANAGEMENT API (/api/admin/music, /api/admin/music/upload)
    if (pathname === '/api/admin/music') {
      const verified = await verifyAdminSession(request, env);
      if (!verified) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: ADMIN_JSON_HEADERS
        });
      }
      if (!env || !env.NEWS_KV) {
        return new Response(JSON.stringify({ error: 'Storage backend unavailable' }), {
          status: 503,
          headers: ADMIN_JSON_HEADERS
        });
      }

      if (request.method === 'GET') {
        const settings = await getMusicSettings(env);
        return new Response(JSON.stringify(buildPublicMusicPayload(settings)), {
          status: 200,
          headers: ADMIN_JSON_HEADERS
        });
      }

      if (request.method === 'PUT') {
        let body = {};
        try {
          body = await request.json();
        } catch (_) {
          return new Response(JSON.stringify({ error: 'Invalid JSON payload' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }

        const current = await getMusicSettings(env);
        const nextEnabled = typeof body.enabled === 'boolean' ? body.enabled : current.enabled;
        const nextLoop = typeof body.loop === 'boolean' ? body.loop : current.loop;

        let nextTracks = current.tracks.map((t) => ({ ...t }));
        if (Array.isArray(body.tracks)) {
          const enabledMap = new Map();
          const orderList = [];
          body.tracks.forEach((entry) => {
            if (entry && typeof entry.id === 'string') {
              enabledMap.set(entry.id, Boolean(entry.enabled));
              orderList.push(entry.id);
            }
          });
          const byId = new Map(nextTracks.map((t) => [t.id, t]));
          const reordered = [];
          const seen = new Set();
          orderList.forEach((id) => {
            if (byId.has(id) && !seen.has(id)) {
              seen.add(id);
              const t = byId.get(id);
              if (enabledMap.has(id)) t.enabled = enabledMap.get(id);
              reordered.push(t);
            }
          });
          nextTracks.forEach((t) => {
            if (!seen.has(t.id)) {
              if (enabledMap.has(t.id)) t.enabled = enabledMap.get(t.id);
              reordered.push(t);
            }
          });
          nextTracks = reordered;
        }

        const updated = {
          enabled: nextEnabled,
          loop: nextLoop,
          updatedAt: Date.now(),
          tracks: nextTracks
        };
        await env.NEWS_KV.put('music_settings', JSON.stringify(updated));
        return new Response(JSON.stringify({
          success: true,
          ...buildPublicMusicPayload(updated)
        }), {
          status: 200,
          headers: ADMIN_JSON_HEADERS
        });
      }

      if (request.method === 'DELETE') {
        let id = (url.searchParams.get('id') || '').trim();
        if (!id) {
          try {
            const body = await request.json();
            id = body && body.id ? String(body.id).trim() : '';
          } catch (_) {}
        }
        if (!id) {
          return new Response(JSON.stringify({ error: 'Missing track id' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }

        const current = await getMusicSettings(env);
        const target = current.tracks.find((t) => t && t.id === id);
        if (!target) {
          return new Response(JSON.stringify({ error: 'Track not found' }), {
            status: 404,
            headers: ADMIN_JSON_HEADERS
          });
        }
        if (target.protected || target.source === 'static') {
          return new Response(JSON.stringify({ error: 'Built-in tracks cannot be deleted. You can disable them instead.' }), {
            status: 403,
            headers: ADMIN_JSON_HEADERS
          });
        }

        if (env.MUSIC_BUCKET && target.r2Key) {
          try {
            await env.MUSIC_BUCKET.delete(target.r2Key);
          } catch (_) {}
        }

        const updated = {
          ...current,
          updatedAt: Date.now(),
          tracks: current.tracks.filter((t) => t && t.id !== id)
        };
        await env.NEWS_KV.put('music_settings', JSON.stringify(updated));
        return new Response(JSON.stringify({
          success: true,
          ...buildPublicMusicPayload(updated)
        }), {
          status: 200,
          headers: ADMIN_JSON_HEADERS
        });
      }

      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: ADMIN_JSON_HEADERS
      });
    }

    if (pathname === '/api/admin/music/upload') {
      const verified = await verifyAdminSession(request, env);
      if (!verified) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: ADMIN_JSON_HEADERS
        });
      }
      if (request.method !== 'POST') {
        return new Response(JSON.stringify({ error: 'Method not allowed' }), {
          status: 405,
          headers: ADMIN_JSON_HEADERS
        });
      }
      if (!env || !env.NEWS_KV || !env.MUSIC_BUCKET) {
        return new Response(JSON.stringify({ error: 'Music storage backend unavailable' }), {
          status: 503,
          headers: ADMIN_JSON_HEADERS
        });
      }

      let formData;
      try {
        formData = await request.formData();
      } catch (_) {
        return new Response(JSON.stringify({ error: 'Invalid multipart form data' }), {
          status: 400,
          headers: ADMIN_JSON_HEADERS
        });
      }

      const file = formData.get('file');
      if (!file || typeof file === 'string' || !file.name) {
        return new Response(JSON.stringify({ error: 'Please select an MP3 file to upload.' }), {
          status: 400,
          headers: ADMIN_JSON_HEADERS
        });
      }

      const originalName = String(file.name).trim();
      const isMp3 = originalName.toLowerCase().endsWith('.mp3') || file.type === 'audio/mpeg' || file.type === 'audio/mp3';
      if (!isMp3) {
        return new Response(JSON.stringify({ error: 'Only MP3 audio files are supported.' }), {
          status: 400,
          headers: ADMIN_JSON_HEADERS
        });
      }
      if (file.size === 0 || file.size > 50 * 1024 * 1024) {
        return new Response(JSON.stringify({ error: 'File size must be between 1 byte and 50 MB.' }), {
          status: 400,
          headers: ADMIN_JSON_HEADERS
        });
      }

      const now = Date.now();
      const randomPart = Math.random().toString(36).slice(2, 8);
      const id = `track-${now}-${randomPart}`;
      const fileKey = `${id}.mp3`;
      const r2Key = `tracks/${fileKey}`;

      const rawTitle = formData.get('title');
      const fallbackTitle = originalName.replace(/\.mp3$/i, '').trim() || id;
      const title = (typeof rawTitle === 'string' && rawTitle.trim()) ? rawTitle.trim().slice(0, 120) : fallbackTitle;
      const enableRaw = formData.get('enabled');
      const enabled = enableRaw === null ? true : (enableRaw === 'true' || enableRaw === '1' || enableRaw === 'on');

      const buffer = await file.arrayBuffer();
      await env.MUSIC_BUCKET.put(r2Key, buffer, {
        httpMetadata: { contentType: 'audio/mpeg' },
        customMetadata: { originalName }
      });

      const newTrack = {
        id,
        title,
        filename: originalName,
        source: 'r2',
        r2Key,
        url: `/api/music/file/${encodeURIComponent(fileKey)}`,
        size: file.size,
        enabled,
        protected: false,
        createdAt: now
      };

      const current = await getMusicSettings(env);
      const updated = {
        ...current,
        updatedAt: now,
        tracks: [...current.tracks, newTrack]
      };
      await env.NEWS_KV.put('music_settings', JSON.stringify(updated));

      return new Response(JSON.stringify({
        success: true,
        track: newTrack,
        ...buildPublicMusicPayload(updated)
      }), {
        status: 201,
        headers: ADMIN_JSON_HEADERS
      });
    }

    // 6.5d PUBLIC COMICS LIBRARY API & R2 STREAMING (/api/comics, /api/comics/file/*, /api/comics/cover/*)
    if (pathname === '/api/comics') {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }
      if (request.method === 'GET') {
        const comics = sortComicsList(await getComicsLibrary(env));
        return new Response(JSON.stringify({ comics }), {
          status: 200,
          headers: JSON_HEADERS
        });
      }
      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: JSON_HEADERS
      });
    }

    if (pathname.startsWith('/api/comics/file/')) {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method not allowed', { status: 405 });
      }
      if (!env || !env.COMICS_BUCKET) {
        return new Response('Comics storage unavailable', { status: 503 });
      }
      const rawKey = decodeURIComponent(url.pathname.slice('/api/comics/file/'.length));
      if (!/^[a-zA-Z0-9._-]+$/.test(rawKey) || rawKey.includes('..')) {
        return new Response('Invalid file key', { status: 400 });
      }
      return streamR2Object(
        env.COMICS_BUCKET,
        `archives/${rawKey}`,
        request,
        'application/octet-stream',
        'public, max-age=86400'
      );
    }

    if (pathname.startsWith('/api/comics/cover/')) {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method not allowed', { status: 405 });
      }
      if (!env || !env.COMICS_BUCKET) {
        return new Response('Comics storage unavailable', { status: 503 });
      }
      const rawKey = decodeURIComponent(url.pathname.slice('/api/comics/cover/'.length));
      if (!/^[a-zA-Z0-9._-]+$/.test(rawKey) || rawKey.includes('..')) {
        return new Response('Invalid cover key', { status: 400 });
      }
      return streamR2Object(
        env.COMICS_BUCKET,
        `covers/${rawKey}`,
        request,
        'image/jpeg',
        'public, max-age=604800'
      );
    }

    // 6.5e ADMIN COMICS MANAGEMENT API (/api/admin/comics, /upload, /replace)
    if (pathname === '/api/admin/comics') {
      const verified = await verifyAdminSession(request, env);
      if (!verified) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: ADMIN_JSON_HEADERS
        });
      }
      if (!env || !env.NEWS_KV) {
        return new Response(JSON.stringify({ error: 'Storage backend unavailable' }), {
          status: 503,
          headers: ADMIN_JSON_HEADERS
        });
      }

      if (request.method === 'GET') {
        const comics = sortComicsList(await getComicsLibrary(env));
        return new Response(JSON.stringify({ comics }), {
          status: 200,
          headers: ADMIN_JSON_HEADERS
        });
      }

      if (request.method === 'PUT') {
        let body = {};
        try {
          body = await request.json();
        } catch (_) {
          return new Response(JSON.stringify({ error: 'Invalid JSON payload' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }

        const id = typeof body.id === 'string' ? body.id.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const category = typeof body.category === 'string' ? body.category.trim() : '';
        if (!id || !title) {
          return new Response(JSON.stringify({ error: 'Comic id and title are required.' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }

        const comics = await getComicsLibrary(env);
        const idx = comics.findIndex((c) => c && c.id === id);
        if (idx === -1) {
          return new Response(JSON.stringify({ error: 'Comic not found.' }), {
            status: 404,
            headers: ADMIN_JSON_HEADERS
          });
        }

        const updatedItem = {
          ...comics[idx],
          title: title.slice(0, 160),
          category: (category || 'Valve').slice(0, 64),
          updatedAt: Date.now()
        };
        if (typeof body.order === 'number' && isFinite(body.order)) {
          updatedItem.order = body.order;
        }
        const nextComics = [...comics];
        nextComics[idx] = updatedItem;
        await env.NEWS_KV.put('comics_library', JSON.stringify(nextComics));

        return new Response(JSON.stringify({
          success: true,
          comic: updatedItem,
          comics: sortComicsList(nextComics)
        }), {
          status: 200,
          headers: ADMIN_JSON_HEADERS
        });
      }

      if (request.method === 'DELETE') {
        let id = (url.searchParams.get('id') || '').trim();
        if (!id) {
          try {
            const body = await request.json();
            id = body && body.id ? String(body.id).trim() : '';
          } catch (_) {}
        }
        if (!id) {
          return new Response(JSON.stringify({ error: 'Missing comic id.' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }

        const comics = await getComicsLibrary(env);
        const target = comics.find((c) => c && c.id === id);
        if (!target) {
          return new Response(JSON.stringify({ error: 'Comic not found.' }), {
            status: 404,
            headers: ADMIN_JSON_HEADERS
          });
        }

        if (env.COMICS_BUCKET) {
          if (target.r2Key) {
            try { await env.COMICS_BUCKET.delete(target.r2Key); } catch (_) {}
          }
          if (target.coverKey) {
            try { await env.COMICS_BUCKET.delete(target.coverKey); } catch (_) {}
          }
        }

        const nextComics = comics.filter((c) => c && c.id !== id);
        await env.NEWS_KV.put('comics_library', JSON.stringify(nextComics));

        return new Response(JSON.stringify({
          success: true,
          comics: sortComicsList(nextComics)
        }), {
          status: 200,
          headers: ADMIN_JSON_HEADERS
        });
      }

      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: ADMIN_JSON_HEADERS
      });
    }

    if (pathname === '/api/admin/comics/upload' || pathname === '/api/admin/comics/replace') {
      const isReplace = pathname === '/api/admin/comics/replace';
      const verified = await verifyAdminSession(request, env);
      if (!verified) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: ADMIN_JSON_HEADERS
        });
      }
      if (request.method !== 'POST') {
        return new Response(JSON.stringify({ error: 'Method not allowed' }), {
          status: 405,
          headers: ADMIN_JSON_HEADERS
        });
      }
      if (!env || !env.NEWS_KV || !env.COMICS_BUCKET) {
        return new Response(JSON.stringify({ error: 'Comics storage backend unavailable' }), {
          status: 503,
          headers: ADMIN_JSON_HEADERS
        });
      }

      let formData;
      try {
        formData = await request.formData();
      } catch (_) {
        return new Response(JSON.stringify({ error: 'Invalid multipart form data' }), {
          status: 400,
          headers: ADMIN_JSON_HEADERS
        });
      }

      const comics = await getComicsLibrary(env);
      let existingIndex = -1;
      let existingComic = null;

      if (isReplace) {
        const targetId = String(formData.get('id') || '').trim();
        existingIndex = comics.findIndex((c) => c && c.id === targetId);
        if (existingIndex === -1) {
          return new Response(JSON.stringify({ error: 'Comic not found.' }), {
            status: 404,
            headers: ADMIN_JSON_HEADERS
          });
        }
        existingComic = comics[existingIndex];
      }

      const file = formData.get('file');
      const hasArchiveFile = file && typeof file !== 'string' && file.name && file.size > 0;

      if (!isReplace && !hasArchiveFile) {
        return new Response(JSON.stringify({ error: 'Please select a .cbz or .cbr comic archive to upload.' }), {
          status: 400,
          headers: ADMIN_JSON_HEADERS
        });
      }

      let newExt = existingComic ? existingComic.format : null;
      let originalName = existingComic ? existingComic.filename : '';
      let archiveSize = existingComic ? existingComic.size : 0;

      if (hasArchiveFile) {
        originalName = String(file.name).trim();
        newExt = sanitizeComicFileExt(originalName);
        if (!newExt) {
          return new Response(JSON.stringify({ error: 'Only .cbz and .cbr comic archives are supported.' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }
        if (file.size > 120 * 1024 * 1024) {
          return new Response(JSON.stringify({ error: 'Archive size exceeds the 120 MB upload limit.' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }
        archiveSize = file.size;
      }

      const now = Date.now();
      const id = isReplace
        ? existingComic.id
        : `comic-${now}-${Math.random().toString(36).slice(2, 8)}`;

      const rawTitle = String(formData.get('title') || '').trim();
      const rawCategory = String(formData.get('category') || '').trim();
      const fallbackTitle = originalName.replace(/\.(cbz|cbr)$/i, '').trim() || id;
      const finalTitle = (rawTitle || (existingComic ? existingComic.title : fallbackTitle)).slice(0, 160);
      const finalCategory = (rawCategory || (existingComic ? existingComic.category : 'Valve')).slice(0, 64);

      if (!isReplace) {
        const normTitle = finalTitle.toLowerCase();
        const normCat = finalCategory.toLowerCase();
        const normFile = originalName.toLowerCase();
        const duplicateComic = comics.find((c) => {
          if (!c) return false;
          const sameFile = c.filename && c.filename.toLowerCase() === normFile && c.size === archiveSize;
          const sameTitleCat = c.title && c.title.toLowerCase() === normTitle && (c.category || 'Valve').toLowerCase() === normCat;
          return sameFile || sameTitleCat;
        });
        if (duplicateComic) {
          return new Response(JSON.stringify({
            error: `Duplicate comic "${duplicateComic.title}" already exists in the library.`,
            duplicate: true
          }), {
            status: 409,
            headers: ADMIN_JSON_HEADERS
          });
        }
      }

      let r2Key = existingComic ? existingComic.r2Key : '';
      let fileUrl = existingComic ? existingComic.fileUrl : '';

      if (hasArchiveFile) {
        const archiveFileKey = `${id}-${now}.${newExt}`;
        const nextR2Key = `archives/${archiveFileKey}`;
        const contentType = newExt === 'cbz' ? 'application/vnd.comicbook+zip' : 'application/vnd.comicbook-rar';
        const archiveBuf = await file.arrayBuffer();
        await env.COMICS_BUCKET.put(nextR2Key, archiveBuf, {
          httpMetadata: { contentType },
          customMetadata: { originalName }
        });
        if (isReplace && existingComic.r2Key && existingComic.r2Key !== nextR2Key) {
          try { await env.COMICS_BUCKET.delete(existingComic.r2Key); } catch (_) {}
        }
        r2Key = nextR2Key;
        fileUrl = `/api/comics/file/${encodeURIComponent(archiveFileKey)}`;
      }

      let coverKey = existingComic ? (existingComic.coverKey || '') : '';
      let coverUrl = existingComic ? (existingComic.coverUrl || '') : '';
      const coverFile = formData.get('cover');
      if (coverFile && typeof coverFile !== 'string' && coverFile.size > 0) {
        const covMeta = sanitizeCoverExt(coverFile.name, coverFile.type);
        if (covMeta && coverFile.size <= 10 * 1024 * 1024) {
          const nextCoverFileKey = `${id}-${now}.${covMeta.ext}`;
          const nextCoverKey = `covers/${nextCoverFileKey}`;
          const coverBuf = await coverFile.arrayBuffer();
          await env.COMICS_BUCKET.put(nextCoverKey, coverBuf, {
            httpMetadata: { contentType: covMeta.contentType }
          });
          if (isReplace && existingComic.coverKey && existingComic.coverKey !== nextCoverKey) {
            try { await env.COMICS_BUCKET.delete(existingComic.coverKey); } catch (_) {}
          }
          coverKey = nextCoverKey;
          coverUrl = `/api/comics/cover/${encodeURIComponent(nextCoverFileKey)}`;
        }
      }

      const savedComic = isReplace
        ? {
            ...existingComic,
            title: finalTitle,
            category: finalCategory,
            format: newExt,
            filename: originalName,
            size: archiveSize,
            r2Key,
            fileUrl,
            coverKey,
            coverUrl,
            updatedAt: now
          }
        : {
            id,
            title: finalTitle,
            category: finalCategory,
            format: newExt,
            filename: originalName,
            size: archiveSize,
            r2Key,
            fileUrl,
            coverKey,
            coverUrl,
            order: comics.length,
            createdAt: now,
            updatedAt: now
          };

      const nextComics = [...comics];
      if (isReplace) {
        nextComics[existingIndex] = savedComic;
      } else {
        nextComics.push(savedComic);
      }
      await env.NEWS_KV.put('comics_library', JSON.stringify(nextComics));

      return new Response(JSON.stringify({
        success: true,
        comic: savedComic,
        comics: sortComicsList(nextComics)
      }), {
        status: isReplace ? 200 : 201,
        headers: ADMIN_JSON_HEADERS
      });
    }

    // 6.5e2 ADMIN COMICS MULTIPART R2 UPLOAD (/api/admin/comics/multipart/*)
    if (pathname.startsWith('/api/admin/comics/multipart/')) {
      const verified = await verifyAdminSession(request, env);
      if (!verified) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: ADMIN_JSON_HEADERS
        });
      }
      if (request.method !== 'POST') {
        return new Response(JSON.stringify({ error: 'Method not allowed' }), {
          status: 405,
          headers: ADMIN_JSON_HEADERS
        });
      }
      if (!env || !env.NEWS_KV || !env.COMICS_BUCKET) {
        return new Response(JSON.stringify({ error: 'Comics storage backend unavailable' }), {
          status: 503,
          headers: ADMIN_JSON_HEADERS
        });
      }

      if (pathname === '/api/admin/comics/multipart/start') {
        let body = {};
        try {
          body = await request.json();
        } catch (_) {
          return new Response(JSON.stringify({ error: 'Invalid JSON payload' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }

        const isReplace = Boolean(body.isReplace);
        const originalName = String(body.filename || '').trim();
        const archiveSize = Number(body.size) || 0;
        const ext = sanitizeComicFileExt(originalName);
        if (!ext) {
          return new Response(JSON.stringify({ error: 'Only .cbz and .cbr comic archives are supported.' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }
        if (archiveSize <= 0 || archiveSize > 512 * 1024 * 1024) {
          return new Response(JSON.stringify({ error: 'Archive size must be between 1 byte and 512 MB.' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }

        const comics = await getComicsLibrary(env);
        let existingComic = null;
        if (isReplace) {
          const targetId = String(body.id || '').trim();
          existingComic = comics.find((c) => c && c.id === targetId) || null;
          if (!existingComic) {
            return new Response(JSON.stringify({ error: 'Comic not found.' }), {
              status: 404,
              headers: ADMIN_JSON_HEADERS
            });
          }
        }

        const now = Date.now();
        const id = isReplace ? existingComic.id : `comic-${now}-${Math.random().toString(36).slice(2, 8)}`;
        const rawTitle = String(body.title || '').trim();
        const rawCategory = String(body.category || '').trim();
        const fallbackTitle = originalName.replace(/\.(cbz|cbr)$/i, '').trim() || id;
        const finalTitle = (rawTitle || (existingComic ? existingComic.title : fallbackTitle)).slice(0, 160);
        const finalCategory = (rawCategory || (existingComic ? existingComic.category : 'Valve')).slice(0, 64);

        if (!isReplace) {
          const normTitle = finalTitle.toLowerCase();
          const normCat = finalCategory.toLowerCase();
          const normFile = originalName.toLowerCase();
          const duplicateComic = comics.find((c) => {
            if (!c) return false;
            const sameFile = c.filename && c.filename.toLowerCase() === normFile && c.size === archiveSize;
            const sameTitleCat = c.title && c.title.toLowerCase() === normTitle && (c.category || 'Valve').toLowerCase() === normCat;
            return sameFile || sameTitleCat;
          });
          if (duplicateComic) {
            return new Response(JSON.stringify({
              error: `Duplicate comic "${duplicateComic.title}" already exists in the library.`,
              duplicate: true
            }), {
              status: 409,
              headers: ADMIN_JSON_HEADERS
            });
          }
        }

        const archiveFileKey = `${id}-${now}.${ext}`;
        const r2Key = `archives/${archiveFileKey}`;
        const contentType = ext === 'cbz' ? 'application/vnd.comicbook+zip' : 'application/vnd.comicbook-rar';
        const mpu = await env.COMICS_BUCKET.createMultipartUpload(r2Key, {
          httpMetadata: { contentType },
          customMetadata: { originalName }
        });

        return new Response(JSON.stringify({
          success: true,
          id,
          uploadId: mpu.uploadId,
          r2Key,
          archiveFileKey,
          format: ext,
          title: finalTitle,
          category: finalCategory
        }), {
          status: 200,
          headers: ADMIN_JSON_HEADERS
        });
      }

      if (pathname === '/api/admin/comics/multipart/part') {
        const key = (url.searchParams.get('key') || '').trim();
        const uploadId = (url.searchParams.get('uploadId') || '').trim();
        const partNumber = parseInt(url.searchParams.get('partNumber') || '0', 10);

        if (!key.startsWith('archives/') || key.includes('..') || !uploadId || !Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10000) {
          return new Response(JSON.stringify({ error: 'Invalid multipart part parameters.' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }

        try {
          const chunkBuf = await request.arrayBuffer();
          if (!chunkBuf || chunkBuf.byteLength === 0) {
            return new Response(JSON.stringify({ error: 'Empty chunk payload.' }), {
              status: 400,
              headers: ADMIN_JSON_HEADERS
            });
          }
          const mpu = env.COMICS_BUCKET.resumeMultipartUpload(key, uploadId);
          const uploadedPart = await mpu.uploadPart(partNumber, chunkBuf);
          return new Response(JSON.stringify({
            success: true,
            partNumber: uploadedPart.partNumber,
            etag: uploadedPart.etag
          }), {
            status: 200,
            headers: ADMIN_JSON_HEADERS
          });
        } catch (err) {
          return new Response(JSON.stringify({ error: err && err.message ? err.message : 'Failed to upload chunk.' }), {
            status: 500,
            headers: ADMIN_JSON_HEADERS
          });
        }
      }

      if (pathname === '/api/admin/comics/multipart/complete') {
        let formData;
        try {
          formData = await request.formData();
        } catch (_) {
          return new Response(JSON.stringify({ error: 'Invalid multipart completion form data.' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }

        const isReplace = String(formData.get('isReplace') || '') === 'true';
        const id = String(formData.get('id') || '').trim();
        const r2Key = String(formData.get('r2Key') || '').trim();
        const archiveFileKey = String(formData.get('archiveFileKey') || '').trim();
        const uploadId = String(formData.get('uploadId') || '').trim();
        const originalName = String(formData.get('filename') || '').trim();
        const archiveSize = Number(formData.get('size')) || 0;
        const format = sanitizeComicFileExt(originalName);
        const title = String(formData.get('title') || '').trim().slice(0, 160);
        const category = (String(formData.get('category') || '').trim() || 'Valve').slice(0, 64);

        let parts = [];
        try {
          parts = JSON.parse(String(formData.get('parts') || '[]'));
        } catch (_) {}

        if (!id || !r2Key.startsWith('archives/') || !archiveFileKey || !uploadId || !format || !Array.isArray(parts) || !parts.length) {
          return new Response(JSON.stringify({ error: 'Missing required multipart completion fields.' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }

        parts.sort((a, b) => a.partNumber - b.partNumber);
        try {
          const mpu = env.COMICS_BUCKET.resumeMultipartUpload(r2Key, uploadId);
          await mpu.complete(parts);
        } catch (err) {
          return new Response(JSON.stringify({ error: err && err.message ? err.message : 'Failed to complete R2 multipart upload.' }), {
            status: 500,
            headers: ADMIN_JSON_HEADERS
          });
        }

        const comics = await getComicsLibrary(env);
        let existingIndex = -1;
        let existingComic = null;
        if (isReplace) {
          existingIndex = comics.findIndex((c) => c && c.id === id);
          if (existingIndex !== -1) existingComic = comics[existingIndex];
        }

        const now = Date.now();
        const fileUrl = `/api/comics/file/${encodeURIComponent(archiveFileKey)}`;
        if (isReplace && existingComic && existingComic.r2Key && existingComic.r2Key !== r2Key) {
          try { await env.COMICS_BUCKET.delete(existingComic.r2Key); } catch (_) {}
        }

        let coverKey = existingComic ? (existingComic.coverKey || '') : '';
        let coverUrl = existingComic ? (existingComic.coverUrl || '') : '';
        const coverFile = formData.get('cover');
        if (coverFile && typeof coverFile !== 'string' && coverFile.size > 0) {
          const covMeta = sanitizeCoverExt(coverFile.name, coverFile.type);
          if (covMeta && coverFile.size <= 10 * 1024 * 1024) {
            const nextCoverFileKey = `${id}-${now}.${covMeta.ext}`;
            const nextCoverKey = `covers/${nextCoverFileKey}`;
            const coverBuf = await coverFile.arrayBuffer();
            await env.COMICS_BUCKET.put(nextCoverKey, coverBuf, {
              httpMetadata: { contentType: covMeta.contentType }
            });
            if (isReplace && existingComic && existingComic.coverKey && existingComic.coverKey !== nextCoverKey) {
              try { await env.COMICS_BUCKET.delete(existingComic.coverKey); } catch (_) {}
            }
            coverKey = nextCoverKey;
            coverUrl = `/api/comics/cover/${encodeURIComponent(nextCoverFileKey)}`;
          }
        }

        const savedComic = (isReplace && existingComic)
          ? {
              ...existingComic,
              title: title || existingComic.title,
              category,
              format,
              filename: originalName,
              size: archiveSize,
              r2Key,
              fileUrl,
              coverKey,
              coverUrl,
              updatedAt: now
            }
          : {
              id,
              title: title || originalName.replace(/\.(cbz|cbr)$/i, '').trim() || id,
              category,
              format,
              filename: originalName,
              size: archiveSize,
              r2Key,
              fileUrl,
              coverKey,
              coverUrl,
              order: comics.length,
              createdAt: now,
              updatedAt: now
            };

        const nextComics = [...comics];
        if (isReplace && existingIndex !== -1) {
          nextComics[existingIndex] = savedComic;
        } else {
          nextComics.push(savedComic);
        }
        await env.NEWS_KV.put('comics_library', JSON.stringify(nextComics));

        return new Response(JSON.stringify({
          success: true,
          comic: savedComic,
          comics: sortComicsList(nextComics)
        }), {
          status: isReplace ? 200 : 201,
          headers: ADMIN_JSON_HEADERS
        });
      }

      if (pathname === '/api/admin/comics/multipart/abort') {
        let body = {};
        try { body = await request.json(); } catch (_) {}
        const r2Key = String(body.r2Key || '').trim();
        const uploadId = String(body.uploadId || '').trim();
        if (r2Key.startsWith('archives/') && uploadId) {
          try {
            await env.COMICS_BUCKET.resumeMultipartUpload(r2Key, uploadId).abort();
          } catch (_) {}
        }
        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: ADMIN_JSON_HEADERS
        });
      }

      return new Response(JSON.stringify({ error: 'Not Found' }), {
        status: 404,
        headers: ADMIN_JSON_HEADERS
      });
    }

    // 6.5f PUBLIC SOUNDTRACKS API & R2 STREAMING (/api/soundtracks, /file/*, /cover/*, /archive/*)
    if (pathname === '/api/soundtracks') {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }
      if (request.method === 'GET') {
        const [manualTracks, privData] = await Promise.all([
          getSoundtracksLibrary(env),
          getPrivateSoundtracksLibrary(env)
        ]);
        const enabledManual = manualTracks.filter((t) => t && t.enabled !== false);
        const importedTracks = (Array.isArray(privData.tracks) ? privData.tracks : []).map((t) => {
          const relAudio = String(t.r2Key || '').replace(/^soundtracks\/private\//, '');
          const relCover = t.coverKey ? String(t.coverKey).replace(/^soundtracks\/private\//, '') : '';
          return {
            id: t.id,
            title: t.title || t.filename,
            game: t.game || 'Valve',
            album: t.album || t.game || 'OST',
            artist: t.artist || '',
            filename: t.filename || '',
            size: t.size || 0,
            order: typeof t.trackNumber === 'number' ? t.trackNumber : 999999,
            audioUrl: '/api/soundtracks/archive/file/' + relAudio.split('/').map(encodeURIComponent).join('/'),
            coverUrl: relCover ? ('/api/soundtracks/archive/cover/' + relCover.split('/').map(encodeURIComponent).join('/')) : '',
            duplicateWarning: Boolean(t.duplicateWarning),
            enabled: true
          };
        });
        const tracks = sortSoundtracksList([...enabledManual, ...importedTracks]);
        return new Response(JSON.stringify({ tracks }), {
          status: 200,
          headers: JSON_HEADERS
        });
      }
      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: JSON_HEADERS
      });
    }

    if (pathname.startsWith('/api/soundtracks/archive/file/')) {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method not allowed', { status: 405 });
      }
      if (!env || !env.MUSIC_BUCKET) {
        return new Response('Soundtracks storage unavailable', { status: 503 });
      }
      const relKey = decodeURIComponent(url.pathname.slice('/api/soundtracks/archive/file/'.length));
      if (!relKey || relKey.includes('..') || relKey.startsWith('/')) {
        return new Response('Invalid file key', { status: 400 });
      }
      return streamR2Object(
        env.MUSIC_BUCKET,
        `soundtracks/private/${relKey}`,
        request,
        'audio/mpeg',
        'public, max-age=86400'
      );
    }

    if (pathname.startsWith('/api/soundtracks/archive/cover/')) {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method not allowed', { status: 405 });
      }
      if (!env || !env.MUSIC_BUCKET) {
        return new Response('Soundtracks storage unavailable', { status: 503 });
      }
      const relKey = decodeURIComponent(url.pathname.slice('/api/soundtracks/archive/cover/'.length));
      if (!relKey || relKey.includes('..') || relKey.startsWith('/')) {
        return new Response('Invalid cover key', { status: 400 });
      }
      return streamR2Object(
        env.MUSIC_BUCKET,
        `soundtracks/private/${relKey}`,
        request,
        'image/jpeg',
        'public, max-age=604800'
      );
    }

    if (pathname.startsWith('/api/soundtracks/file/')) {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method not allowed', { status: 405 });
      }
      if (!env || !env.MUSIC_BUCKET) {
        return new Response('Soundtracks storage unavailable', { status: 503 });
      }
      const rawKey = decodeURIComponent(url.pathname.slice('/api/soundtracks/file/'.length));
      if (!/^[a-zA-Z0-9._-]+$/.test(rawKey) || rawKey.includes('..')) {
        return new Response('Invalid file key', { status: 400 });
      }
      return streamR2Object(
        env.MUSIC_BUCKET,
        `soundtracks/audio/${rawKey}`,
        request,
        'audio/mpeg',
        'public, max-age=86400'
      );
    }

    if (pathname.startsWith('/api/soundtracks/cover/')) {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method not allowed', { status: 405 });
      }
      if (!env || !env.MUSIC_BUCKET) {
        return new Response('Soundtracks storage unavailable', { status: 503 });
      }
      const rawKey = decodeURIComponent(url.pathname.slice('/api/soundtracks/cover/'.length));
      if (!/^[a-zA-Z0-9._-]+$/.test(rawKey) || rawKey.includes('..')) {
        return new Response('Invalid cover key', { status: 400 });
      }
      return streamR2Object(
        env.MUSIC_BUCKET,
        `soundtracks/covers/${rawKey}`,
        request,
        'image/jpeg',
        'public, max-age=604800'
      );
    }

    // 6.5g ADMIN SOUNDTRACKS MANAGEMENT API (/api/admin/soundtracks, /upload, /replace)
    if (pathname === '/api/admin/soundtracks') {
      const verified = await verifyAdminSession(request, env);
      if (!verified) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: ADMIN_JSON_HEADERS
        });
      }
      if (!env || !env.NEWS_KV) {
        return new Response(JSON.stringify({ error: 'Storage backend unavailable' }), {
          status: 503,
          headers: ADMIN_JSON_HEADERS
        });
      }

      if (request.method === 'GET') {
        const tracks = sortSoundtracksList(await getSoundtracksLibrary(env));
        return new Response(JSON.stringify({ tracks }), {
          status: 200,
          headers: ADMIN_JSON_HEADERS
        });
      }

      if (request.method === 'PUT') {
        let body = {};
        try { body = await request.json(); } catch (_) {
          return new Response(JSON.stringify({ error: 'Invalid JSON payload' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }
        const id = typeof body.id === 'string' ? body.id.trim() : '';
        if (!id) {
          return new Response(JSON.stringify({ error: 'Track id is required.' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }
        const list = await getSoundtracksLibrary(env);
        const idx = list.findIndex((t) => t && t.id === id);
        if (idx === -1) {
          return new Response(JSON.stringify({ error: 'Soundtrack track not found.' }), {
            status: 404,
            headers: ADMIN_JSON_HEADERS
          });
        }
        const prev = list[idx];
        const nextItem = {
          ...prev,
          title: (typeof body.title === 'string' && body.title.trim()) ? body.title.trim().slice(0, 140) : prev.title,
          game: (typeof body.game === 'string' && body.game.trim()) ? body.game.trim().slice(0, 80) : prev.game,
          album: (typeof body.album === 'string') ? body.album.trim().slice(0, 120) : prev.album,
          artist: (typeof body.artist === 'string') ? body.artist.trim().slice(0, 120) : prev.artist,
          enabled: typeof body.enabled === 'boolean' ? body.enabled : prev.enabled,
          updatedAt: Date.now()
        };
        if (typeof body.order === 'number' && isFinite(body.order)) nextItem.order = body.order;

        const nextList = [...list];
        nextList[idx] = nextItem;
        await env.NEWS_KV.put('soundtracks_library', JSON.stringify(nextList));
        return new Response(JSON.stringify({
          success: true,
          track: nextItem,
          tracks: sortSoundtracksList(nextList)
        }), {
          status: 200,
          headers: ADMIN_JSON_HEADERS
        });
      }

      if (request.method === 'DELETE') {
        let id = (url.searchParams.get('id') || '').trim();
        if (!id) {
          try {
            const body = await request.json();
            id = body && body.id ? String(body.id).trim() : '';
          } catch (_) {}
        }
        if (!id) {
          return new Response(JSON.stringify({ error: 'Missing track id.' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }
        const list = await getSoundtracksLibrary(env);
        const target = list.find((t) => t && t.id === id);
        if (!target) {
          return new Response(JSON.stringify({ error: 'Soundtrack track not found.' }), {
            status: 404,
            headers: ADMIN_JSON_HEADERS
          });
        }
        if (env.MUSIC_BUCKET) {
          if (target.r2Key) { try { await env.MUSIC_BUCKET.delete(target.r2Key); } catch (_) {} }
          if (target.coverKey) { try { await env.MUSIC_BUCKET.delete(target.coverKey); } catch (_) {} }
        }
        const nextList = list.filter((t) => t && t.id !== id);
        await env.NEWS_KV.put('soundtracks_library', JSON.stringify(nextList));
        return new Response(JSON.stringify({
          success: true,
          tracks: sortSoundtracksList(nextList)
        }), {
          status: 200,
          headers: ADMIN_JSON_HEADERS
        });
      }

      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: ADMIN_JSON_HEADERS
      });
    }

    if (pathname === '/api/admin/soundtracks/upload' || pathname === '/api/admin/soundtracks/replace') {
      const isReplace = pathname === '/api/admin/soundtracks/replace';
      const verified = await verifyAdminSession(request, env);
      if (!verified) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: ADMIN_JSON_HEADERS
        });
      }
      if (request.method !== 'POST') {
        return new Response(JSON.stringify({ error: 'Method not allowed' }), {
          status: 405,
          headers: ADMIN_JSON_HEADERS
        });
      }
      if (!env || !env.NEWS_KV || !env.MUSIC_BUCKET) {
        return new Response(JSON.stringify({ error: 'Soundtracks storage backend unavailable' }), {
          status: 503,
          headers: ADMIN_JSON_HEADERS
        });
      }

      let formData;
      try { formData = await request.formData(); } catch (_) {
        return new Response(JSON.stringify({ error: 'Invalid multipart form data' }), {
          status: 400,
          headers: ADMIN_JSON_HEADERS
        });
      }

      const list = await getSoundtracksLibrary(env);
      let existingIndex = -1;
      let existing = null;
      if (isReplace) {
        const targetId = String(formData.get('id') || '').trim();
        existingIndex = list.findIndex((t) => t && t.id === targetId);
        if (existingIndex === -1) {
          return new Response(JSON.stringify({ error: 'Soundtrack track not found.' }), {
            status: 404,
            headers: ADMIN_JSON_HEADERS
          });
        }
        existing = list[existingIndex];
      }

      const file = formData.get('file');
      const hasAudio = file && typeof file !== 'string' && file.name && file.size > 0;
      if (!isReplace && !hasAudio) {
        return new Response(JSON.stringify({ error: 'Please select an MP3 file to upload.' }), {
          status: 400,
          headers: ADMIN_JSON_HEADERS
        });
      }

      let originalName = existing ? existing.filename : '';
      let fileSize = existing ? existing.size : 0;
      if (hasAudio) {
        originalName = String(file.name).trim();
        const isMp3 = originalName.toLowerCase().endsWith('.mp3') || file.type === 'audio/mpeg' || file.type === 'audio/mp3';
        if (!isMp3) {
          return new Response(JSON.stringify({ error: 'Only MP3 audio files are supported.' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }
        if (file.size > 60 * 1024 * 1024) {
          return new Response(JSON.stringify({ error: 'MP3 file exceeds the 60 MB upload limit.' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }
        fileSize = file.size;
      }

      const now = Date.now();
      const id = isReplace ? existing.id : `st-${now}-${Math.random().toString(36).slice(2, 8)}`;

      let r2Key = existing ? existing.r2Key : '';
      let audioUrl = existing ? existing.audioUrl : '';
      if (hasAudio) {
        const audioKeyName = `${id}-${now}.mp3`;
        const nextR2Key = `soundtracks/audio/${audioKeyName}`;
        await env.MUSIC_BUCKET.put(nextR2Key, await file.arrayBuffer(), {
          httpMetadata: { contentType: 'audio/mpeg' },
          customMetadata: { originalName }
        });
        if (isReplace && existing.r2Key && existing.r2Key !== nextR2Key) {
          try { await env.MUSIC_BUCKET.delete(existing.r2Key); } catch (_) {}
        }
        r2Key = nextR2Key;
        audioUrl = `/api/soundtracks/file/${encodeURIComponent(audioKeyName)}`;
      }

      let coverKey = existing ? (existing.coverKey || '') : '';
      let coverUrl = existing ? (existing.coverUrl || '') : '';
      const coverFile = formData.get('cover');
      if (coverFile && typeof coverFile !== 'string' && coverFile.size > 0) {
        const covMeta = sanitizeCoverExt(coverFile.name, coverFile.type);
        if (covMeta && coverFile.size <= 10 * 1024 * 1024) {
          const covName = `${id}-${now}.${covMeta.ext}`;
          const nextCoverKey = `soundtracks/covers/${covName}`;
          await env.MUSIC_BUCKET.put(nextCoverKey, await coverFile.arrayBuffer(), {
            httpMetadata: { contentType: covMeta.contentType }
          });
          if (isReplace && existing.coverKey && existing.coverKey !== nextCoverKey) {
            try { await env.MUSIC_BUCKET.delete(existing.coverKey); } catch (_) {}
          }
          coverKey = nextCoverKey;
          coverUrl = `/api/soundtracks/cover/${encodeURIComponent(covName)}`;
        }
      }

      const rawTitle = String(formData.get('title') || '').trim();
      const rawGame = String(formData.get('game') || '').trim();
      const rawAlbum = String(formData.get('album') || '').trim();
      const rawArtist = String(formData.get('artist') || '').trim();
      const rawEnabled = formData.get('enabled');
      const enabled = rawEnabled === null
        ? (existing ? existing.enabled : true)
        : (rawEnabled === 'true' || rawEnabled === '1' || rawEnabled === 'on');

      const saved = {
        id,
        title: (rawTitle || (existing ? existing.title : originalName.replace(/\.mp3$/i, '').trim()) || id).slice(0, 140),
        game: (rawGame || (existing ? existing.game : 'Valve')).slice(0, 80),
        album: (rawAlbum || (existing ? existing.album : '')).slice(0, 120),
        artist: (rawArtist || (existing ? existing.artist : '')).slice(0, 120),
        filename: originalName,
        size: fileSize,
        r2Key,
        audioUrl,
        coverKey,
        coverUrl,
        enabled,
        order: existing ? existing.order : list.length,
        createdAt: existing ? existing.createdAt : now,
        updatedAt: now
      };

      const nextList = [...list];
      if (isReplace) nextList[existingIndex] = saved;
      else nextList.push(saved);
      await env.NEWS_KV.put('soundtracks_library', JSON.stringify(nextList));

      return new Response(JSON.stringify({
        success: true,
        track: saved,
        tracks: sortSoundtracksList(nextList)
      }), {
        status: isReplace ? 200 : 201,
        headers: ADMIN_JSON_HEADERS
      });
    }

    // 6.5h ADMIN-ONLY PRIVATE SOUNDTRACKS COLLECTION (/api/admin/soundtracks/private*)
    // Strictly protected by verifyAdminSession; never exposed publicly.
    if (pathname.startsWith('/api/admin/soundtracks/private/file/')) {
      const verified = await verifyAdminSession(request, env);
      if (!verified) {
        return new Response('Unauthorized', { status: 401 });
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method not allowed', { status: 405 });
      }
      if (!env || !env.MUSIC_BUCKET) {
        return new Response('Storage unavailable', { status: 503 });
      }
      const relKey = decodeURIComponent(url.pathname.slice('/api/admin/soundtracks/private/file/'.length));
      if (!relKey || relKey.includes('..') || relKey.startsWith('/')) {
        return new Response('Invalid file key', { status: 400 });
      }
      return streamR2Object(
        env.MUSIC_BUCKET,
        `soundtracks/private/${relKey}`,
        request,
        'audio/mpeg',
        'private, no-store'
      );
    }

    if (pathname.startsWith('/api/admin/soundtracks/private/cover/')) {
      const verified = await verifyAdminSession(request, env);
      if (!verified) {
        return new Response('Unauthorized', { status: 401 });
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method not allowed', { status: 405 });
      }
      if (!env || !env.MUSIC_BUCKET) {
        return new Response('Storage unavailable', { status: 503 });
      }
      const relKey = decodeURIComponent(url.pathname.slice('/api/admin/soundtracks/private/cover/'.length));
      if (!relKey || relKey.includes('..') || relKey.startsWith('/')) {
        return new Response('Invalid cover key', { status: 400 });
      }
      return streamR2Object(
        env.MUSIC_BUCKET,
        `soundtracks/private/${relKey}`,
        request,
        'image/jpeg',
        'private, max-age=3600'
      );
    }

    if (pathname === '/api/admin/soundtracks/private') {
      const verified = await verifyAdminSession(request, env);
      if (!verified) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: ADMIN_JSON_HEADERS
        });
      }
      if (!env || !env.NEWS_KV) {
        return new Response(JSON.stringify({ error: 'Storage backend unavailable' }), {
          status: 503,
          headers: ADMIN_JSON_HEADERS
        });
      }

      if (request.method === 'GET') {
        const data = await getPrivateSoundtracksLibrary(env);
        return new Response(JSON.stringify(data), {
          status: 200,
          headers: ADMIN_JSON_HEADERS
        });
      }

      if (request.method === 'PUT') {
        let body = {};
        try { body = await request.json(); } catch (_) {
          return new Response(JSON.stringify({ error: 'Invalid JSON payload' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }
        const id = typeof body.id === 'string' ? body.id.trim() : '';
        if (!id) {
          return new Response(JSON.stringify({ error: 'Track id is required.' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }
        const data = await getPrivateSoundtracksLibrary(env);
        const idx = data.tracks.findIndex((t) => t && t.id === id);
        if (idx === -1) {
          return new Response(JSON.stringify({ error: 'Private track not found.' }), {
            status: 404,
            headers: ADMIN_JSON_HEADERS
          });
        }
        const prev = data.tracks[idx];
        const nextTrack = {
          ...prev,
          title: (typeof body.title === 'string' && body.title.trim()) ? body.title.trim().slice(0, 160) : prev.title,
          game: (typeof body.game === 'string' && body.game.trim()) ? body.game.trim().slice(0, 100) : prev.game,
          album: (typeof body.album === 'string' && body.album.trim()) ? body.album.trim().slice(0, 160) : prev.album,
          artist: (typeof body.artist === 'string') ? body.artist.trim().slice(0, 120) : (prev.artist || ''),
          publicEligible: typeof body.publicEligible === 'boolean' ? body.publicEligible : Boolean(prev.publicEligible),
          notes: (typeof body.notes === 'string') ? body.notes.trim().slice(0, 300) : (prev.notes || ''),
          updatedAt: Date.now()
        };
        const nextTracks = [...data.tracks];
        nextTracks[idx] = nextTrack;
        const nextData = { ...data, tracks: nextTracks, updatedAt: Date.now() };
        await env.NEWS_KV.put('soundtracks_private_library', JSON.stringify(nextData));
        return new Response(JSON.stringify({ success: true, track: nextTrack }), {
          status: 200,
          headers: ADMIN_JSON_HEADERS
        });
      }

      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: ADMIN_JSON_HEADERS
      });
    }

    // 6.6 ADMIN AUTHENTICATION & SETTINGS API (/api/admin/*)
    if (pathname === '/api/admin/login') {
      if (request.method !== 'POST') {
        return new Response(JSON.stringify({ error: 'Method not allowed' }), {
          status: 405,
          headers: ADMIN_JSON_HEADERS
        });
      }

      if (!env || !env.NEWS_KV) {
        return new Response(JSON.stringify({ error: 'Storage backend unavailable' }), {
          status: 503,
          headers: ADMIN_JSON_HEADERS
        });
      }

      const expectedPassword = env.ADMIN_PASSWORD || '';
      if (!expectedPassword) {
        return new Response(JSON.stringify({ error: 'Admin password secret is not configured' }), {
          status: 503,
          headers: ADMIN_JSON_HEADERS
        });
      }

      const clientIp = (request.headers.get('cf-connecting-ip') || 'local').replace(/[^a-zA-Z0-9_.:-]/g, '_');
      const rlKey = `admin_rl:${clientIp}`;
      let rlData = { count: 0, resetAt: Date.now() + ADMIN_RATE_LIMIT_WINDOW * 1000 };

      try {
        const rawRl = await env.NEWS_KV.get(rlKey);
        if (rawRl) {
          const parsedRl = JSON.parse(rawRl);
          if (parsedRl && parsedRl.resetAt > Date.now()) {
            rlData = parsedRl;
          }
        }
      } catch (_) {}

      if (rlData.count >= ADMIN_RATE_LIMIT_MAX) {
        return new Response(JSON.stringify({ error: 'Too many failed login attempts. Please try again in 15 minutes.' }), {
          status: 429,
          headers: ADMIN_JSON_HEADERS
        });
      }

      let body = {};
      try {
        body = await request.json();
      } catch (_) {}

      const providedPassword = typeof body.password === 'string' ? body.password : '';
      const isMatch = providedPassword.length > 0 && await constantTimeEqual(providedPassword, expectedPassword);

      if (!isMatch) {
        rlData.count += 1;
        await env.NEWS_KV.put(rlKey, JSON.stringify(rlData), { expirationTtl: ADMIN_RATE_LIMIT_WINDOW });
        return new Response(JSON.stringify({ error: 'Incorrect administrator password.' }), {
          status: 401,
          headers: ADMIN_JSON_HEADERS
        });
      }

      await env.NEWS_KV.delete(rlKey);

      const token = generateSessionToken();
      const now = Date.now();
      const sessionPayload = {
        createdAt: now,
        expiresAt: now + ADMIN_SESSION_TTL * 1000
      };
      await env.NEWS_KV.put(`admin_session:${token}`, JSON.stringify(sessionPayload), {
        expirationTtl: ADMIN_SESSION_TTL
      });

      const isHttps = url.protocol === 'https:';
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: {
          ...ADMIN_JSON_HEADERS,
          'set-cookie': buildSessionCookie(token, ADMIN_SESSION_TTL, isHttps)
        }
      });
    }

    if (pathname === '/api/admin/logout') {
      if (request.method !== 'POST') {
        return new Response(JSON.stringify({ error: 'Method not allowed' }), {
          status: 405,
          headers: ADMIN_JSON_HEADERS
        });
      }
      const verified = await verifyAdminSession(request, env);
      if (verified && env && env.NEWS_KV) {
        await env.NEWS_KV.delete(`admin_session:${verified.token}`);
      }
      const isHttps = url.protocol === 'https:';
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: {
          ...ADMIN_JSON_HEADERS,
          'set-cookie': buildSessionCookie('', 0, isHttps)
        }
      });
    }

    if (pathname === '/api/admin/settings') {
      const verified = await verifyAdminSession(request, env);
      if (!verified) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: ADMIN_JSON_HEADERS
        });
      }

      if (request.method === 'GET') {
        const settings = await getWinterSettings(env);
        return new Response(JSON.stringify(settings), {
          status: 200,
          headers: ADMIN_JSON_HEADERS
        });
      }

      if (request.method === 'POST') {
        let body = {};
        try {
          body = await request.json();
        } catch (_) {
          return new Response(JSON.stringify({ error: 'Invalid JSON payload' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }

        if (
          typeof body.snowfallEnabled !== 'boolean' ||
          typeof body.snowAccumulationEnabled !== 'boolean' ||
          typeof body.publicSnowToggleEnabled !== 'boolean'
        ) {
          return new Response(JSON.stringify({ error: 'All three settings must be boolean values' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }

        const updatedSettings = {
          snowfallEnabled: body.snowfallEnabled,
          snowAccumulationEnabled: body.snowAccumulationEnabled,
          publicSnowToggleEnabled: body.publicSnowToggleEnabled,
          updatedAt: Date.now()
        };

        await env.NEWS_KV.put('winter_settings', JSON.stringify(updatedSettings));
        return new Response(JSON.stringify({ success: true, settings: updatedSettings }), {
          status: 200,
          headers: ADMIN_JSON_HEADERS
        });
      }

      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: ADMIN_JSON_HEADERS
      });
    }

    // 6.6b PUBLIC ARCHIVE READ ENDPOINT (/api/archive)
    if (pathname === '/api/archive') {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }
      if (request.method === 'GET') {
        const [items, categories] = await Promise.all([
          getArchiveItems(env),
          getArchiveCategories(env)
        ]);
        return new Response(JSON.stringify({
          items,
          categories: [PROTECTED_SYSTEM_CATEGORY, ...categories],
          counts: computeArchiveCounts(items, categories)
        }), {
          status: 200,
          headers: JSON_HEADERS
        });
      }
      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: JSON_HEADERS
      });
    }

    // 6.6c ADMIN ARCHIVE CRUD API (/api/admin/archive)
    if (pathname === '/api/admin/archive') {
      const verified = await verifyAdminSession(request, env);
      if (!verified) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: ADMIN_JSON_HEADERS
        });
      }

      if (!env || !env.NEWS_KV) {
        return new Response(JSON.stringify({ error: 'Storage backend unavailable' }), {
          status: 503,
          headers: ADMIN_JSON_HEADERS
        });
      }

      if (request.method === 'GET') {
        const [items, categories] = await Promise.all([
          getArchiveItems(env),
          getArchiveCategories(env)
        ]);
        return new Response(JSON.stringify({
          items,
          categories: [PROTECTED_SYSTEM_CATEGORY, ...categories],
          counts: computeArchiveCounts(items, categories)
        }), {
          status: 200,
          headers: ADMIN_JSON_HEADERS
        });
      }

      if (request.method === 'POST') {
        let body = {};
        try {
          body = await request.json();
        } catch (_) {
          return new Response(JSON.stringify({ error: 'Invalid JSON payload' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }

        const categories = await getArchiveCategories(env);
        const category = typeof body.category === 'string' ? body.category.trim() : '';
        if (!category || category === 'all' || !categories.some((c) => c.id === category)) {
          return new Response(JSON.stringify({ error: 'Please select a valid archive category (cannot upload into Összes).' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }

        const rawUrl = typeof body.downloadUrl === 'string' ? body.downloadUrl.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        if (!title) {
          return new Response(JSON.stringify({ error: 'Please enter an Archive Title.' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }
        const validUrl = validateHttpUrl(rawUrl);
        if (!validUrl) {
          return new Response(JSON.stringify({ error: 'Please enter a valid HTTP or HTTPS download URL.' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }

        const info = typeof body.info === 'string' ? body.info.trim() : '';
        if (!info) {
          return new Response(JSON.stringify({ error: 'Please enter a Dossier description.' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }

        const badgeColor = normalizeHexColor(body.badgeColor);
        if (badgeColor === null) {
          return new Response(JSON.stringify({ error: 'Please enter a valid HEX colour (e.g. #ff7700).' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }

        const items = await getArchiveItems(env);

        // Prevent accidental duplicate submission within 10 seconds
        const now = Date.now();
        const recentDuplicate = items.find((it) =>
          it &&
          it.category === category &&
          it.title === title &&
          it.downloadUrl === rawUrl &&
          it.info === info &&
          typeof it.createdAt === 'number' &&
          (now - it.createdAt) < 10000
        );
        if (recentDuplicate) {
          return new Response(JSON.stringify({ error: 'Duplicate submission detected. This entry was just added.' }), {
            status: 409,
            headers: ADMIN_JSON_HEADERS
          });
        }

        const derivedYear = extractYearFromText(title);
        const tr = await autoTranslateDossier(info);

        const newItem = {
          id: 'dl_archive_' + now + '_' + Math.random().toString(36).slice(2, 6),
          title,
          title_en: title,
          icon: getCategoryDefaultIcon(category),
          downloadUrl: rawUrl,
          info: tr.info,
          info_en: tr.info_en,
          translationStatus: tr.ok ? 'ok' : 'pending',
          year: derivedYear,
          category,
          ...(badgeColor ? { badgeColor } : {}),
          customEntry: true,
          createdAt: now
        };

        const updatedItems = [newItem, ...items];
        await env.NEWS_KV.put('archive_items', JSON.stringify(updatedItems));

        return new Response(JSON.stringify({
          success: true,
          item: newItem,
          items: updatedItems,
          counts: computeArchiveCounts(updatedItems, categories),
          ...(tr.ok ? {} : { translationWarning: 'Original description saved, but automatic translation failed temporarily. Please edit and save again later to generate the second language version.' })
        }), {
          status: 201,
          headers: ADMIN_JSON_HEADERS
        });
      }

      if (request.method === 'PUT') {
        let body = {};
        try {
          body = await request.json();
        } catch (_) {
          return new Response(JSON.stringify({ error: 'Invalid JSON payload' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }

        const id = typeof body.id === 'string' ? body.id.trim() : '';
        const category = typeof body.category === 'string' ? body.category.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const rawUrl = typeof body.downloadUrl === 'string' ? body.downloadUrl.trim() : '';
        const info = typeof body.info === 'string' ? body.info.trim() : '';
        const categories = await getArchiveCategories(env);

        if (!id) {
          return new Response(JSON.stringify({ error: 'Missing entry ID.' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }
        if (!category || category === 'all' || !categories.some((c) => c.id === category)) {
          return new Response(JSON.stringify({ error: 'Please select a valid archive category.' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }
        if (!title) {
          return new Response(JSON.stringify({ error: 'Please enter an Archive Title.' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }
        if (!validateHttpUrl(rawUrl)) {
          return new Response(JSON.stringify({ error: 'Please enter a valid HTTP or HTTPS download URL.' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }
        if (!info) {
          return new Response(JSON.stringify({ error: 'Please enter a Dossier description.' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }

        let nextBadgeColor;
        if (body.badgeColor !== undefined) {
          nextBadgeColor = normalizeHexColor(body.badgeColor);
          if (nextBadgeColor === null) {
            return new Response(JSON.stringify({ error: 'Please enter a valid HEX colour (e.g. #ff7700).' }), {
              status: 400,
              headers: ADMIN_JSON_HEADERS
            });
          }
        }

        const items = await getArchiveItems(env);
        const idx = items.findIndex((it) => it && it.id === id);
        if (idx === -1) {
          return new Response(JSON.stringify({ error: 'Archive entry not found.' }), {
            status: 404,
            headers: ADMIN_JSON_HEADERS
          });
        }

        const existing = items[idx];
        const infoChanged = info !== String(existing.info || '').trim() && info !== String(existing.info_en || '').trim();
        const needsTranslation = infoChanged || !existing.info || !existing.info_en || String(existing.info).trim() === String(existing.info_en).trim();

        let nextInfo = existing.info;
        let nextInfoEn = existing.info_en;
        let trStatus = existing.translationStatus || 'ok';
        let trWarning = '';

        if (needsTranslation) {
          const tr = await autoTranslateDossier(info);
          nextInfo = tr.info;
          nextInfoEn = tr.info_en;
          trStatus = tr.ok ? 'ok' : 'pending';
          if (!tr.ok) {
            trWarning = 'Original description saved, but automatic translation failed temporarily. Please save again later to generate the second language version.';
          }
        }

        const updatedItem = {
          ...existing,
          category,
          title,
          title_en: title,
          downloadUrl: rawUrl,
          info: nextInfo,
          info_en: nextInfoEn,
          translationStatus: trStatus,
          updatedAt: Date.now()
        };

        if (nextBadgeColor !== undefined) {
          if (nextBadgeColor) updatedItem.badgeColor = nextBadgeColor;
          else delete updatedItem.badgeColor;
        }

        if (existing.customEntry) {
          updatedItem.year = extractYearFromText(title) || existing.year || '';
          updatedItem.icon = getCategoryDefaultIcon(category);
        }

        if (category !== 'Steam2 Teraleak' && updatedItem.subCategory === 'Steam2 Teraleak' && existing.category === 'Steam2 Teraleak') {
          delete updatedItem.subCategory;
        }

        const updatedItems = [...items];
        updatedItems[idx] = updatedItem;
        await env.NEWS_KV.put('archive_items', JSON.stringify(updatedItems));

        return new Response(JSON.stringify({
          success: true,
          item: updatedItem,
          items: updatedItems,
          counts: computeArchiveCounts(updatedItems, categories),
          ...(trWarning ? { translationWarning: trWarning } : {})
        }), {
          status: 200,
          headers: ADMIN_JSON_HEADERS
        });
      }

      if (request.method === 'DELETE') {
        let id = url.searchParams.get('id') || '';
        if (!id) {
          try {
            const body = await request.json();
            id = body && body.id ? String(body.id).trim() : '';
          } catch (_) {}
        }
        if (!id) {
          return new Response(JSON.stringify({ error: 'Missing entry ID.' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }

        const [items, categories] = await Promise.all([
          getArchiveItems(env),
          getArchiveCategories(env)
        ]);
        const nextItems = items.filter((it) => it && it.id !== id);
        if (nextItems.length === items.length) {
          return new Response(JSON.stringify({ error: 'Archive entry not found.' }), {
            status: 404,
            headers: ADMIN_JSON_HEADERS
          });
        }

        await env.NEWS_KV.put('archive_items', JSON.stringify(nextItems));

        return new Response(JSON.stringify({
          success: true,
          items: nextItems,
          counts: computeArchiveCounts(nextItems, categories)
        }), {
          status: 200,
          headers: ADMIN_JSON_HEADERS
        });
      }

      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: ADMIN_JSON_HEADERS
      });
    }

    // 6.6c2 ADMIN ARCHIVE REORDER API (/api/admin/archive/reorder)
    if (pathname === '/api/admin/archive/reorder') {
      const verified = await verifyAdminSession(request, env);
      if (!verified) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: ADMIN_JSON_HEADERS
        });
      }
      if (request.method !== 'POST') {
        return new Response(JSON.stringify({ error: 'Method not allowed' }), {
          status: 405,
          headers: ADMIN_JSON_HEADERS
        });
      }
      if (!env || !env.NEWS_KV) {
        return new Response(JSON.stringify({ error: 'Storage backend unavailable' }), {
          status: 503,
          headers: ADMIN_JSON_HEADERS
        });
      }

      let body = {};
      try {
        body = await request.json();
      } catch (_) {
        return new Response(JSON.stringify({ error: 'Invalid JSON payload' }), {
          status: 400,
          headers: ADMIN_JSON_HEADERS
        });
      }

      if (!Array.isArray(body.orderedIds)) {
        return new Response(JSON.stringify({ error: 'orderedIds array is required.' }), {
          status: 400,
          headers: ADMIN_JSON_HEADERS
        });
      }

      const [items, categories] = await Promise.all([
        getArchiveItems(env),
        getArchiveCategories(env)
      ]);

      const byId = new Map();
      items.forEach((it) => {
        if (it && it.id) byId.set(it.id, it);
      });

      const reordered = [];
      const seen = new Set();
      body.orderedIds.forEach((rawId) => {
        const id = typeof rawId === 'string' ? rawId : '';
        if (id && byId.has(id) && !seen.has(id)) {
          seen.add(id);
          reordered.push(byId.get(id));
        }
      });

      // Append any remaining items not listed so no entry is ever lost
      items.forEach((it) => {
        if (it && it.id && !seen.has(it.id)) {
          seen.add(it.id);
          reordered.push(it);
        }
      });

      await env.NEWS_KV.put('archive_items', JSON.stringify(reordered));

      return new Response(JSON.stringify({
        success: true,
        items: reordered,
        counts: computeArchiveCounts(reordered, categories)
      }), {
        status: 200,
        headers: ADMIN_JSON_HEADERS
      });
    }

    // 6.6c3 ADMIN ARCHIVE STATISTICS API (/api/admin/stats)
    if (pathname === '/api/admin/stats') {
      const verified = await verifyAdminSession(request, env);
      if (!verified) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: ADMIN_JSON_HEADERS
        });
      }
      if (request.method !== 'GET') {
        return new Response(JSON.stringify({ error: 'Method not allowed' }), {
          status: 405,
          headers: ADMIN_JSON_HEADERS
        });
      }

      const [items, categories, rawDownloads] = await Promise.all([
        getArchiveItems(env),
        getArchiveCategories(env),
        env && env.NEWS_KV ? env.NEWS_KV.get('download_counts') : Promise.resolve(null)
      ]);

      let downloadCounts = {};
      if (rawDownloads) {
        try { downloadCounts = JSON.parse(rawDownloads) || {}; } catch (_) {}
      }

      let totalDownloads = 0;
      items.forEach((it) => {
        if (!it || !it.id) return;
        const safeId = String(it.id).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100);
        totalDownloads += parseInt(downloadCounts[safeId], 10) || 0;
      });

      const countsObj = computeArchiveCounts(items, categories);
      const categoryDistribution = categories.map((cat) => ({
        id: cat.id,
        name: cat.name,
        icon: cat.icon || '📁',
        count: countsObj.categories[cat.id] || 0
      }));

      const catLookup = new Map(categories.map((c) => [c.id, c]));
      const recentlyAdded = [...items]
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
        .slice(0, 5)
        .map((it) => {
          const catMeta = catLookup.get(it.category);
          return {
            id: it.id,
            title: it.title || it.title_en || it.id,
            category: it.category,
            categoryLabel: catMeta ? `${catMeta.icon || '📁'} ${catMeta.name}` : it.category,
            createdAt: it.createdAt || null
          };
        });

      return new Response(JSON.stringify({
        totalDownloads,
        totalEntries: items.length,
        categoryDistribution,
        recentlyAdded
      }), {
        status: 200,
        headers: ADMIN_JSON_HEADERS
      });
    }

    // 6.6d ADMIN CATEGORY MANAGEMENT API (/api/admin/categories)
    if (pathname === '/api/admin/categories') {
      const verified = await verifyAdminSession(request, env);
      if (!verified) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: ADMIN_JSON_HEADERS
        });
      }

      if (!env || !env.NEWS_KV) {
        return new Response(JSON.stringify({ error: 'Storage backend unavailable' }), {
          status: 503,
          headers: ADMIN_JSON_HEADERS
        });
      }

      if (request.method === 'GET') {
        const [items, categories] = await Promise.all([
          getArchiveItems(env),
          getArchiveCategories(env)
        ]);
        return new Response(JSON.stringify({
          categories: [PROTECTED_SYSTEM_CATEGORY, ...categories],
          counts: computeArchiveCounts(items, categories)
        }), {
          status: 200,
          headers: ADMIN_JSON_HEADERS
        });
      }

      if (request.method === 'POST') {
        let body = {};
        try {
          body = await request.json();
        } catch (_) {
          return new Response(JSON.stringify({ error: 'Invalid JSON payload' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }

        const name = typeof body.name === 'string' ? body.name.trim() : '';
        const icon = typeof body.icon === 'string' ? body.icon.trim() : '';
        let id = typeof body.id === 'string' ? body.id.trim() : '';
        if (!id) id = slugifyCategoryId(name);

        if (!name) {
          return new Response(JSON.stringify({ error: 'Category name is required.' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }
        if (!icon) {
          return new Response(JSON.stringify({ error: 'Category icon/emoji is required.' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }
        if (!id || isReservedCategoryId(id)) {
          return new Response(JSON.stringify({ error: 'Invalid or reserved category identifier.' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }

        const [categories, items] = await Promise.all([
          getArchiveCategories(env),
          getArchiveItems(env)
        ]);

        const duplicate = categories.some((c) => c.id.toLowerCase() === id.toLowerCase());
        if (duplicate) {
          return new Response(JSON.stringify({ error: `Category identifier "${id}" already exists.` }), {
            status: 409,
            headers: ADMIN_JSON_HEADERS
          });
        }

        const newCategory = {
          id,
          name,
          icon,
          createdAt: Date.now()
        };

        const updatedCategories = [...categories, newCategory];
        await env.NEWS_KV.put('archive_categories', JSON.stringify(updatedCategories));

        return new Response(JSON.stringify({
          success: true,
          category: newCategory,
          categories: [PROTECTED_SYSTEM_CATEGORY, ...updatedCategories],
          counts: computeArchiveCounts(items, updatedCategories)
        }), {
          status: 201,
          headers: ADMIN_JSON_HEADERS
        });
      }

      if (request.method === 'PUT') {
        let body = {};
        try {
          body = await request.json();
        } catch (_) {
          return new Response(JSON.stringify({ error: 'Invalid JSON payload' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }

        const originalId = typeof body.originalId === 'string' ? body.originalId.trim() : '';
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        const icon = typeof body.icon === 'string' ? body.icon.trim() : '';
        let newId = typeof body.id === 'string' ? body.id.trim() : originalId;

        if (!originalId || isReservedCategoryId(originalId)) {
          return new Response(JSON.stringify({ error: 'Protected system category cannot be edited.' }), {
            status: 403,
            headers: ADMIN_JSON_HEADERS
          });
        }
        if (!name || !icon || !newId || isReservedCategoryId(newId)) {
          return new Response(JSON.stringify({ error: 'Valid category name, icon, and identifier are required.' }), {
            status: 400,
            headers: ADMIN_JSON_HEADERS
          });
        }

        const [categories, items] = await Promise.all([
          getArchiveCategories(env),
          getArchiveItems(env)
        ]);

        const idx = categories.findIndex((c) => c.id === originalId);
        if (idx === -1) {
          return new Response(JSON.stringify({ error: 'Category not found.' }), {
            status: 404,
            headers: ADMIN_JSON_HEADERS
          });
        }

        if (newId !== originalId && categories.some((c, i) => i !== idx && c.id.toLowerCase() === newId.toLowerCase())) {
          return new Response(JSON.stringify({ error: `Category identifier "${newId}" is already in use.` }), {
            status: 409,
            headers: ADMIN_JSON_HEADERS
          });
        }

        const updatedCategories = [...categories];
        const existingCat = updatedCategories[idx];
        const updatedCat = {
          ...existingCat,
          id: newId,
          name,
          icon,
          updatedAt: Date.now()
        };
        if (existingCat.name_en && existingCat.name !== name) {
          updatedCat.name_en = name;
        }
        updatedCategories[idx] = updatedCat;
        await env.NEWS_KV.put('archive_categories', JSON.stringify(updatedCategories));

        let updatedItems = items;
        if (newId !== originalId) {
          updatedItems = items.map((item) => {
            if (!item) return item;
            let changed = false;
            const copy = { ...item };
            if (copy.category === originalId) {
              copy.category = newId;
              changed = true;
            }
            if (copy.subCategory === originalId) {
              copy.subCategory = newId;
              changed = true;
            }
            return changed ? copy : item;
          });
          await env.NEWS_KV.put('archive_items', JSON.stringify(updatedItems));
        }

        return new Response(JSON.stringify({
          success: true,
          category: updatedCat,
          categories: [PROTECTED_SYSTEM_CATEGORY, ...updatedCategories],
          items: updatedItems,
          counts: computeArchiveCounts(updatedItems, updatedCategories)
        }), {
          status: 200,
          headers: ADMIN_JSON_HEADERS
        });
      }

      if (request.method === 'DELETE') {
        let body = {};
        try {
          body = await request.json();
        } catch (_) {}

        const id = (typeof body.id === 'string' ? body.id.trim() : '') || (url.searchParams.get('id') || '').trim();
        const mode = typeof body.mode === 'string' ? body.mode.trim() : (url.searchParams.get('mode') || '').trim();
        const targetCategoryId = typeof body.targetCategoryId === 'string' ? body.targetCategoryId.trim() : (url.searchParams.get('targetCategoryId') || '').trim();

        if (!id || isReservedCategoryId(id)) {
          return new Response(JSON.stringify({ error: 'Protected system category Összes cannot be deleted.' }), {
            status: 403,
            headers: ADMIN_JSON_HEADERS
          });
        }

        const [categories, items] = await Promise.all([
          getArchiveCategories(env),
          getArchiveItems(env)
        ]);

        const catExists = categories.some((c) => c.id === id);
        if (!catExists) {
          return new Response(JSON.stringify({ error: 'Category not found.' }), {
            status: 404,
            headers: ADMIN_JSON_HEADERS
          });
        }

        const affectedCount = items.filter((it) => it && (it.category === id || it.subCategory === id)).length;

        let nextItems = items;
        if (affectedCount > 0) {
          if (mode === 'move') {
            if (!targetCategoryId || targetCategoryId === id || isReservedCategoryId(targetCategoryId) || !categories.some((c) => c.id === targetCategoryId)) {
              return new Response(JSON.stringify({ error: 'Please select a valid target category to move entries into.' }), {
                status: 400,
                headers: ADMIN_JSON_HEADERS
              });
            }
            nextItems = items.map((it) => {
              if (!it) return it;
              const copy = { ...it };
              if (copy.category === id) copy.category = targetCategoryId;
              if (copy.subCategory === id) {
                if (copy.category !== targetCategoryId) copy.subCategory = targetCategoryId;
                else delete copy.subCategory;
              }
              return copy;
            });
          } else if (mode === 'delete_entries') {
            nextItems = items
              .filter((it) => !it || it.category !== id)
              .map((it) => {
                if (it && it.subCategory === id) {
                  const copy = { ...it };
                  delete copy.subCategory;
                  return copy;
                }
                return it;
              });
          } else {
            return new Response(JSON.stringify({
              error: `Category contains ${affectedCount} archive entries. Choose whether to move or delete them.`,
              entryCount: affectedCount
            }), {
              status: 400,
              headers: ADMIN_JSON_HEADERS
            });
          }

          await env.NEWS_KV.put('archive_items', JSON.stringify(nextItems));
        }

        const nextCategories = categories.filter((c) => c.id !== id);
        await env.NEWS_KV.put('archive_categories', JSON.stringify(nextCategories));

        return new Response(JSON.stringify({
          success: true,
          categories: [PROTECTED_SYSTEM_CATEGORY, ...nextCategories],
          items: nextItems,
          counts: computeArchiveCounts(nextItems, nextCategories)
        }), {
          status: 200,
          headers: ADMIN_JSON_HEADERS
        });
      }

      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: ADMIN_JSON_HEADERS
      });
    }

    // 6.7 ADMIN PAGES (/admin, /admin-login.html, /admin-dashboard.html)
    if (pathname === '/admin-login.html' || pathname === '/admin-dashboard.html') {
      return Response.redirect(new URL('/admin', request.url).toString(), 302);
    }

    if (pathname === '/admin' || pathname === '/admin/') {
      const verified = await verifyAdminSession(request, env);
      const targetAsset = verified ? '/admin-dashboard.html' : '/admin-login.html';
      if (env && env.ASSETS) {
        const assetRes = await env.ASSETS.fetch(new Request(new URL(targetAsset, request.url), request));
        const headers = new Headers(assetRes.headers);
        headers.set('cache-control', 'no-store, no-cache, must-revalidate');
        return new Response(assetRes.body, {
          status: assetRes.status,
          headers
        });
      }
    }

    // 6.8 TIMELINE, COMICS, SOUNDTRACKS & MINIGAMES ROUTE SUPPORT
    if (pathname === '/minigames' || pathname === '/minigames/' || pathname.startsWith('/minigames/')) {
      if (env && env.ASSETS) {
        const indexUrl = new URL('/', request.url);
        return env.ASSETS.fetch(new Request(indexUrl, request));
      }
    }

    if (pathname === '/soundtracks' || pathname === '/soundtracks/' || pathname.startsWith('/soundtracks/')) {
      if (env && env.ASSETS) {
        const indexUrl = new URL('/', request.url);
        return env.ASSETS.fetch(new Request(indexUrl, request));
      }
    }

    if (pathname === '/comics' || pathname === '/comics/' || pathname.startsWith('/comics/')) {
      if (env && env.ASSETS) {
        const indexUrl = new URL('/', request.url);
        return env.ASSETS.fetch(new Request(indexUrl, request));
      }
    }

    if (pathname === '/timeline' || pathname === '/timeline/' || pathname.startsWith('/timeline/')) {
      if (env && env.ASSETS) {
        const indexUrl = new URL('/', request.url);
        return env.ASSETS.fetch(new Request(indexUrl, request));
      }
    }

    // 7. Serve static assets via ASSETS binding
    if (env && env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return fetch(request);
  }
};
