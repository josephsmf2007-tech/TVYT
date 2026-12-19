import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CloudUpload,
  Download,
  Heart,
  Keyboard,
  ListPlus,
  Loader2,
  Play,
  Plus,
  Search,
  Shuffle,
  Trash2,
  Upload,
} from 'lucide-react';
import { AmbientScreensaver } from './components/AmbientScreensaver';
import { ArtistProfileView } from './components/ArtistProfileView';
import { ExportToYouTubeModal } from './components/ExportToYouTubeModal';
import { MiniPlayer } from './components/MiniPlayer';
import { MutedBackdropVideo } from './components/MutedBackdropVideo';
import { NowPlayingView } from './components/NowPlayingView';
import { PlaylistModal } from './components/PlaylistModal';
import { SettingsView } from './components/SettingsView';
import { Sidebar } from './components/Sidebar';
import { TrackArtwork } from './components/TrackArtwork';
import { TrackCard } from './components/TrackCard';
import { TVKeyboard } from './components/TVKeyboard';
import { VideoPickerModal } from './components/VideoPickerModal';
import { YouTubeLibraryPanel } from './components/YouTubeLibraryPanel';
import { YouTubeStage, type YouTubePlayerHandle } from './components/YouTubeStage';
import { HERO_BACKDROP, MOOD_CHANNELS, QUICK_SEARCH_SUGGESTIONS } from './data/channels';
import { useSpatialNav } from './hooks/useSpatialNav';
import { useTVLibrary } from './hooks/useTVLibrary';
import {
  clearAccessToken,
  googleSignIn,
  googleSignOut,
  initGoogleAuth,
} from './services/googleAuth';
import {
  aiMatchTrack,
  fetchAlbumArt,
  fetchHomeFeed,
  fetchRelatedTracks,
  fetchTrackLyrics,
  findOfficialAudio,
  findOfficialVideo,
  resolveTrackMeta,
  resolveTrackOnYouTube,
  searchTracks,
} from './services/musicApi';
import {
  addTrackToYouTubePlaylist,
  fetchMyYouTubeChannel,
  fetchMyYouTubePlaylists,
  resolveVideoIdForTrack,
  YouTubeApiError,
} from './services/youtubeApi';
import type {
  AIMatchTrackResult,
  ArtistSummary,
  LyricsPayload,
  NavSection,
  OfficialVideoResult,
  PlayerDisplayMode,
  RepeatMode,
  SearchFilter,
  Track,
  TrackVideoPreference,
  YouTubeChannelInfo,
  YouTubePlaylist,
} from './types/music';
import { formatClock, getGreeting } from './utils/format';
import {
  exportFullLibraryToJSON,
  exportPlaylistToJSON,
  exportPlaylistToM3U,
  parseImportedPlaylistFile,
} from './utils/playlistTransfer';

const AI_MATCH_CACHE_KEY = 'sonido_tv_ai_matches_v3';
const AI_MATCH_CACHE_MAX = 150;

