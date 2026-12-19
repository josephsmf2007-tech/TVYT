import type { Playlist, Track } from '../types/music';

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_TRACKS = 500;
const VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;

function safeStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function safeMediaUrl(val: unknown): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed.slice(0, 500);
  }
  return '';
}

function sanitizeTrack(raw: unknown, idx: number): Track | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const title = safeStr(obj.cleanTitle || obj.title, 180);
  if (!title) return null;
  const artist = safeStr(obj.artist, 140) || 'Artista';
  const rawId = safeStr(obj.id, 60);
  const hasYtId = VIDEO_ID_REGEX.test(rawId);
  const id = hasYtId ? rawId : rawId && rawId.startsWith('dz:') ? rawId : `dz:imp_${Date.now()}_${idx}`;
  const durSec = Number(obj.durationSec);
  const safeDurSec = Number.isFinite(durSec) && durSec >= 0 && durSec < 86400 ? Math.floor(durSec) : 0;
  const duration = safeStr(obj.duration, 16) || (safeDurSec > 0 ? `${Math.floor(safeDurSec / 60)}:${String(safeDurSec % 60).padStart(2, '0')}` : '0:00');
  const thumbnail =
    safeMediaUrl(obj.thumbnail) ||
    (hasYtId ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : '');

  return {
    id,
    title: safeStr(obj.title, 180) || title,
    cleanTitle: title,
    artist,
    album: safeStr(obj.album, 160) || undefined,
    releaseYear: safeStr(obj.releaseYear, 8) || undefined,
    duration,
    durationSec: safeDurSec,
    views: safeStr(obj.views, 24),
    thumbnail,
    coverArt: safeMediaUrl(obj.coverArt) || undefined,
    needsResolve: !hasYtId,
    isAudioTrack: Boolean(obj.isAudioTrack),
    isOfficialVideo: Boolean(obj.isOfficialVideo),
    isTopicChannel: Boolean(obj.isTopicChannel),
    isLive: Boolean(obj.isLive),
  };
}

function slugifyFilename(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'playlist'
  );
}

function triggerDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportPlaylistToJSON(playlist: Playlist): void {
  const payload = {
    app: 'Sonido TV',
    version: 1,
    exportedAt: new Date().toISOString(),
    playlist: {
      name: playlist.name,
      description: playlist.description || '',
      tracks: playlist.tracks,
    },
  };
  triggerDownload(
    JSON.stringify(payload, null, 2),
    `${slugifyFilename(playlist.name)}.sonidotv.json`,
    'application/json;charset=utf-8'
  );
}

export function exportPlaylistToM3U(playlist: Playlist): void {
  const lines = ['#EXTM3U', `#PLAYLIST:${playlist.name}`];
  for (const track of playlist.tracks) {
    const dur = track.durationSec > 0 ? Math.floor(track.durationSec) : -1;
    const label = `${track.artist} - ${track.cleanTitle || track.title}`;
    lines.push(`#EXTINF:${dur},${label}`);
    if (VIDEO_ID_REGEX.test(track.id)) {
      lines.push(`https://music.youtube.com/watch?v=${track.id}`);
    } else {
      lines.push(`#SONIDOTV:${label}`);
    }
  }
  triggerDownload(
    lines.join('\n'),
    `${slugifyFilename(playlist.name)}.m3u8`,
    'audio/x-mpegurl;charset=utf-8'
  );
}

export function exportFullLibraryToJSON(playlists: Playlist[], favorites: Track[]): void {
  const payload = {
    app: 'Sonido TV',
    version: 1,
    type: 'library_backup',
    exportedAt: new Date().toISOString(),
    favorites,
    playlists,
  };
  triggerDownload(
    JSON.stringify(payload, null, 2),
    `sonido-tv-biblioteca-${new Date().toISOString().slice(0, 10)}.json`,
    'application/json;charset=utf-8'
  );
}

