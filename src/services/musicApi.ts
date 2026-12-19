import type {
  AIMatchTrackResult,
  AlbumDetailResponse,
  ArtistProfileResponse,
  ArtistRef,
  LyricsPayload,
  OfficialAudioResult,
  OfficialVideoResult,
  ReleaseType,
  SearchFilter,
  SearchGroupedResponse,
  Track,
  VideoCandidate,
} from '../types/music';

export interface AlbumArtResult {
  cleanTitle?: string;
  artist?: string;
  artistId?: string;
  artists?: ArtistRef[];
  album?: string;
  albumId?: string;
  releaseType?: ReleaseType;
  releaseYear?: string;
  coverArt?: string;
  studioDurationSec?: number;
}

export async function fetchHomeFeed(mood: string): Promise<{ tracks: Track[]; source: string }> {
  const res = await fetch(`/api/home?mood=${encodeURIComponent(mood)}`);
  if (!res.ok) throw new Error('No se pudo cargar el catálogo.');
  return res.json();
}

export async function searchTracks(query: string, mode: SearchFilter = 'all'): Promise<SearchGroupedResponse> {
  const res = await fetch(`/api/search?q=${encodeURIComponent(query)}&mode=${encodeURIComponent(mode)}`);
  if (!res.ok) throw new Error('No se pudo completar la búsqueda.');
  return res.json();
}

export async function fetchRelatedTracks(videoId: string, artist: string): Promise<Track[]> {
  const res = await fetch(
    `/api/related?videoId=${encodeURIComponent(videoId)}&artist=${encodeURIComponent(artist)}`
  );
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data.tracks) ? data.tracks : [];
}

export async function fetchAlbumArt(artist: string, title: string): Promise<AlbumArtResult | null> {
  const res = await fetch(
    `/api/album-art?artist=${encodeURIComponent(artist)}&title=${encodeURIComponent(title)}`
  );
  if (!res.ok) return null;
  const data = (await res.json()) as AlbumArtResult;
  return data && (data.coverArt || data.studioDurationSec) ? data : null;
}

export async function findOfficialAudio(
  artist: string,
  title: string,
  durationSec?: number,
  currentId?: string
): Promise<OfficialAudioResult> {
  const params = new URLSearchParams({
    artist,
    title,
    currentId: currentId || '',
  });
  if (durationSec && durationSec > 0) params.set('durationSec', String(Math.round(durationSec)));
  const res = await fetch(`/api/official-audio?${params.toString()}`);
  if (!res.ok) return { found: false };
  const data = (await res.json()) as OfficialAudioResult;
  return data?.found && data?.videoId ? data : { found: false };
}

export async function findOfficialVideo(
  artist: string,
  title: string,
  currentId?: string
): Promise<OfficialVideoResult> {
  const res = await fetch(
    `/api/official-video?artist=${encodeURIComponent(artist)}&title=${encodeURIComponent(title)}&currentId=${encodeURIComponent(currentId || '')}`
  );
  if (!res.ok) return { hasVideo: false };
  const data = (await res.json()) as OfficialVideoResult;
  return data?.hasVideo && data?.videoId ? data : { hasVideo: false };
}

export async function fetchTrackLyrics(
  artist: string,
  title: string,
  durationSec?: number
): Promise<LyricsPayload> {
  const params = new URLSearchParams({ artist, title });
  if (durationSec && durationSec > 0) params.set('durationSec', String(Math.round(durationSec)));
  const res = await fetch(`/api/lyrics?${params.toString()}`);
  if (!res.ok) return { synced: [], plain: [] };
  const data = await res.json();
  return {
    synced: Array.isArray(data.synced) ? data.synced : [],
    plain: Array.isArray(data.plain) ? data.plain : [],
  };
}

export async function fetchArtistProfile(artistId: string): Promise<ArtistProfileResponse> {
  const res = await fetch(`/api/artist/${encodeURIComponent(artistId)}`);
  if (!res.ok) throw new Error('No se pudo cargar el perfil del artista.');
  return res.json();
}

export async function fetchAlbumDetail(albumId: string): Promise<AlbumDetailResponse> {
  const res = await fetch(`/api/album/${encodeURIComponent(albumId)}`);
  if (!res.ok) throw new Error('No se pudo cargar este lanzamiento.');
  return res.json();
}

export async function resolveTrackOnYouTube(
  artist: string,
  title: string,
  durationSec?: number
): Promise<{
  found: boolean;
  videoId?: string;
  durationSec?: number;
  isTopicChannel?: boolean;
  isStudioAudio?: boolean;
}> {
  const params = new URLSearchParams({ artist, title });
  if (durationSec && durationSec > 0) params.set('durationSec', String(Math.round(durationSec)));
  const res = await fetch(`/api/resolve-track?${params.toString()}`);
  if (!res.ok) return { found: false };
  return res.json();
}

export async function resolveTrackMeta(
  artist: string,
  title: string,
  album?: string
): Promise<{
  artistId?: string;
  albumId?: string;
  artists?: ArtistRef[];
  artist?: string;
  album?: string;
}> {
  const params = new URLSearchParams();
  if (artist) params.set('artist', artist);
  if (title) params.set('title', title);
  if (album) params.set('album', album);
  const res = await fetch(`/api/resolve-meta?${params.toString()}`);
  if (!res.ok) return {};
  return res.json();
}

export async function searchVideoCandidates(query: string): Promise<VideoCandidate[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const res = await fetch(`/api/video-candidates?q=${encodeURIComponent(trimmed)}`);
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data.videos) ? (data.videos as VideoCandidate[]) : [];
}

export async function aiMatchTrack(params: {
  artist: string;
  title: string;
  cleanTitle?: string;
  album?: string;
  currentId?: string;
  durationSec?: number;
  studioDurationSec?: number;
  forceFresh?: boolean;
}): Promise<
  | { ok: true; data: AIMatchTrackResult }
  | { ok: false; error: string; status: number; quotaExceeded?: boolean }
> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 25000);
  try {
    const res = await fetch('/api/ai/match-track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      signal: controller.signal,
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        quotaExceeded: res.status === 429 || Boolean(json && json.quotaExceeded),
        error:
          (json && typeof json.error === 'string' && json.error) ||
          'No se pudo sincronizar con IA en este momento.',
      };
    }
    if (!json || json.aiMatched !== true) {
      return {
        ok: false,
        status: 502,
        error: 'Respuesta de IA incompleta.',
      };
    }
    return { ok: true, data: json as AIMatchTrackResult };
  } catch (err) {
    const aborted = err instanceof DOMException && err.name === 'AbortError';
    return {
      ok: false,
      status: aborted ? 408 : 0,
      error: aborted
        ? 'La sincronización con IA tardó demasiado. Intenta de nuevo.'
        : 'Error de conexión al sincronizar con IA.',
    };
  } finally {
    window.clearTimeout(timer);
  }
}