function readAiMatchCache(trackId: string): AIMatchTrackResult | null {
  if (!trackId) return null;
  try {
    const raw = window.localStorage.getItem(AI_MATCH_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, { savedAt?: number; data?: AIMatchTrackResult }>;
    const entry = parsed?.[trackId];
    if (entry?.data && entry.data.aiMatched === true) {
      return entry.data;
    }
    return null;
  } catch {
    return null;
  }
}

function writeAiMatchCache(trackId: string, data: AIMatchTrackResult): void {
  if (!trackId || !data || data.aiMatched !== true) return;
  try {
    const raw = window.localStorage.getItem(AI_MATCH_CACHE_KEY);
    const parsed = (raw ? JSON.parse(raw) : {}) as Record<
      string,
      { savedAt: number; data: AIMatchTrackResult }
    >;
    parsed[trackId] = { savedAt: Date.now(), data };
    const keys = Object.keys(parsed);
    if (keys.length > AI_MATCH_CACHE_MAX) {
      keys
        .sort((a, b) => (parsed[a]?.savedAt || 0) - (parsed[b]?.savedAt || 0))
        .slice(0, keys.length - AI_MATCH_CACHE_MAX)
        .forEach((k) => {
          delete parsed[k];
        });
    }
    window.localStorage.setItem(AI_MATCH_CACHE_KEY, JSON.stringify(parsed));
  } catch {
    // Ignore storage quota errors
  }
}

function formatArtistFans(fans: number): string {
  if (!fans || fans <= 0) return 'Artista';
  if (fans >= 1_000_000) return `${(fans / 1_000_000).toFixed(1).replace('.', ',')} M fans`;
  if (fans >= 1_000) return `${Math.round(fans / 1_000).toLocaleString('es-ES')} mil fans`;
  return `${fans.toLocaleString('es-ES')} fans`;
}

function ArtistAvatarTile({
  artist,
  onOpen,
}: {
  artist: ArtistSummary;
  onOpen: (id: string) => void;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <button
      type="button"
      data-tv-focus="true"
      onClick={() => onOpen(artist.id)}
      className="tv-focusable group flex flex-col items-center text-center p-4 rounded-2xl bg-[#141417]/80 hover:bg-[#1a1a1f] border border-white/[0.06] cursor-pointer transition-colors"
    >
      <div className="w-24 h-24 lg:w-28 lg:h-28 rounded-full overflow-hidden bg-[#1e1e24] border border-white/[0.08] flex items-center justify-center shrink-0">
        {artist.picture && !failed ? (
          <img
            src={artist.picture}
            alt={artist.name}
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <span className="font-display font-bold text-3xl text-zinc-400">
            {artist.name.charAt(0).toUpperCase()}
          </span>
        )}
      </div>
      <h3 className="mt-3 font-display font-semibold text-sm text-white line-clamp-1 w-full">
        {artist.name}
      </h3>
      <p className="mt-0.5 text-xs text-zinc-400 truncate w-full tabular-nums">
        {formatArtistFans(artist.fans)}
        {artist.nbAlbums > 0 && (
          <>
            <span aria-hidden="true"> Â· </span>
            <span>{artist.nbAlbums} lanz.</span>
          </>
        )}
      </p>
    </button>
  );
}

export default function App() {
  const {
    favorites,
    playlists,
    history,
    settings,
    isFavorite,
    toggleFavorite,
    recordHistory,
    clearHistory,
    createPlaylist,
    deletePlaylist,
    addTrackToPlaylist,
    removeTrackFromPlaylist,
    importPlaylist,
    importFavorites,
    importFullBackup,
    getVideoPref,
    setVideoPref,
    updateSettings,
  } = useTVLibrary();

  const [activeSection, setActiveSection] = useState<NavSection>('home');
  const [clock, setClock] = useState(() => formatClock(new Date()));

  // Home & Explore feeds
  const [homeTracks, setHomeTracks] = useState<Track[]>([]);
  const [homeLoading, setHomeLoading] = useState(true);
  const [homeError, setHomeError] = useState<string | null>(null);
  const [selectedMood, setSelectedMood] = useState<string>('urbano');
  const [moodTracks, setMoodTracks] = useState<Track[]>([]);
  const [moodLoading, setMoodLoading] = useState(false);

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFilter, setSearchFilter] = useState<SearchFilter>('all');
  const [searchTopResult, setSearchTopResult] = useState<Track | null>(null);
  const [searchVariants, setSearchVariants] = useState<Track[]>([]);
  const [searchMoreResults, setSearchMoreResults] = useState<Track[]>([]);
  const [searchArtists, setSearchArtists] = useState<ArtistSummary[]>([]);
  const [selectedArtistId, setSelectedArtistId] = useState<string | null>(null);
  const [selectedAlbumId, setSelectedAlbumId] = useState<string | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [showOnScreenKeyboard, setShowOnScreenKeyboard] = useState(false);

  // Library state
  const [libraryTab, setLibraryTab] = useState<'favorites' | 'playlists' | 'youtube' | 'history'>('favorites');
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const importFileInputRef = useRef<HTMLInputElement | null>(null);

  // Google & YouTube Music account state (access token held strictly in memory)
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [googleToken, setGoogleToken] = useState<string | null>(null);
  const [isSigningInGoogle, setIsSigningInGoogle] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [ytChannel, setYtChannel] = useState<YouTubeChannelInfo | null>(null);
  const [ytPlaylists, setYtPlaylists] = useState<YouTubePlaylist[]>([]);
  const [ytPlaylistsLoading, setYtPlaylistsLoading] = useState(false);
  const [ytPlaylistsError, setYtPlaylistsError] = useState<string | null>(null);

  // Modal state
  const [playlistModalTrack, setPlaylistModalTrack] = useState<Track | null>(null);
  const [videoPickerOpen, setVideoPickerOpen] = useState(false);
  const [exportModalPayload, setExportModalPayload] = useState<{
    name: string;
    description: string;
    tracks: Track[];
  } | null>(null);

  // Player state
  const playerRef = useRef<YouTubePlayerHandle | null>(null);
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [queue, setQueue] = useState<Track[]>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(85);
  const [muted, setMuted] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>('off');
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [displayMode, setDisplayMode] = useState<PlayerDisplayMode>(settings.defaultDisplayMode);
  const [ambientOpen, setAmbientOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [playbackNotice, setPlaybackNotice] = useState<string | null>(null);
  const failedIdsRef = useRef<Set<string>>(new Set());
  const [officialVideo, setOfficialVideo] = useState<OfficialVideoResult>({ hasVideo: false });
  const [audioTrackId, setAudioTrackId] = useState<string | null>(null);
  const [isUsingStudioAudio, setIsUsingStudioAudio] = useState(false);
  const [activeVideoId, setActiveVideoId] = useState<string | null>(null);
  const [customBgVideoId, setCustomBgVideoId] = useState<string | null>(null);
  const [bgSeekTarget, setBgSeekTarget] = useState<{ time: number; seq: number } | null>(null);
  const customBgVideoIdRef = useRef<string | null>(null);
  customBgVideoIdRef.current = customBgVideoId;
  const pendingSeekRef = useRef<number | null>(null);
  const displayModeRef = useRef<PlayerDisplayMode>(settings.defaultDisplayMode);
  displayModeRef.current = displayMode;
  const nowPlayingOpenRef = useRef(nowPlayingOpen);
  nowPlayingOpenRef.current = nowPlayingOpen;
  const userChoseModeForTrackRef = useRef<{ trackId: string; mode: PlayerDisplayMode } | null>(null);

  // Lyrics & AI sync
  const [lyrics, setLyrics] = useState<LyricsPayload>({ synced: [], plain: [] });
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [aiSyncLoading, setAiSyncLoading] = useState(false);
  const [displayMenuOpen, setDisplayMenuOpen] = useState(false);
  const [isWideViewport, setIsWideViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const lyricsVideoOffsetRef = useRef<number>(0);
  const currentTrackIdRef = useRef<string | null>(null);
  currentTrackIdRef.current = currentTrack?.id ?? null;
  const currentTimeRef = useRef<number>(0);
  currentTimeRef.current = currentTime;

  useEffect(() => {
    const onResize = () => setIsWideViewport(window.innerWidth >= 1024);
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!nowPlayingOpen) setDisplayMenuOpen(false);
  }, [nowPlayingOpen]);

  // Sleep timer
  const [sleepEndAt, setSleepEndAt] = useState<number | null>(null);
  const [sleepMinutesLeft, setSleepMinutesLeft] = useState<number | null>(null);

  // Enable D-pad geometric arrow navigation across the TV UI
  useSpatialNav(!ambientOpen);

  // Live clock tick
  useEffect(() => {
    const id = window.setInterval(() => setClock(formatClock(new Date())), 15000);
    return () => window.clearInterval(id);
  }, []);

  // Google auth listener (clears in-memory token automatically on sign-out)
  useEffect(() => {
    return initGoogleAuth(
      (signedInUser, accessToken) => {
        setGoogleUser(signedInUser);
        setGoogleToken(accessToken);
      },
      () => {
        setGoogleUser(null);
        setGoogleToken(null);
        setYtChannel(null);
        setYtPlaylists([]);
        setYtPlaylistsError(null);
      }
    );
  }, []);

  const handleAuthExpired = useCallback(() => {
    clearAccessToken();
    setGoogleToken(null);
    setYtChannel(null);
    setYtPlaylists([]);
    setAuthNotice('Tu sesiÃ³n de Google expirÃ³. Vuelve a iniciar sesiÃ³n para continuar.');
  }, []);

  const loadYouTubeAccountData = useCallback(
    async (token: string) => {
      setYtPlaylistsLoading(true);
      setYtPlaylistsError(null);
      try {
        const [ch, pls] = await Promise.all([
          fetchMyYouTubeChannel(token).catch(() => null),
          fetchMyYouTubePlaylists(token),
        ]);
        setYtChannel(ch);
        setYtPlaylists(pls);
      } catch (err) {
        if (err instanceof YouTubeApiError && err.isAuthError) {
          handleAuthExpired();
          return;
        }
        setYtPlaylistsError(
          err instanceof Error ? err.message : 'No pudimos cargar tus playlists de YouTube.'
        );
      } finally {
        setYtPlaylistsLoading(false);
      }
    },
    [handleAuthExpired]
  );

  const handleGoogleSignIn = useCallback(async () => {
    setIsSigningInGoogle(true);
    setAuthNotice(null);
    try {
      const session = await googleSignIn();
      setGoogleUser(session.user);
      setGoogleToken(session.accessToken);
      setPlaybackNotice('Cuenta de Google conectada con Ã©xito.');
      void loadYouTubeAccountData(session.accessToken);
    } catch (err: any) {
      const code = String(err?.code || '');
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthNotice('Inicio de sesiÃ³n cancelado.');
      } else if (code === 'auth/popup-blocked') {
        setAuthNotice('El navegador bloqueÃ³ la ventana emergente. Permite ventanas emergentes e intenta de nuevo.');
      } else {
        setAuthNotice(err instanceof Error ? err.message : 'No pudimos conectar tu cuenta de Google.');
      }
    } finally {
      setIsSigningInGoogle(false);
    }
  }, [loadYouTubeAccountData]);

  const handleGoogleSignOut = useCallback(async () => {
    await googleSignOut();
    setGoogleUser(null);
    setGoogleToken(null);
    setYtChannel(null);
    setYtPlaylists([]);
    setYtPlaylistsError(null);
    setAuthNotice(null);
    setPlaybackNotice('Cuenta de Google desconectada.');
  }, []);

  const handleImportFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const parsed = await parseImportedPlaylistFile(file);
        if (parsed.kind === 'backup') {
          importFullBackup(parsed.playlists || [], parsed.favorites || []);
          setPlaybackNotice(
            `Biblioteca importada: ${parsed.playlists?.length || 0} playlists y ${parsed.favorites?.length || 0} favoritos.`
          );
          setActiveSection('library');
          setLibraryTab('playlists');
        } else {
          const created = importPlaylist(parsed.name, parsed.tracks, parsed.description);
          if (created) {
            setActiveSection('library');
            setLibraryTab('playlists');
            setSelectedPlaylistId(created.id);
            setPlaybackNotice(`Repertorio â€œ${created.name}â€ importado (${created.tracks.length} canciones).`);
          }
        }
      } catch (err) {
        setPlaybackNotice(err instanceof Error ? err.message : 'No se pudo importar el archivo.');
      }
    },
    [importFullBackup, importPlaylist]
  );

  const openExportToYouTube = useCallback(
    (name: string, description: string, tracks: Track[]) => {
      if (tracks.length === 0) {
        setPlaybackNotice('Esta lista no tiene canciones para exportar.');
        return;
      }
      if (!googleToken || !googleUser) {
        setActiveSection('library');
        setLibraryTab('youtube');
        setPlaybackNotice('Conecta tu cuenta de Google primero para exportar a YouTube.');
        return;
      }
      setExportModalPayload({ name, description, tracks });
    },
    [googleToken, googleUser]
  );

  const handleAddTrackToYouTube = useCallback(
    async (ytPlaylist: YouTubePlaylist, track: Track) => {
      if (!googleToken) {
        setPlaybackNotice('Conecta tu cuenta de Google para guardar en YouTube.');
        return;
      }
      try {
        const videoId = await resolveVideoIdForTrack(track);
        if (!videoId) {
          setPlaybackNotice('No pudimos ubicar esta canciÃ³n en YouTube.');
          return;
        }
        await addTrackToYouTubePlaylist(googleToken, ytPlaylist.id, videoId);
        setYtPlaylists((prev) =>
          prev.map((pl) =>
            pl.id === ytPlaylist.id ? { ...pl, itemCount: pl.itemCount + 1 } : pl
          )
        );
        setPlaybackNotice(`AÃ±adida a â€œ${ytPlaylist.title}â€ en YouTube.`);
      } catch (err) {
        if (err instanceof YouTubeApiError && err.isAuthError) {
          handleAuthExpired();
          return;
        }
        setPlaybackNotice(err instanceof Error ? err.message : 'No se pudo aÃ±adir a YouTube.');
      }
    },
    [googleToken, handleAuthExpired]
  );

  // Load initial Home feed
  useEffect(() => {
    let active = true;
    setHomeLoading(true);
    setHomeError(null);
    fetchHomeFeed('featured')
      .then((data) => {
        if (!active) return;
        setHomeTracks(data.tracks);
      })
      .catch(() => {
        if (!active) return;
        setHomeError('No pudimos conectar con YouTube Music en este momento.');
      })
      .finally(() => {
        if (active) setHomeLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Load Explore mood channel feed
  useEffect(() => {
    if (activeSection !== 'explore') return;
    let active = true;
    setMoodLoading(true);
    fetchHomeFeed(selectedMood)
      .then((data) => {
        if (!active) return;
        setMoodTracks(data.tracks);
      })
      .finally(() => {
        if (active) setMoodLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeSection, selectedMood]);

  const applyAiMatchResult = useCallback(
    (
      trackSnapshot: Track,
      aiData: AIMatchTrackResult,
      options?: {
        forceApplyVideo?: boolean;
        preservePosition?: boolean;
        shouldAutoVideo?: () => boolean;
      }
    ) => {
      const trackId = trackSnapshot.id;
      const meta = aiData.albumMeta;
      const nextAudioId =
        aiData.audio.found && aiData.audio.videoId ? aiData.audio.videoId : trackId;
      const usingStudioAudio = Boolean(aiData.audio.found && aiData.audio.videoId);
      const savedPref = getVideoPref(trackId);
      const offsetSec =
        typeof aiData.lyrics.videoOffsetSec === 'number' && aiData.lyrics.videoOffsetSec > 0
          ? aiData.lyrics.videoOffsetSec
          : 0;

      lyricsVideoOffsetRef.current = offsetSec;

      const applyActiveId = (targetId: string) => {
        setActiveVideoId((prevId) => {
          if (prevId === targetId) return prevId;
          if (options?.preservePosition && currentTimeRef.current > 2) {
            pendingSeekRef.current = currentTimeRef.current;
          }
          return targetId;
        });
      };

      setCurrentTrack((prev) => {
        if (!prev || prev.id !== trackId) return prev;
        return {
          ...prev,
          cleanTitle: meta?.cleanTitle || aiData.cleanTitle || prev.cleanTitle || prev.title,
          artist: meta?.artist || aiData.cleanArtist || prev.artist,
          artistId: meta?.artistId || prev.artistId,
          artists: meta?.artists && meta.artists.length > 0 ? meta.artists : prev.artists,
          album: meta?.album || prev.album,
          albumId: meta?.albumId || prev.albumId,
          releaseType: meta?.releaseType || prev.releaseType,
          releaseYear: meta?.releaseYear || prev.releaseYear,
          coverArt: meta?.coverArt || prev.coverArt,
          studioDurationSec:
            aiData.studioDurationSec || meta?.studioDurationSec || prev.studioDurationSec,
          durationSec:
            aiData.audio.found && aiData.audio.durationSec
              ? aiData.audio.durationSec
              : prev.durationSec,
        };
      });

      setLyrics({
        synced: Array.isArray(aiData.lyrics.synced) ? aiData.lyrics.synced : [],
        plain: Array.isArray(aiData.lyrics.plain) ? aiData.lyrics.plain : [],
      });
      setLyricsLoading(false);

      setAudioTrackId(nextAudioId);
      setIsUsingStudioAudio(usingStudioAudio);

      // Never overwrite manual per-track video overrides ("none" / "custom" muted backdrop)
      if (savedPref.mode === 'none') {
        setCustomBgVideoId(null);
        setOfficialVideo({ hasVideo: false });
        if (displayModeRef.current === 'video') {
          setDisplayMode('artwork');
        }
        applyActiveId(nextAudioId);
        return;
      }

      if (savedPref.mode === 'custom') {
        setCustomBgVideoId(savedPref.videoId);
        setOfficialVideo({
          hasVideo: true,
          videoId: savedPref.videoId,
          title: savedPref.title || trackSnapshot.title,
        });
        applyActiveId(nextAudioId);
        if (options?.shouldAutoVideo?.()) {
          setDisplayMode('video');
        }
        return;
      }

      // Automatic mode: apply AI-verified official music video or clean studio audio + cover
      setCustomBgVideoId(null);
      if (aiData.officialVideo.hasVideo && aiData.officialVideo.videoId) {
        const vidId = aiData.officialVideo.videoId;
        setOfficialVideo({
          hasVideo: true,
          videoId: vidId,
          title: aiData.officialVideo.title || trackSnapshot.title,
        });
        const wantVideo =
          options?.forceApplyVideo ||
          Boolean(options?.shouldAutoVideo?.()) ||
          displayModeRef.current === 'video';
        if (wantVideo && displayModeRef.current !== 'lyrics') {
          setDisplayMode('video');
          applyActiveId(vidId);
        } else {
          applyActiveId(nextAudioId);
        }
      } else {
        setOfficialVideo({ hasVideo: false });
        if (displayModeRef.current === 'video') {
          setDisplayMode('artwork');
        }
        applyActiveId(nextAudioId);
      }
    },
    [getVideoPref]
  );

  // Fetch exact studio audio, official music video, original album cover, and duration-matched synced lyrics
  useEffect(() => {
    if (!currentTrack) {
      setLyrics({ synced: [], plain: [] });
      setOfficialVideo({ hasVideo: false });
      setAudioTrackId(null);
      setIsUsingStudioAudio(false);
      lyricsVideoOffsetRef.current = 0;
      return;
    }
    let active = true;
    const trackSnapshot = currentTrack;
    const trackId = trackSnapshot.id;
    const trackArtist = trackSnapshot.artist;
    const trackTitle = trackSnapshot.cleanTitle || trackSnapshot.title;
    const rawTitle = trackSnapshot.title;
    const initialStudioDur = trackSnapshot.studioDurationSec;

    setLyricsLoading(true);
    setLyrics({ synced: [], plain: [] });
    lyricsVideoOffsetRef.current = 0;

    // If track came from an Artist Discography / Album view, resolve its exact YouTube studio audio first!
    if (trackSnapshot.needsResolve || trackId.startsWith('dz:')) {
      setBuffering(true);
      setOfficialVideo({ hasVideo: false });
      setAudioTrackId(null);
      setActiveVideoId(null);
      setIsUsingStudioAudio(false);

      resolveTrackOnYouTube(trackArtist, trackTitle, initialStudioDur)
        .then((res) => {
          if (!active) return;
          if (res.found && res.videoId) {
            const resolvedTrack: Track = {
              ...trackSnapshot,
              id: res.videoId,
              durationSec: res.durationSec || trackSnapshot.durationSec,
              isTopicChannel: Boolean(res.isTopicChannel),
              isAudioTrack: true,
              needsResolve: false,
            };
            setAudioTrackId(res.videoId);
            setActiveVideoId(res.videoId);
            setIsUsingStudioAudio(Boolean(res.isStudioAudio || res.isTopicChannel));
            recordHistory(resolvedTrack);
            setQueue((prev) => prev.map((item) => (item.id === trackId ? resolvedTrack : item)));
            setCurrentTrack(resolvedTrack);
          } else {
            setBuffering(false);
            setPlaybackNotice('No se encontrÃ³ esta canciÃ³n disponible para reproducir en YouTube Music.');
          }
        })
        .catch(() => {
          if (!active) return;
          setBuffering(false);
          setPlaybackNotice('No se pudo cargar esta canciÃ³n.');
        });
      return () => {
        active = false;
      };
    }

    if (trackSnapshot.isLive) {
      setLyricsLoading(false);
      setAudioTrackId(trackId);
      setActiveVideoId(trackId);
      setIsUsingStudioAudio(false);
      setOfficialVideo({ hasVideo: false });
      return;
    }

    const shouldAutoVideo = () =>
      nowPlayingOpenRef.current &&
      settings.defaultDisplayMode !== 'lyrics' &&
      userChoseModeForTrackRef.current?.trackId !== trackId;

    // Deterministic baseline fallback (used only when AI service is unavailable or unconfigured)
    const runBaselineMatch = async () => {
      let studioDur = initialStudioDur;
      if (!trackSnapshot.coverArt || !studioDur) {
        const meta = await fetchAlbumArt(trackArtist, rawTitle).catch(() => null);
        if (!active) return;
        if (meta) {
          if (meta.studioDurationSec) studioDur = meta.studioDurationSec;
          setCurrentTrack((prev) => {
            if (!prev || prev.id !== trackId) return prev;
            return {
              ...prev,
              cleanTitle: meta.cleanTitle || prev.cleanTitle || prev.title,
              artist: meta.artist || prev.artist,
              artistId: meta.artistId || prev.artistId,
              artists: meta.artists && meta.artists.length > 0 ? meta.artists : prev.artists,
              album: meta.album || prev.album,
              albumId: meta.albumId || prev.albumId,
              releaseType: meta.releaseType || prev.releaseType,
              releaseYear: meta.releaseYear || prev.releaseYear,
              coverArt: meta.coverArt || prev.coverArt,
              studioDurationSec: meta.studioDurationSec || prev.studioDurationSec,
            };
          });
        }
      }

      if (!active) return;

      fetchTrackLyrics(trackArtist, trackTitle, studioDur || trackSnapshot.durationSec)
        .then((payload) => {
          if (!active) return;
          setLyrics(payload);
        })
        .finally(() => {
          if (active) setLyricsLoading(false);
        });

      const savedPref = getVideoPref(trackId);

      if (savedPref.mode === 'none') {
        setCustomBgVideoId(null);
        setOfficialVideo({ hasVideo: false });
        if (displayModeRef.current === 'video') {
          setDisplayMode('artwork');
        }
      } else if (savedPref.mode === 'custom') {
        setCustomBgVideoId(savedPref.videoId);
        setOfficialVideo({
          hasVideo: true,
          videoId: savedPref.videoId,
          title: savedPref.title || rawTitle,
        });
        if (shouldAutoVideo()) {
          setDisplayMode('video');
        }
      } else if (trackSnapshot.isOfficialVideo) {
        setCustomBgVideoId(null);
        setOfficialVideo({ hasVideo: true, videoId: trackId, title: rawTitle });
        if (shouldAutoVideo()) {
          setDisplayMode('video');
          setActiveVideoId(trackId);
        }
      } else if (trackSnapshot.officialVideoId) {
        setCustomBgVideoId(null);
        const vidId = trackSnapshot.officialVideoId;
        setOfficialVideo({ hasVideo: true, videoId: vidId, title: rawTitle });
        if (shouldAutoVideo()) {
          setDisplayMode('video');
          setActiveVideoId(vidId);
        }
      } else {
        setCustomBgVideoId(null);
        setOfficialVideo({ hasVideo: false });
        findOfficialVideo(trackArtist, rawTitle, trackId)
          .then((res) => {
            if (!active) return;
            setOfficialVideo(res);
            if (res.hasVideo && res.videoId && shouldAutoVideo()) {
              setDisplayMode('video');
              setActiveVideoId((prevId) => (prevId === res.videoId ? prevId : res.videoId!));
            }
          })
          .catch(() => {
            if (active) setOfficialVideo({ hasVideo: false });
          });
      }

      const durationMatchesStudio =
        Boolean(studioDur) && Math.abs((trackSnapshot.durationSec || 0) - (studioDur || 0)) <= 4;
      const alreadyConfirmedStudio =
        Boolean(trackSnapshot.isTopicChannel) ||
        (Boolean(trackSnapshot.isAudioTrack) && !trackSnapshot.isOfficialVideo && durationMatchesStudio);

      if (alreadyConfirmedStudio) {
        setAudioTrackId(trackId);
        setIsUsingStudioAudio(true);
        if (displayModeRef.current !== 'video' || customBgVideoIdRef.current) {
          setActiveVideoId(trackId);
        }
      } else {
        findOfficialAudio(trackArtist, trackTitle, studioDur, trackId)
          .then((aud) => {
            if (!active) return;
            if (aud.found && aud.videoId) {
              setAudioTrackId(aud.videoId);
              setIsUsingStudioAudio(true);
              if (aud.durationSec) {
                setCurrentTrack((prev) =>
                  prev && prev.id === trackId ? { ...prev, durationSec: aud.durationSec || prev.durationSec } : prev
                );
              }
              if (displayModeRef.current !== 'video' || customBgVideoIdRef.current) {
                setActiveVideoId((prevId) => {
                  if (!aud.videoId || prevId === aud.videoId) return prevId;
                  if (currentTimeRef.current > 2) {
                    pendingSeekRef.current = currentTimeRef.current;
                  }
                  return aud.videoId;
                });
              }
            } else {
              setAudioTrackId(trackId);
              setIsUsingStudioAudio(false);
              if (displayModeRef.current !== 'video' || customBgVideoIdRef.current) {
                setActiveVideoId(trackId);
              }
            }
          })
          .catch(() => {
            if (!active) return;
            setAudioTrackId(trackId);
            setIsUsingStudioAudio(false);
            if (displayModeRef.current !== 'video' || customBgVideoIdRef.current) {
              setActiveVideoId(trackId);
            }
          });
      }
    };

    // Respect saved custom/none preference immediately while AI verifies audio & lyrics
    const immediatePref = getVideoPref(trackId);
    if (immediatePref.mode === 'custom') {
      setCustomBgVideoId(immediatePref.videoId);
      setOfficialVideo({
        hasVideo: true,
        videoId: immediatePref.videoId,
        title: immediatePref.title || rawTitle,
      });
    } else if (immediatePref.mode === 'none') {
      setCustomBgVideoId(null);
      setOfficialVideo({ hasVideo: false });
    } else {
      setCustomBgVideoId(null);
    }

    const cachedAiMatch = readAiMatchCache(trackId);
    if (cachedAiMatch) {
      applyAiMatchResult(trackSnapshot, cachedAiMatch, { shouldAutoVideo });
      return () => {
        active = false;
      };
    }

    // Use fast unlimited baseline matching on regular track loads; call AI only on demand
    void runBaselineMatch();

    return () => {
      active = false;
    };
  }, [currentTrack?.id]);

  // Sleep timer countdown
  useEffect(() => {
    if (!sleepEndAt) {
      setSleepMinutesLeft(null);
      return;
    }
    const tick = () => {
      const remainingMs = sleepEndAt - Date.now();
      if (remainingMs <= 0) {
        playerRef.current?.pause();
        setIsPlaying(false);
        setSleepEndAt(null);
        setSleepMinutesLeft(null);
        setPlaybackNotice('Temporizador finalizado. ReproducciÃ³n en pausa.');
        return;
      }
      setSleepMinutesLeft(Math.ceil(remainingMs / 60000));
    };
    tick();
    const id = window.setInterval(tick, 10000);
    return () => window.clearInterval(id);
  }, [sleepEndAt]);

  // Auto-hide transient playback notice
  useEffect(() => {
    if (!playbackNotice) return;
    const id = window.setTimeout(() => setPlaybackNotice(null), 5000);
    return () => window.clearTimeout(id);
  }, [playbackNotice]);

  // Safety net: never leave the transport stuck spinning if autoplay waits for a click
  useEffect(() => {
    if (!buffering) return;
    const id = window.setTimeout(() => setBuffering(false), 3500);
    return () => window.clearTimeout(id);
  }, [buffering, currentTrack]);

  // Ambient screensaver idle timer
  useEffect(() => {
    if (!currentTrack || !isPlaying || settings.ambientIdleMinutes === 0 || ambientOpen) return;
    let timer = window.setTimeout(
      () => setAmbientOpen(true),
      settings.ambientIdleMinutes * 60 * 1000
    );
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(
        () => setAmbientOpen(true),
        settings.ambientIdleMinutes * 60 * 1000
      );
    };
    window.addEventListener('pointerdown', reset);
    window.addEventListener('keydown', reset);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', reset);
      window.removeEventListener('keydown', reset);
    };
  }, [currentTrack, isPlaying, settings.ambientIdleMinutes, ambientOpen]);

  // Fullscreen change tracking
  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const populateRelatedIfNeeded = useCallback(
    async (track: Track, baseQueue: Track[]) => {
      if (!settings.autoplayRadio) return;
      if (baseQueue.length >= 6) return;
      const related = await fetchRelatedTracks(track.id, track.artist);
      if (related.length === 0) return;
      setQueue((prev) => {
        const ids = new Set(prev.map((t) => t.id));
        const additions = related.filter((t) => !ids.has(t.id));
        return [...prev, ...additions].slice(0, 30);
      });
    },
    [settings.autoplayRadio]
  );

  const playTrack = useCallback(
    (track: Track, listContext?: Track[], openStage = true) => {
      if (openStage) {
        failedIdsRef.current.clear();
      }
      pendingSeekRef.current = null;
      userChoseModeForTrackRef.current = null;
      const savedPref = getVideoPref(track.id);
      const nextCustomBg = savedPref.mode === 'custom' ? savedPref.videoId : null;
      customBgVideoIdRef.current = nextCustomBg;
      setCustomBgVideoId(nextCustomBg);
      setBgSeekTarget(null);
      const nextMode = openStage
        ? savedPref.mode === 'none'
          ? settings.defaultDisplayMode === 'lyrics'
            ? 'lyrics'
            : 'artwork'
          : (savedPref.mode === 'custom' || (track.isOfficialVideo && !track.isLive))
            ? 'video'
            : settings.defaultDisplayMode
        : displayModeRef.current;

      playerRef.current?.pause();
      setCurrentTrack(track);
      setCurrentTime(0);
      setDuration(track.studioDurationSec || track.durationSec || 0);
      setBuffering(true);
      const needsLookup = Boolean(track.needsResolve || track.id.startsWith('dz:'));
      if (!needsLookup) {
        recordHistory(track);
      }

      // Start valid YouTube IDs immediately inside the user click gesture so autoplay never freezes.
      // Only defer when the track came from Discography/Album (dz:*) and needs YouTube ID resolution.
      if (needsLookup) {
        setAudioTrackId(null);
        setActiveVideoId(null);
        setIsUsingStudioAudio(false);
      } else {
        setAudioTrackId(track.id);
        setActiveVideoId(track.id);
        setIsUsingStudioAudio(Boolean(track.isTopicChannel || (track.isAudioTrack && !track.isOfficialVideo)));
      }

      if (openStage) {
        setDisplayMode(nextMode);
        setNowPlayingOpen(true);
      }

      if (listContext && listContext.length > 0) {
        setQueue(listContext);
        if (!needsLookup) void populateRelatedIfNeeded(track, listContext);
      } else {
        setQueue((prev) => {
          const exists = prev.some((t) => t.id === track.id);
          const nextQueue = exists ? prev : [track, ...prev.slice(0, 20)];
          if (!needsLookup) void populateRelatedIfNeeded(track, nextQueue);
          return nextQueue;
        });
      }
    },
    [recordHistory, settings.defaultDisplayMode, populateRelatedIfNeeded, getVideoPref]
  );

  const handleShowOriginalVideo = useCallback(() => {
    if (!currentTrack || !officialVideo.hasVideo || !officialVideo.videoId) return;
    userChoseModeForTrackRef.current = { trackId: currentTrack.id, mode: 'video' };
    // If a custom muted background video is active, keep primary player on the original song audio!
    if (customBgVideoId) {
      setDisplayMode('video');
      return;
    }
    if (activeVideoId !== officialVideo.videoId) {
      // Compensate official video intro offset when moving from studio audio to official video
      const targetTime =
        currentTime > 1 ? Math.max(0, currentTime + lyricsVideoOffsetRef.current) : 0;
      pendingSeekRef.current = targetTime > 1 ? targetTime : null;
      setBuffering(true);
      setActiveVideoId(officialVideo.videoId);
    }
    setDisplayMode('video');
  }, [currentTrack, officialVideo, activeVideoId, currentTime, customBgVideoId]);

  const handleSwitchToCover = useCallback(() => {
    // Switching back to Audio/Portada always restores the exact studio audio track (zero video intro!)
    if (currentTrack) {
      userChoseModeForTrackRef.current = { trackId: currentTrack.id, mode: 'artwork' };
    }
    const targetAudioId = audioTrackId || currentTrack?.id || null;
    if (targetAudioId && activeVideoId !== targetAudioId) {
      const wasPlayingOfficialVideo =
        !customBgVideoId &&
        Boolean(officialVideo.videoId) &&
        activeVideoId === officialVideo.videoId;
      const targetTime = wasPlayingOfficialVideo
        ? Math.max(0, currentTime - lyricsVideoOffsetRef.current)
        : currentTime;
      pendingSeekRef.current = targetTime > 1 ? targetTime : null;
      setBuffering(true);
      setActiveVideoId(targetAudioId);
    }
    setDisplayMode('artwork');
  }, [audioTrackId, currentTrack, activeVideoId, currentTime, customBgVideoId, officialVideo.videoId]);

  const handleAiSyncTrack = useCallback(
    async (opts?: { wantVideo?: boolean; forceFresh?: boolean }) => {
      if (!currentTrack || currentTrack.isLive || currentTrack.needsResolve || aiSyncLoading) return;
      const snapshot = currentTrack;
      const snapshotId = snapshot.id;
      const savedPref = getVideoPref(snapshotId);
      setAiSyncLoading(true);
      setLyricsLoading(true);
      setPlaybackNotice(
        opts?.wantVideo
          ? 'Buscando el videoclip oficial con IA...'
          : 'Verificando canciÃ³n, video oficial y letra con IA...'
      );

      const res = await aiMatchTrack({
        artist: snapshot.artist,
        title: snapshot.title,
        cleanTitle: snapshot.cleanTitle || snapshot.title,
        album: snapshot.album,
        currentId: snapshot.id,
        durationSec: snapshot.durationSec,
        studioDurationSec: snapshot.studioDurationSec,
        forceFresh: opts?.forceFresh ?? true,
      });

      setAiSyncLoading(false);
      if (currentTrackIdRef.current !== snapshotId) return;

      if (!res.ok) {
        if (res.status === 429 || res.quotaExceeded) {
          const trackTitle = snapshot.cleanTitle || snapshot.title;
          const [meta, lyricsRes, offVid, offAud] = await Promise.all([
            !snapshot.coverArt || !snapshot.studioDurationSec
              ? fetchAlbumArt(snapshot.artist, snapshot.title).catch(() => null)
              : Promise.resolve(null),
            fetchTrackLyrics(
              snapshot.artist,
              trackTitle,
              snapshot.studioDurationSec || snapshot.durationSec
            ).catch(() => ({ synced: [], plain: [] })),
            savedPref.mode === 'auto'
              ? findOfficialVideo(snapshot.artist, snapshot.title, snapshot.id).catch(
                  (): OfficialVideoResult => ({ hasVideo: false })
                )
              : Promise.resolve(null),
            findOfficialAudio(
              snapshot.artist,
              trackTitle,
              snapshot.studioDurationSec,
              snapshot.id
            ).catch(() => ({ found: false as const, videoId: undefined as string | undefined })),
          ]);
          if (currentTrackIdRef.current !== snapshotId) return;

          if (meta) {
            setCurrentTrack((prev) =>
              prev && prev.id === snapshotId
                ? {
                    ...prev,
                    cleanTitle: meta.cleanTitle || prev.cleanTitle || prev.title,
                    artist: meta.artist || prev.artist,
                    artistId: meta.artistId || prev.artistId,
                    artists: meta.artists && meta.artists.length > 0 ? meta.artists : prev.artists,
                    album: meta.album || prev.album,
                    albumId: meta.albumId || prev.albumId,
                    releaseType: meta.releaseType || prev.releaseType,
                    releaseYear: meta.releaseYear || prev.releaseYear,
                    coverArt: meta.coverArt || prev.coverArt,
                    studioDurationSec: meta.studioDurationSec || prev.studioDurationSec,
                  }
                : prev
            );
          }

          setLyrics(lyricsRes);
          setLyricsLoading(false);

          const nextAudioId = offAud.found && offAud.videoId ? offAud.videoId : snapshotId;
          if (offAud.found && offAud.videoId) {
            setAudioTrackId(offAud.videoId);
            setIsUsingStudioAudio(true);
          }

          if (savedPref.mode === 'auto' && offVid) {
            setOfficialVideo(offVid);
            if (offVid.hasVideo && offVid.videoId && (opts?.wantVideo || displayModeRef.current === 'video')) {
              const targetVideoId = offVid.videoId;
              setDisplayMode('video');
              setActiveVideoId((prevId) => {
                if (prevId === targetVideoId) return prevId;
                if (currentTimeRef.current > 2) pendingSeekRef.current = currentTimeRef.current;
                return targetVideoId;
              });
            } else if (displayModeRef.current !== 'video') {
              setActiveVideoId((prevId) => {
                if (prevId === nextAudioId) return prevId;
                if (currentTimeRef.current > 2) pendingSeekRef.current = currentTimeRef.current;
                return nextAudioId;
              });
            }
          }

          setPlaybackNotice(
            'Se alcanzÃ³ el lÃ­mite diario de IA. Se aplicÃ³ la sincronizaciÃ³n directa para audio, video y letra.'
          );
          return;
        }
        setLyricsLoading(false);
        setPlaybackNotice(res.error);
        return;
      }

      writeAiMatchCache(snapshotId, res.data);
      const hasOfficialVideo = Boolean(res.data.officialVideo.hasVideo);
      applyAiMatchResult(snapshot, res.data, {
        forceApplyVideo:
          savedPref.mode === 'auto' && hasOfficialVideo && (opts?.wantVideo || displayModeRef.current !== 'lyrics'),
        preservePosition: true,
      });

      if (opts?.wantVideo && !hasOfficialVideo && savedPref.mode === 'auto') {
        setPlaybackNotice('No encontramos un videoclip oficial para esta canciÃ³n. Mostrando portada y audio original.');
        return;
      }

      const summary = res.data.reason || 'Audio, video y letra sincronizados.';
      if (savedPref.mode === 'custom') {
        setPlaybackNotice(`${summary} Se mantuvo tu video de fondo sin audio.`);
      } else if (savedPref.mode === 'none') {
        setPlaybackNotice(`${summary} Se mantuvo la opciÃ³n solo portada.`);
      } else {
        setPlaybackNotice(summary);
      }
    },
    [currentTrack, aiSyncLoading, getVideoPref, applyAiMatchResult]
  );

  const handleDisplayModeChange = useCallback(
    (mode: PlayerDisplayMode) => {
      if (mode === 'video') {
        if (officialVideo.hasVideo && officialVideo.videoId) {
          handleShowOriginalVideo();
          return;
        }
        if (currentTrack && !currentTrack.isLive && !currentTrack.needsResolve) {
          const savedPref = getVideoPref(currentTrack.id);
          if (savedPref.mode === 'none') {
            setPlaybackNotice('Tienes activo â€œSin videoâ€ en esta canciÃ³n. Puedes cambiarlo desde â€œÂ¿Video incorrecto?â€.');
            return;
          }
          userChoseModeForTrackRef.current = { trackId: currentTrack.id, mode: 'video' };
          void handleAiSyncTrack({ wantVideo: true, forceFresh: false });
        }
        return;
      }
      if (currentTrack) {
        userChoseModeForTrackRef.current = { trackId: currentTrack.id, mode };
      }
      // Both Audio/Portada and Letras always play the clean studio audio track so lyrics stay 100% in sync!
      const targetAudioId = audioTrackId || currentTrack?.id || null;
      if (targetAudioId && activeVideoId !== targetAudioId) {
        const wasPlayingOfficialVideo =
          !customBgVideoId &&
          Boolean(officialVideo.videoId) &&
          activeVideoId === officialVideo.videoId;
        const targetTime = wasPlayingOfficialVideo
          ? Math.max(0, currentTime - lyricsVideoOffsetRef.current)
          : currentTime;
        pendingSeekRef.current = targetTime > 1 ? targetTime : null;
        setBuffering(true);
        setActiveVideoId(targetAudioId);
      }
      setDisplayMode(mode);
      if (
        mode === 'lyrics' &&
        currentTrack &&
        !currentTrack.isLive &&
        !currentTrack.needsResolve &&
        lyrics.synced.length === 0 &&
        lyrics.plain.length === 0 &&
        !lyricsLoading &&
        !aiSyncLoading
      ) {
        void handleAiSyncTrack({ forceFresh: false });
      }
    },
    [
      handleShowOriginalVideo,
      handleAiSyncTrack,
      getVideoPref,
      audioTrackId,
      currentTrack,
      activeVideoId,
      currentTime,
      customBgVideoId,
      officialVideo.hasVideo,
      officialVideo.videoId,
      lyrics.synced.length,
      lyrics.plain.length,
      lyricsLoading,
      aiSyncLoading,
    ]
  );

  const handleTogglePlay = useCallback(() => {
    if (!currentTrack) {
      if (homeTracks.length > 0) playTrack(homeTracks[0], homeTracks, true);
      return;
    }
    if (!activeVideoId) {
      const fallbackId = audioTrackId || currentTrack.id;
      if (fallbackId && !fallbackId.startsWith('dz:')) {
        setBuffering(true);
        setActiveVideoId(fallbackId);
        return;
      }
    }
    if (isPlaying) {
      setIsPlaying(false);
      setBuffering(false);
      playerRef.current?.pause();
    } else {
      setBuffering(true);
      playerRef.current?.play();
    }
  }, [currentTrack, homeTracks, activeVideoId, audioTrackId, isPlaying, playTrack]);

  const handleNext = useCallback(() => {
    if (queue.length === 0) return;
    if (shuffle && queue.length > 1) {
      const others = queue.filter((t) => t.id !== currentTrack?.id);
      const next = others[Math.floor(Math.random() * others.length)];
      if (next) playTrack(next, queue, false);
      return;
    }
    const idx = queue.findIndex((t) => t.id === currentTrack?.id);
    if (idx === -1) {
      playTrack(queue[0], queue, false);
      return;
    }
    if (idx + 1 < queue.length) {
      playTrack(queue[idx + 1], queue, false);
    } else if (repeat === 'all') {
      playTrack(queue[0], queue, false);
    }
  }, [queue, shuffle, currentTrack, playTrack, repeat]);

  const handlePrev = useCallback(() => {
    if (currentTime > 4) {
      playerRef.current?.seekTo(0);
      setCurrentTime(0);
      return;
    }
    const idx = queue.findIndex((t) => t.id === currentTrack?.id);
    if (idx > 0) {
      playTrack(queue[idx - 1], queue, false);
    } else {
      playerRef.current?.seekTo(0);
      setCurrentTime(0);
    }
  }, [currentTime, queue, currentTrack, playTrack]);

  const handleEnded = useCallback(() => {
    if (repeat === 'one' && currentTrack) {
      playerRef.current?.seekTo(0);
      playerRef.current?.play();
      return;
    }
    handleNext();
  }, [repeat, currentTrack, handleNext]);

  const handlePlayerError = useCallback(
    async (code: number) => {
      const failedId = activeVideoId || currentTrack?.id;
      const failedTrack = currentTrack;
      if (failedId) failedIdsRef.current.add(failedId);

      // Codes 101, 150, 153 indicate embedded playback restriction on the current stream
      if (code === 101 || code === 150 || code === 153) {
        if (failedIdsRef.current.size > 3) {
          setIsPlaying(false);
          setBuffering(false);
          setPlaybackNotice('Este navegador restringe la reproducciÃ³n integrada. Usa el botÃ³n de YouTube arriba.');
          return;
        }
        // If studio audio failed, try another studio audio / lyric version first (preserving Portada sync!)
        if (failedTrack) {
          setPlaybackNotice('Buscando una versiÃ³n reproducible de esta canciÃ³n...');
          try {
            const alt = await searchTracks(`${failedTrack.artist} ${failedTrack.cleanTitle || failedTrack.title} audio`, 'music');
            const playable = alt.tracks.find((t) => !failedIdsRef.current.has(t.id));
            if (playable) {
              setPlaybackNotice('Se encontrÃ³ una versiÃ³n compatible. Reproduciendo...');
              if (displayModeRef.current !== 'video') {
                setAudioTrackId(playable.id);
              }
              setActiveVideoId(playable.id);
              return;
            }
          } catch {
            // Fall through
          }
          // Last resort: use the official video ID if it hasn't failed yet
          if (officialVideo.videoId && !failedIdsRef.current.has(officialVideo.videoId)) {
            setActiveVideoId(officialVideo.videoId);
            return;
          }
        }
        setPlaybackNotice('Este tema restringe la reproducciÃ³n integrada. Saltando al siguiente.');
        handleNext();
      } else {
        setPlaybackNotice('No se pudo cargar este tema. Intenta con otra canciÃ³n.');
        setIsPlaying(false);
        setBuffering(false);
      }
    },
    [activeVideoId, currentTrack, officialVideo.videoId, handleNext]
  );

  const handleToggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  // Global TV remote & keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (ambientOpen) return;
      const target = event.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName.toLowerCase() === 'input' ||
          target.tagName.toLowerCase() === 'textarea' ||
          target.isContentEditable);

      if (event.key === 'Escape') {
        if (exportModalPayload) {
          setExportModalPayload(null);
          return;
        }
        if (playlistModalTrack) {
          setPlaylistModalTrack(null);
          return;
        }
        if (nowPlayingOpen) {
          setNowPlayingOpen(false);
          return;
        }
        if (selectedPlaylistId) {
          setSelectedPlaylistId(null);
          return;
        }
        if (selectedArtistId) {
          setSelectedArtistId(null);
          setSelectedAlbumId(null);
          return;
        }
      }

      if (isInput) return;

      if (event.key === ' ') {
        event.preventDefault();
        handleTogglePlay();
      } else if (event.key.toLowerCase() === 'm') {
        setMuted((prev) => !prev);
      } else if (event.key.toLowerCase() === 'f') {
        handleToggleFullscreen();
      } else if (event.key.toLowerCase() === 'l' && currentTrack) {
        handleDisplayModeChange('lyrics');
        setNowPlayingOpen(true);
      } else if (
        event.key.toLowerCase() === 'v' &&
        currentTrack &&
        officialVideo.hasVideo &&
        officialVideo.videoId
      ) {
        if (nowPlayingOpen && displayMode === 'video') {
          handleSwitchToCover();
        } else {
          handleShowOriginalVideo();
          setNowPlayingOpen(true);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    ambientOpen,
    exportModalPayload,
    playlistModalTrack,
    nowPlayingOpen,
    selectedPlaylistId,
    selectedArtistId,
    currentTrack,
    officialVideo,
    displayMode,
    handleTogglePlay,
    handleToggleFullscreen,
    handleDisplayModeChange,
    handleSwitchToCover,
    handleShowOriginalVideo,
  ]);

  const executeSearch = useCallback(
    async (queryToRun: string, filter: SearchFilter = searchFilter) => {
      const trimmed = queryToRun.trim();
      if (!trimmed) return;
      setSearchQuery(trimmed);
      setSelectedArtistId(null);
      setSearchLoading(true);
      setHasSearched(true);
      try {
        const data = await searchTracks(trimmed, filter);
        setSearchTopResult(data.topResult || null);
        setSearchVariants(data.variants || []);
        setSearchMoreResults(data.moreResults || []);
        setSearchArtists(data.artists || []);
      } finally {
        setSearchLoading(false);
      }
    },
    [searchFilter]
  );

  const handleSetSleepTimer = useCallback((minutes: number | null) => {
    if (minutes === null) {
      setSleepEndAt(null);
      setSleepMinutesLeft(null);
      return;
    }
    setSleepEndAt(Date.now() + minutes * 60 * 1000);
    setSleepMinutesLeft(minutes);
    setPlaybackNotice(`Temporizador configurado: ${minutes} minutos.`);
  }, []);

  const heroTrack = homeTracks[0] || null;
  const activePlaylist = playlists.find((p) => p.id === selectedPlaylistId) || null;
  const activeMoodObj = MOOD_CHANNELS.find((m) => m.id === selectedMood) || MOOD_CHANNELS[0];

  return (
    <div
      className={`relative z-10 h-screen w-screen overflow-hidden flex flex-col bg-[#09090B] text-zinc-100 ${
        settings.highContrastFocus ? 'tv-high-contrast' : ''
      } ${settings.overscanSafeMargin ? 'p-4 lg:p-6' : ''}`}
    >
      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        {/* Persistent TV Box Left Navigation Rail */}
        <Sidebar
          activeSection={activeSection}
          onSelect={(section) => {
            setActiveSection(section);
            setSelectedArtistId(null);
            setSelectedAlbumId(null);
            setNowPlayingOpen(false);
          }}
          onOpenAmbient={() => setAmbientOpen(true)}
          hasTrack={Boolean(currentTrack)}
          googleAccount={
            googleUser
              ? {
                  name: ytChannel?.title || googleUser.displayName || 'Cuenta Google',
                  photoURL: ytChannel?.thumbnail || googleUser.photoURL,
                }
              : null
          }
          onOpenAccount={() => {
            setActiveSection('library');
            setLibraryTab('youtube');
            setSelectedArtistId(null);
            setSelectedAlbumId(null);
            setNowPlayingOpen(false);
          }}
        />

        {/* Scrollable Primary TV Canvas */}
        <main className="flex-1 min-w-0 h-full overflow-y-auto tv-scroll px-6 lg:px-10 py-6">
          {/* Subtle Top Utility Row (Greeting + Live TV Clock) */}
          <div className="flex items-center justify-between gap-4 mb-6">
            <p className="text-sm text-zinc-400 font-medium">{getGreeting()}</p>
            <div className="font-display font-medium text-lg text-zinc-200 tabular-nums tracking-tight">
              {clock}
            </div>
          </div>

          {/* HOME SECTION */}
          {activeSection === 'home' && (
            <div className="flex flex-col gap-10 pb-14">
              {/* Hero Cinema Listening Room Banner */}
              <section className="relative rounded-2xl overflow-hidden min-h-[300px] lg:min-h-[340px] flex items-end border border-white/[0.08] bg-[#101014]">
                <img
                  src={HERO_BACKDROP}
                  alt="Sala de escucha musical"
                  className="absolute inset-0 w-full h-full object-cover object-right"
                />
                <div className="absolute inset-0 bg-gradient-to-r from-[#09090B]/95 via-[#09090B]/70 to-transparent" />

                <div className="relative z-10 max-w-xl p-8 lg:p-11">
                  <p className="text-sm text-zinc-300 mb-2">
                    Base YouTube Music Â· Pantalla de salÃ³n
                  </p>
                  <h1 className="font-display font-bold text-3xl sm:text-4xl lg:text-5xl text-white tracking-tight leading-[1.08] text-balance">
                    MÃºsica en vivo y videos para tu TV
                  </h1>
                  <p className="mt-3 text-[15px] text-zinc-300 leading-relaxed max-w-md">
                    Reproduce millones de canciones y conciertos, sigue letras sincronizadas y navega cÃ³modamente con tu control remoto.
                  </p>

                  <div className="mt-7 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      data-tv-focus="true"
                      onClick={() => {
                        if (heroTrack) playTrack(heroTrack, homeTracks, true);
                        else setActiveSection('search');
                      }}
                      className="tv-focusable-subtle px-6 py-3 rounded-xl bg-[#FF2D46] hover:bg-[#ff4259] text-white font-semibold text-sm flex items-center gap-2 whitespace-nowrap cursor-pointer"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      <span>Reproducir ahora</span>
                    </button>

                    <button
                      type="button"
                      data-tv-focus="true"
                      onClick={() => setActiveSection('search')}
                      className="tv-focusable-subtle px-5 py-3 rounded-xl bg-white/[0.1] hover:bg-white/[0.18] text-white font-medium text-sm flex items-center gap-2 whitespace-nowrap cursor-pointer"
                    >
                      <Search className="w-4 h-4" />
                      <span>Buscar mÃºsica</span>
                    </button>
                  </div>
                </div>
              </section>

              {/* Mood Quick Channels Strip */}
              <section>
                <div className="flex items-end justify-between mb-4">
                  <h2 className="font-display font-semibold text-xl lg:text-2xl text-white tracking-tight">
                    Estaciones por ambiente
                  </h2>
                  <button
                    type="button"
                    data-tv-focus="true"
                    onClick={() => setActiveSection('explore')}
                    className="tv-focusable-subtle text-sm text-zinc-400 hover:text-white px-2 py-1 rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    Ver todo
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {MOOD_CHANNELS.slice(0, 4).map((channel) => (
                    <button
                      key={channel.id}
                      type="button"
                      data-tv-focus="true"
                      onClick={() => {
                        setSelectedMood(channel.id);
                        setActiveSection('explore');
                      }}
                      className="tv-focusable relative aspect-[4/3] rounded-2xl overflow-hidden text-left group border border-white/[0.08] cursor-pointer"
                    >
                      {channel.image && (
                        <img
                          src={channel.image}
                          alt={channel.title}
                          className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                        />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent" />
                      <div className="relative z-10 h-full flex flex-col justify-end p-5">
                        <h3 className="font-display font-semibold text-lg text-white">
                          {channel.title}
                        </h3>
                        <p className="text-xs text-zinc-300 mt-1">{channel.subtitle}</p>
                      </div>
                    </button>
                  ))}
                </div>
              </section>

              {/* Recently Played Rail */}
              {history.length > 0 && (
                <section>
                  <div className="flex items-end justify-between mb-4">
                    <h2 className="font-display font-semibold text-xl lg:text-2xl text-white tracking-tight">
                      Escuchado recientemente
                    </h2>
                    <button
                      type="button"
                      data-tv-focus="true"
                      onClick={() => {
                        setLibraryTab('history');
                        setActiveSection('library');
                      }}
                      className="tv-focusable-subtle text-sm text-zinc-400 hover:text-white px-2 py-1 rounded-lg whitespace-nowrap cursor-pointer"
                    >
                      Historial completo
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                    {history.slice(0, 4).map((track) => (
                      <TrackCard
                        key={track.id}
                        track={track}
                        isCurrent={currentTrack?.id === track.id}
                        isFavorite={isFavorite(track.id)}
                        onPlay={(t) => playTrack(t, history, true)}
                        onToggleFavorite={toggleFavorite}
                        onAddToPlaylist={setPlaylistModalTrack}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* Featured YouTube Music Grid */}
              <section>
                <div className="flex items-end justify-between mb-4">
                  <h2 className="font-display font-semibold text-xl lg:text-2xl text-white tracking-tight">
                    Recomendados para hoy
                  </h2>
                  {homeTracks.length > 0 && (
                    <button
                      type="button"
                      data-tv-focus="true"
                      onClick={() => {
                        const shuffled = [...homeTracks].sort(() => Math.random() - 0.5);
                        playTrack(shuffled[0], shuffled, true);
                      }}
                      className="tv-focusable-subtle text-sm text-zinc-300 hover:text-white flex items-center gap-1.5 px-2 py-1 rounded-lg whitespace-nowrap cursor-pointer"
                    >
                      <Shuffle className="w-4 h-4" />
                      <span>Mezclar</span>
                    </button>
                  )}
                </div>

                {homeLoading ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-5">
                    {Array.from({ length: 8 }).map((_, i) => (
                      <div key={i} className="animate-pulse">
                        <div className="aspect-square rounded-2xl bg-white/[0.06]" />
                        <div className="mt-3 h-4 w-3/4 rounded bg-white/[0.06]" />
                        <div className="mt-2 h-3 w-1/2 rounded bg-white/[0.04]" />
                      </div>
                    ))}
                  </div>
                ) : homeError ? (
                  <div className="rounded-2xl border border-white/[0.08] bg-[#141417] p-8 text-center">
                    <p className="text-zinc-200 font-medium">{homeError}</p>
                    <p className="text-sm text-zinc-400 mt-1">
                      Puedes usar la secciÃ³n Buscar para encontrar canciones o revisar tu biblioteca local.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-8">
                    {homeTracks.map((track) => (
                      <TrackCard
                        key={track.id}
                        track={track}
                        isCurrent={currentTrack?.id === track.id}
                        isFavorite={isFavorite(track.id)}
                        onPlay={(t) => playTrack(t, homeTracks, true)}
                        onToggleFavorite={toggleFavorite}
                        onAddToPlaylist={setPlaylistModalTrack}
                      />
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* EXPLORE SECTION */}
          {activeSection === 'explore' && (
            <div className="flex flex-col gap-8 pb-14">
              <header>
                <h1 className="font-display font-bold text-3xl lg:text-4xl text-white tracking-tight">
                  Explorar
                </h1>
                <p className="mt-2 text-zinc-400">
                  Elige un gÃ©nero o estado de Ã¡nimo para cargar una selecciÃ³n continua desde YouTube Music.
                </p>
              </header>

              {/* Channel Tiles */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {MOOD_CHANNELS.map((ch) => {
                  const active = ch.id === selectedMood;
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      data-tv-focus="true"
                      onClick={() => setSelectedMood(ch.id)}
                      style={
                        !ch.image
                          ? { background: `linear-gradient(135deg, ${ch.accentFrom}, ${ch.accentTo})` }
                          : undefined
                      }
                      className={`tv-focusable relative h-32 rounded-2xl overflow-hidden text-left p-5 flex flex-col justify-end border cursor-pointer ${
                        active ? 'border-[#FF2D46] ring-1 ring-[#FF2D46]' : 'border-white/[0.08]'
                      }`}
                    >
                      {ch.image && (
                        <>
                          <img
                            src={ch.image}
                            alt={ch.title}
                            className="absolute inset-0 w-full h-full object-cover"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/20" />
                        </>
                      )}
                      <div className="relative z-10">
                        <h3 className="font-display font-semibold text-base text-white">
                          {ch.title}
                        </h3>
                        <p className="text-xs text-zinc-300 mt-0.5 line-clamp-1">{ch.subtitle}</p>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Selected Mood Feed */}
              <section>
                <div className="flex items-center justify-between gap-4 mb-5">
                  <div>
                    <h2 className="font-display font-semibold text-2xl text-white">
                      {activeMoodObj.title}
                    </h2>
                    <p className="text-sm text-zinc-400 mt-0.5">{activeMoodObj.subtitle}</p>
                  </div>

                  {moodTracks.length > 0 && (
                    <button
                      type="button"
                      data-tv-focus="true"
                      onClick={() => playTrack(moodTracks[0], moodTracks, true)}
                      className="tv-focusable-subtle px-5 py-2.5 rounded-xl bg-white text-black hover:bg-zinc-200 font-semibold text-sm flex items-center gap-2 whitespace-nowrap cursor-pointer"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      <span>Reproducir todo</span>
                    </button>
                  )}
                </div>

                {moodLoading ? (
                  <div className="py-16 flex items-center justify-center gap-3 text-zinc-400">
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>Cargando estaciÃ³n...</span>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-8">
                    {moodTracks.map((track) => (
                      <TrackCard
                        key={track.id}
                        track={track}
                        isCurrent={currentTrack?.id === track.id}
                        isFavorite={isFavorite(track.id)}
                        onPlay={(t) => playTrack(t, moodTracks, true)}
                        onToggleFavorite={toggleFavorite}
                        onAddToPlaylist={setPlaylistModalTrack}
                      />
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* ARTIST PROFILE & FULL DISCOGRAPHY VIEW */}
          {selectedArtistId && (
            <ArtistProfileView
              artistId={selectedArtistId}
              initialReleaseId={selectedAlbumId}
              currentTrack={currentTrack}
              isFavorite={isFavorite}
              onBack={() => {
                setSelectedArtistId(null);
                setSelectedAlbumId(null);
              }}
              onPlayTrack={(track, list) => playTrack(track, list, true)}
              onToggleFavorite={toggleFavorite}
              onAddToPlaylist={setPlaylistModalTrack}
            />
          )}

          {/* SEARCH SECTION */}
          {activeSection === 'search' && !selectedArtistId && (
            <div className="flex flex-col gap-6 pb-14">
              <header>
                <h1 className="font-display font-bold text-3xl lg:text-4xl text-white tracking-tight">
                  Buscar en YouTube Music
                </h1>
                <p className="mt-2 text-zinc-400">
                  Encuentra canciones, artistas, Ã¡lbumes o conciertos en vivo.
                </p>
              </header>

              {/* Search Input Bar */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void executeSearch(searchQuery, searchFilter);
                }}
                className="flex flex-wrap sm:flex-nowrap items-center gap-3"
              >
                <div className="relative flex-1 min-w-[240px]">
                  <Search className="w-5 h-5 text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar canciÃ³n, artista o concierto..."
                    className="w-full h-14 rounded-2xl bg-[#141417] border border-white/[0.12] pl-12 pr-4 text-base text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/50"
                  />
                </div>

                <button
                  type="submit"
                  data-tv-focus="true"
                  className="tv-focusable-subtle h-14 px-6 rounded-2xl bg-[#FF2D46] hover:bg-[#ff4259] text-white font-semibold text-sm whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Buscar
                </button>

                <button
                  type="button"
                  data-tv-focus="true"
                  onClick={() => setShowOnScreenKeyboard((k) => !k)}
                  className={`tv-focusable-subtle h-14 px-4 rounded-2xl border text-sm font-medium flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer ${
                    showOnScreenKeyboard
                      ? 'bg-white text-black border-white'
                      : 'bg-[#141417] text-zinc-200 border-white/[0.12] hover:bg-white/[0.08]'
                  }`}
                >
                  <Keyboard className="w-5 h-5" />
                  <span className="hidden md:inline">Teclado TV</span>
                </button>
              </form>

              {/* On-Screen TV Keyboard for remote-only users */}
              {showOnScreenKeyboard && (
                <TVKeyboard
                  onType={(ch) => setSearchQuery((q) => (q.length < 100 ? q + ch : q))}
                  onBackspace={() => setSearchQuery((q) => q.slice(0, -1))}
                  onClear={() => setSearchQuery('')}
                  onSubmit={() => void executeSearch(searchQuery, searchFilter)}
                />
              )}

              {/* Search Mode Filter & Quick Artist Suggestions */}
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-1 p-1 rounded-xl bg-white/[0.06]">
                  {(
                    [
                      { id: 'all', label: 'Todo' },
                      { id: 'music', label: 'Audio' },
                      { id: 'live', label: 'En vivo' },
                    ] as { id: SearchFilter; label: string }[]
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      data-tv-focus="true"
                      onClick={() => {
                        setSearchFilter(f.id);
                        if (searchQuery.trim()) void executeSearch(searchQuery, f.id);
                      }}
                      className={`tv-focusable-subtle px-4 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap cursor-pointer ${
                        searchFilter === f.id ? 'bg-white text-black' : 'text-zinc-300 hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {QUICK_SEARCH_SUGGESTIONS.map((term) => (
                    <button
                      key={term}
                      type="button"
                      data-tv-focus="true"
                      onClick={() => void executeSearch(term, searchFilter)}
                      className="tv-focusable-subtle px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] text-xs font-medium text-zinc-300 hover:text-white whitespace-nowrap cursor-pointer"
                    >
                      {term}
                    </button>
                  ))}
                </div>
              </div>

              {/* Search Results (YouTube Musicâ€“style deduplicated sections) */}
              {searchLoading ? (
                <div className="py-20 flex items-center justify-center gap-3 text-zinc-400">
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>Buscando en YouTube Music...</span>
                </div>
              ) : searchTopResult ||
                searchArtists.length > 0 ||
                searchVariants.length > 0 ||
                searchMoreResults.length > 0 ? (
                <div className="flex flex-col gap-10 mt-2">
                  {(() => {
                    const normQ = searchQuery.trim().toLowerCase();
                    const firstArtist = searchArtists[0];
                    const prioritizeArtistsFirst =
                      Boolean(firstArtist) &&
                      normQ.length >= 2 &&
                      (firstArtist.name.toLowerCase() === normQ ||
                        firstArtist.name.toLowerCase().startsWith(normQ));

                    const artistsSection =
                      searchArtists.length > 0 ? (
                        <section key="artists" aria-label="Artistas">
                          <div className="flex items-baseline justify-between gap-4 mb-4">
                            <h2 className="font-display font-semibold text-xl lg:text-2xl text-white tracking-tight">
                              Artistas
                            </h2>
                            <p className="text-xs text-zinc-400">
                              Abre un perfil para ver toda su discografÃ­a
                            </p>
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
                            {searchArtists.map((artist) => (
                              <ArtistAvatarTile
                                key={artist.id}
                                artist={artist}
                                onOpen={(id) => setSelectedArtistId(id)}
                              />
                            ))}
                          </div>
                        </section>
                      ) : null;

                    const topResultSection = searchTopResult
                      ? (() => {
                          const topTitle = searchTopResult.cleanTitle || searchTopResult.title;
                          const topArt = searchTopResult.coverArt || searchTopResult.thumbnail;
                          const topIsCurrent = currentTrack?.id === searchTopResult.id;
                          const topIsFav = isFavorite(searchTopResult.id);
                          const topQueue = [searchTopResult, ...searchMoreResults];
                          const matchingArtist = searchArtists.find(
                            (a) =>
                              searchTopResult.artist
                                .toLowerCase()
                                .includes(a.name.toLowerCase()) ||
                              a.name
                                .toLowerCase()
                                .includes(searchTopResult.artist.split(',')[0].trim().toLowerCase())
                          );

                          return (
                            <section key="top-result" aria-label="Mejor resultado">
                              <h2 className="font-display font-semibold text-xl lg:text-2xl text-white tracking-tight mb-4">
                                Mejor resultado
                              </h2>
                              <article
                                className={`group rounded-2xl border bg-[#141417]/90 p-5 lg:p-6 flex flex-col sm:flex-row items-start sm:items-center gap-6 transition-colors ${
                                  topIsCurrent ? 'border-[#FF2D46]/60' : 'border-white/[0.08]'
                                }`}
                              >
                                <button
                                  type="button"
                                  data-tv-focus="true"
                                  onClick={() => playTrack(searchTopResult, topQueue, true)}
                                  aria-label={`Reproducir ${topTitle} de ${searchTopResult.artist}`}
                                  className="tv-focusable relative w-32 h-32 sm:w-36 sm:h-36 lg:w-40 lg:h-40 rounded-xl overflow-hidden bg-[#1b1b20] shrink-0 border border-white/[0.08] cursor-pointer"
                                >
                                  <TrackArtwork
                                    src={topArt}
                                    videoId={searchTopResult.coverArt ? undefined : searchTopResult.id}
                                    alt={topTitle}
                                    fallbackLabel={searchTopResult.artist}
                                    className="w-full h-full transition-transform duration-300 group-hover:scale-105"
                                  />
                                  <div className="absolute inset-0 bg-black/25 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                    <span className="w-12 h-12 rounded-full bg-[#FF2D46] text-white flex items-center justify-center shadow-xl">
                                      <Play className="w-5 h-5 fill-current ml-0.5" />
                                    </span>
                                  </div>
                                </button>

                                <div className="flex-1 min-w-0">
                                  <p className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                                    {searchTopResult.isLive
                                      ? 'En vivo'
                                      : searchTopResult.releaseType || 'CanciÃ³n'}
                                    {(searchTopResult.isOfficialVideo || searchTopResult.officialVideoId) && (
                                      <>
                                        <span aria-hidden="true"> Â· </span>
                                        <span className="text-zinc-300 normal-case tracking-normal">
                                          Video oficial disponible
                                        </span>
                                      </>
                                    )}
                                  </p>

                                  <h3
                                    className={`mt-1.5 font-display font-bold text-2xl sm:text-3xl lg:text-4xl tracking-tight leading-tight line-clamp-2 ${
                                      topIsCurrent ? 'text-[#FF2D46]' : 'text-white'
                                    }`}
                                  >
                                    {topTitle}
                                  </h3>

                                  <p className="mt-2 text-sm lg:text-base text-zinc-300 truncate">
                                    {matchingArtist ? (
                                      <button
                                        type="button"
                                        data-tv-focus="true"
                                        onClick={() => setSelectedArtistId(matchingArtist.id)}
                                        className="tv-focusable-subtle font-medium text-zinc-100 hover:text-white hover:underline underline-offset-4 rounded px-0.5 cursor-pointer"
                                      >
                                        {searchTopResult.artist}
                                      </button>
                                    ) : (
                                      <span className="font-medium text-zinc-100">
                                        {searchTopResult.artist}
                                      </span>
                                    )}
                                    {searchTopResult.album && (
                                      <>
                                        <span aria-hidden="true" className="text-zinc-500"> Â· </span>
                                        <span className="text-zinc-400">{searchTopResult.album}</span>
                                      </>
                                    )}
                                    {searchTopResult.releaseYear && (
                                      <>
                                        <span aria-hidden="true" className="text-zinc-500"> Â· </span>
                                        <span className="text-zinc-400 tabular-nums">
                                          {searchTopResult.releaseYear}
                                        </span>
                                      </>
                                    )}
                                    <span aria-hidden="true" className="text-zinc-500"> Â· </span>
                                    <span className="text-zinc-400 tabular-nums">
                                      {searchTopResult.isLive ? 'En vivo' : searchTopResult.duration}
                                    </span>
                                  </p>

                                  <div className="mt-5 flex flex-wrap items-center gap-3">
                                    <button
                                      type="button"
                                      data-tv-focus="true"
                                      onClick={() => playTrack(searchTopResult, topQueue, true)}
                                      className="tv-focusable-subtle h-11 px-6 rounded-xl bg-[#FF2D46] hover:bg-[#ff4259] text-white font-semibold text-sm flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                                    >
                                      <Play className="w-4 h-4 fill-current" />
                                      <span>Reproducir</span>
                                    </button>

                                    <button
                                      type="button"
                                      data-tv-focus="true"
                                      onClick={() => toggleFavorite(searchTopResult)}
                                      aria-label={topIsFav ? 'Quitar de favoritos' : 'AÃ±adir a favoritos'}
                                      className={`tv-focusable-subtle h-11 w-11 rounded-xl border border-white/[0.12] flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                                        topIsFav
                                          ? 'bg-[#FF2D46]/15 text-[#FF2D46] border-[#FF2D46]/40'
                                          : 'bg-white/[0.06] text-zinc-200 hover:bg-white/[0.12]'
                                      }`}
                                    >
                                      <Heart className={`w-4 h-4 ${topIsFav ? 'fill-current' : ''}`} />
                                    </button>

                                    <button
                                      type="button"
                                      data-tv-focus="true"
                                      onClick={() => setPlaylistModalTrack(searchTopResult)}
                                      aria-label="AÃ±adir a playlist"
                                      className="tv-focusable-subtle h-11 w-11 rounded-xl border border-white/[0.12] bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                                    >
                                      <ListPlus className="w-4 h-4" />
                                    </button>
                                  </div>
                                </div>
                              </article>
                            </section>
                          );
                        })()
                      : null;

                    return prioritizeArtistsFirst ? (
                      <>
                        {artistsSection}
                        {topResultSection}
                      </>
                    ) : (
                      <>
                        {topResultSection}
                        {artistsSection}
                      </>
                    );
                  })()}

                  {/* Distinct Variants of the same song */}
                  {searchVariants.length > 0 && (
                    <section aria-label="Variantes">
                      <div className="flex items-baseline justify-between gap-4 mb-4">
                        <h2 className="font-display font-semibold text-xl lg:text-2xl text-white tracking-tight">
                          Variantes
                        </h2>
                        <p className="text-xs text-zinc-400">
                          Remix, en vivo y versiones distintas
                        </p>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-8">
                        {searchVariants.map((track) => (
                          <TrackCard
                            key={track.id}
                            track={track}
                            isCurrent={currentTrack?.id === track.id}
                            isFavorite={isFavorite(track.id)}
                            onPlay={(t) => playTrack(t, [t, ...searchMoreResults], true)}
                            onToggleFavorite={toggleFavorite}
                            onAddToPlaylist={setPlaylistModalTrack}
                          />
                        ))}
                      </div>
                    </section>
                  )}

                  {/* Other Unique Songs */}
                  {searchMoreResults.length > 0 && (
                    <section aria-label="MÃ¡s resultados">
                      <div className="flex items-baseline justify-between gap-4 mb-4">
                        <h2 className="font-display font-semibold text-xl lg:text-2xl text-white tracking-tight">
                          MÃ¡s resultados
                        </h2>
                        <p className="text-xs text-zinc-400 tabular-nums">
                          {searchMoreResults.length} canciones sin repetir
                        </p>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-8">
                        {searchMoreResults.map((track) => (
                          <TrackCard
                            key={track.id}
                            track={track}
                            isCurrent={currentTrack?.id === track.id}
                            isFavorite={isFavorite(track.id)}
                            onPlay={(t) => playTrack(t, searchMoreResults, true)}
                            onToggleFavorite={toggleFavorite}
                            onAddToPlaylist={setPlaylistModalTrack}
                          />
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              ) : hasSearched ? (
                <div className="py-16 text-center text-zinc-400">
                  <p className="text-lg font-medium text-zinc-200">
                    No encontramos resultados para â€œ{searchQuery}â€.
                  </p>
                  <p className="text-sm mt-1">Prueba con otro artista o palabra clave.</p>
                </div>
              ) : (
                <div className="py-16 text-center text-zinc-500">
                  <p className="text-base">
                    Escribe un nombre o elige una sugerencia rÃ¡pida para comenzar a reproducir.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* LIBRARY SECTION */}
          {activeSection === 'library' && (
            <div className="flex flex-col gap-8 pb-14">
              <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <h1 className="font-display font-bold text-3xl lg:text-4xl text-white tracking-tight">
                    Tu biblioteca
                  </h1>
                  <p className="mt-2 text-zinc-400">
                    Favoritos, playlists personalizadas e historial guardados en tu TV Box.
                  </p>
                </div>

                {/* Segmented tabs */}
                <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-white/[0.06] shrink-0">
                  {(
                    [
                      { id: 'favorites', label: `Favoritos (${favorites.length})` },
                      { id: 'playlists', label: `Playlists (${playlists.length})` },
                      { id: 'youtube', label: 'YouTube Music' },
                      { id: 'history', label: 'Historial' },
                    ] as { id: 'favorites' | 'playlists' | 'youtube' | 'history'; label: string }[]
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      data-tv-focus="true"
                      onClick={() => {
                        setLibraryTab(tab.id);
                        setSelectedPlaylistId(null);
                      }}
                      className={`tv-focusable-subtle px-4 py-2 rounded-lg text-sm font-medium whitespace-nowrap tabular-nums cursor-pointer ${
                        libraryTab === tab.id ? 'bg-white text-black' : 'text-zinc-300 hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </header>

              {/* Favorites tab */}
              {libraryTab === 'favorites' &&
                (favorites.length === 0 ? (
                  <div className="py-20 text-center border border-white/[0.08] rounded-2xl bg-[#141417]/60">
                    <p className="font-display text-xl font-semibold text-white">
                      AÃºn no tienes favoritos
                    </p>
                    <p className="text-sm text-zinc-400 mt-2">
                      Pulsa el corazÃ³n en cualquier canciÃ³n para guardarla aquÃ­.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        data-tv-focus="true"
                        onClick={() => playTrack(favorites[0], favorites, true)}
                        className="tv-focusable-subtle px-5 py-2.5 rounded-xl bg-[#FF2D46] hover:bg-[#ff4259] text-white font-semibold text-sm flex items-center gap-2 whitespace-nowrap cursor-pointer"
                      >
                        <Play className="w-4 h-4 fill-current" />
                        <span>Reproducir favoritos</span>
                      </button>
                      <button
                        type="button"
                        data-tv-focus="true"
                        onClick={() =>
                          openExportToYouTube(
                            'Favoritos - Sonido TV',
                            'Canciones favoritas exportadas desde Sonido TV',
                            favorites
                          )
                        }
                        className="tv-focusable-subtle px-4 py-2.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-white font-medium text-sm flex items-center gap-2 whitespace-nowrap cursor-pointer"
                      >
                        <CloudUpload className="w-4 h-4" />
                        <span>Exportar a YouTube</span>
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-8">
                      {favorites.map((track) => (
                        <TrackCard
                          key={track.id}
                          track={track}
                          isCurrent={currentTrack?.id === track.id}
                          isFavorite={isFavorite(track.id)}
                          onPlay={(t) => playTrack(t, favorites, true)}
                          onToggleFavorite={toggleFavorite}
                          onAddToPlaylist={setPlaylistModalTrack}
                        />
                      ))}
                    </div>
                  </>
                ))}

              {/* Playlists tab */}
              {libraryTab === 'playlists' && (
                <div className="flex flex-col gap-6">
                  {activePlaylist ? (
                    <>
                      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-5">
                        <div>
                          <button
                            type="button"
                            data-tv-focus="true"
                            onClick={() => setSelectedPlaylistId(null)}
                            className="tv-focusable-subtle text-sm text-zinc-400 hover:text-white mb-2 px-1 py-0.5 rounded cursor-pointer"
                          >
                            â† Volver a playlists
                          </button>
                          <h2 className="font-display font-bold text-2xl lg:text-3xl text-white">
                            {activePlaylist.name}
                          </h2>
                          <p className="text-sm text-zinc-400 mt-1 tabular-nums">
                            {activePlaylist.tracks.length}{' '}
                            {activePlaylist.tracks.length === 1 ? 'canciÃ³n' : 'canciones'}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {activePlaylist.tracks.length > 0 && (
                            <>
                              <button
                                type="button"
                                data-tv-focus="true"
                                onClick={() =>
                                  playTrack(activePlaylist.tracks[0], activePlaylist.tracks, true)
                                }
                                className="tv-focusable-subtle px-5 py-2.5 rounded-xl bg-[#FF2D46] hover:bg-[#ff4259] text-white font-semibold text-sm flex items-center gap-2 whitespace-nowrap cursor-pointer"
                              >
                                <Play className="w-4 h-4 fill-current" />
                                <span>Reproducir</span>
                              </button>
                              <button
                                type="button"
                                data-tv-focus="true"
                                onClick={() =>
                                  openExportToYouTube(
                                    activePlaylist.name,
                                    activePlaylist.description || 'Exportada desde Sonido TV',
                                    activePlaylist.tracks
                                  )
                                }
                                className="tv-focusable-subtle px-4 py-2.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] text-white text-sm font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                              >
                                <CloudUpload className="w-4 h-4" />
                                <span>Exportar a YouTube</span>
                              </button>
                              <button
                                type="button"
                                data-tv-focus="true"
                                onClick={() => {
                                  exportPlaylistToJSON(activePlaylist);
                                  setPlaybackNotice('Playlist exportada como archivo JSON.');
                                }}
                                className="tv-focusable-subtle px-3.5 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 text-sm font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                                title="Descargar JSON"
                              >
                                <Download className="w-4 h-4" />
                                <span>JSON</span>
                              </button>
                              <button
                                type="button"
                                data-tv-focus="true"
                                onClick={() => {
                                  exportPlaylistToM3U(activePlaylist);
                                  setPlaybackNotice('Playlist exportada como archivo M3U8.');
                                }}
                                className="tv-focusable-subtle px-3.5 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 text-sm font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                                title="Descargar M3U8"
                              >
                                <Download className="w-4 h-4" />
                                <span>M3U8</span>
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            data-tv-focus="true"
                            onClick={() => {
                              deletePlaylist(activePlaylist.id);
                              setSelectedPlaylistId(null);
                            }}
                            className="tv-focusable-subtle px-4 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 text-sm font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                            <span>Eliminar</span>
                          </button>
                        </div>
                      </div>

                      {activePlaylist.tracks.length === 0 ? (
                        <p className="text-sm text-zinc-400 py-12 text-center">
                          Esta playlist todavÃ­a no tiene canciones.
                        </p>
                      ) : (
                        <div className="flex flex-col divide-y divide-white/[0.06]">
                          {activePlaylist.tracks.map((track) => (
                            <div key={track.id} className="py-3 flex items-center justify-between gap-4">
                              <button
                                type="button"
                                data-tv-focus="true"
                                onClick={() => playTrack(track, activePlaylist.tracks, true)}
                                className="tv-focusable-subtle flex items-center gap-4 min-w-0 flex-1 text-left rounded-xl p-1 cursor-pointer"
                              >
                                <TrackArtwork
                                  src={track.coverArt || track.thumbnail}
                                  videoId={track.coverArt ? undefined : track.id}
                                  alt={track.cleanTitle || track.title}
                                  className="w-12 h-12 rounded-lg shrink-0"
                                />
                                <div className="min-w-0">
                                  <div className="font-display font-medium text-base text-white truncate">
                                    {track.cleanTitle || track.title}
                                  </div>
                                  <div className="text-xs text-zinc-400 mt-0.5 truncate">
                                    {track.artist}
                                    {track.album && (
                                      <>
                                        <span aria-hidden="true"> Â· </span>
                                        <span>{track.album}</span>
                                      </>
                                    )}
                                    <span aria-hidden="true"> Â· </span>
                                    <span className="tabular-nums">{track.duration}</span>
                                  </div>
                                </div>
                              </button>
                              <button
                                type="button"
                                data-tv-focus="true"
                                onClick={() => removeTrackFromPlaylist(activePlaylist.id, track.id)}
                                aria-label="Quitar de playlist"
                                className="tv-focusable-subtle w-9 h-9 rounded-full text-zinc-400 hover:text-white hover:bg-white/[0.1] flex items-center justify-center shrink-0 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (!newPlaylistName.trim()) return;
                            createPlaylist(newPlaylistName.trim());
                            setNewPlaylistName('');
                          }}
                          className="flex items-center gap-3 flex-1 min-w-[260px] max-w-lg"
                        >
                          <input
                            type="text"
                            value={newPlaylistName}
                            onChange={(e) => setNewPlaylistName(e.target.value)}
                            placeholder="Crear nueva playlist..."
                            maxLength={60}
                            className="flex-1 h-12 rounded-xl bg-[#141417] border border-white/[0.12] px-4 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/50"
                          />
                          <button
                            type="submit"
                            data-tv-focus="true"
                            disabled={!newPlaylistName.trim()}
                            className="tv-focusable-subtle h-12 px-5 rounded-xl bg-[#FF2D46] hover:bg-[#ff4259] disabled:opacity-40 text-sm font-semibold text-white flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <Plus className="w-4 h-4" />
                            <span>Crear</span>
                          </button>
                        </form>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            data-tv-focus="true"
                            onClick={() => importFileInputRef.current?.click()}
                            className="tv-focusable-subtle h-12 px-4 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-sm font-medium text-white flex items-center gap-2 whitespace-nowrap cursor-pointer"
                          >
                            <Upload className="w-4 h-4" />
                            <span>Importar repertorio</span>
                          </button>
                        </div>
                      </div>

                      {playlists.length === 0 ? (
                        <div className="py-16 text-center border border-white/[0.08] rounded-2xl bg-[#141417]/60">
                          <p className="font-display text-xl font-semibold text-white">
                            Sin playlists personalizadas
                          </p>
                          <p className="text-sm text-zinc-400 mt-2">
                            Crea colecciones para tus reuniones, viajes o mÃºsica nocturna.
                          </p>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                          {playlists.map((pl) => (
                            <button
                              key={pl.id}
                              type="button"
                              data-tv-focus="true"
                              onClick={() => setSelectedPlaylistId(pl.id)}
                              className="tv-focusable rounded-2xl overflow-hidden bg-[#141417] border border-white/[0.08] text-left cursor-pointer"
                            >
                              <TrackArtwork
                                src={pl.tracks[0]?.coverArt || pl.tracks[0]?.thumbnail}
                                videoId={pl.tracks[0]?.coverArt ? undefined : pl.tracks[0]?.id}
                                alt={pl.name}
                                fallbackLabel={pl.name}
                                className="w-full aspect-square"
                              />
                              <div className="p-4">
                                <h3 className="font-display font-semibold text-base text-white truncate">
                                  {pl.name}
                                </h3>
                                <p className="text-xs text-zinc-400 mt-1 tabular-nums">
                                  {pl.tracks.length}{' '}
                                  {pl.tracks.length === 1 ? 'canciÃ³n' : 'canciones'}
                                </p>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* YouTube Music tab */}
              {libraryTab === 'youtube' && (
                <YouTubeLibraryPanel
                  user={googleUser}
                  accessToken={googleToken}
                  isSigningIn={isSigningInGoogle}
                  authNotice={authNotice}
                  channel={ytChannel}
                  playlists={ytPlaylists}
                  playlistsLoading={ytPlaylistsLoading}
                  playlistsError={ytPlaylistsError}
                  onSignIn={() => void handleGoogleSignIn()}
                  onSignOut={() => void handleGoogleSignOut()}
                  onRefreshPlaylists={() => {
                    if (googleToken) void loadYouTubeAccountData(googleToken);
                  }}
                  onAuthExpired={handleAuthExpired}
                  onPlayTrack={(track, list) => playTrack(track, list, true)}
                  onImportPlaylistToLocal={(name, tracks, desc) => {
                    const created = importPlaylist(name, tracks, desc);
                    if (created) {
                      setPlaybackNotice(
                        `â€œ${created.name}â€ importada a tus playlists (${created.tracks.length} canciones).`
                      );
                    }
                  }}
                  onImportLikesToFavorites={(tracks) => {
                    const added = importFavorites(tracks);
                    setPlaybackNotice(
                      added > 0
                        ? `Se importaron ${added} canciones a tus Favoritos.`
                        : 'Todas esas canciones ya estaban en tus Favoritos.'
                    );
                  }}
                  onAddToLocalPlaylist={setPlaylistModalTrack}
                  onNotice={setPlaybackNotice}
                  onPlaylistsChange={setYtPlaylists}
                />
              )}

              {/* History tab */}
              {libraryTab === 'history' &&
                (history.length === 0 ? (
                  <div className="py-20 text-center border border-white/[0.08] rounded-2xl bg-[#141417]/60">
                    <p className="font-display text-xl font-semibold text-white">
                      Historial vacÃ­o
                    </p>
                    <p className="text-sm text-zinc-400 mt-2">
                      Las canciones que reproduzcas aparecerÃ¡n aquÃ­ automÃ¡ticamente.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-8">
                    {history.map((track) => (
                      <TrackCard
                        key={track.id}
                        track={track}
                        isCurrent={currentTrack?.id === track.id}
                        isFavorite={isFavorite(track.id)}
                        onPlay={(t) => playTrack(t, history, true)}
                        onToggleFavorite={toggleFavorite}
                        onAddToPlaylist={setPlaylistModalTrack}
                      />
                    ))}
                  </div>
                ))}
            </div>
          )}

          {/* SETTINGS SECTION */}
          {activeSection === 'settings' && (
            <SettingsView
              settings={settings}
              historyCount={history.length}
              googleEmail={googleUser?.email || null}
              isSigningInGoogle={isSigningInGoogle}
              onGoogleSignIn={() => void handleGoogleSignIn()}
              onGoogleSignOut={() => void handleGoogleSignOut()}
              onExportBackup={() => {
                exportFullLibraryToJSON(playlists, favorites);
                setPlaybackNotice('Respaldo de biblioteca descargado en JSON.');
              }}
              onImportBackup={() => importFileInputRef.current?.click()}
              onUpdate={updateSettings}
              onClearHistory={clearHistory}
            />
          )}
        </main>
      </div>

      {/* Persistent MiniPlayer Bar when browsing with active track */}
      {currentTrack && !nowPlayingOpen && (
        <MiniPlayer
          track={currentTrack}
          isPlaying={isPlaying}
          buffering={buffering}
          currentTime={currentTime}
          duration={duration}
          isFavorite={isFavorite(currentTrack.id)}
          onTogglePlay={handleTogglePlay}
          onNext={handleNext}
          onPrev={handlePrev}
          onToggleFavorite={() => toggleFavorite(currentTrack)}
          onExpand={() => setNowPlayingOpen(true)}
          onSeek={(t) => {
            playerRef.current?.seekTo(t);
            setCurrentTime(t);
            if (customBgVideoId) setBgSeekTarget({ time: t, seq: Date.now() });
          }}
        />
      )}

      {/* Permanently Mounted YouTube IFrame Player (zero audio drop between views; sits before NowPlayingView in DOM) */}
      <YouTubeStage
        ref={playerRef}
        videoId={activeVideoId}
        volume={volume}
        muted={muted}
        backdropMode
        visible={
          nowPlayingOpen &&
          displayMode === 'video' &&
          Boolean(currentTrack) &&
          officialVideo.hasVideo &&
          !customBgVideoId &&
          !ambientOpen &&
          !playlistModalTrack &&
          !videoPickerOpen
        }
        onStateChange={({ playing, buffering: nextBuffering }) => {
          setIsPlaying(playing);
          setBuffering(nextBuffering);
          if (playing && pendingSeekRef.current !== null) {
            const seekTo = pendingSeekRef.current;
            pendingSeekRef.current = null;
            playerRef.current?.seekTo(seekTo);
          }
        }}
        onProgress={(cur, dur) => {
          setCurrentTime(cur);
          if (dur > 0) setDuration(dur);
        }}
        onEnded={handleEnded}
        onError={handlePlayerError}
      />

      {/* Silent Background Video (used strictly when user picks a custom video via "Â¿Video incorrecto?") */}
      {customBgVideoId && currentTrack && (
        <MutedBackdropVideo
          videoId={customBgVideoId}
          playing={isPlaying}
          initialTimeSec={currentTime}
          seekTarget={bgSeekTarget}
          rightOffsetPx={displayMenuOpen && isWideViewport ? 380 : 0}
          visible={
            nowPlayingOpen &&
            displayMode === 'video' &&
            !ambientOpen &&
            !playlistModalTrack &&
            !videoPickerOpen
          }
        />
      )}

      {/* Cinema Now Playing View */}
      {currentTrack && nowPlayingOpen && (
        <NowPlayingView
          track={currentTrack}
          queue={queue}
          isPlaying={isPlaying}
          buffering={buffering}
          currentTime={currentTime}
          duration={duration}
          volume={volume}
          muted={muted}
          shuffle={shuffle}
          repeat={repeat}
          displayMode={displayMode}
          officialVideo={officialVideo}
          activeVideoId={activeVideoId || audioTrackId || currentTrack.id}
          isUsingStudioAudio={isUsingStudioAudio}
          lyrics={lyrics}
          lyricsLoading={lyricsLoading}
          lyricsSize={settings.lyricsSize}
          isFavorite={isFavorite(currentTrack.id)}
          sleepMinutesLeft={sleepMinutesLeft}
          isFullscreen={isFullscreen}
          onClose={() => setNowPlayingOpen(false)}
          onDisplayModeChange={handleDisplayModeChange}
          onShowOriginalVideo={handleShowOriginalVideo}
          onSwitchToCover={handleSwitchToCover}
          onTogglePlay={handleTogglePlay}
          onNext={handleNext}
          onPrev={handlePrev}
          onSeek={(t) => {
            playerRef.current?.seekTo(t);
            setCurrentTime(t);
            if (customBgVideoId) setBgSeekTarget({ time: t, seq: Date.now() });
          }}
          onVolumeChange={(v) => {
            setVolume(v);
            if (v > 0 && muted) setMuted(false);
          }}
          onToggleMute={() => setMuted((m) => !m)}
          onToggleShuffle={() => setShuffle((s) => !s)}
          onCycleRepeat={() =>
            setRepeat((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off'))
          }
          onToggleFavorite={() => toggleFavorite(currentTrack)}
          onAddToPlaylist={() => setPlaylistModalTrack(currentTrack)}
          onPlayFromQueue={(t) => playTrack(t, queue, false)}
          onRemoveFromQueue={(id) => setQueue((prev) => prev.filter((item) => item.id !== id))}
          onSetSleepTimer={handleSetSleepTimer}
          onOpenAmbient={() => setAmbientOpen(true)}
          onToggleFullscreen={handleToggleFullscreen}
          onOpenVideoPicker={() => setVideoPickerOpen(true)}
          onAiSyncTrack={() => void handleAiSyncTrack()}
          aiSyncLoading={aiSyncLoading}
          displayMenuOpen={displayMenuOpen}
          onDisplayMenuOpenChange={setDisplayMenuOpen}
          hasCustomVideo={Boolean(customBgVideoId)}
          onOpenArtist={async () => {
            if (!currentTrack) return;
            const snapshotId = currentTrack.id;
            const resolved = await resolveTrackMeta(
              currentTrack.artist,
              currentTrack.cleanTitle || currentTrack.title,
              currentTrack.album
            ).catch(() => ({} as { artistId?: string; albumId?: string; artists?: Array<{ id: string; name: string; picture?: string }> }));
            const resolvedArtists = resolved.artists || [];
            if (resolved.artistId || resolved.albumId || resolvedArtists.length > 0) {
              setCurrentTrack((prev) =>
                prev && prev.id === snapshotId
                  ? {
                      ...prev,
                      artistId: resolved.artistId || prev.artistId,
                      albumId: resolved.albumId || prev.albumId,
                      artists: resolvedArtists.length > 0 ? resolvedArtists : prev.artists,
                    }
                  : prev
              );
            }
            if (resolvedArtists.length >= 2) {
              return resolvedArtists;
            }
            const targetId = resolved.artistId || resolvedArtists[0]?.id || currentTrack.artistId;
            if (targetId) {
              setSelectedAlbumId(null);
              setSelectedArtistId(targetId);
              setNowPlayingOpen(false);
            } else {
              setPlaybackNotice(`No encontramos el perfil de ${currentTrack.artist}.`);
            }
          }}
          onSelectArtist={(artistId) => {
            setSelectedAlbumId(null);
            setSelectedArtistId(artistId);
            setNowPlayingOpen(false);
          }}
          onOpenAlbum={async () => {
            if (!currentTrack) return;
            const snapshotId = currentTrack.id;
            let artistId = currentTrack.artistId;
            let albumId = currentTrack.albumId;
            if (!artistId || !albumId) {
              const resolved = await resolveTrackMeta(
                currentTrack.artist,
                currentTrack.cleanTitle || currentTrack.title,
                currentTrack.album
              ).catch(() => ({} as { artistId?: string; albumId?: string }));
              artistId = artistId || resolved.artistId;
              albumId = albumId || resolved.albumId;
              if (resolved.artistId || resolved.albumId) {
                setCurrentTrack((prev) =>
                  prev && prev.id === snapshotId
                    ? {
                        ...prev,
                        artistId: resolved.artistId || prev.artistId,
                        albumId: resolved.albumId || prev.albumId,
                      }
                    : prev
                );
              }
            }
            if (artistId && albumId) {
              setSelectedArtistId(artistId);
              setSelectedAlbumId(albumId);
              setNowPlayingOpen(false);
            } else if (artistId) {
              setSelectedArtistId(artistId);
              setSelectedAlbumId(null);
              setNowPlayingOpen(false);
            } else {
              setPlaybackNotice('No encontramos la pÃ¡gina de este Ã¡lbum.');
            }
          }}
        />
      )}

      {/* Living-Room Ambient Screensaver */}
      {ambientOpen && currentTrack && (
        <AmbientScreensaver
          track={currentTrack}
          isPlaying={isPlaying}
          currentTime={currentTime}
          syncedLyrics={lyrics.synced}
          onDismiss={() => setAmbientOpen(false)}
          onTogglePlay={handleTogglePlay}
        />
      )}

      {/* Add to Playlist Modal */}
      {playlistModalTrack && (
        <PlaylistModal
          track={playlistModalTrack}
          playlists={playlists}
          youtubePlaylists={googleToken ? ytPlaylists : []}
          onClose={() => setPlaylistModalTrack(null)}
          onAddToPlaylist={addTrackToPlaylist}
          onCreatePlaylist={createPlaylist}
          onAddToYouTubePlaylist={googleToken ? handleAddTrackToYouTube : undefined}
        />
      )}

      {/* Video Picker Modal ("Â¿Video incorrecto?") */}
      {videoPickerOpen && currentTrack && (
        <VideoPickerModal
          track={currentTrack}
          currentPref={getVideoPref(currentTrack.id)}
          onClose={() => setVideoPickerOpen(false)}
          onSelect={(pref: TrackVideoPreference) => {
            const trackId = currentTrack.id;
            setVideoPref(trackId, pref);
            setVideoPickerOpen(false);

            if (pref.mode === 'none') {
              userChoseModeForTrackRef.current = { trackId, mode: 'artwork' };
              setCustomBgVideoId(null);
              setOfficialVideo({ hasVideo: false });
              const targetAudio = audioTrackId || trackId;
              if (activeVideoId !== targetAudio) {
                pendingSeekRef.current = currentTime > 2 ? currentTime : null;
                setBuffering(true);
                setActiveVideoId(targetAudio);
              }
              setDisplayMode('artwork');
              setPlaybackNotice('Esta canciÃ³n solo mostrarÃ¡ su portada.');
              return;
            }

            if (pref.mode === 'custom') {
              // Keep original song audio playing uninterrupted and show chosen video MUTED behind it!
              userChoseModeForTrackRef.current = { trackId, mode: 'video' };
              const targetAudio = audioTrackId || trackId;
              if (activeVideoId !== targetAudio) {
                pendingSeekRef.current = currentTime > 2 ? currentTime : null;
                setBuffering(true);
                setActiveVideoId(targetAudio);
              }
              setCustomBgVideoId(pref.videoId);
              setOfficialVideo({
                hasVideo: true,
                videoId: pref.videoId,
                title: pref.title || currentTrack.title,
              });
              setDisplayMode('video');
              setPlaybackNotice('Video de fondo sin audio activado. Suena la canciÃ³n original.');
              return;
            }

            // mode === 'auto'
            userChoseModeForTrackRef.current = null;
            setCustomBgVideoId(null);
            setPlaybackNotice('Buscando el video oficial automÃ¡ticamente...');
            if (currentTrack.isOfficialVideo) {
              setOfficialVideo({ hasVideo: true, videoId: trackId, title: currentTrack.title });
              setDisplayMode('video');
              setActiveVideoId(trackId);
            } else if (currentTrack.officialVideoId) {
              setOfficialVideo({
                hasVideo: true,
                videoId: currentTrack.officialVideoId,
                title: currentTrack.title,
              });
              setDisplayMode('video');
              setActiveVideoId(currentTrack.officialVideoId);
            } else {
              void findOfficialVideo(currentTrack.artist, currentTrack.title, trackId)
                .then((res) => {
                  setOfficialVideo(res);
                  if (res.hasVideo && res.videoId) {
                    setDisplayMode('video');
                    setActiveVideoId(res.videoId);
                  } else {
                    setDisplayMode('artwork');
                  }
                })
                .catch(() => {
                  setOfficialVideo({ hasVideo: false });
                  setDisplayMode('artwork');
                });
            }
          }}
        />
      )}

      {/* Export Local Playlist / Favorites to YouTube Modal */}
      {exportModalPayload && googleToken && (
        <ExportToYouTubeModal
          accessToken={googleToken}
          initialName={exportModalPayload.name}
          initialDescription={exportModalPayload.description}
          tracks={exportModalPayload.tracks}
          onClose={() => setExportModalPayload(null)}
          onAuthExpired={handleAuthExpired}
          onSuccess={(createdPlaylist, added) => {
            setYtPlaylists((prev) => [createdPlaylist, ...prev]);
            setPlaybackNotice(
              `Playlist â€œ${createdPlaylist.title}â€ creada en YouTube (${added} canciones).`
            );
          }}
        />
      )}

      {/* Hidden File Input for importing JSON / M3U8 / TXT repertoires */}
      <input
        ref={importFileInputRef}
        type="file"
        accept=".json,.m3u,.m3u8,.txt,application/json,text/plain"
        className="hidden"
        aria-hidden="true"
        onChange={(e) => void handleImportFileChange(e)}
      />

      {/* Subtle Transient Toast Notice */}
      {playbackNotice && (
        <div
          role="status"
          className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[80] max-w-[min(92vw,680px)] px-5 py-2.5 rounded-xl bg-[#1c1c21] border border-white/[0.14] text-sm text-white text-center leading-snug shadow-2xl"
        >
          {playbackNotice}
        </div>
      )}
    </div>
  );
}
