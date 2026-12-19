import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const inFlightAiMatches = new Map<string, Promise<Record<string, unknown>>>();
let aiQuotaCooldownUntil = 0;

function isQuotaOrRateLimitError(err: unknown): boolean {
  const status =
    typeof (err as { status?: unknown })?.status === 'number'
      ? (err as { status: number }).status
      : 0;
  if (status === 429) return true;
  const msg = err instanceof Error ? err.message : String(err || '');
  return /\b429\b|rate\s*limit|resource_exhausted|quota|per\s*day/i.test(msg);
}

function getQuotaCooldownMs(err: unknown): number {
  const msg = err instanceof Error ? err.message : String(err || '');
  const isDaily = /per\s*day|daily|limit:\s*20|quota/i.test(msg);
  if (!isDaily) return 60 * 1000; // 1 min for short burst limits
  const retryMatch = msg.match(/retry in\s+(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?/i);
  if (retryMatch) {
    const hours = Number(retryMatch[1] || 0);
    const mins = Number(retryMatch[2] || 0);
    const secs = Number(retryMatch[3] || 0);
    const parsedMs = (hours * 3600 + mins * 60 + secs) * 1000;
    if (parsedMs > 0) {
      // Clamp to 30 min max so upgrading/resetting recovers promptly without stalling forever
      return Math.min(30 * 60 * 1000, Math.max(2 * 60 * 1000, parsedMs));
    }
  }
  return 15 * 60 * 1000;
}

function safeParseAiJson<T>(rawText: string): T | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  const fenced = trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try {
    return JSON.parse(fenced) as T;
  } catch {
    const start = fenced.indexOf('{');
    const end = fenced.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(fenced.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function withSoftTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, ms);
    promise
      .then((val) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(val);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(fallback);
        }
      });
  });
}

async function runGeminiJsonMatch(
  ai: GoogleGenAI,
  systemInstruction: string,
  inputJson: string
): Promise<string> {
  const callOnce = () =>
    ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      store: false,
      generation_config: { thinking_level: 'minimal' },
      system_instruction: systemInstruction,
      input: inputJson,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            bestAudioId: { type: 'string' },
            bestOfficialVideoId: { type: 'string' },
            bestLyricsIndex: { type: 'integer' },
            videoLyricsOffsetSec: { type: 'number' },
            cleanArtist: { type: 'string' },
            cleanTitle: { type: 'string' },
            reason: { type: 'string' },
          },
          required: [
            'bestAudioId',
            'bestOfficialVideoId',
            'bestLyricsIndex',
            'videoLyricsOffsetSec',
            'cleanArtist',
            'cleanTitle',
            'reason',
          ],
        },
      },
    });

  try {
    const interaction = await callOnce();
    return interaction.output_text?.trim() || '';
  } catch (err) {
    // Never retry 429 rate-limit / daily quota errors
    if (isQuotaOrRateLimitError(err)) {
      throw err;
    }
    const status =
      typeof (err as { status?: unknown })?.status === 'number'
        ? (err as { status: number }).status
        : 0;
    const isTransientServerError = status === 500 || status === 503 || status === 504;
    if (!isTransientServerError) throw err;
    await new Promise((resolve) => setTimeout(resolve, 700));
    const retryInteraction = await callOnce();
    return retryInteraction.output_text?.trim() || '';
  }
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type ReleaseType = 'Álbum' | 'EP' | 'Single';

type ArtistRefItem = {
  id: string;
  name: string;
  picture?: string;
};

type TrackItem = {
  id: string;
  title: string;
  cleanTitle?: string;
  artist: string;
  artistId?: string;
  artists?: ArtistRefItem[];
  album?: string;
  albumId?: string;
  releaseType?: ReleaseType;
  releaseYear?: string;
  duration: string;
  durationSec: number;
  studioDurationSec?: number;
  views: string;
  thumbnail: string;
  coverArt?: string;
  isOfficialVideo?: boolean;
  officialVideoId?: string;
  isAudioTrack?: boolean;
  isTopicChannel?: boolean;
  variantLabel?: string;
  isLive?: boolean;
};

type AlbumMetadata = {
  cleanTitle?: string;
  artist?: string;
  artistId?: string;
  artists?: ArtistRefItem[];
  album?: string;
  albumId?: string;
  releaseType?: ReleaseType;
  releaseYear?: string;
  coverArt?: string;
  studioDurationSec?: number;
};

type CacheEntry<T> = {
  expiresAt: number;
  data: T;
};

type LyricLine = {
  timeSec: number;
  text: string;
  isInstrumental?: boolean;
};

const PORT = Number(process.env.PORT) || 3000;
const VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;
const CACHE_TTL_MS = 1000 * 60 * 20;
const META_TTL_MS = 1000 * 60 * 60 * 24;
const cache = new Map<string, CacheEntry<unknown>>();

const MOOD_QUERIES: Record<string, string> = {
  featured: 'musica latina exitos audio oficial',
  urbano: 'reggaeton urbano latino single audio oficial',
  pop: 'pop en espanol exitos audio oficial',
  rock: 'rock en espanol clasicos audio oficial',
  electronic: 'electronica melodic house single audio',
  chill: 'chill indie R&B late night song audio',
  baladas: 'baladas en espanol clasicos audio oficial',
  jazz: 'modern jazz instrumental track album',
};

const FALLBACK_CATALOG: Record<string, TrackItem[]> = {
  featured: [
    { id: 'kJQP7kiw5Fk', title: 'Despacito', cleanTitle: 'Despacito', artist: 'Luis Fonsi ft. Daddy Yankee', duration: '4:42', durationSec: 282, views: '8.6B', thumbnail: 'https://i.ytimg.com/vi/kJQP7kiw5Fk/hqdefault.jpg', isOfficialVideo: true },
    { id: 'TmKh7lAwnBI', title: 'DÁKITI', cleanTitle: 'DÁKITI', artist: 'Bad Bunny x Jhay Cortez', duration: '3:33', durationSec: 213, views: '1.5B', thumbnail: 'https://i.ytimg.com/vi/TmKh7lAwnBI/hqdefault.jpg', isOfficialVideo: true },
    { id: '4NRXx6U8ABQ', title: 'Blinding Lights', cleanTitle: 'Blinding Lights', artist: 'The Weeknd', duration: '4:23', durationSec: 263, views: '890M', thumbnail: 'https://i.ytimg.com/vi/4NRXx6U8ABQ/hqdefault.jpg', isOfficialVideo: true },
    { id: 'pRpeEdMmmQ0', title: 'Waka Waka (This Time for Africa)', cleanTitle: 'Waka Waka', artist: 'Shakira', duration: '3:31', durationSec: 211, views: '4.1B', thumbnail: 'https://i.ytimg.com/vi/pRpeEdMmmQ0/hqdefault.jpg', isOfficialVideo: true },
    { id: 'JGwWNGJdvx8', title: 'Shape of You', cleanTitle: 'Shape of You', artist: 'Ed Sheeran', duration: '4:24', durationSec: 264, views: '6.3B', thumbnail: 'https://i.ytimg.com/vi/JGwWNGJdvx8/hqdefault.jpg', isOfficialVideo: true },
    { id: 'fJ9rUzIMcZQ', title: 'Bohemian Rhapsody', cleanTitle: 'Bohemian Rhapsody', artist: 'Queen', duration: '5:59', durationSec: 359, views: '1.9B', thumbnail: 'https://i.ytimg.com/vi/fJ9rUzIMcZQ/hqdefault.jpg', isOfficialVideo: true },
    { id: '7wtfhZwyrcc', title: 'Believer', cleanTitle: 'Believer', artist: 'Imagine Dragons', duration: '3:37', durationSec: 217, views: '2.7B', thumbnail: 'https://i.ytimg.com/vi/7wtfhZwyrcc/hqdefault.jpg', isOfficialVideo: true },
    { id: 'hT_nvWreIhg', title: 'Counting Stars', cleanTitle: 'Counting Stars', artist: 'OneRepublic', duration: '4:44', durationSec: 284, views: '4.1B', thumbnail: 'https://i.ytimg.com/vi/hT_nvWreIhg/hqdefault.jpg', isOfficialVideo: true },
  ],
  urbano: [
    { id: 'TmKh7lAwnBI', title: 'DÁKITI', cleanTitle: 'DÁKITI', artist: 'Bad Bunny x Jhay Cortez', duration: '3:33', durationSec: 213, views: '1.5B', thumbnail: 'https://i.ytimg.com/vi/TmKh7lAwnBI/hqdefault.jpg', isOfficialVideo: true },
    { id: 'wnJ6LuUFpMo', title: 'Mi Gente', cleanTitle: 'Mi Gente', artist: 'J Balvin, Willy William', duration: '3:06', durationSec: 186, views: '3.4B', thumbnail: 'https://i.ytimg.com/vi/wnJ6LuUFpMo/hqdefault.jpg', isOfficialVideo: true },
    { id: 'Sa8NREI_IPs', title: 'Tusa', cleanTitle: 'Tusa', artist: 'KAROL G, Nicki Minaj', duration: '3:28', durationSec: 208, views: '1.6B', thumbnail: 'https://i.ytimg.com/vi/Sa8NREI_IPs/hqdefault.jpg', isOfficialVideo: true },
    { id: 'kJQP7kiw5Fk', title: 'Despacito', cleanTitle: 'Despacito', artist: 'Luis Fonsi ft. Daddy Yankee', duration: '4:42', durationSec: 282, views: '8.6B', thumbnail: 'https://i.ytimg.com/vi/kJQP7kiw5Fk/hqdefault.jpg', isOfficialVideo: true },
  ],
  rock: [
    { id: 'fJ9rUzIMcZQ', title: 'Bohemian Rhapsody', cleanTitle: 'Bohemian Rhapsody', artist: 'Queen', duration: '5:59', durationSec: 359, views: '1.9B', thumbnail: 'https://i.ytimg.com/vi/fJ9rUzIMcZQ/hqdefault.jpg', isOfficialVideo: true },
    { id: 'hTWKbfoikeg', title: 'Smells Like Teen Spirit', cleanTitle: 'Smells Like Teen Spirit', artist: 'Nirvana', duration: '4:39', durationSec: 279, views: '1.9B', thumbnail: 'https://i.ytimg.com/vi/hTWKbfoikeg/hqdefault.jpg', isOfficialVideo: true },
    { id: '1w7OgIMMRc4', title: 'Sweet Child O\' Mine', cleanTitle: 'Sweet Child O\' Mine', artist: 'Guns N\' Roses', duration: '5:03', durationSec: 303, views: '1.7B', thumbnail: 'https://i.ytimg.com/vi/1w7OgIMMRc4/hqdefault.jpg', isOfficialVideo: true },
    { id: '4fndeDfaWCg', title: 'Lamento Boliviano', cleanTitle: 'Lamento Boliviano', artist: 'Los Enanitos Verdes', duration: '3:44', durationSec: 224, views: '310M', thumbnail: 'https://i.ytimg.com/vi/4fndeDfaWCg/hqdefault.jpg' },
  ],
  chill: [
    { id: 'jfKfPfyJRdk', title: 'lofi hip hop radio', cleanTitle: 'lofi hip hop radio', artist: 'Lofi Girl', duration: 'LIVE', durationSec: 0, views: 'Live', thumbnail: 'https://i.ytimg.com/vi/jfKfPfyJRdk/hqdefault.jpg', isLive: true },
    { id: 'lTRiuFIWV54', title: '1 A.M Study Session', cleanTitle: '1 A.M Study Session', artist: 'Lofi Girl', duration: '1:01:14', durationSec: 3674, views: '110M', thumbnail: 'https://i.ytimg.com/vi/lTRiuFIWV54/hqdefault.jpg' },
  ],
  electronic: [
    { id: 'gCYcHz2k5x0', title: 'Animals', cleanTitle: 'Animals', artist: 'Martin Garrix', duration: '3:12', durationSec: 192, views: '1.8B', thumbnail: 'https://i.ytimg.com/vi/gCYcHz2k5x0/hqdefault.jpg', isOfficialVideo: true },
    { id: '60ItHLz5WEA', title: 'Faded', cleanTitle: 'Faded', artist: 'Alan Walker', duration: '3:33', durationSec: 213, views: '3.7B', thumbnail: 'https://i.ytimg.com/vi/60ItHLz5WEA/hqdefault.jpg', isOfficialVideo: true },
    { id: 'IcrbM1l_BoI', title: 'Wake Me Up', cleanTitle: 'Wake Me Up', artist: 'Avicii', duration: '4:33', durationSec: 273, views: '2.4B', thumbnail: 'https://i.ytimg.com/vi/IcrbM1l_BoI/hqdefault.jpg', isOfficialVideo: true },
    { id: '5NV6Rdv1a3I', title: 'Get Lucky', cleanTitle: 'Get Lucky', artist: 'Daft Punk ft. Pharrell Williams', duration: '4:09', durationSec: 249, views: '760M', thumbnail: 'https://i.ytimg.com/vi/5NV6Rdv1a3I/hqdefault.jpg', isOfficialVideo: true },
  ],
};

function getCached<T>(key: string): T | null {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    cache.delete(key);
    return null;
  }
  return hit.data as T;
}