export interface ImportedPlaylistPayload {
  kind: 'playlist' | 'backup';
  name: string;
  description: string;
  tracks: Track[];
  playlists?: { name: string; description: string; tracks: Track[] }[];
  favorites?: Track[];
}

function extractYouTubeIdFromLine(line: string): string | null {
  const trimmed = line.trim();
  if (VIDEO_ID_REGEX.test(trimmed)) return trimmed;
  try {
    const url = new URL(trimmed);
    const host = url.hostname.toLowerCase();
    if (host.includes('youtube.com')) {
      const v = url.searchParams.get('v');
      if (v && VIDEO_ID_REGEX.test(v)) return v;
    } else if (host === 'youtu.be') {
      const seg = url.pathname.replace(/^\//, '').split('/')[0];
      if (seg && VIDEO_ID_REGEX.test(seg)) return seg;
    }
  } catch {
    // Not a URL
  }
  return null;
}

export async function parseImportedPlaylistFile(file: File): Promise<ImportedPlaylistPayload> {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error('El archivo es demasiado grande (máximo 2 MB).');
  }

  const baseName = file.name.replace(/\.(sonidotv\.json|json|m3u8|m3u|txt)$/i, '').trim() || 'Repertorio importado';
  const text = await file.text();
  const ext = file.name.toLowerCase();

  // 1) JSON format (single playlist or full library backup)
  if (ext.endsWith('.json')) {
    let parsed: any;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error('El archivo JSON no tiene un formato válido.');
    }

    if (parsed && Array.isArray(parsed.playlists)) {
      const playlists = parsed.playlists
        .filter((p: any) => p && typeof p === 'object' && Array.isArray(p.tracks))
        .slice(0, 100)
        .map((p: any, pIdx: number) => ({
          name: safeStr(p.name, 80) || `Playlist ${pIdx + 1}`,
          description: safeStr(p.description, 300),
          tracks: p.tracks
            .slice(0, MAX_TRACKS)
            .map((t: unknown, i: number) => sanitizeTrack(t, i))
            .filter(Boolean) as Track[],
        }));
      const favorites = Array.isArray(parsed.favorites)
        ? (parsed.favorites
            .slice(0, MAX_TRACKS)
            .map((t: unknown, i: number) => sanitizeTrack(t, i))
            .filter(Boolean) as Track[])
        : [];
      return {
        kind: 'backup',
        name: 'Biblioteca importada',
        description: '',
        tracks: [],
        playlists,
        favorites,
      };
    }

    const plObj = parsed?.playlist && typeof parsed.playlist === 'object' ? parsed.playlist : parsed;
    const rawTracks = Array.isArray(plObj?.tracks) ? plObj.tracks : Array.isArray(parsed) ? parsed : null;
    if (!rawTracks) {
      throw new Error('No se encontraron canciones en este archivo JSON.');
    }
    const tracks = rawTracks
      .slice(0, MAX_TRACKS)
      .map((t: unknown, i: number) => sanitizeTrack(t, i))
      .filter(Boolean) as Track[];
    if (tracks.length === 0) {
      throw new Error('El archivo no contiene canciones válidas.');
    }
    return {
      kind: 'playlist',
      name: safeStr(plObj?.name, 80) || baseName,
      description: safeStr(plObj?.description, 300),
      tracks,
    };
  }

  // 2) M3U / M3U8 playlist format
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (ext.endsWith('.m3u') || ext.endsWith('.m3u8') || lines[0]?.startsWith('#EXTM3U')) {
    let name = baseName;
    let pendingTitle = '';
    let pendingDur = 0;
    const tracks: Track[] = [];

    for (const line of lines) {
      if (line.startsWith('#PLAYLIST:')) {
        name = safeStr(line.slice('#PLAYLIST:'.length), 80) || name;
        continue;
      }
      if (line.startsWith('#EXTINF:')) {
        const meta = line.slice('#EXTINF:'.length);
        const comma = meta.indexOf(',');
        if (comma !== -1) {
          const d = Number(meta.slice(0, comma));
          pendingDur = Number.isFinite(d) && d > 0 ? Math.floor(d) : 0;
          pendingTitle = meta.slice(comma + 1).trim();
        }
        continue;
      }
      if (line.startsWith('#SONIDOTV:')) {
        const label = line.slice('#SONIDOTV:'.length).trim();
        if (label && tracks.length < MAX_TRACKS) {
          const parts = label.split(/\s+[-–—]\s+/);
          const artist = parts.length > 1 ? parts[0].trim() : 'Artista';
          const title = parts.length > 1 ? parts.slice(1).join(' - ').trim() : label;
          tracks.push({
            id: `dz:m3u_${Date.now()}_${tracks.length}`,
            title,
            cleanTitle: title,
            artist,
            duration: pendingDur > 0 ? `${Math.floor(pendingDur / 60)}:${String(pendingDur % 60).padStart(2, '0')}` : '0:00',
            durationSec: pendingDur,
            views: '',
            thumbnail: '',
            needsResolve: true,
          });
        }
        pendingTitle = '';
        pendingDur = 0;
        continue;
      }
      if (line.startsWith('#')) continue;

      const ytId = extractYouTubeIdFromLine(line);
      if (ytId && tracks.length < MAX_TRACKS) {
        const rawLabel = pendingTitle || `Canción ${tracks.length + 1}`;
        const parts = rawLabel.split(/\s+[-–—]\s+/);
        const artist = parts.length > 1 ? parts[0].trim() : 'YouTube';
        const title = parts.length > 1 ? parts.slice(1).join(' - ').trim() : rawLabel;
        tracks.push({
          id: ytId,
          title,
          cleanTitle: title,
          artist,
          duration: pendingDur > 0 ? `${Math.floor(pendingDur / 60)}:${String(pendingDur % 60).padStart(2, '0')}` : '0:00',
          durationSec: pendingDur,
          views: '',
          thumbnail: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
          needsResolve: false,
        });
      }
      pendingTitle = '';
      pendingDur = 0;
    }

    if (tracks.length === 0) {
      throw new Error('No se encontraron canciones compatibles en el archivo M3U.');
    }
    return { kind: 'playlist', name, description: 'Importada desde M3U', tracks };
  }

  // 3) Plain text repertoire ("Artist - Song Title" or YouTube links per line)
  const tracks: Track[] = [];
  for (const line of lines) {
    if (tracks.length >= MAX_TRACKS) break;
    const ytId = extractYouTubeIdFromLine(line);
    if (ytId) {
      tracks.push({
        id: ytId,
        title: `Canción ${tracks.length + 1}`,
        cleanTitle: `Canción ${tracks.length + 1}`,
        artist: 'YouTube',
        duration: '0:00',
        durationSec: 0,
        views: '',
        thumbnail: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
        needsResolve: false,
      });
      continue;
    }
    const cleanLine = line.replace(/^\d+[\.\)\-]\s*/, '').trim();
    if (cleanLine.length < 3) continue;
    const parts = cleanLine.split(/\s+[-–—]\s+/);
    const artist = parts.length > 1 ? safeStr(parts[0], 100) : 'Artista';
    const title = parts.length > 1 ? safeStr(parts.slice(1).join(' - '), 150) : safeStr(cleanLine, 150);
    tracks.push({
      id: `dz:txt_${Date.now()}_${tracks.length}`,
      title,
      cleanTitle: title,
      artist,
      duration: '0:00',
      durationSec: 0,
      views: '',
      thumbnail: '',
      needsResolve: true,
    });
  }

  if (tracks.length === 0) {
    throw new Error('No se encontraron canciones en este archivo de texto.');
  }

  return {
    kind: 'playlist',
    name: baseName,
    description: 'Importada desde archivo de texto',
    tracks,
  };
}
