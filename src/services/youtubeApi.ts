import type { Track, YouTubeChannelInfo, YouTubePlaylist, YouTubePlaylistPrivacy } from '../types/music';
import { resolveTrackOnYouTube } from './musicApi';

const YT_API_BASE = 'https://www.googleapis.com/youtube/v3';
const VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;

export class YouTubeApiError extends Error {
  status: number;
  isAuthError: boolean;
  isQuotaError: boolean;

  constructor(message: string, status: number, isQuotaError = false) {
    super(message);
    this.name = 'YouTubeApiError';
    this.status = status;
    this.isAuthError = status === 401;
    this.isQuotaError = isQuotaError;
  }
}

export interface YouTubePlaylistTrack extends Track {
  playlistItemId: string;
}

export interface ExportProgress {
  done: number;
  total: number;
  added: number;
  failed: number;
  currentTitle: string;
}

function safeImageUrl(url?: string): string {
  if (!url || typeof url !== 'string') return '';
  if (url.startsWith('https://') || url.startsWith('http://')) return url;
  return '';
}

function pickThumbnail(thumbnails?: Record<string, { url?: string }>): string {
  if (!thumbnails) return '';
  return safeImageUrl(
    thumbnails.maxres?.url ||
      thumbnails.standard?.url ||
      thumbnails.high?.url ||
      thumbnails.medium?.url ||
      thumbnails.default?.url
  );
}

function parseIsoDuration(iso?: string): { sec: number; label: string } {
  if (!iso || typeof iso !== 'string') return { sec: 0, label: '0:00' };
  const match = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!match) return { sec: 0, label: '0:00' };
  const hours = Number(match[1] || 0);
  const mins = Number(match[2] || 0);
  const secs = Number(match[3] || 0);
  const total = hours * 3600 + mins * 60 + secs;
  const pad = (n: number) => String(n).padStart(2, '0');
  const label = hours > 0 ? `${hours}:${pad(mins)}:${pad(secs)}` : `${mins}:${pad(secs)}`;
  return { sec: total, label };
}