function setCached<T>(key: string, data: T, ttlMs = CACHE_TTL_MS): void {
  if (cache.size > 600) {
    const firstKey = cache.keys().next().value;
    if (firstKey) cache.delete(firstKey);
  }
  cache.set(key, { expiresAt: Date.now() + ttlMs, data });
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanTrackTitle(rawTitle: string): string {
  return rawTitle
    .replace(/\([^)]*(?:official|oficial|video|audio|lyric|letra|visualizer|hd|4k|en vivo|ft\.?|feat\.?|clip|music video|remastered|version)[^)]*\)/gi, '')
    .replace(/\[[^\]]*(?:official|oficial|video|audio|lyric|letra|visualizer|hd|4k|en vivo|music video|remastered)[^\]]*\]/gi, '')
    .replace(/\|.*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function splitArtistAndTitle(rawTitle: string, fallbackArtist: string): { artist: string; title: string } {
  const cleaned = cleanTrackTitle(rawTitle);
  const cleanFallbackArtist = fallbackArtist
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/VEVO$/i, '')
    .replace(/Official$/i, '')
    .trim();

  const sepMatch = cleaned.match(/^(.+?)\s[-–—]\s(.+)$/);
  if (sepMatch) {
    return {
      artist: sepMatch[1].trim(),
      title: sepMatch[2].trim(),
    };
  }

  return {
    artist: cleanFallbackArtist || 'YouTube Music',
    title: cleaned || rawTitle.trim(),
  };
}

function isOfficialMusicVideoTitle(rawTitle: string): boolean {
  const lower = rawTitle.toLowerCase();
  const hasVideoSignal =
    /(official\s*(?:music\s*)?video|video\s*oficial|videoclip\s*oficial|music\s*video|m\/v|official\s*mv|official\s*clip)/i.test(
      lower
    );
  const isAudioOnly =
    /(official\s*audio|audio\s*oficial|lyric\s*video|lyrics|letra|visualizer|pseudo\s*video|topic)/i.test(
      lower
    );
  return hasVideoSignal && !isAudioOnly;
}

function isAudioOnlyTitle(rawTitle: string, isTopicChannel: boolean): boolean {
  if (isTopicChannel) return true;
  if (isOfficialMusicVideoTitle(rawTitle)) return false;
  return /(official\s*audio|audio\s*oficial|audio|provided to youtube|lyric\s*video|lyrics|letra|album\s*version)/i.test(
    rawTitle
  );
}

function isUndesiredVariant(rawTitle: string, targetTitle: string): boolean {
  const lower = rawTitle.toLowerCase();
  const targetLower = targetTitle.toLowerCase();
  const checks = [
    'remix',
    'cover',
    'karaoke',
    'instrumental',
    'slowed',
    'reverb',
    'sped up',
    'nightcore',
    '8d',
    'live',
    'en vivo',
    'concierto',
    'concert',
    'acoustic',
    'acustico',
    'acústico',
    'reaction',
    'reacción',
    'tutorial',
    'piano',
    'guitar',
    'mashup',
  ];
  return checks.some((word) => lower.includes(word) && !targetLower.includes(word));
}

function detectVariantLabel(rawTitle: string): string | null {
  const lower = rawTitle.toLowerCase();
  if (/\b(slowed|reverb)\b/.test(lower)) return 'Slowed & Reverb';
  if (/\b(sped\s*up|speed\s*up|nightcore)\b/.test(lower)) return 'Sped Up';
  if (/\b(remix|rmx)\b/.test(lower)) return 'Remix';
  if (/\b(acoustic|ac[uú]stico|ac[uú]stica|unplugged|piano\s*version)\b/.test(lower)) return 'Acústico';
  if (/\b(en\s*vivo|live|concierto|concert|tiny\s*desk|session|sesi[oó]n\s*en\s*vivo)\b/.test(lower)) return 'En vivo';
  if (/\b(extended|versi[oó]n\s*extendida|long\s*version)\b/.test(lower)) return 'Extendida';
  if (/\b(karaoke)\b/.test(lower)) return 'Karaoke';
  if (/\b(instrumental)\b/.test(lower)) return 'Instrumental';
  if (/\b(cover)\b/.test(lower)) return 'Cover';
  if (/\b(demo)\b/.test(lower)) return 'Demo';
  if (/\b(mashup)\b/.test(lower)) return 'Mashup';
  if (/\b(radio\s*edit)\b/.test(lower)) return 'Radio Edit';
  if (/\b(8d\s*audio|\b8d\b)\b/.test(lower)) return '8D Audio';
  return null;
}

function stripVariantWords(title: string): string {
  return title
    .replace(/\([^)]*(?:remix|rmx|live|en vivo|acoustic|ac[uú]stico|ac[uú]stica|unplugged|slowed|reverb|sped\s*up|nightcore|extended|karaoke|instrumental|cover|demo|mashup|radio\s*edit|8d|letra|lyrics|audio|video|official|oficial|subtitulado|hd|4k|hq|feat\.?|ft\.?)[^)]*\)/gi, '')
    .replace(/\[[^\]]*(?:remix|rmx|live|en vivo|acoustic|ac[uú]stico|ac[uú]stica|unplugged|slowed|reverb|sped\s*up|nightcore|extended|karaoke|instrumental|cover|demo|mashup|radio\s*edit|8d|letra|lyrics|audio|video|official|oficial|subtitulado|hd|4k|hq)[^\]]*\]/gi, '')
    .replace(/\b(?:ft\.?|feat\.?|featuring)\b.*$/i, '')
    .replace(/\b(?:remix|rmx|en vivo|live|acoustic|ac[uú]stico|slowed|reverb|sped\s*up|nightcore|karaoke|instrumental|cover|letra|lyrics|audio oficial|official audio|video oficial|official video|music video|videoclip|subtitulado|hd|4k)\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function primaryArtistKey(artist: string): string {
  const first = artist
    .split(/\s*(?:,|&|\bx\b|\bft\.?\b|\bfeat\.?\b|\by\b|\band\b)\s*/i)[0]
    .trim();
  return normalizeText(first || artist);
}

function parseViewCount(raw: string): number {
  if (!raw) return 0;
  const cleaned = raw.toLowerCase().replace(/,/g, '.').replace(/\s+/g, ' ');
  const m = cleaned.match(/([\d.]+)\s*(b|bn|billion|mil\s*m|m|mn|millones?|k|mil)?/i);
  if (!m) return 0;
  const num = Number.parseFloat(m[1].replace(/\.(?=\d{3}\b)/g, ''));
  if (!Number.isFinite(num)) return 0;
  const unit = (m[2] || '').toLowerCase();
  if (unit.startsWith('b') || unit.includes('mil m')) return num * 1_000_000_000;
  if (unit.startsWith('m') && unit !== 'mil') return num * 1_000_000;
  if (unit.startsWith('k') || unit === 'mil') return num * 1_000;
  return num;
}

function isLikelyReuploadOrParody(title: string, channelArtist: string): boolean {
  const combined = `${title} ${channelArtist}`.toLowerCase();
  return /\b(rewrite|parody|parodia|random lyrics|lyrics?\s*video|letra\s*\/\s*lyrics|karaoke|reaction|reacci[oó]n|tutorial|slowed|reverb|sped\s*up|nightcore|8d\s*audio)\b/i.test(
    combined
  );
}

function scoreOriginalPriority(track: TrackItem, query: string): number {
  const parsedTitle = stripVariantWords(track.cleanTitle || track.title);
  const fullTitle = stripVariantWords(track.title);
  const rel = Math.max(
    scoreCandidate(query, '', parsedTitle, track.artist),
    scoreCandidate(query, '', fullTitle, track.artist)
  );
  let score = rel;

  // Prefer genuine YouTube Music Topic / official audio masters
  if (track.isTopicChannel) score += 90;
  if (/(official\s*audio|audio\s*oficial|provided to youtube|\(audio\))/i.test(track.title)) score += 55;
  if (track.isOfficialVideo) score += 22;

  // Strongly reward when the channel itself matches the query artist (avoids random re-uploaders like "DJ DY")
  const qNorm = normalizeText(query);
  const artistNorm = primaryArtistKey(track.artist);
  if (artistNorm && artistNorm.length >= 3 && qNorm.includes(artistNorm)) {
    score += 55;
  }

  // Log-scaled view count bonus so authentic viral hits always outrank tiny re-uploads
  const views = parseViewCount(track.views);
  if (views > 0) {
    score += Math.min(45, Math.log10(views + 1) * 4.5);
  }

  // Penalize lyric re-uploads, fan channels, parodies, and long loops
  if (/(letra|lyrics|subtitulado|lyric\s*video)/i.test(track.title)) score -= 35;
  if (/(nation|network|vibes|zonex|lyrics|karaoke|rewrite|tonight show)/i.test(track.artist)) score -= 30;
  if (isLikelyReuploadOrParody(track.title, track.artist)) score -= 25;
  if (track.isLive) score -= 45;
  if (track.durationSec > 10 * 60) score -= 120;
  if (track.durationSec > 0 && track.durationSec < 95) score -= 35; // skip short snippets
  return score;
}

function extractCoreSongToken(title: string, artistHint = ''): string {
  let cleaned = stripVariantWords(title)
    .replace(/[\u{1F300}-\u{1FAFF}]/gu, '')
    .replace(/[^\p{L}\p{N}\s\-–—]/gu, ' ')
    .trim();
  // Catch malformed "Artist -Title" / "Artist-Title" inside titles
  const compactSep = cleaned.match(/^(.{2,30}?)\s*[-–—]\s*(.{2,})$/);
  if (compactSep) {
    const leftNorm = normalizeText(compactSep[1]);
    const hintNorm = normalizeText(artistHint);
    if (!hintNorm || leftNorm.includes(hintNorm) || hintNorm.includes(leftNorm) || leftNorm.split(' ').length <= 3) {
      cleaned = compactSep[2].trim();
    }
  }
  return normalizeText(cleaned);
}

function groupAndDeduplicateSearch(
  rawTracks: TrackItem[],
  query: string,
  mode: string
): { topResult: TrackItem | null; variants: TrackItem[]; moreResults: TrackItem[]; flat: TrackItem[] } {
  if (rawTracks.length === 0) {
    return { topResult: null, variants: [], moreResults: [], flat: [] };
  }

  // In song/all mode, strip out obvious >10-minute lyric loops / compilations if normal-length tracks exist
  const reasonable =
    mode === 'live'
      ? rawTracks
      : rawTracks.filter((t) => !(t.durationSec > 10 * 60) && !/\b(rewrite|random lyrics|parody|parodia)\b/i.test(t.title));
  const workingPool = reasonable.length >= 3 ? reasonable : rawTracks;

  // Step 1: Pick the single best candidate from the entire pool first as the priority Top Result
  const scoredPool = workingPool
    .map((track) => ({
      track: {
        ...track,
        variantLabel: mode === 'live' ? undefined : detectVariantLabel(track.title) || undefined,
      },
      score: scoreOriginalPriority(track, query),
    }))
    .sort((a, b) => b.score - a.score);

  const nonVariantPool = scoredPool.filter((entry) => !entry.track.variantLabel);
  const topEntry = (nonVariantPool.length > 0 ? nonVariantPool : scoredPool)[0];
  const topPick = { ...topEntry.track };
  if (topPick.isOfficialVideo && !topPick.officialVideoId) {
    topPick.officialVideoId = topPick.id;
  }

  const topArtistNorm = primaryArtistKey(topPick.artist);
  const topCoreTitle = extractCoreSongToken(topPick.cleanTitle || topPick.title, topPick.artist);
  const queryWords = normalizeText(query)
    .split(/\s+/)
    .filter((w) => w.length >= 3);

  // Build distinctive word list keeping short words like "la" intact (fixes "Viva La Vida")
  const artistWords = new Set(
    normalizeText(topPick.artist)
      .split(/\s+/)
      .filter(Boolean)
  );
  const topTitleWords = topCoreTitle
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !artistWords.has(w));
  const effectiveWords = topTitleWords.length > 0 ? topTitleWords : topCoreTitle.split(/\s+/).filter(Boolean);
  const anchorTitle = effectiveWords.join(' ');

  const isSameSongAsTop = (item: TrackItem) => {
    const itemFullNorm = normalizeText(`${item.title} ${item.cleanTitle || ''}`);
    const itemArtistNorm = primaryArtistKey(item.artist);
    const itemCoreTitle = extractCoreSongToken(item.cleanTitle || item.title, item.artist);

    // Exact base title match
    if (topCoreTitle && itemCoreTitle === topCoreTitle) {
      if (!topArtistNorm || !itemArtistNorm || itemArtistNorm === topArtistNorm || itemFullNorm.includes(topArtistNorm)) {
        return true;
      }
      if (topCoreTitle.length >= 5) return true;
    }

    // All distinctive words appear in the candidate title (catches "Viva La Vida", lyric re-uploads, covers, etc.)
    const containsAllTitleWords =
      anchorTitle.length >= 4 &&
      effectiveWords.length > 0 &&
      (itemFullNorm.includes(anchorTitle) ||
        effectiveWords.every((w) => new RegExp(`\\b${w}\\b`).test(itemFullNorm)));

    if (containsAllTitleWords) {
      const mentionsTopArtist =
        (topArtistNorm && topArtistNorm.length >= 3 && itemFullNorm.includes(topArtistNorm)) ||
        (topArtistNorm && itemArtistNorm && (itemArtistNorm.includes(topArtistNorm) || topArtistNorm.includes(itemArtistNorm))) ||
        queryWords.some((w) => w.length >= 4 && !anchorTitle.includes(w) && itemFullNorm.includes(w));

      if (mentionsTopArtist) return true;
      if (item.variantLabel) return true;
      if (itemCoreTitle.includes(anchorTitle)) return true;
    }

    return false;
  };

  // Step 2: Partition remaining tracks into:
  //   - duplicate originals (track highest-view officialVideoId, then drop!)
  //   - distinct variants (at most 1 per variant type: Remix, En vivo, Acústico, Cover, etc.)
  //   - other unique songs (strictly deduplicated)
  const variants: TrackItem[] = [];
  const seenVariantLabels = new Set<string>();
  const moreResults: TrackItem[] = [];
  const seenMoreKeys = new Set<string>();
  let bestOfficialVideo: { id: string; views: number } | null =
    topPick.officialVideoId ? { id: topPick.officialVideoId, views: parseViewCount(topPick.views) } : null;

  for (const { track } of scoredPool) {
    if (track.id === topPick.id) continue;

    if (isSameSongAsTop(track)) {
      // Pick the highest-view official music video upload from the real artist among duplicates
      const candArtistNorm = primaryArtistKey(track.artist);
      const isSameChannelArtist =
        !topArtistNorm ||
        candArtistNorm === topArtistNorm ||
        candArtistNorm.includes(topArtistNorm) ||
        topArtistNorm.includes(candArtistNorm);
      if (track.isOfficialVideo && isSameChannelArtist) {
        const v = parseViewCount(track.views);
        if (!bestOfficialVideo || (!topPick.isOfficialVideo && v > bestOfficialVideo.views)) {
          bestOfficialVideo = { id: track.id, views: v };
        }
      }
      // Keep only genuinely distinct variants (1 per label)
      if (track.variantLabel && !seenVariantLabels.has(track.variantLabel)) {
        seenVariantLabels.add(track.variantLabel);
        variants.push(track);
      }
      continue;
    }

    // Strict dedup inside "Más resultados"
    const moreTitle = extractCoreSongToken(track.cleanTitle || track.title, track.artist);
    const moreArtist = primaryArtistKey(track.artist);
    const moreKey = `${moreArtist}::${moreTitle}::${track.variantLabel || 'orig'}`;
    const titleOnlyKey = moreTitle.length >= 5 ? `title::${moreTitle}` : '';
    if (seenMoreKeys.has(moreKey) || (titleOnlyKey && seenMoreKeys.has(titleOnlyKey))) continue;
    seenMoreKeys.add(moreKey);
    if (titleOnlyKey) seenMoreKeys.add(titleOnlyKey);
    moreResults.push(track);
  }

  if (bestOfficialVideo && !topPick.officialVideoId) {
    topPick.officialVideoId = bestOfficialVideo.id;
  }

  return {
    topResult: topPick,
    variants: variants.slice(0, 6),
    moreResults: moreResults.slice(0, 12),
    flat: [topPick, ...variants.slice(0, 6), ...moreResults.slice(0, 12)],
  };
}

