export type ReleaseType = 'Álbum' | 'EP' | 'Single';

export interface ArtistRef {
  id: string;
  name: string;
  picture?: string;
}

export interface Track {
  id: string;
  title: string;
  cleanTitle?: string;
  artist: string;
  artistId?: string;
  artists?: ArtistRef[];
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
  isAudioTrack?: boolean;
  isTopicChannel?: boolean;
  officialVideoId?: string;
  variantLabel?: string;
  isLive?: boolean;
  needsResolve?: boolean;
}

export interface ArtistSummary {
  id: string;
  name: string;
  picture: string;
  fans: number;
  nbAlbums: number;
}

export interface AlbumRelease {
  id: string;
  title: string;
  releaseType: ReleaseType;
  releaseYear: string;
  releaseDate: string;
  coverArt: string;
  nbTracks?: number;
}

export interface DiscographyTrack {
  id: string;
  title: string;
  artist: string;
  artistId?: string;
  artists?: ArtistRef[];
  album: string;
  albumId?: string;
  releaseType?: ReleaseType;
  releaseYear?: string;
  coverArt: string;
  duration: string;
  durationSec: number;
  trackNumber: number;
}

export interface ArtistProfileResponse {
  artist: ArtistSummary;
  topTracks: DiscographyTrack[];
  albums: AlbumRelease[];
  eps: AlbumRelease[];
  singles: AlbumRelease[];
  allReleases: AlbumRelease[];
}

export interface AlbumDetailResponse {
  album: AlbumRelease & { artist: string; totalDuration: string };
  tracks: DiscographyTrack[];
}

export interface SearchGroupedResponse {
  topResult: Track | null;
  variants: Track[];
  moreResults: Track[];
  artists: ArtistSummary[];
  tracks: Track[];
  source: string;
}

export interface OfficialAudioResult {
  found: boolean;
  videoId?: string;
  title?: string;
  durationSec?: number;
  isTopic?: boolean;
}

export interface OfficialVideoResult {
  hasVideo: boolean;
  videoId?: string;
  title?: string;
}

export interface Playlist {
  id: string;
  name: string;
  description: string;
  tracks: Track[];
  createdAt: number;
}

export interface LyricLine {
  timeSec: number;
  text: string;
  isInstrumental?: boolean;
}

export interface LyricsPayload {
  synced: LyricLine[];
  plain: string[];
}

export type NavSection = 'home' | 'explore' | 'search' | 'library' | 'settings';

export type RepeatMode = 'off' | 'all' | 'one';

export type PlayerDisplayMode = 'artwork' | 'video' | 'lyrics';

export type SearchFilter = 'all' | 'music' | 'live';

export interface TVSettings {
  autoplayRadio: boolean;
  defaultDisplayMode: PlayerDisplayMode;
  overscanSafeMargin: boolean;
  highContrastFocus: boolean;
  lyricsSize: 'normal' | 'large';
  ambientIdleMinutes: 0 | 2 | 5 | 10;
}

export interface MoodChannel {
  id: string;
  title: string;
  subtitle: string;
  query: string;
  image?: string;
  accentFrom: string;
  accentTo: string;
}

export type YouTubePlaylistPrivacy = 'public' | 'unlisted' | 'private';

export interface YouTubePlaylist {
  id: string;
  title: string;
  description: string;
  itemCount: number;
  thumbnail: string;
  privacyStatus: YouTubePlaylistPrivacy;
  publishedAt: string;
  channelTitle: string;
}

export interface YouTubeChannelInfo {
  id: string;
  title: string;
  customUrl?: string;
  thumbnail: string;
  likesPlaylistId: string;
}

export interface VideoCandidate {
  id: string;
  title: string;
  channel: string;
  duration: string;
  durationSec: number;
  views: string;
  thumbnail: string;
  isOfficial?: boolean;
}

export type TrackVideoPreference =
  | { mode: 'auto' }
  | { mode: 'none' }
  | {
      mode: 'custom';
      videoId: string;
      title?: string;
      channel?: string;
      thumbnail?: string;
    };

export interface AIMatchTrackResult {
  aiMatched: boolean;
  audio: {
    found: boolean;
    videoId?: string;
    title?: string;
    durationSec?: number;
    isTopic?: boolean;
  };
  officialVideo: {
    hasVideo: boolean;
    videoId?: string;
    title?: string;
    durationSec?: number;
  };
  lyrics: {
    synced: LyricLine[];
    plain: string[];
    matchedDurationSec?: number;
    videoOffsetSec?: number;
  };
  cleanArtist?: string;
  cleanTitle?: string;
  studioDurationSec?: number;
  albumMeta?: {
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
  };
  reason?: string;
}