function formatViewsCompact(countRaw?: string): string {
  const num = Number(countRaw || 0);
  if (!Number.isFinite(num) || num <= 0) return '';
  if (num >= 1_000_000_000) return `${(num / 1_000_000_000).toFixed(1).replace('.', ',')}B`;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1).replace('.', ',')}M`;
  if (num >= 1_000) return `${Math.round(num / 1_000)}K`;
  return String(num);
}

function cleanVideoTitle(rawTitle: string): string {
  return rawTitle
    .replace(/\s*[\(\[](?:official\s*(?:music\s*)?video|video\s*oficial|audio\s*oficial|official\s*audio|lyric\s*video|lyrics|letra|hd|4k|hq|visualizer|mv|remastered(?:\s*\d{4})?)[\)\]]\s*/gi, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function splitArtistAndTitle(rawTitle: string, channelTitle: string): { artist: string; title: string; isTopic: boolean } {
  const cleanedChannel = (channelTitle || '').replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').trim();
  const isTopic = /\s*-\s*Topic$/i.test(channelTitle || '');
  const trimmedTitle = (rawTitle || '').trim();

  if (!isTopic) {
    const dashMatch = trimmedTitle.match(/^(.+?)\s+[-–—]\s+(.+)$/);
    if (dashMatch) {
      const left = dashMatch[1].trim();
      const right = cleanVideoTitle(dashMatch[2]);
      if (left.length >= 2 && right.length >= 2 && left.length <= 60) {
        return { artist: left, title: right, isTopic: false };
      }
    }
  }

  return {
    artist: cleanedChannel || 'Artista',
    title: cleanVideoTitle(trimmedTitle) || trimmedTitle,
    isTopic,
  };
}

async function ytFetch<T>(path: string, accessToken: string, init: RequestInit = {}): Promise<T> {
  const url = `${YT_API_BASE}${path}`;
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers || {}),
    },
  });

  if (res.status === 204) {
    return undefined as T;
  }

  const text = await res.text();
  let json: any = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }

  if (!res.ok) {
    const reason = String(json?.error?.errors?.[0]?.reason || '');
    const apiMessage = String(json?.error?.message || '');
    const isQuota = reason === 'quotaExceeded' || reason === 'dailyLimitExceeded';

    if (res.status === 401) {
      throw new YouTubeApiError(
        'Tu sesión de Google expiró. Vuelve a iniciar sesión para continuar.',
        401
      );
    }
    if (isQuota) {
      throw new YouTubeApiError(
        'Se alcanzó el límite diario de solicitudes de YouTube. Intenta más tarde.',
        403,
        true
      );
    }
    if (res.status === 403 && reason === 'insufficientPermissions') {
      throw new YouTubeApiError(
        'Faltan permisos para gestionar tus listas de YouTube. Reconecta tu cuenta.',
        401
      );
    }
    throw new YouTubeApiError(
      apiMessage || `Error al conectar con YouTube (${res.status}).`,
      res.status
    );
  }

  return json as T;
}

export async function fetchMyYouTubeChannel(accessToken: string): Promise<YouTubeChannelInfo | null> {
  const data = await ytFetch<any>(
    '/channels?part=snippet,contentDetails&mine=true',
    accessToken
  );
  const item = data?.items?.[0];
  if (!item) return null;
  return {
    id: String(item.id || ''),
    title: String(item.snippet?.title || 'Mi canal'),
    customUrl: item.snippet?.customUrl ? String(item.snippet.customUrl) : undefined,
    thumbnail: pickThumbnail(item.snippet?.thumbnails),
    likesPlaylistId: item.contentDetails?.relatedPlaylists?.likes
      ? String(item.contentDetails.relatedPlaylists.likes)
      : 'LL',
  };
}

export async function fetchMyYouTubePlaylists(accessToken: string): Promise<YouTubePlaylist[]> {
  const playlists: YouTubePlaylist[] = [];
  let pageToken = '';
  let pages = 0;

  while (pages < 4) {
    const qs = new URLSearchParams({
      part: 'snippet,contentDetails,status',
      mine: 'true',
      maxResults: '50',
    });
    if (pageToken) qs.set('pageToken', pageToken);

    const data = await ytFetch<any>(`/playlists?${qs.toString()}`, accessToken);
    for (const item of data?.items || []) {
      const privacyRaw = String(item.status?.privacyStatus || 'private');
      const privacyStatus: YouTubePlaylistPrivacy =
        privacyRaw === 'public' || privacyRaw === 'unlisted' ? privacyRaw : 'private';
      playlists.push({
        id: String(item.id || ''),
        title: String(item.snippet?.title || 'Sin título'),
        description: String(item.snippet?.description || ''),
        itemCount: Number(item.contentDetails?.itemCount || 0),
        thumbnail: pickThumbnail(item.snippet?.thumbnails),
        privacyStatus,
        publishedAt: String(item.snippet?.publishedAt || ''),
        channelTitle: String(item.snippet?.channelTitle || ''),
      });
    }

    pageToken = typeof data?.nextPageToken === 'string' ? data.nextPageToken : '';
    pages += 1;
    if (!pageToken) break;
  }

  return playlists;
}

async function fetchVideoDetailsMap(
  accessToken: string,
  videoIds: string[]
): Promise<Map<string, { durationSec: number; duration: string; views: string; categoryId: string; isLive: boolean }>> {
  const map = new Map<string, { durationSec: number; duration: string; views: string; categoryId: string; isLive: boolean }>();
  const uniqueIds = Array.from(new Set(videoIds.filter((id) => VIDEO_ID_REGEX.test(id))));
  for (let i = 0; i < uniqueIds.length; i += 50) {
    const batch = uniqueIds.slice(i, i + 50);
    const qs = new URLSearchParams({
      part: 'contentDetails,statistics,snippet',
      id: batch.join(','),
      maxResults: '50',
    });
    const data = await ytFetch<any>(`/videos?${qs.toString()}`, accessToken).catch(() => null);
    for (const v of data?.items || []) {
      const id = String(v.id || '');
      const parsed = parseIsoDuration(v.contentDetails?.duration);
      const isLive = v.snippet?.liveBroadcastContent === 'live';
      map.set(id, {
        durationSec: isLive ? 0 : parsed.sec,
        duration: isLive ? 'LIVE' : parsed.label,
        views: formatViewsCompact(v.statistics?.viewCount),
        categoryId: String(v.snippet?.categoryId || ''),
        isLive,
      });
    }
  }
  return map;
}

export async function fetchYouTubePlaylistItems(
  accessToken: string,
  playlistId: string,
  maxItems = 100
): Promise<YouTubePlaylistTrack[]> {
  const rawItems: any[] = [];
  let pageToken = '';

  while (rawItems.length < maxItems) {
    const qs = new URLSearchParams({
      part: 'snippet,contentDetails',
      playlistId,
      maxResults: String(Math.min(50, maxItems - rawItems.length)),
    });
    if (pageToken) qs.set('pageToken', pageToken);

    const data = await ytFetch<any>(`/playlistItems?${qs.toString()}`, accessToken);
    rawItems.push(...(data?.items || []));
    pageToken = typeof data?.nextPageToken === 'string' ? data.nextPageToken : '';
    if (!pageToken) break;
  }

  const validRaw = rawItems.filter((item) => {
    const vid = String(item.contentDetails?.videoId || item.snippet?.resourceId?.videoId || '');
    const title = String(item.snippet?.title || '');
    return VIDEO_ID_REGEX.test(vid) && title !== 'Deleted video' && title !== 'Private video';
  });

  const detailsMap = await fetchVideoDetailsMap(
    accessToken,
    validRaw.map((item) => String(item.contentDetails?.videoId || item.snippet?.resourceId?.videoId || ''))
  );

  return validRaw.map((item) => {
    const videoId = String(item.contentDetails?.videoId || item.snippet?.resourceId?.videoId || '');
    const rawTitle = String(item.snippet?.title || 'Sin título');
    const ownerTitle = String(item.snippet?.videoOwnerChannelTitle || item.snippet?.channelTitle || '');
    const parsed = splitArtistAndTitle(rawTitle, ownerTitle);
    const details = detailsMap.get(videoId);
    const thumb = pickThumbnail(item.snippet?.thumbnails) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

    return {
      id: videoId,
      playlistItemId: String(item.id || ''),
      title: rawTitle,
      cleanTitle: parsed.title,
      artist: parsed.artist,
      duration: details?.duration || '0:00',
      durationSec: details?.durationSec || 0,
      views: details?.views || '',
      thumbnail: thumb,
      isTopicChannel: parsed.isTopic,
      isAudioTrack: parsed.isTopic,
      isOfficialVideo: !parsed.isTopic && details?.categoryId === '10',
      isLive: details?.isLive || false,
    };
  });
}

export async function fetchMyLikedVideos(
  accessToken: string,
  maxItems = 50
): Promise<(Track & { categoryId: string })[]> {
  const tracks: (Track & { categoryId: string })[] = [];
  let pageToken = '';

  while (tracks.length < maxItems) {
    const qs = new URLSearchParams({
      part: 'snippet,contentDetails,statistics',
      myRating: 'like',
      maxResults: String(Math.min(50, maxItems - tracks.length)),
    });
    if (pageToken) qs.set('pageToken', pageToken);

    const data = await ytFetch<any>(`/videos?${qs.toString()}`, accessToken);
    for (const v of data?.items || []) {
      const videoId = String(v.id || '');
      if (!VIDEO_ID_REGEX.test(videoId)) continue;
      const rawTitle = String(v.snippet?.title || 'Sin título');
      const channelTitle = String(v.snippet?.channelTitle || '');
      const parsed = splitArtistAndTitle(rawTitle, channelTitle);
      const dur = parseIsoDuration(v.contentDetails?.duration);
      const isLive = v.snippet?.liveBroadcastContent === 'live';
      const categoryId = String(v.snippet?.categoryId || '');
      const thumb = pickThumbnail(v.snippet?.thumbnails) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

      tracks.push({
        id: videoId,
        title: rawTitle,
        cleanTitle: parsed.title,
        artist: parsed.artist,
        duration: isLive ? 'LIVE' : dur.label,
        durationSec: isLive ? 0 : dur.sec,
        views: formatViewsCompact(v.statistics?.viewCount),
        thumbnail: thumb,
        isTopicChannel: parsed.isTopic,
        isAudioTrack: parsed.isTopic,
        isOfficialVideo: !parsed.isTopic && categoryId === '10',
        isLive,
        categoryId,
      });
    }

    pageToken = typeof data?.nextPageToken === 'string' ? data.nextPageToken : '';
    if (!pageToken) break;
  }

  return tracks;
}

export async function createYouTubePlaylist(
  accessToken: string,
  title: string,
  description = '',
  privacyStatus: YouTubePlaylistPrivacy = 'private'
): Promise<YouTubePlaylist> {
  const cleanTitle = title.trim().slice(0, 150);
  if (!cleanTitle) {
    throw new YouTubeApiError('Escribe un nombre para la playlist.', 400);
  }
  const data = await ytFetch<any>('/playlists?part=snippet,status', accessToken, {
    method: 'POST',
    body: JSON.stringify({
      snippet: {
        title: cleanTitle,
        description: description.trim().slice(0, 500),
      },
      status: { privacyStatus },
    }),
  });

  return {
    id: String(data.id || ''),
    title: String(data.snippet?.title || cleanTitle),
    description: String(data.snippet?.description || description),
    itemCount: 0,
    thumbnail: pickThumbnail(data.snippet?.thumbnails),
    privacyStatus,
    publishedAt: String(data.snippet?.publishedAt || new Date().toISOString()),
    channelTitle: String(data.snippet?.channelTitle || ''),
  };
}

export async function addTrackToYouTubePlaylist(
  accessToken: string,
  playlistId: string,
  videoId: string
): Promise<string> {
  if (!VIDEO_ID_REGEX.test(videoId)) {
    throw new YouTubeApiError('Esta canción no tiene un ID de YouTube válido.', 400);
  }
  const data = await ytFetch<any>('/playlistItems?part=snippet', accessToken, {
    method: 'POST',
    body: JSON.stringify({
      snippet: {
        playlistId,
        resourceId: {
          kind: 'youtube#video',
          videoId,
        },
      },
    }),
  });
  return String(data?.id || '');
}

export async function deleteYouTubePlaylist(
  accessToken: string,
  playlistId: string
): Promise<void> {
  const qs = new URLSearchParams({ id: playlistId });
  await ytFetch<void>(`/playlists?${qs.toString()}`, accessToken, { method: 'DELETE' });
}

export async function removeYouTubePlaylistItem(
  accessToken: string,
  playlistItemId: string
): Promise<void> {
  const qs = new URLSearchParams({ id: playlistItemId });
  await ytFetch<void>(`/playlistItems?${qs.toString()}`, accessToken, { method: 'DELETE' });
}

export async function resolveVideoIdForTrack(track: Track): Promise<string | null> {
  if (VIDEO_ID_REGEX.test(track.id)) return track.id;
  if (track.officialVideoId && VIDEO_ID_REGEX.test(track.officialVideoId)) {
    return track.officialVideoId;
  }
  const res = await resolveTrackOnYouTube(
    track.artist,
    track.cleanTitle || track.title,
    track.studioDurationSec || track.durationSec
  ).catch(() => null);
  if (res?.found && res.videoId && VIDEO_ID_REGEX.test(res.videoId)) {
    return res.videoId;
  }
  return null;
}

export async function exportPlaylistToYouTube(
  accessToken: string,
  title: string,
  description: string,
  tracks: Track[],
  privacyStatus: YouTubePlaylistPrivacy,
  onProgress?: (progress: ExportProgress) => void
): Promise<{ playlist: YouTubePlaylist; added: number; failed: number }> {
  const created = await createYouTubePlaylist(accessToken, title, description, privacyStatus);
  let added = 0;
  let failed = 0;
  const total = tracks.length;

  for (let i = 0; i < total; i++) {
    const track = tracks[i];
    const displayTitle = track.cleanTitle || track.title;
    onProgress?.({
      done: i,
      total,
      added,
      failed,
      currentTitle: displayTitle,
    });
    try {
      const videoId = await resolveVideoIdForTrack(track);
      if (!videoId) {
        failed += 1;
        continue;
      }
      await addTrackToYouTubePlaylist(accessToken, created.id, videoId);
      added += 1;
    } catch (err) {
      if (err instanceof YouTubeApiError && (err.isAuthError || err.isQuotaError)) {
        throw err;
      }
      failed += 1;
    }
  }

  onProgress?.({
    done: total,
    total,
    added,
    failed,
    currentTitle: '',
  });

  return {
    playlist: { ...created, itemCount: added },
    added,
    failed,
  };
}