function isJunkCompilation(rawTitle: string, durationSec: number): boolean {
  if (durationSec > 18 * 60) return true; // skip long mixes/compilations in song feeds
  return /\b(playlist|full album|mix \d{4}|mega mix|enganchado|compilaci[oó]n|top \d+)\b/i.test(rawTitle);
}

function mapReleaseType(rawType?: string): ReleaseType | undefined {
  if (!rawType) return undefined;
  const lower = rawType.toLowerCase();
  if (lower === 'single') return 'Single';
  if (lower === 'ep') return 'EP';
  if (lower === 'album') return 'Álbum';
  return undefined;
}

function parseDurationToSec(text: string): number {
  if (!text || /live|en vivo|directo/i.test(text)) return 0;
  const parts = text.split(':').map((p) => Number.parseInt(p, 10));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

function sanitizeThumbnail(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

function extractText(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const record = node as Record<string, unknown>;
  if (typeof record.simpleText === 'string') return record.simpleText;
  if (Array.isArray(record.runs)) {
    return record.runs
      .map((r) =>
        r && typeof r === 'object' && typeof (r as Record<string, unknown>).text === 'string'
          ? (r as Record<string, unknown>).text
          : ''
      )
      .join('');
  }
  return '';
}

function extractJsonObject(html: string, marker: string): Record<string, unknown> | null {
  const idx = html.indexOf(marker);
  if (idx === -1) return null;
  const start = html.indexOf('{', idx + marker.length);
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(start, i + 1)) as Record<string, unknown>;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function parseYouTubeSearchData(data: Record<string, unknown>, limit = 24): TrackItem[] {
  const items: TrackItem[] = [];
  const seen = new Set<string>();

  const walk = (node: unknown) => {
    if (items.length >= limit || !node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const child of node) walk(child);
      return;
    }
    const rec = node as Record<string, unknown>;
    if (rec.videoRenderer && typeof rec.videoRenderer === 'object') {
      const vr = rec.videoRenderer as Record<string, unknown>;
      const id = typeof vr.videoId === 'string' ? vr.videoId : '';
      if (VIDEO_ID_REGEX.test(id) && !seen.has(id)) {
        const title = extractText(vr.title).trim();
        const rawOwner = extractText(vr.ownerText || vr.longBylineText || vr.shortBylineText).trim();
        const isTopicChannel = /\s*-\s*Topic$/i.test(rawOwner);
        const artist = rawOwner.replace(/\s*-\s*Topic$/i, '').trim();
        const durationRaw = extractText(vr.lengthText).trim();
        const viewsRaw = extractText(vr.shortViewCountText || vr.viewCountText).trim();
        const badges = Array.isArray(vr.badges) ? vr.badges : [];
        const isLive = !durationRaw && badges.some((b) => JSON.stringify(b).toLowerCase().includes('live'));

        if (title) {
          const parsed = splitArtistAndTitle(title, artist);
          const isVideo = isOfficialMusicVideoTitle(title);
          const isAudio = isAudioOnlyTitle(title, isTopicChannel);
          seen.add(id);
          items.push({
            id,
            title,
            cleanTitle: parsed.title,
            artist: parsed.artist,
            duration: isLive ? 'LIVE' : durationRaw || '--:--',
            durationSec: isLive ? 0 : parseDurationToSec(durationRaw),
            views: viewsRaw,
            thumbnail: sanitizeThumbnail(id),
            isOfficialVideo: isVideo,
            isAudioTrack: isAudio,
            isTopicChannel,
            isLive,
          });
        }
      }
    }
    for (const value of Object.values(rec)) {
      if (items.length >= limit) break;
      walk(value);
    }
  };

  walk(data);
  return items;
}

function parseYouTubeRelatedData(data: Record<string, unknown>, currentId: string, limit = 16): TrackItem[] {
  const items: TrackItem[] = [];
  const seen = new Set<string>([currentId]);

  const walk = (node: unknown) => {
    if (items.length >= limit || !node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const child of node) walk(child);
      return;
    }
    const rec = node as Record<string, unknown>;
    if (rec.compactVideoRenderer && typeof rec.compactVideoRenderer === 'object') {
      const cvr = rec.compactVideoRenderer as Record<string, unknown>;
      const id = typeof cvr.videoId === 'string' ? cvr.videoId : '';
      if (VIDEO_ID_REGEX.test(id) && !seen.has(id)) {
        const title = extractText(cvr.title).trim();
        const artist = extractText(cvr.longBylineText || cvr.shortBylineText)
          .replace(/\s*-\s*Topic$/i, '')
          .trim();
        const durationRaw = extractText(cvr.lengthText).trim();
        const viewsRaw = extractText(cvr.shortViewCountText || cvr.viewCountText).trim();
        if (title) {
          const parsed = splitArtistAndTitle(title, artist);
          seen.add(id);
          items.push({
            id,
            title,
            cleanTitle: parsed.title,
            artist: parsed.artist,
            duration: durationRaw || 'LIVE',
            durationSec: parseDurationToSec(durationRaw),
            views: viewsRaw,
            thumbnail: sanitizeThumbnail(id),
            isOfficialVideo: isOfficialMusicVideoTitle(title),
            isLive: !durationRaw,
          });
        }
      }
    }
    for (const value of Object.values(rec)) {
      if (items.length >= limit) break;
      walk(value);
    }
  };

  walk(data);
  return items;
}

function scoreCandidate(
  targetTitle: string,
  targetArtist: string,
  candTitle: string,
  candArtist: string
): number {
  const tTitle = normalizeText(targetTitle);
  const tArtist = normalizeText(targetArtist);
  const cTitle = normalizeText(candTitle);
  const cArtist = normalizeText(candArtist);

  if (!cTitle) return 0;
  let score = 0;

  if (cTitle === tTitle) score += 60;
  else if (cTitle.includes(tTitle) || tTitle.includes(cTitle)) score += 38;
  else {
    const words = tTitle.split(' ').filter((w) => w.length > 2);
    const matches = words.filter((w) => cTitle.includes(w)).length;
    if (words.length > 0) score += (matches / words.length) * 32;
  }

  if (tArtist && cArtist) {
    if (cArtist === tArtist || cArtist.includes(tArtist) || tArtist.includes(cArtist)) {
      score += 40;
    } else {
      const aWords = tArtist.split(' ').filter((w) => w.length > 2);
      const aMatches = aWords.filter((w) => cArtist.includes(w)).length;
      if (aWords.length > 0) score += (aMatches / aWords.length) * 30;
    }
  }

  return score;
}

async function fetchDeezerAlbumInfo(albumId: number): Promise<{ recordType?: ReleaseType; releaseYear?: string }> {
  const key = `dzalbum:${albumId}`;
  const cached = getCached<{ recordType?: ReleaseType; releaseYear?: string }>(key);
  if (cached) return cached;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(`https://api.deezer.com/album/${encodeURIComponent(String(albumId))}`, {
      signal: controller.signal,
    });
    if (!res.ok) return {};
    const data = (await res.json()) as Record<string, unknown>;
    const recordType = mapReleaseType(typeof data.record_type === 'string' ? data.record_type : undefined);
    const releaseDate = typeof data.release_date === 'string' ? data.release_date : '';
    const releaseYear = /^\d{4}/.test(releaseDate) ? releaseDate.slice(0, 4) : undefined;
    const payload = { recordType, releaseYear };
    setCached(key, payload, META_TTL_MS);
    return payload;
  } catch {
    return {};
  } finally {
    clearTimeout(timer);
  }
}

async function fetchDeezerTrackContributors(trackId: number): Promise<ArtistRefItem[]> {
  const key = `dzcontrib:${trackId}`;
  const cached = getCached<ArtistRefItem[]>(key);
  if (cached) return cached;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(`https://api.deezer.com/track/${encodeURIComponent(String(trackId))}`, {
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { contributors?: Array<Record<string, unknown>> };
    const raw = Array.isArray(data.contributors) ? data.contributors : [];
    const out: ArtistRefItem[] = [];
    const seen = new Set<string>();
    for (const c of raw) {
      const idNum = typeof c.id === 'number' ? c.id : null;
      const id = idNum ? String(idNum) : '';
      const name = typeof c.name === 'string' ? c.name.trim() : '';
      if (!id || !DEEZER_ID_REGEX.test(id) || !name || seen.has(id)) continue;
      seen.add(id);
      const picture =
        safeHttpsImage(c.picture_medium) ||
        safeHttpsImage(c.picture_big) ||
        safeHttpsImage(c.picture) ||
        undefined;
      out.push({ id, name, picture });
      if (out.length >= 6) break;
    }
    setCached(key, out, META_TTL_MS);
    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

function splitArtistNames(rawArtist: string, rawTitle?: string): string[] {
  const candidates: string[] = [];
  const pushParts = (input: string) => {
    const parts = input
      .split(/\s*(?:,|&|\b(?:feat\.?|ft\.?|featuring|with|con)\b|\s[xX×]\s)\s*/i)
      .map((s) => s.replace(/[()[\]{}]+/g, '').trim())
      .filter((s) => s.length >= 2 && s.length <= 60 && !/^(official|audio|video|music|remix|live|en vivo|topic)$/i.test(s));
    candidates.push(...parts);
  };

  if (rawArtist) pushParts(rawArtist);

  if (rawTitle) {
    const featMatch = rawTitle.match(/(?:\(|\[|\s)(?:feat\.?|ft\.?|featuring|with|con)\s+([^)\]]+)/i);
    if (featMatch && featMatch[1]) {
      const cleanedFeat = featMatch[1].replace(/\s*[-–|].*$/, '').trim();
      pushParts(cleanedFeat);
    }
  }

  const out: string[] = [];
  const seen = new Set<string>();
  for (const name of candidates) {
    const k = normalizeText(name);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(name);
    if (out.length >= 6) break;
  }
  return out;
}

async function fetchAlbumMetadata(rawArtist: string, rawTitle: string): Promise<AlbumMetadata | null> {
  const parsed = splitArtistAndTitle(rawTitle, rawArtist);
  const queryTitle = parsed.title;
  const queryArtist = parsed.artist;
  const cacheKey = `art3:${normalizeText(queryArtist)}:${normalizeText(queryTitle)}`;
  const cached = getCached<AlbumMetadata | false>(cacheKey);
  if (cached !== null) return cached === false ? null : cached;

  const searchTerm = `${queryArtist} ${queryTitle}`.trim();
  if (!searchTerm) return null;

  // 1) Try Deezer for crisp 1000x1000 original album / EP / single cover
  const dzController = new AbortController();
  const dzTimer = setTimeout(() => dzController.abort(), 4500);
  try {
    const dzRes = await fetch(
      `https://api.deezer.com/search?q=${encodeURIComponent(searchTerm)}&limit=5`,
      { signal: dzController.signal }
    );
    if (dzRes.ok) {
      const dzJson = (await dzRes.json()) as { data?: Array<Record<string, unknown>> };
      const list = Array.isArray(dzJson.data) ? dzJson.data : [];

      let best: Record<string, unknown> | null = null;
      let bestScore = 0;

      for (const item of list) {
        const itemTitle = typeof item.title_short === 'string' ? item.title_short : String(item.title || '');
        const artistObj = item.artist as Record<string, unknown> | undefined;
        const itemArtist = typeof artistObj?.name === 'string' ? artistObj.name : '';
        const sc = scoreCandidate(queryTitle, queryArtist, itemTitle, itemArtist);
        if (sc > bestScore) {
          bestScore = sc;
          best = item;
        }
      }

      if (best && bestScore >= 42) {
        const albumObj = best.album as Record<string, unknown> | undefined;
        const artistObj = best.artist as Record<string, unknown> | undefined;
        const cover =
          (typeof albumObj?.cover_xl === 'string' && albumObj.cover_xl) ||
          (typeof albumObj?.cover_big === 'string' && albumObj.cover_big) ||
          (typeof albumObj?.cover_medium === 'string' && albumObj.cover_medium) ||
          undefined;

        const trackIdNum = typeof best.id === 'number' ? best.id : null;
        const albumId = typeof albumObj?.id === 'number' ? albumObj.id : null;
        const artistIdNum = typeof artistObj?.id === 'number' ? artistObj.id : null;
        const albumIdStr = albumId && DEEZER_ID_REGEX.test(String(albumId)) ? String(albumId) : undefined;
        const artistIdStr = artistIdNum && DEEZER_ID_REGEX.test(String(artistIdNum)) ? String(artistIdNum) : undefined;
        const [extra, contributors] = await Promise.all([
          albumId ? fetchDeezerAlbumInfo(albumId) : Promise.resolve({} as { recordType?: ReleaseType; releaseYear?: string }),
          trackIdNum ? fetchDeezerTrackContributors(trackIdNum) : Promise.resolve([] as ArtistRefItem[]),
        ]);

        const fallbackArtistName = typeof artistObj?.name === 'string' ? artistObj.name : queryArtist;
        const artists: ArtistRefItem[] =
          contributors.length > 0
            ? contributors
            : artistIdStr && fallbackArtistName
              ? [
                  {
                    id: artistIdStr,
                    name: fallbackArtistName,
                    picture: safeHttpsImage(artistObj?.picture_medium) || safeHttpsImage(artistObj?.picture) || undefined,
                  },
                ]
              : [];

        const meta: AlbumMetadata = {
          cleanTitle: typeof best.title === 'string' ? best.title : queryTitle,
          artist: fallbackArtistName,
          artistId: artistIdStr || artists[0]?.id,
          artists: artists.length > 0 ? artists : undefined,
          album: typeof albumObj?.title === 'string' ? albumObj.title : undefined,
          albumId: albumIdStr,
          releaseType: extra.recordType,
          releaseYear: extra.releaseYear,
          coverArt: cover,
          studioDurationSec: typeof best.duration === 'number' && best.duration > 0 ? Math.round(best.duration) : undefined,
        };
        if (meta.coverArt) {
          setCached(cacheKey, meta, META_TTL_MS);
          return meta;
        }
      }
    }
  } catch {
    // Fall back to iTunes below
  } finally {
    clearTimeout(dzTimer);
  }

  // 2) Fallback: iTunes Search API (original square cover + collection name + year)
  const itController = new AbortController();
  const itTimer = setTimeout(() => itController.abort(), 4500);
  try {
    const itRes = await fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(searchTerm)}&entity=song&limit=5`,
      { signal: itController.signal }
    );
    if (itRes.ok) {
      const itJson = (await itRes.json()) as { results?: Array<Record<string, unknown>> };
      const list = Array.isArray(itJson.results) ? itJson.results : [];

      let best: Record<string, unknown> | null = null;
      let bestScore = 0;

      for (const item of list) {
        const sc = scoreCandidate(
          queryTitle,
          queryArtist,
          String(item.trackName || ''),
          String(item.artistName || '')
        );
        if (sc > bestScore) {
          bestScore = sc;
          best = item;
        }
      }

      if (best && bestScore >= 42) {
        const rawArt = typeof best.artworkUrl100 === 'string' ? best.artworkUrl100 : '';
        const coverArt = rawArt ? rawArt.replace('100x100bb', '1000x1000bb') : undefined;
        const collection = typeof best.collectionName === 'string' ? best.collectionName : undefined;
        const releaseDate = typeof best.releaseDate === 'string' ? best.releaseDate : '';
        const releaseYear = /^\d{4}/.test(releaseDate) ? releaseDate.slice(0, 4) : undefined;
        const releaseType: ReleaseType =
          collection && /\b-\s*single$/i.test(collection)
            ? 'Single'
            : collection && /\b-\s*ep$/i.test(collection)
              ? 'EP'
              : 'Álbum';

        const meta: AlbumMetadata = {
          cleanTitle: typeof best.trackName === 'string' ? best.trackName : queryTitle,
          artist: typeof best.artistName === 'string' ? best.artistName : queryArtist,
          album: collection?.replace(/\s*-\s*(Single|EP)$/i, '').trim(),
          releaseType,
          releaseYear,
          coverArt,
          studioDurationSec:
            typeof best.trackTimeMillis === 'number' && best.trackTimeMillis > 0
              ? Math.round(best.trackTimeMillis / 1000)
              : undefined,
        };
        if (meta.coverArt) {
          setCached(cacheKey, meta, META_TTL_MS);
          return meta;
        }
      }
    }
  } catch {
    // Ignore errors
  } finally {
    clearTimeout(itTimer);
  }

  setCached(cacheKey, false, 1000 * 60 * 30);
  return null;
}

async function enrichTracksWithAlbumArt(tracks: TrackItem[], maxCount = 12): Promise<TrackItem[]> {
  const head = tracks.slice(0, maxCount);
  const tail = tracks.slice(maxCount);

  const enrichedHead = await Promise.all(
    head.map(async (track) => {
      if (track.isLive) return track;
      const meta = await fetchAlbumMetadata(track.artist, track.title);
      if (!meta) return track;
      return {
        ...track,
        cleanTitle: meta.cleanTitle || track.cleanTitle || track.title,
        artist: meta.artist || track.artist,
        artistId: meta.artistId || track.artistId,
        artists: meta.artists && meta.artists.length > 0 ? meta.artists : track.artists,
        album: meta.album,
        albumId: meta.albumId || track.albumId,
        releaseType: meta.releaseType,
        releaseYear: meta.releaseYear,
        coverArt: meta.coverArt,
        studioDurationSec: meta.studioDurationSec,
      };
    })
  );

  return [...enrichedHead, ...tail];
}

async function fetchYouTubeSearch(query: string, limit = 24): Promise<TrackItem[]> {
  const cacheKey = `search:${query.toLowerCase()}:${limit}`;
  const cached = getCached<TrackItem[]>(cacheKey);
  if (cached) return cached;

  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=es-419&gl=US`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'es-419,es;q=0.9,en;q=0.8',
      },
    });
    if (!response.ok) return [];
    const html = await response.text();
    const initialData =
      extractJsonObject(html, 'var ytInitialData = ') ||
      extractJsonObject(html, 'window["ytInitialData"] = ');
    if (!initialData) return [];

    const results = parseYouTubeSearchData(initialData, limit);
    if (results.length > 0) setCached(cacheKey, results);
    return results;
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchYouTubeRelated(videoId: string): Promise<TrackItem[]> {
  const cacheKey = `related:${videoId}`;
  const cached = getCached<TrackItem[]>(cacheKey);
  if (cached) return cached;

  const url = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&hl=es-419`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'es-419,es;q=0.9,en;q=0.8',
      },
    });
    if (!response.ok) return [];
    const html = await response.text();
    const initialData =
      extractJsonObject(html, 'var ytInitialData = ') ||
      extractJsonObject(html, 'window["ytInitialData"] = ');
    if (!initialData) return [];

    const results = parseYouTubeRelatedData(initialData, videoId, 16);
    if (results.length > 0) setCached(cacheKey, results);
    return results;
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

async function findOfficialMusicVideo(
  rawArtist: string,
  rawTitle: string,
  currentId?: string
): Promise<{ hasVideo: boolean; videoId?: string; title?: string }> {
  const parsed = splitArtistAndTitle(rawTitle, rawArtist);
  if (currentId && VIDEO_ID_REGEX.test(currentId) && isOfficialMusicVideoTitle(rawTitle)) {
    return { hasVideo: true, videoId: currentId, title: rawTitle };
  }

  const cacheKey = `offvid:${normalizeText(parsed.artist)}:${normalizeText(parsed.title)}`;
  const cached = getCached<{ hasVideo: boolean; videoId?: string; title?: string }>(cacheKey);
  if (cached) return cached;

  const pickBestOfficialVideo = (candidates: TrackItem[]) => {
    for (const cand of candidates) {
      if (cand.isLive || cand.durationSec > 12 * 60) continue;
      if (isAudioOnlyTitle(cand.title, Boolean(cand.isTopicChannel))) continue;
      if (!isOfficialMusicVideoTitle(cand.title) && !cand.isOfficialVideo) continue;
      const sc = scoreCandidate(parsed.title, parsed.artist, cand.cleanTitle || cand.title, cand.artist);
      if (sc >= 52) {
        return { hasVideo: true, videoId: cand.id, title: cand.title };
      }
    }
    return null;
  };

  const candidates = await fetchYouTubeSearch(
    `${parsed.artist} ${parsed.title} official music video`,
    10
  );
  const firstMatch = pickBestOfficialVideo(candidates);
  if (firstMatch) {
    setCached(cacheKey, firstMatch, META_TTL_MS);
    return firstMatch;
  }

  const esCandidates = await fetchYouTubeSearch(
    `${parsed.artist} ${parsed.title} video oficial`,
    10
  );
  const secondMatch = pickBestOfficialVideo(esCandidates);
  if (secondMatch) {
    setCached(cacheKey, secondMatch, META_TTL_MS);
    return secondMatch;
  }

  const none = { hasVideo: false };
  setCached(cacheKey, none, 1000 * 60 * 60);
  return none;
}

async function findOfficialAudioTrack(
  rawArtist: string,
  rawTitle: string,
  targetDurationSec?: number,
  currentId?: string
): Promise<{ found: boolean; videoId?: string; title?: string; durationSec?: number; isTopic?: boolean }> {
  const parsed = splitArtistAndTitle(rawTitle, rawArtist);
  const cacheKey = `offaud:${normalizeText(parsed.artist)}:${normalizeText(parsed.title)}:${targetDurationSec || 0}`;
  const cached = getCached<{
    found: boolean;
    videoId?: string;
    title?: string;
    durationSec?: number;
    isTopic?: boolean;
  }>(cacheKey);
  if (cached) return cached;

  // Query YouTube for studio audio / Topic auto-generated album release
  const [topicResults, audioResults] = await Promise.all([
    fetchYouTubeSearch(`${parsed.artist} ${parsed.title} topic`, 8),
    fetchYouTubeSearch(`${parsed.artist} ${parsed.title} official audio`, 10),
  ]);

  const seen = new Set<string>();
  const combined: TrackItem[] = [];
  for (const item of [...topicResults, ...audioResults]) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    combined.push(item);
  }

  let best: TrackItem | null = null;
  let bestScore = -999;

  for (const cand of combined) {
    if (cand.isLive || cand.durationSec <= 25 || cand.durationSec > 15 * 60) continue;
    if (isUndesiredVariant(cand.title, parsed.title)) continue;

    let score = scoreCandidate(parsed.title, parsed.artist, cand.cleanTitle || cand.title, cand.artist);
    if (score < 42) continue;

    // Massively prefer YouTube Music "- Topic" studio masters (exact album audio!)
    if (cand.isTopicChannel) score += 65;

    // Prefer explicit audio/lyric uploads over official music videos with intros
    const lowerTitle = cand.title.toLowerCase();
    if (/(official\s*audio|audio\s*oficial|provided to youtube)/i.test(lowerTitle)) {
      score += 38;
    } else if (/(lyric|letra)/i.test(lowerTitle)) {
      score += 20;
    }

    // Penalize official music videos (they often have cinematic intros/outros that desync lyrics!)
    if (cand.isOfficialVideo) score -= 55;
    if (currentId && cand.id === currentId && cand.isOfficialVideo) score -= 20;

    // Match studio album duration tightly if known from Deezer/iTunes!
    if (targetDurationSec && targetDurationSec > 30) {
      const diff = Math.abs(cand.durationSec - targetDurationSec);
      if (diff <= 2) score += 60;
      else if (diff <= 5) score += 42;
      else if (diff <= 10) score += 18;
      else if (diff <= 18) score -= 25;
      else score -= 70;
    }

    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }

  if (best && bestScore >= 60) {
    const payload = {
      found: true,
      videoId: best.id,
      title: best.title,
      durationSec: best.durationSec,
      isTopic: Boolean(best.isTopicChannel),
    };
    setCached(cacheKey, payload, META_TTL_MS);
    return payload;
  }

  const none = { found: false };
  setCached(cacheKey, none, 1000 * 60 * 30);
  return none;
}

const INSTRUMENTAL_TEXT_RE =
  /^(?:[♪♫♩♬🎵🎶\s]+|[\[(]?\s*(?:instrumental|m[uú]sica|music|interlude|interludio|intro|outro|solo|beat|pista)\s*[\])]?)$/i;

function parseLrc(lrcText: string, trackDurationSec?: number): LyricLine[] {
  const rawEntries: { timeSec: number; text: string; isBlank: boolean; isExplicitInst: boolean }[] = [];
  const rows = lrcText.split(/\r?\n/);
  const regex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)/;

  for (const row of rows) {
    const match = row.match(regex);
    if (!match) continue;
    const min = Number.parseInt(match[1], 10);
    const sec = Number.parseInt(match[2], 10);
    const msStr = match[3] ? match[3].padEnd(3, '0') : '0';
    const ms = Number.parseInt(msStr, 10);
    const timeSec = min * 60 + sec + ms / 1000;
    const text = match[4].trim();
    const isBlank = text.length === 0;
    const isExplicitInst = !isBlank && INSTRUMENTAL_TEXT_RE.test(text);
    rawEntries.push({ timeSec, text, isBlank, isExplicitInst });
  }

  rawEntries.sort((a, b) => a.timeSec - b.timeSec);

  const vocalEntries = rawEntries.filter((e) => !e.isBlank && !e.isExplicitInst);
  if (vocalEntries.length === 0) return [];

  const blankTimestamps = rawEntries
    .filter((e) => e.isBlank || e.isExplicitInst)
    .map((e) => e.timeSec);

  const lines: LyricLine[] = [];
  const pushInstrumental = (timeSec: number) => {
    const prev = lines[lines.length - 1];
    if (prev?.isInstrumental) return;
    lines.push({ timeSec: Number(Math.max(0, timeSec).toFixed(2)), text: '♪', isInstrumental: true });
  };

  // Show musical note during intro break before the first vocal line
  if (vocalEntries[0].timeSec >= 6) {
    pushInstrumental(0);
  }

  for (let i = 0; i < vocalEntries.length; i++) {
    const current = vocalEntries[i];
    lines.push({ timeSec: current.timeSec, text: current.text });

    const next = vocalEntries[i + 1];
    if (!next) continue;
    const gap = next.timeSec - current.timeSec;
    const hasBlankBetween = blankTimestamps.some((t) => t > current.timeSec + 0.5 && t < next.timeSec - 0.5);

    // Insert YouTube Music-style instrumental break icon on long gaps or explicit blank LRC breaks
    if (gap >= 9 || (hasBlankBetween && gap >= 5.5)) {
      const markerTime = Math.min(next.timeSec - 1.5, current.timeSec + Math.min(3.5, gap * 0.3));
      if (markerTime > current.timeSec + 0.8) {
        pushInstrumental(markerTime);
      }
    }
  }

  // Show musical note during an extended outro after the final vocal line
  const lastVocal = vocalEntries[vocalEntries.length - 1];
  if (trackDurationSec && trackDurationSec > 30 && trackDurationSec - lastVocal.timeSec >= 12) {
    pushInstrumental(lastVocal.timeSec + 4);
  }

  return lines;
}

function getLastSyncedVocalSec(lrcText: string): number {
  const regex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)/;
  let last = 0;
  for (const row of lrcText.split(/\r?\n/)) {
    const match = row.match(regex);
    if (!match) continue;
    const text = match[4].trim();
    if (!text || INSTRUMENTAL_TEXT_RE.test(text)) continue;
    const min = Number.parseInt(match[1], 10);
    const sec = Number.parseInt(match[2], 10);
    const msStr = match[3] ? match[3].padEnd(3, '0') : '0';
    const t = min * 60 + sec + Number.parseInt(msStr, 10) / 1000;
    if (t > last) last = t;
  }
  return last;
}

interface LrclibCandidate {
  id: number;
  trackName: string;
  artistName: string;
  albumName: string;
  durationSec: number;
  syncedLyrics: string;
  plainLyrics: string;
}

async function queryLrclib(query: string): Promise<LrclibCandidate[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6500);
  try {
    const url = `https://lrclib.net/api/search?q=${encodeURIComponent(trimmed)}`;
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'SonidoTV/1.0' },
    });
    if (!response.ok) return [];
    const data = await response.json();
    if (!Array.isArray(data)) return [];
    return data
      .filter((entry) => entry && typeof entry === 'object')
      .map((entry, idx) => ({
        id: typeof entry.id === 'number' ? entry.id : idx + 1,
        trackName: typeof entry.trackName === 'string' ? entry.trackName.trim() : '',
        artistName: typeof entry.artistName === 'string' ? entry.artistName.trim() : '',
        albumName: typeof entry.albumName === 'string' ? entry.albumName.trim() : '',
        durationSec: typeof entry.duration === 'number' && entry.duration > 0 ? Math.round(entry.duration) : 0,
        syncedLyrics: typeof entry.syncedLyrics === 'string' ? entry.syncedLyrics : '',
        plainLyrics: typeof entry.plainLyrics === 'string' ? entry.plainLyrics : '',
      }))
      .filter((entry) => entry.syncedLyrics.length > 0 || entry.plainLyrics.length > 0);
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchLyricsCandidates(artist: string, title: string): Promise<LrclibCandidate[]> {
  const parsed = splitArtistAndTitle(title, artist);
  const cleanTitleOnly = stripVariantWords(parsed.title) || parsed.title;
  const firstArtist = splitArtistNames(parsed.artist, title)[0] || parsed.artist;

  const queries = new Set<string>();
  const q1 = `${parsed.artist} ${parsed.title}`.trim();
  const q2 = `${firstArtist} ${cleanTitleOnly}`.trim();
  if (q1) queries.add(q1);
  if (q2 && q2.toLowerCase() !== q1.toLowerCase()) queries.add(q2);
  if (cleanTitleOnly && cleanTitleOnly.length >= 3 && queries.size < 2) queries.add(cleanTitleOnly);

  const batches = await Promise.all([...queries].slice(0, 3).map((q) => queryLrclib(q)));
  let merged = batches.flat();

  if (merged.length === 0 && cleanTitleOnly && cleanTitleOnly.length >= 3) {
    merged = await queryLrclib(cleanTitleOnly);
  }

  const seen = new Set<string>();
  const deduped: LrclibCandidate[] = [];
  for (const cand of merged) {
    const key = `${cand.id}::${normalizeText(cand.artistName)}::${normalizeText(cand.trackName)}::${cand.durationSec}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(cand);
  }

  return deduped.sort((a, b) => Number(Boolean(b.syncedLyrics)) - Number(Boolean(a.syncedLyrics)));
}

function buildLyricsPayload(
  entry?: LrclibCandidate | null,
  targetDurationSec?: number
): { synced: LyricLine[]; plain: string[] } {
  if (!entry) return { synced: [], plain: [] };
  const refDur = targetDurationSec && targetDurationSec > 30 ? targetDurationSec : entry.durationSec;
  const synced = entry.syncedLyrics ? parseLrc(entry.syncedLyrics, refDur) : [];
  const plain = entry.plainLyrics
    ? entry.plainLyrics
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
    : [];
  return { synced, plain };
}

async function fetchLyrics(
  artist: string,
  title: string,
  targetDurationSec?: number
): Promise<{ synced: LyricLine[]; plain: string[] }> {
  const parsed = splitArtistAndTitle(title, artist);
  const searchArtist = parsed.artist;
  const searchTitle = parsed.title;

  const cacheKey = `lyrics3:${normalizeText(searchArtist)}:${normalizeText(searchTitle)}:${targetDurationSec || 0}`;
  const cached = getCached<{ synced: LyricLine[]; plain: string[] }>(cacheKey);
  if (cached) return cached;

  const candidates = await fetchLyricsCandidates(searchArtist, searchTitle);
  if (candidates.length === 0) return { synced: [], plain: [] };

  const syncedCandidates = candidates.filter((entry) => entry.syncedLyrics.length > 0);
  const pool = syncedCandidates.length > 0 ? syncedCandidates : candidates;

  let best = pool[0];
  let bestScore = -999;
  for (const entry of pool) {
    let sc = scoreCandidate(searchTitle, searchArtist, entry.trackName, entry.artistName);
    if (entry.syncedLyrics.length > 0) sc += 25;
    if (targetDurationSec && targetDurationSec > 30 && entry.durationSec > 0) {
      const diff = Math.abs(entry.durationSec - targetDurationSec);
      if (diff <= 2) sc += 45;
      else if (diff <= 5) sc += 30;
      else if (diff <= 10) sc += 12;
      else if (diff <= 20) sc -= 15;
      else sc -= 45;
    }
    // Strongly prefer full-song synced lyrics over truncated versions missing the outro verse
    if (entry.syncedLyrics.length > 0) {
      const refDur = targetDurationSec && targetDurationSec >= 90 ? targetDurationSec : entry.durationSec;
      if (refDur >= 90) {
        const lastVocalSec = getLastSyncedVocalSec(entry.syncedLyrics);
        const coverage = Math.min(1, lastVocalSec / refDur);
        if (coverage >= 0.89) sc += 28;
        else if (coverage >= 0.80) sc += 6;
        else if (coverage < 0.72) sc -= 18;
      }
    }
    if (sc > bestScore) {
      bestScore = sc;
      best = entry;
    }
  }

  const payload = buildLyricsPayload(best, targetDurationSec);
  setCached(cacheKey, payload, 1000 * 60 * 60);
  return payload;
}

const DEEZER_ID_REGEX = /^\d{1,15}$/;

interface ArtistSummaryItem {
  id: string;
  name: string;
  picture: string;
  fans: number;
  nbAlbums: number;
}

interface AlbumReleaseItem {
  id: string;
  title: string;
  releaseType: ReleaseType;
  releaseYear: string;
  releaseDate: string;
  coverArt: string;
  nbTracks?: number;
}

interface DiscographyTrackItem {
  id: string;
  title: string;
  artist: string;
  artistId?: string;
  album: string;
  albumId?: string;
  releaseType?: ReleaseType;
  releaseYear?: string;
  coverArt: string;
  duration: string;
  durationSec: number;
  trackNumber: number;
}

function formatSeconds(totalSec: number): string {
  const safe = Math.max(0, Math.round(totalSec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) return `${h} h ${m} min`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatTotalDuration(totalSec: number): string {
  const safe = Math.max(0, Math.round(totalSec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  if (h > 0) return `${h} h ${m} min`;
  return `${Math.max(1, m)} min`;
}

function safeHttpsImage(url: unknown): string {
  if (typeof url !== 'string' || !url.startsWith('https://')) return '';
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ? url : '';
  } catch {
    return '';
  }
}

async function searchDeezerArtists(query: string, limit = 6): Promise<ArtistSummaryItem[]> {
  const norm = normalizeText(query);
  if (!norm || norm.length < 2) return [];

  const cacheKey = `dzartists:${norm}:${limit}`;
  const cached = getCached<ArtistSummaryItem[]>(cacheKey);
  if (cached) return cached;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(
      `https://api.deezer.com/search/artist?q=${encodeURIComponent(query)}&limit=${Math.min(12, Math.max(1, limit * 2))}`,
      { signal: controller.signal }
    );
    if (!res.ok) return [];
    const json = (await res.json()) as { data?: Array<Record<string, unknown>> };
    const list = Array.isArray(json.data) ? json.data : [];

    const mapped: ArtistSummaryItem[] = [];
    const seen = new Set<string>();

    for (const item of list) {
      const id = typeof item.id === 'number' ? String(item.id) : '';
      const name = typeof item.name === 'string' ? item.name.trim() : '';
      if (!DEEZER_ID_REGEX.test(id) || !name || seen.has(id)) continue;
      seen.add(id);
      const picture =
        safeHttpsImage(item.picture_xl) ||
        safeHttpsImage(item.picture_big) ||
        safeHttpsImage(item.picture_medium) ||
        safeHttpsImage(item.picture);
      const fans = typeof item.nb_fan === 'number' && Number.isFinite(item.nb_fan) ? item.nb_fan : 0;
      const nbAlbums = typeof item.nb_album === 'number' && Number.isFinite(item.nb_album) ? item.nb_album : 0;
      mapped.push({ id, name, picture, fans, nbAlbums });
    }

    // Deduplicate identical artist names keeping the one with the most fans, and filter cover/tribute knockoffs
    const byName = new Map<string, ArtistSummaryItem>();
    for (const artist of mapped) {
      const aNorm = normalizeText(artist.name);
      if (
        artist.fans < 5000 &&
        /\b(cover|tribute|tributo|karaoke|piano|instrumental|lullaby|made famous|originally performed)\b/i.test(
          artist.name
        ) &&
        !norm.includes('cover') &&
        !norm.includes('karaoke')
      ) {
        continue;
      }
      const existing = byName.get(aNorm);
      if (!existing || artist.fans > existing.fans) {
        byName.set(aNorm, artist);
      }
    }

    // Score artists so exact/contained artist name matches rank first, weighted by fans
    const scored = [...byName.values()]
      .map((artist) => {
        const aNorm = normalizeText(artist.name);
        let score = Math.min(35, Math.log10(artist.fans + 1) * 5);
        if (aNorm === norm) score += 120;
        else if (norm.includes(aNorm) && aNorm.length >= 3) score += 75;
        else if (aNorm.includes(norm) && norm.length >= 3) score += 55;
        else {
          const aWords = aNorm.split(' ').filter((w) => w.length >= 3);
          const qWords = new Set(norm.split(' ').filter((w) => w.length >= 3));
          const overlap = aWords.filter((w) => qWords.has(w)).length;
          if (overlap > 0) score += overlap * 20;
          else score -= 40;
        }
        return { artist, score };
      })
      .filter((entry) => entry.score >= 15)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((entry) => entry.artist);

    setCached(cacheKey, scored, 1000 * 60 * 60);
    return scored;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function fetchDeezerArtistProfile(artistId: string): Promise<{
  artist: ArtistSummaryItem;
  topTracks: DiscographyTrackItem[];
  albums: AlbumReleaseItem[];
  eps: AlbumReleaseItem[];
  singles: AlbumReleaseItem[];
  allReleases: AlbumReleaseItem[];
} | null> {
  if (!DEEZER_ID_REGEX.test(artistId)) return null;
  const cacheKey = `dzprofile:${artistId}`;
  const cached = getCached<{
    artist: ArtistSummaryItem;
    topTracks: DiscographyTrackItem[];
    albums: AlbumReleaseItem[];
    eps: AlbumReleaseItem[];
    singles: AlbumReleaseItem[];
    allReleases: AlbumReleaseItem[];
  }>(cacheKey);
  if (cached) return cached;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);

  try {
    const [artistRes, topRes, albumsRes] = await Promise.all([
      fetch(`https://api.deezer.com/artist/${encodeURIComponent(artistId)}`, { signal: controller.signal }),
      fetch(`https://api.deezer.com/artist/${encodeURIComponent(artistId)}/top?limit=20`, { signal: controller.signal }),
      fetch(`https://api.deezer.com/artist/${encodeURIComponent(artistId)}/albums?limit=100`, { signal: controller.signal }),
    ]);

    if (!artistRes.ok) return null;
    const artistJson = (await artistRes.json()) as Record<string, unknown>;
    if (!artistJson || artistJson.error || typeof artistJson.name !== 'string') return null;

    const artist: ArtistSummaryItem = {
      id: artistId,
      name: artistJson.name.trim(),
      picture:
        safeHttpsImage(artistJson.picture_xl) ||
        safeHttpsImage(artistJson.picture_big) ||
        safeHttpsImage(artistJson.picture_medium),
      fans: typeof artistJson.nb_fan === 'number' ? artistJson.nb_fan : 0,
      nbAlbums: typeof artistJson.nb_album === 'number' ? artistJson.nb_album : 0,
    };

    // Parse Top Tracks
    const topJson = topRes.ok ? ((await topRes.json()) as { data?: Array<Record<string, unknown>> }) : {};
    const topList = Array.isArray(topJson.data) ? topJson.data : [];
    const seenTrackTitles = new Set<string>();
    const topTracks: DiscographyTrackItem[] = [];

    for (const item of topList) {
      const tid = typeof item.id === 'number' ? String(item.id) : '';
      const title = typeof item.title === 'string' ? item.title.trim() : '';
      if (!tid || !title) continue;
      const tKey = normalizeText(title);
      if (seenTrackTitles.has(tKey)) continue;
      seenTrackTitles.add(tKey);

      const durSec = typeof item.duration === 'number' && item.duration > 0 ? Math.round(item.duration) : 0;
      const albumObj = item.album as Record<string, unknown> | undefined;
      const artistObj = item.artist as Record<string, unknown> | undefined;
      const coverArt =
        safeHttpsImage(albumObj?.cover_xl) ||
        safeHttpsImage(albumObj?.cover_big) ||
        safeHttpsImage(albumObj?.cover_medium) ||
        artist.picture;

      topTracks.push({
        id: `dz:${tid}`,
        title,
        artist: typeof artistObj?.name === 'string' ? artistObj.name : artist.name,
        artistId: typeof artistObj?.id === 'number' && DEEZER_ID_REGEX.test(String(artistObj.id)) ? String(artistObj.id) : artistId,
        album: typeof albumObj?.title === 'string' ? albumObj.title : '',
        albumId: typeof albumObj?.id === 'number' && DEEZER_ID_REGEX.test(String(albumObj.id)) ? String(albumObj.id) : undefined,
        coverArt,
        duration: durSec > 0 ? formatSeconds(durSec) : '--:--',
        durationSec: durSec,
        trackNumber: topTracks.length + 1,
      });
    }

    // Parse & Deduplicate Full Discography
    const albumsJson = albumsRes.ok ? ((await albumsRes.json()) as { data?: Array<Record<string, unknown>> }) : {};
    const rawAlbums = Array.isArray(albumsJson.data) ? albumsJson.data : [];
    const seenReleaseKeys = new Set<string>();
    const allReleases: AlbumReleaseItem[] = [];

    for (const item of rawAlbums) {
      const rid = typeof item.id === 'number' ? String(item.id) : '';
      const title = typeof item.title === 'string' ? item.title.trim() : '';
      if (!DEEZER_ID_REGEX.test(rid) || !title) continue;

      const rawDate = typeof item.release_date === 'string' ? item.release_date : '';
      const releaseYear = /^\d{4}/.test(rawDate) ? rawDate.slice(0, 4) : '';
      const dedupKey = `${normalizeText(title)}::${releaseYear}`;
      if (seenReleaseKeys.has(dedupKey)) continue;
      seenReleaseKeys.add(dedupKey);

      const rawType = typeof item.record_type === 'string' ? item.record_type.toLowerCase() : 'album';
      let releaseType: ReleaseType = 'Álbum';
      if (rawType === 'ep') releaseType = 'EP';
      else if (rawType === 'single') releaseType = 'Single';
      else if (rawType === 'compile') releaseType = 'Álbum';

      const coverArt =
        safeHttpsImage(item.cover_xl) ||
        safeHttpsImage(item.cover_big) ||
        safeHttpsImage(item.cover_medium) ||
        artist.picture;

      allReleases.push({
        id: rid,
        title,
        releaseType,
        releaseYear,
        releaseDate: rawDate,
        coverArt,
      });
    }

    // Sort newest first
    allReleases.sort((a, b) => (b.releaseDate || b.releaseYear || '').localeCompare(a.releaseDate || a.releaseYear || ''));

    const albums = allReleases.filter((r) => r.releaseType === 'Álbum');
    const eps = allReleases.filter((r) => r.releaseType === 'EP');
    const singles = allReleases.filter((r) => r.releaseType === 'Single');

    const payload = {
      artist: { ...artist, nbAlbums: allReleases.length || artist.nbAlbums },
      topTracks,
      albums,
      eps,
      singles,
      allReleases,
    };

    setCached(cacheKey, payload, META_TTL_MS);
    return payload;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchDeezerAlbumDetail(albumId: string): Promise<{
  album: AlbumReleaseItem & { artist: string; totalDuration: string };
  tracks: DiscographyTrackItem[];
} | null> {
  if (!DEEZER_ID_REGEX.test(albumId)) return null;
  const cacheKey = `dzalbumdetail:${albumId}`;
  const cached = getCached<{
    album: AlbumReleaseItem & { artist: string; totalDuration: string };
    tracks: DiscographyTrackItem[];
  }>(cacheKey);
  if (cached) return cached;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(`https://api.deezer.com/album/${encodeURIComponent(albumId)}`, {
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Record<string, unknown>;
    if (!data || data.error || typeof data.title !== 'string') return null;

    const rawDate = typeof data.release_date === 'string' ? data.release_date : '';
    const releaseYear = /^\d{4}/.test(rawDate) ? rawDate.slice(0, 4) : '';
    const rawType = typeof data.record_type === 'string' ? data.record_type.toLowerCase() : 'album';
    let releaseType: ReleaseType = 'Álbum';
    if (rawType === 'ep') releaseType = 'EP';
    else if (rawType === 'single') releaseType = 'Single';

    const artistObj = data.artist as Record<string, unknown> | undefined;
    const albumArtist = typeof artistObj?.name === 'string' ? artistObj.name : '';
    const coverArt =
      safeHttpsImage(data.cover_xl) ||
      safeHttpsImage(data.cover_big) ||
      safeHttpsImage(data.cover_medium);

    const tracksContainer = data.tracks as { data?: Array<Record<string, unknown>> } | undefined;
    const rawTracks = Array.isArray(tracksContainer?.data) ? tracksContainer.data : [];

    let totalSec = 0;
    const tracks: DiscographyTrackItem[] = rawTracks
      .map((item, idx) => {
        const tid = typeof item.id === 'number' ? String(item.id) : `${albumId}-${idx + 1}`;
        const title = typeof item.title === 'string' ? item.title.trim() : '';
        const durSec = typeof item.duration === 'number' && item.duration > 0 ? Math.round(item.duration) : 0;
        totalSec += durSec;
        const tArtistObj = item.artist as Record<string, unknown> | undefined;
        return {
          id: `dz:${tid}`,
          title,
          artist: typeof tArtistObj?.name === 'string' ? tArtistObj.name : albumArtist,
          artistId:
            typeof tArtistObj?.id === 'number' && DEEZER_ID_REGEX.test(String(tArtistObj.id))
              ? String(tArtistObj.id)
              : typeof artistObj?.id === 'number' && DEEZER_ID_REGEX.test(String(artistObj.id))
                ? String(artistObj.id)
                : undefined,
          album: data.title as string,
          albumId,
          releaseType,
          releaseYear,
          coverArt,
          duration: durSec > 0 ? formatSeconds(durSec) : '--:--',
          durationSec: durSec,
          trackNumber: idx + 1,
        };
      })
      .filter((t) => Boolean(t.title));

    const payload = {
      album: {
        id: albumId,
        title: (data.title as string).trim(),
        artist: albumArtist,
        releaseType,
        releaseYear,
        releaseDate: rawDate,
        coverArt,
        nbTracks: tracks.length,
        totalDuration: formatTotalDuration(totalSec),
      },
      tracks,
    };

    setCached(cacheKey, payload, META_TTL_MS);
    return payload;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/search', async (req, res) => {
    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const mode = typeof req.query.mode === 'string' ? req.query.mode : 'all';

    if (!rawQ || rawQ.length > 120) {
      res.status(400).json({ error: 'Consulta de búsqueda inválida.' });
      return;
    }

    const suffix = mode === 'music' ? ' audio oficial' : mode === 'live' ? ' live concert' : ' song';
    const [rawYtTracks, matchedArtists] = await Promise.all([
      fetchYouTubeSearch(`${rawQ}${suffix}`, 28),
      searchDeezerArtists(rawQ, 6),
    ]);

    let tracks = rawYtTracks;
    if (mode !== 'live') {
      const songsOnly = tracks.filter((t) => !isJunkCompilation(t.title, t.durationSec));
      if (songsOnly.length >= 6) tracks = songsOnly;
    }

    if (tracks.length > 0) {
      const grouped = groupAndDeduplicateSearch(tracks, rawQ, mode);
      const uniqueToEnrich = grouped.flat.slice(0, 14);
      const enriched = await enrichTracksWithAlbumArt(uniqueToEnrich, 14);
      const enrichedById = new Map(enriched.map((t) => [t.id, t]));

      const hydrate = (item: TrackItem): TrackItem => {
        const hit = enrichedById.get(item.id) || item;
        return {
          ...hit,
          variantLabel: item.variantLabel,
          officialVideoId: item.officialVideoId || hit.officialVideoId,
        };
      };

      const topResult = grouped.topResult ? hydrate(grouped.topResult) : null;
      const variants = grouped.variants.map(hydrate);
      const moreResults = grouped.moreResults.map(hydrate);
      const flat = [
        ...(topResult ? [topResult] : []),
        ...variants,
        ...moreResults,
      ];

      res.json({
        topResult,
        variants,
        moreResults,
        artists: matchedArtists,
        tracks: flat,
        source: 'youtube',
      });
      return;
    }

    const allFallback = Object.values(FALLBACK_CATALOG).flat();
    const seen = new Set<string>();
    const lower = rawQ.toLowerCase();
    const filtered = allFallback.filter((t) => {
      if (seen.has(t.id)) return false;
      seen.add(t.id);
      return t.title.toLowerCase().includes(lower) || t.artist.toLowerCase().includes(lower);
    });
    const finalFallback = filtered.length > 0 ? filtered : FALLBACK_CATALOG.featured;
    const enrichedFallback = await enrichTracksWithAlbumArt(finalFallback, 8);
    res.json({
      topResult: enrichedFallback[0] || null,
      variants: [],
      moreResults: enrichedFallback.slice(1),
      artists: matchedArtists,
      tracks: enrichedFallback,
      source: 'catalog',
    });
  });

  app.get('/api/artists', async (req, res) => {
    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!rawQ || rawQ.length > 100) {
      res.status(400).json({ error: 'Consulta de artista inválida.' });
      return;
    }
    const artists = await searchDeezerArtists(rawQ, 8);
    res.json({ artists });
  });

  app.get('/api/artist/:id', async (req, res) => {
    const artistId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    if (!DEEZER_ID_REGEX.test(artistId)) {
      res.status(400).json({ error: 'Identificador de artista inválido.' });
      return;
    }
    const profile = await fetchDeezerArtistProfile(artistId);
    if (!profile) {
      res.status(404).json({ error: 'No se encontró la discografía de este artista.' });
      return;
    }
    res.json(profile);
  });

  app.get('/api/album/:id', async (req, res) => {
    const albumId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    if (!DEEZER_ID_REGEX.test(albumId)) {
      res.status(400).json({ error: 'Identificador de álbum inválido.' });
      return;
    }
    const detail = await fetchDeezerAlbumDetail(albumId);
    if (!detail) {
      res.status(404).json({ error: 'No se encontró este lanzamiento.' });
      return;
    }
    res.json(detail);
  });

  app.get('/api/resolve-track', async (req, res) => {
    const artist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 120) : '';
    const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 180) : '';
    const rawDur = Number(req.query.durationSec);
    const durationSec = Number.isFinite(rawDur) && rawDur > 0 && rawDur < 3600 ? Math.round(rawDur) : undefined;

    if (!title) {
      res.status(400).json({ error: 'Título requerido.' });
      return;
    }

    // 1) Try exact studio audio (- Topic / Audio Oficial matched against durationSec)
    const audioHit = await findOfficialAudioTrack(artist, title, durationSec);
    if (audioHit.found && audioHit.videoId) {
      res.json({
        found: true,
        videoId: audioHit.videoId,
        durationSec: audioHit.durationSec,
        isTopicChannel: Boolean(audioHit.isTopic),
        isStudioAudio: true,
      });
      return;
    }

    // 2) Fallback: broad YouTube search for the song
    const broad = await fetchYouTubeSearch(`${artist} ${title}`.trim(), 8);
    const firstValid = broad.find((t) => !t.isLive && VIDEO_ID_REGEX.test(t.id));
    if (firstValid) {
      res.json({
        found: true,
        videoId: firstValid.id,
        durationSec: firstValid.durationSec || durationSec,
        isTopicChannel: Boolean(firstValid.isTopicChannel),
        isStudioAudio: Boolean(firstValid.isTopicChannel || firstValid.isAudioTrack),
      });
      return;
    }

    res.json({ found: false });
  });

  app.get('/api/home', async (req, res) => {
    const rawMood = typeof req.query.mood === 'string' ? req.query.mood.toLowerCase().trim() : 'featured';
    const mood = Object.prototype.hasOwnProperty.call(MOOD_QUERIES, rawMood) ? rawMood : 'featured';
    const query = MOOD_QUERIES[mood];

    let tracks = await fetchYouTubeSearch(query, 24);
    tracks = tracks.filter((t) => !t.isLive && !isJunkCompilation(t.title, t.durationSec)).slice(0, 12);

    if (tracks.length >= 6) {
      const enriched = await enrichTracksWithAlbumArt(tracks, 12);
      res.json({ mood, tracks: enriched, source: 'youtube' });
      return;
    }

    const fallback = FALLBACK_CATALOG[mood] || FALLBACK_CATALOG.featured;
    res.json({ mood, tracks: await enrichTracksWithAlbumArt(fallback, 12), source: 'catalog' });
  });

  app.get('/api/related', async (req, res) => {
    const videoId = typeof req.query.videoId === 'string' ? req.query.videoId.trim() : '';
    const fallbackArtist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 80) : '';

    if (!VIDEO_ID_REGEX.test(videoId)) {
      res.status(400).json({ error: 'Identificador de video inválido.' });
      return;
    }

    let tracks = await fetchYouTubeRelated(videoId);
    tracks = tracks.filter((t) => !isJunkCompilation(t.title, t.durationSec));
    if (tracks.length < 4 && fallbackArtist) {
      tracks = (await fetchYouTubeSearch(`${fallbackArtist} audio oficial`, 12)).filter(
        (t) => t.id !== videoId && !isJunkCompilation(t.title, t.durationSec)
      );
    }

    if (tracks.length === 0) {
      tracks = FALLBACK_CATALOG.featured.filter((t) => t.id !== videoId);
    }

    const enriched = await enrichTracksWithAlbumArt(tracks.slice(0, 10), 8);
    res.json({ tracks: enriched });
  });

  app.get('/api/album-art', async (req, res) => {
    const artist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 120) : '';
    const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 180) : '';
    if (!title) {
      res.status(400).json({ error: 'Título requerido.' });
      return;
    }
    const meta = await fetchAlbumMetadata(artist, title);
    res.json(meta || {});
  });

  app.get('/api/resolve-meta', async (req, res) => {
    const artist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 120) : '';
    const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 180) : '';
    const album = typeof req.query.album === 'string' ? req.query.album.trim().slice(0, 160) : '';
    if (!artist && !title && !album) {
      res.status(400).json({ error: 'Datos de canción requeridos.' });
      return;
    }

    const meta = title ? await fetchAlbumMetadata(artist, title) : null;
    let artistId = meta?.artistId;
    let albumId = meta?.albumId;
    const artistsList: ArtistRefItem[] = meta?.artists ? [...meta.artists] : [];
    const seenArtistIds = new Set(artistsList.map((a) => a.id));
    const seenArtistNames = new Set(artistsList.map((a) => normalizeText(a.name)));

    // Also resolve any collaborating artists mentioned in raw artist/title text (feat., &, ,, x)
    const parsedNames = splitArtistNames(artist, title);
    const missingNames = parsedNames.filter((name) => !seenArtistNames.has(normalizeText(name)));
    if (missingNames.length > 0 && artistsList.length < 6) {
      const lookups = await Promise.all(
        missingNames.slice(0, 4).map((name) => searchDeezerArtists(name, 1).then((res) => ({ name, match: res[0] })))
      );
      for (const { name, match } of lookups) {
        if (!match || !DEEZER_ID_REGEX.test(match.id) || seenArtistIds.has(match.id)) continue;
        const nQuery = normalizeText(name);
        const nMatch = normalizeText(match.name);
        if (nMatch === nQuery || nMatch.includes(nQuery) || nQuery.includes(nMatch)) {
          seenArtistIds.add(match.id);
          seenArtistNames.add(nMatch);
          artistsList.push({
            id: match.id,
            name: match.name,
            picture: match.picture || undefined,
          });
          if (artistsList.length >= 6) break;
        }
      }
    }

    if (!artistId && artistsList[0]?.id) {
      artistId = artistsList[0].id;
    }

    if (!artistId && (meta?.artist || artist)) {
      const artists = await searchDeezerArtists(meta?.artist || artist, 1);
      if (artists[0]?.id && DEEZER_ID_REGEX.test(artists[0].id)) {
        artistId = artists[0].id;
        if (!seenArtistIds.has(artistId)) {
          artistsList.unshift({
            id: artistId,
            name: artists[0].name,
            picture: artists[0].picture || undefined,
          });
        }
      }
    }

    if (!albumId && album) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      try {
        const q = `${meta?.artist || artist} ${album}`.trim();
        const r = await fetch(
          `https://api.deezer.com/search/album?q=${encodeURIComponent(q)}&limit=3`,
          { signal: controller.signal }
        );
        if (r.ok) {
          const j = (await r.json()) as { data?: Array<Record<string, unknown>> };
          const first = Array.isArray(j.data) ? j.data[0] : null;
          if (first && typeof first.id === 'number' && DEEZER_ID_REGEX.test(String(first.id))) {
            albumId = String(first.id);
          }
          const aObj = first?.artist as Record<string, unknown> | undefined;
          if (!artistId && typeof aObj?.id === 'number' && DEEZER_ID_REGEX.test(String(aObj.id))) {
            artistId = String(aObj.id);
          }
        }
      } catch {
        // Ignore transient lookup error
      } finally {
        clearTimeout(timer);
      }
    }

    res.json({
      artistId,
      albumId,
      artists: artistsList,
      artist: meta?.artist || artist || undefined,
      album: meta?.album || album || undefined,
      releaseType: meta?.releaseType,
      releaseYear: meta?.releaseYear,
      coverArt: meta?.coverArt,
    });
  });

  app.get('/api/official-audio', async (req, res) => {
    const artist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 120) : '';
    const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 180) : '';
    const currentId = typeof req.query.currentId === 'string' ? req.query.currentId.trim() : '';
    const rawDur = Number(req.query.durationSec);
    const durationSec = Number.isFinite(rawDur) && rawDur > 0 && rawDur < 3600 ? Math.round(rawDur) : undefined;

    if (!title) {
      res.status(400).json({ error: 'Título requerido.' });
      return;
    }
    const result = await findOfficialAudioTrack(artist, title, durationSec, currentId);
    res.json(result);
  });

  app.get('/api/official-video', async (req, res) => {
    const artist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 120) : '';
    const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 180) : '';
    const currentId = typeof req.query.currentId === 'string' ? req.query.currentId.trim() : '';

    if (!title) {
      res.status(400).json({ error: 'Título requerido.' });
      return;
    }
    const result = await findOfficialMusicVideo(artist, title, currentId);
    res.json(result);
  });

  app.get('/api/video-candidates', async (req, res) => {
    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 140) : '';
    if (!rawQ) {
      res.status(400).json({ error: 'Consulta requerida.' });
      return;
    }
    const cacheKey = `vidcand:${rawQ.toLowerCase()}`;
    const cached = getCached<{ videos: unknown[] }>(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }
    const rawResults = await fetchYouTubeSearch(rawQ, 18);
    const seen = new Set<string>();
    const videos = rawResults
      .filter((t) => {
        if (!VIDEO_ID_REGEX.test(t.id) || seen.has(t.id)) return false;
        seen.add(t.id);
        return true;
      })
      .map((t) => {
        const isOfficial = Boolean(
          t.isOfficialVideo ||
            /\b(official\s*(?:music\s*)?video|video\s*oficial|vevo)\b/i.test(`${t.title} ${t.artist}`)
        );
        return {
          id: t.id,
          title: t.title,
          channel: t.artist,
          duration: t.isLive ? 'LIVE' : t.duration,
          durationSec: t.durationSec,
          views: t.views,
          thumbnail: `https://i.ytimg.com/vi/${t.id}/mqdefault.jpg`,
          isOfficial,
        };
      })
      .sort((a, b) => Number(b.isOfficial) - Number(a.isOfficial));

    const payload = { videos: videos.slice(0, 14) };
    setCached(cacheKey, payload, CACHE_TTL_MS);
    res.json(payload);
  });

  app.get('/api/lyrics', async (req, res) => {
    const artist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 100) : '';
    const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 160) : '';
    const rawDur = Number(req.query.durationSec);
    const durationSec = Number.isFinite(rawDur) && rawDur > 0 && rawDur < 3600 ? Math.round(rawDur) : undefined;
    if (!title) {
      res.status(400).json({ error: 'Título requerido.' });
      return;
    }
    const result = await fetchLyrics(artist, title, durationSec);
    res.json(result);
  });

  app.post('/api/ai/match-track', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'El asistente de IA no está configurado en el servidor.',
      });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const rawArtist = typeof body.artist === 'string' ? body.artist.trim().slice(0, 140) : '';
    const rawTitle = typeof body.title === 'string' ? body.title.trim().slice(0, 180) : '';
    const rawCleanTitle = typeof body.cleanTitle === 'string' ? body.cleanTitle.trim().slice(0, 180) : '';
    const rawAlbum = typeof body.album === 'string' ? body.album.trim().slice(0, 160) : '';
    const currentId =
      typeof body.currentId === 'string' && VIDEO_ID_REGEX.test(body.currentId.trim())
        ? body.currentId.trim()
        : '';
    const rawDuration = Number(body.durationSec);
    const durationSec =
      Number.isFinite(rawDuration) && rawDuration > 0 && rawDuration < 3600
        ? Math.round(rawDuration)
        : undefined;
    const rawStudioDur = Number(body.studioDurationSec);
    const incomingStudioDur =
      Number.isFinite(rawStudioDur) && rawStudioDur > 0 && rawStudioDur < 3600
        ? Math.round(rawStudioDur)
        : undefined;
    const forceFresh = body.forceFresh === true;

    const parsed = splitArtistAndTitle(rawCleanTitle || rawTitle, rawArtist);
    const searchArtist = parsed.artist || rawArtist;
    const searchTitle = parsed.title || rawCleanTitle || rawTitle;

    if (!searchTitle) {
      res.status(400).json({ error: 'Título de la canción requerido.' });
      return;
    }

    const cacheKey = `aimatch:${normalizeText(searchArtist)}:${normalizeText(searchTitle)}:${currentId}`;
    if (!forceFresh) {
      const cached = getCached<Record<string, unknown>>(cacheKey);
      if (cached) {
        res.json(cached);
        return;
      }
    }

    if (Date.now() < aiQuotaCooldownUntil) {
      res.status(429).json({
        error: 'Se alcanzó el límite diario temporal de IA. Se aplicó la sincronización directa.',
        quotaExceeded: true,
      });
      return;
    }

    const executeMatch = async (): Promise<Record<string, unknown>> => {
      const primaryArtist = splitArtistNames(searchArtist, rawTitle)[0] || searchArtist;
      const coreTitle = stripVariantWords(searchTitle) || searchTitle;

      const [albumMeta, topicResults, audioResults, videoResults, lyricsCandidates] =
        await Promise.all([
          withSoftTimeout(fetchAlbumMetadata(searchArtist, rawTitle || searchTitle), 5000, null),
          withSoftTimeout(fetchYouTubeSearch(`${primaryArtist} ${coreTitle} topic`, 8), 5500, [] as TrackItem[]),
          withSoftTimeout(fetchYouTubeSearch(`${searchArtist} ${coreTitle} official audio`, 8), 5500, [] as TrackItem[]),
          withSoftTimeout(fetchYouTubeSearch(`${searchArtist} ${coreTitle} official music video`, 10), 5500, [] as TrackItem[]),
          withSoftTimeout(fetchLyricsCandidates(searchArtist, rawTitle || searchTitle), 5500, [] as LrclibCandidate[]),
        ]);

      const studioDurationSec = albumMeta?.studioDurationSec || incomingStudioDur || undefined;
      const targetDurationSec = studioDurationSec || durationSec || undefined;

      // Deduplicate & keep valid candidates (non-live, reasonable length)
      const audioMap = new Map<string, TrackItem>();
      for (const item of [...topicResults, ...audioResults]) {
        if (!VIDEO_ID_REGEX.test(item.id) || item.isLive) continue;
        if (item.durationSec > 15 * 60 || (item.durationSec > 0 && item.durationSec < 25)) continue;
        if (!audioMap.has(item.id)) audioMap.set(item.id, item);
      }
      const audioCandidates = [...audioMap.values()].slice(0, 12);

      const videoMap = new Map<string, TrackItem>();
      for (const item of videoResults) {
        if (!VIDEO_ID_REGEX.test(item.id) || item.isLive) continue;
        if (item.durationSec > 15 * 60 || (item.durationSec > 0 && item.durationSec < 25)) continue;
        if (!videoMap.has(item.id)) videoMap.set(item.id, item);
      }
      const officialVideoCandidates = [...videoMap.values()].slice(0, 12);

      const topLyricsCandidates = lyricsCandidates.slice(0, 12);

      const compactAudio = audioCandidates.map((c) => ({
        id: c.id,
        title: c.title,
        channel: c.artist,
        durationSec: c.durationSec,
        isTopic: Boolean(c.isTopicChannel),
        isOfficialVideoTag: Boolean(c.isOfficialVideo),
        isCurrent: c.id === currentId,
      }));

      const compactVideos = officialVideoCandidates.map((c) => ({
        id: c.id,
        title: c.title,
        channel: c.artist,
        durationSec: c.durationSec,
        isTopic: Boolean(c.isTopicChannel),
        isOfficialVideoTag: Boolean(c.isOfficialVideo),
        isCurrent: c.id === currentId,
      }));

      const compactLyrics = topLyricsCandidates.map((c, index) => ({
        index,
        trackName: c.trackName,
        artistName: c.artistName,
        albumName: c.albumName,
        durationSec: c.durationSec,
        hasSynced: c.syncedLyrics.length > 0,
        firstLine:
          (c.syncedLyrics || c.plainLyrics)
            .replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g, '')
            .split(/\r?\n/)
            .map((l) => l.trim())
            .find(Boolean)
            ?.slice(0, 70) || '',
      }));

      const promptPayload = {
        requestedTrack: {
          rawArtist,
          rawTitle,
          cleanTitle: albumMeta?.cleanTitle || searchTitle,
          artist: albumMeta?.artist || searchArtist,
          album: albumMeta?.album || rawAlbum || '',
          currentId,
          durationSec: durationSec || 0,
          studioDurationSec: studioDurationSec || 0,
        },
        audioCandidates: compactAudio,
        videoCandidates: compactVideos,
        lyricsCandidates: compactLyrics,
      };

      const systemInstruction = [
        'Eres un experto verificador de catálogos musicales para una app de música en TV.',
        'Tu trabajo es elegir con máxima precisión tres elementos exactos usando SOLO los candidatos proporcionados:',
        '1) bestAudioId: elige el ID exacto de audioCandidates que sea el audio oficial de estudio o canal "- Topic" de esta canción y artista exactos, con duración cercana a studioDurationSec. Evita covers, karaoke, slowed/reverb, sped up, remixes (si el título original no pide remix), en vivo (si no pide en vivo), reacciones o compilaciones. Prefiere isTopic=true o audio oficial sin intro de videoclip. Si ninguno coincide de verdad, devuelve "".',
        '2) bestOfficialVideoId: elige el ID exacto de videoCandidates que sea el VIDEOCLIP OFICIAL auténtico (subido por el artista, sello o VEVO) de esta canción exacta. Rechaza lyric videos, solo audio, canales Topic, fan edits, reacciones, covers, conciertos en vivo (si no se pidió), entrevistas o remixes no pedidos. Si no existe un videoclip oficial real en la lista, devuelve "".',
        '3) bestLyricsIndex: elige el índice (0..N-1) de lyricsCandidates SOLO SI trackName y artistName corresponden a la misma canción y artista pedidos, dando prioridad a hasSynced=true y a la duración más cercana a studioDurationSec (o a la duración del audio elegido). Si el candidato es de otra canción/artista o la pista es instrumental, ambient, lofi o study session sin letra, devuelve -1 obligatoriamente.',
        '4) videoLyricsOffsetSec: si elegiste un videoclip oficial cuya duración es entre 3 y 25 segundos mayor que el audio de estudio (típica intro cinematográfica), estima cuántos segundos de intro podría tener (0 a 25). Si son casi iguales o no hay video, usa 0.',
        '5) cleanArtist y cleanTitle: nombres limpios del artista principal y canción sin etiquetas como (Official Video) o (Audio).',
        '6) reason: UNA frase corta en español natural explicando qué verificaste (sin mencionar nombres técnicos, modelos ni APIs).',
        'Nunca inventes IDs ni índices fuera de las listas dadas.',
      ].join(' ');

      const rawText = await runGeminiJsonMatch(ai, systemInstruction, JSON.stringify(promptPayload));
      const aiResult = safeParseAiJson<{
        bestAudioId?: string;
        bestOfficialVideoId?: string;
        bestLyricsIndex?: number;
        videoLyricsOffsetSec?: number;
        cleanArtist?: string;
        cleanTitle?: string;
        reason?: string;
      }>(rawText);

      if (!aiResult) {
        const parseErr = new Error('La IA no devolvió un JSON válido.');
        (parseErr as { status?: number }).status = 502;
        throw parseErr;
      }

      // Strictly verify AI choices against actual fetched candidates
      const chosenAudio =
        typeof aiResult.bestAudioId === 'string' && VIDEO_ID_REGEX.test(aiResult.bestAudioId)
          ? audioMap.get(aiResult.bestAudioId) || null
          : null;

      const chosenVideo =
        typeof aiResult.bestOfficialVideoId === 'string' && VIDEO_ID_REGEX.test(aiResult.bestOfficialVideoId)
          ? videoMap.get(aiResult.bestOfficialVideoId) || null
          : null;

      let chosenLyricEntry: LrclibCandidate | null =
        typeof aiResult.bestLyricsIndex === 'number' &&
        Number.isInteger(aiResult.bestLyricsIndex) &&
        aiResult.bestLyricsIndex >= 0 &&
        aiResult.bestLyricsIndex < topLyricsCandidates.length
          ? topLyricsCandidates[aiResult.bestLyricsIndex]
          : null;

      const cleanArtistOut =
        typeof aiResult.cleanArtist === 'string' && aiResult.cleanArtist.trim()
          ? aiResult.cleanArtist.trim().slice(0, 120)
          : albumMeta?.artist || searchArtist;
      const cleanTitleOut =
        typeof aiResult.cleanTitle === 'string' && aiResult.cleanTitle.trim()
          ? aiResult.cleanTitle.trim().slice(0, 160)
          : albumMeta?.cleanTitle || searchTitle;

      // Guard against obviously mismatched vocal lyric titles (e.g., instrumental mixes)
      if (chosenLyricEntry) {
        const matchScore = scoreCandidate(
          cleanTitleOut,
          cleanArtistOut,
          chosenLyricEntry.trackName,
          chosenLyricEntry.artistName
        );
        if (matchScore < 35) {
          chosenLyricEntry = null;
        }
      }

      let lyricsPayload = buildLyricsPayload(
        chosenLyricEntry,
        chosenAudio?.durationSec || targetDurationSec
      );
      if (
        lyricsPayload.synced.length === 0 &&
        (cleanArtistOut !== searchArtist || cleanTitleOut !== searchTitle) &&
        !/\b(lofi|study session|instrumental|ambient|rain|sleep|focus|beats)\b/i.test(rawTitle)
      ) {
        const retryDur = chosenAudio?.durationSec || targetDurationSec;
        const retryLyrics = await withSoftTimeout(
          fetchLyrics(cleanArtistOut, cleanTitleOut, retryDur),
          4500,
          { synced: [], plain: [] }
        );
        if (retryLyrics.synced.length > 0 || lyricsPayload.plain.length === 0) {
          lyricsPayload = retryLyrics;
          chosenLyricEntry = null;
        }
      }

      // Clamp optional video intro offset safely
      let videoOffsetSec = 0;
      if (chosenVideo && chosenAudio && chosenVideo.durationSec > chosenAudio.durationSec) {
        const maxPossible = Math.min(25, Math.max(0, chosenVideo.durationSec - chosenAudio.durationSec));
        const rawOffset = Number(aiResult.videoLyricsOffsetSec);
        if (Number.isFinite(rawOffset) && rawOffset >= 0) {
          videoOffsetSec = Math.round(Math.min(maxPossible, rawOffset));
        }
      } else if (chosenVideo && studioDurationSec && chosenVideo.durationSec > studioDurationSec) {
        const maxPossible = Math.min(25, Math.max(0, chosenVideo.durationSec - studioDurationSec));
        const rawOffset = Number(aiResult.videoLyricsOffsetSec);
        if (Number.isFinite(rawOffset) && rawOffset >= 0) {
          videoOffsetSec = Math.round(Math.min(maxPossible, rawOffset));
        }
      }

      const responsePayload: Record<string, unknown> = {
        aiMatched: true,
        audio: chosenAudio
          ? {
              found: true,
              videoId: chosenAudio.id,
              title: chosenAudio.title,
              durationSec: chosenAudio.durationSec,
              isTopic: Boolean(chosenAudio.isTopicChannel),
            }
          : { found: false },
        officialVideo: chosenVideo
          ? {
              hasVideo: true,
              videoId: chosenVideo.id,
              title: chosenVideo.title,
              durationSec: chosenVideo.durationSec,
            }
          : { hasVideo: false },
        lyrics: {
          synced: lyricsPayload.synced,
          plain: lyricsPayload.plain,
          matchedDurationSec: chosenLyricEntry?.durationSec || undefined,
          videoOffsetSec,
        },
        cleanArtist: cleanArtistOut,
        cleanTitle: cleanTitleOut,
        studioDurationSec,
        albumMeta: albumMeta || undefined,
        reason:
          typeof aiResult.reason === 'string' && aiResult.reason.trim()
            ? aiResult.reason.trim().slice(0, 180)
            : 'Audio, video y letra sincronizados.',
      };

      setCached(cacheKey, responsePayload, META_TTL_MS);
      return responsePayload;
    };

    try {
      let pending = !forceFresh ? inFlightAiMatches.get(cacheKey) : undefined;
      if (!pending) {
        pending = executeMatch().finally(() => {
          if (inFlightAiMatches.get(cacheKey) === pending) {
            inFlightAiMatches.delete(cacheKey);
          }
        });
        if (!forceFresh) {
          inFlightAiMatches.set(cacheKey, pending);
        }
      }
      const responsePayload = await pending;
      res.json(responsePayload);
    } catch (err) {
      const quotaHit = isQuotaOrRateLimitError(err);
      if (quotaHit) {
        aiQuotaCooldownUntil = Date.now() + getQuotaCooldownMs(err);
        console.warn('[AI match-track quota cooldown]', err instanceof Error ? err.message : err);
        res.status(429).json({
          error: 'Se alcanzó el límite diario temporal de IA. Se aplicó la sincronización directa.',
          quotaExceeded: true,
        });
        return;
      }
      const status =
        typeof (err as { status?: unknown })?.status === 'number'
          ? (err as { status: number }).status
          : 502;
      const safeStatus = status >= 400 && status < 600 ? status : 502;
      console.error('[AI match-track error]', safeStatus, err instanceof Error ? err.message : err);
      const message =
        safeStatus === 401 || safeStatus === 403
          ? 'No se pudo autenticar el servicio de IA.'
          : 'No se pudo completar la verificación con IA en este momento.';
      res.status(safeStatus).json({ error: message });
    }
  });

  app.get('/sonido-tv.html', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const publicFile = path.resolve(__dirname, 'public', 'sonido-tv.html');
    const distFile = path.resolve(__dirname, 'dist', 'sonido-tv.html');
    if (fs.existsSync(publicFile)) {
      res.sendFile(publicFile);
      return;
    }
    if (fs.existsSync(distFile)) {
      res.sendFile(distFile);
      return;
    }
    res.status(404).send('Archivo HTML no encontrado.');
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Sonido TV server running on http://localhost:${PORT}`);
  });
}

startServer();
