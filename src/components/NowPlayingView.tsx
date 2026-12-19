import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  ExternalLink,
  Film,
  Heart,
  ListMusic,
  ListPlus,
  Loader2,
  Maximize,
  Minimize,
  MoonStar,
  MoreVertical,
  Music,
  Pause,
  Play,
  PlayCircle,
  Quote,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  ArtistRef,
  LyricLine,
  LyricsPayload,
  OfficialVideoResult,
  PlayerDisplayMode,
  RepeatMode,
  Track,
} from '../types/music';
import { formatClock, formatTime } from '../utils/format';
import { TrackArtwork } from './TrackArtwork';

interface NowPlayingViewProps {
  track: Track;
  queue: Track[];
  isPlaying: boolean;
  buffering: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  displayMode: PlayerDisplayMode;
  officialVideo: OfficialVideoResult;
  activeVideoId: string;
  isUsingStudioAudio?: boolean;
  lyrics: LyricsPayload;
  lyricsLoading: boolean;
  lyricsSize: 'normal' | 'large';
  isFavorite: boolean;
  sleepMinutesLeft: number | null;
  isFullscreen: boolean;
  onClose: () => void;
  onDisplayModeChange: (mode: PlayerDisplayMode) => void;
  onShowOriginalVideo: () => void;
  onSwitchToCover: () => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (time: number) => void;
  onVolumeChange: (vol: number) => void;
  onToggleMute: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleFavorite: () => void;
  onAddToPlaylist: () => void;
  onPlayFromQueue: (track: Track) => void;
  onRemoveFromQueue: (trackId: string) => void;
  onSetSleepTimer: (minutes: number | null) => void;
  onOpenAmbient: () => void;
  onToggleFullscreen: () => void;
  onOpenArtist?: () => Promise<ArtistRef[] | void> | void;
  onSelectArtist?: (artistId: string) => void;
  onOpenAlbum?: () => void;
  onOpenVideoPicker?: () => void;
  onAiSyncTrack?: () => void;
  aiSyncLoading?: boolean;
  displayMenuOpen?: boolean;
  onDisplayMenuOpenChange?: (open: boolean) => void;
  hasCustomVideo?: boolean;
}

const SLEEP_OPTIONS: { label: string; value: number | null }[] = [
  { label: 'Desactivado', value: null },
  { label: '15 minutos', value: 15 },
  { label: '30 minutos', value: 30 },
  { label: '45 minutos', value: 45 },
  { label: '60 minutos', value: 60 },
];

const INSTRUMENTAL_LINE_RE =
  /^(?:[♪♫♩♬🎵🎶\s]+|[\[(]?\s*(?:instrumental|m[uú]sica|music|interlude|interludio|intro|outro|solo|beat|pista)\s*[\])]?)$/i;

function buildDisplayLyrics(lines: LyricLine[], durationSec: number): LyricLine[] {
  const cleaned = lines
    .map((line) => {
      const text = (line.text || '').trim();
      const isInst = Boolean(line.isInstrumental) || (text.length > 0 && INSTRUMENTAL_LINE_RE.test(text));
      if (!isInst && !text) return null;
      return isInst
        ? { timeSec: line.timeSec, text: '♪', isInstrumental: true }
        : { timeSec: line.timeSec, text, isInstrumental: false };
    })
    .filter((item): item is { timeSec: number; text: string; isInstrumental: boolean } => item !== null)
    .sort((a, b) => a.timeSec - b.timeSec);

  if (cleaned.length === 0) return [];

  const result: LyricLine[] = [];
  const pushInst = (timeSec: number) => {
    const prev = result[result.length - 1];
    if (prev?.isInstrumental) return;
    result.push({ timeSec: Math.max(0, timeSec), text: '♪', isInstrumental: true });
  };

  if (!cleaned[0].isInstrumental && cleaned[0].timeSec >= 6) {
    pushInst(0);
  }

  for (let i = 0; i < cleaned.length; i++) {
    const curr = cleaned[i];
    if (curr.isInstrumental) {
      pushInst(curr.timeSec);
      continue;
    }
    result.push({ timeSec: curr.timeSec, text: curr.text });
    const next = cleaned[i + 1];
    if (next && !next.isInstrumental) {
      const gap = next.timeSec - curr.timeSec;
      if (gap >= 9) {
        const markerTime = Math.min(next.timeSec - 1.5, curr.timeSec + Math.min(3.5, gap * 0.3));
        if (markerTime > curr.timeSec + 0.8) {
          pushInst(markerTime);
        }
      }
    }
  }

  const last = result[result.length - 1];
  if (last && !last.isInstrumental && durationSec > 30 && durationSec - last.timeSec >= 12) {
    pushInst(last.timeSec + 4);
  }

  return result;
}

export function NowPlayingView({
  track,
  queue,
  isPlaying,
  buffering,
  currentTime,
  duration,
  volume,
  muted,
  shuffle,
  repeat,
  displayMode,
  officialVideo,
  activeVideoId,
  isUsingStudioAudio: _isUsingStudioAudio = false,
  lyrics,
  lyricsLoading,
  lyricsSize,
  isFavorite,
  sleepMinutesLeft,
  isFullscreen,
  onClose,
  onDisplayModeChange,
  onShowOriginalVideo,
  onSwitchToCover,
  onTogglePlay,
  onNext,
  onPrev,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleShuffle,
  onCycleRepeat,
  onToggleFavorite,
  onAddToPlaylist,
  onPlayFromQueue,
  onRemoveFromQueue,
  onSetSleepTimer,
  onOpenAmbient,
  onToggleFullscreen,
  onOpenArtist,
  onSelectArtist,
  onOpenAlbum,
  onOpenVideoPicker,
  onAiSyncTrack,
  aiSyncLoading = false,
  displayMenuOpen,
  onDisplayMenuOpenChange,
  hasCustomVideo = false,
}: NowPlayingViewProps) {
  const [showQueue, setShowQueue] = useState(false);
  const [showSleepMenu, setShowSleepMenu] = useState(false);
  const [showArtistMenu, setShowArtistMenu] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [localDisplayMenuOpen, setLocalDisplayMenuOpen] = useState(false);
  const [menuArtists, setMenuArtists] = useState<ArtistRef[]>([]);
  const [dimMode, setDimMode] = useState(false);
  const [hudHidden, setHudHidden] = useState(false);
  const [clockText, setClockText] = useState(() => formatClock(new Date()));
  const activeLyricRef = useRef<HTMLButtonElement | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const artistMenuRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const displayMenuRef = useRef<HTMLDivElement | null>(null);
  const displayTriggerRef = useRef<HTMLButtonElement | null>(null);

  const showDisplayMenu = displayMenuOpen ?? localDisplayMenuOpen;
  const setShowDisplayMenu = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      const value = typeof next === 'function' ? next(showDisplayMenu) : next;
      if (onDisplayMenuOpenChange) {
        onDisplayMenuOpenChange(value);
      } else {
        setLocalDisplayMenuOpen(value);
      }
    },
    [showDisplayMenu, onDisplayMenuOpenChange]
  );

  useEffect(() => {
    const id = window.setInterval(() => setClockText(formatClock(new Date())), 15000);
    return () => window.clearInterval(id);
  }, []);

  const displayTitle = track.cleanTitle || track.title;
  const coverSrc = track.coverArt || track.thumbnail;
  const effectiveDuration = duration || track.durationSec || 0;
  const remainingSec = Math.max(0, effectiveDuration - currentTime);
  const hasOriginalVideo = Boolean(officialVideo.hasVideo && officialVideo.videoId);
  const showingVideoBackdrop = displayMode === 'video' && hasOriginalVideo;
  const knownArtists =
    track.artists && track.artists.length > 0 ? track.artists : menuArtists;
  const artistLabel =
    track.artists && track.artists.length > 1
      ? track.artists.map((a) => a.name).join(', ')
      : track.artist;
  const canAutoHide =
    isPlaying &&
    !showQueue &&
    !showSleepMenu &&
    !showArtistMenu &&
    !showMoreMenu &&
    !showDisplayMenu;

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  const wakeHud = useCallback(() => {
    setHudHidden(false);
    clearIdleTimer();
    if (canAutoHide) {
      idleTimerRef.current = window.setTimeout(() => {
        setHudHidden(true);
      }, 3500);
    }
  }, [canAutoHide, clearIdleTimer]);

  // Manage idle auto-hide lifecycle whenever playback state or panels change
  useEffect(() => {
    if (!canAutoHide) {
      clearIdleTimer();
      setHudHidden(false);
      return;
    }
    wakeHud();
    return () => clearIdleTimer();
  }, [canAutoHide, track.id, clearIdleTimer, wakeHud]);

  // Wake HUD smoothly on any mouse, touch, wheel, or remote/keyboard action
  useEffect(() => {
    const onActivity = () => wakeHud();
    window.addEventListener('mousemove', onActivity, { passive: true });
    window.addEventListener('pointerdown', onActivity, { passive: true });
    window.addEventListener('touchstart', onActivity, { passive: true });
    window.addEventListener('wheel', onActivity, { passive: true });
    window.addEventListener('keydown', onActivity, { passive: true });
    return () => {
      window.removeEventListener('mousemove', onActivity);
      window.removeEventListener('pointerdown', onActivity);
      window.removeEventListener('touchstart', onActivity);
      window.removeEventListener('wheel', onActivity);
      window.removeEventListener('keydown', onActivity);
    };
  }, [wakeHud]);

  // Reset popovers when song changes
  useEffect(() => {
    setShowArtistMenu(false);
    setShowMoreMenu(false);
    setMenuArtists([]);
  }, [track.id]);

  // Close Mostrar drawer on outside click or Escape
  useEffect(() => {
    if (!showDisplayMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        displayMenuRef.current &&
        !displayMenuRef.current.contains(target) &&
        (!displayTriggerRef.current || !displayTriggerRef.current.contains(target))
      ) {
        setShowDisplayMenu(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setShowDisplayMenu(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [showDisplayMenu, setShowDisplayMenu]);

  // Close multi-artist picker on outside click or Escape
  useEffect(() => {
    if (!showArtistMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (artistMenuRef.current && !artistMenuRef.current.contains(e.target as Node)) {
        setShowArtistMenu(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setShowArtistMenu(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [showArtistMenu]);

  // Close three-dots menu on outside click or Escape
  useEffect(() => {
    if (!showMoreMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setShowMoreMenu(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setShowMoreMenu(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [showMoreMenu]);

  const handleArtistClick = async () => {
    if (track.artists && track.artists.length >= 2) {
      setMenuArtists(track.artists);
      setShowArtistMenu((open) => !open);
      return;
    }
    const result = await onOpenArtist?.();
    if (Array.isArray(result) && result.length >= 2) {
      setMenuArtists(result);
      setShowArtistMenu(true);
    }
  };

  const displaySyncedLyrics = useMemo(
    () => buildDisplayLyrics(lyrics.synced, effectiveDuration),
    [lyrics.synced, effectiveDuration]
  );

  let activeLyricIndex = -1;
  if (displaySyncedLyrics.length > 0) {
    for (let i = displaySyncedLyrics.length - 1; i >= 0; i--) {
      if (currentTime >= displaySyncedLyrics[i].timeSec - 0.3) {
        activeLyricIndex = i;
        break;
      }
    }
  }

  useEffect(() => {
    if (displayMode === 'lyrics' && activeLyricRef.current) {
      activeLyricRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeLyricIndex, displayMode]);

  const RepeatIcon = repeat === 'one' ? Repeat1 : Repeat;
  const releaseLine = [track.releaseType, track.album, track.releaseYear]
    .filter(Boolean)
    .join(' · ');

  return (
    <>
      {/* Base Ambient Backdrop (always rendered beneath video at z-[40]) */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden z-[40] bg-[#09090B]">
        <div
          className={`absolute inset-0 scale-125 blur-3xl transition-opacity duration-500 ${
            dimMode ? 'opacity-25' : showingVideoBackdrop ? 'opacity-30' : 'opacity-55'
          }`}
        >
          <TrackArtwork
            src={coverSrc}
            videoId={track.coverArt ? undefined : track.id}
            alt=""
            highRes={!track.coverArt}
            className="w-full h-full"
          />
        </div>
        <div
          className={`absolute inset-0 transition-colors duration-500 ${
            dimMode ? 'bg-black/75' : 'bg-[#09090B]/45'
          }`}
        />
      </div>

      {/* Full-Bleed Background Video Anchor (docks cleanly left when Mostrar drawer is open!) */}
      <div
        data-yt-anchor="true"
        aria-hidden="true"
        className={`fixed inset-y-0 left-0 pointer-events-none transition-all duration-300 z-[40] ${
          showDisplayMenu ? 'right-0 lg:right-[380px]' : 'right-0'
        } ${showingVideoBackdrop ? 'opacity-100' : 'opacity-0'}`}
      />

      {/* Cinematic Gradient Scrims floating above video (z-[42]) so text & controls pop effortlessly */}
      <div
        aria-hidden="true"
        className={`fixed inset-0 pointer-events-none z-[42] transition-opacity duration-500 ${
          dimMode ? 'bg-black/45' : ''
        }`}
        style={{ transform: 'translateZ(0)' }}
      >
        {/* Top subtle edge scrim */}
        <div
          className={`absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/80 via-black/35 to-transparent transition-opacity duration-500 ${
            hudHidden ? 'opacity-0' : 'opacity-100'
          }`}
        />
        {/* Bottom rich console scrim (lighter in idle Audio/Letra modes so ambient artwork glows cleanly) */}
        <div
          className={`absolute inset-x-0 bottom-0 h-[56vh] bg-gradient-to-t from-black/92 via-black/58 to-transparent transition-opacity duration-500 ${
            hudHidden
              ? showingVideoBackdrop
                ? 'opacity-30'
                : 'opacity-0'
              : displayMode === 'lyrics'
                ? 'opacity-65'
                : 'opacity-100'
          }`}
        />
        {/* Left subtle readability vignette */}
        <div
          className={`absolute inset-y-0 left-0 w-[45vw] bg-gradient-to-r from-black/40 to-transparent transition-opacity duration-500 ${
            hudHidden ? 'opacity-0' : 'opacity-100'
          }`}
        />
      </div>

      {/* Top Minimal Floating Bar */}
      <header
        className={`fixed top-0 left-0 z-[50] flex items-center justify-between gap-4 px-6 lg:px-12 pt-5 pb-3 select-none transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          showDisplayMenu ? 'right-0 lg:right-[380px]' : 'right-0'
        } ${hudHidden ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}
        style={{
          transform: hudHidden ? 'translate3d(0, -16px, 0)' : 'translate3d(0, 0, 0)',
        }}
      >
        <button
          type="button"
          data-tv-focus="true"
          onClick={onClose}
          className="tv-focusable-subtle flex items-center gap-2 px-4 py-2 rounded-full bg-black/40 hover:bg-black/65 backdrop-blur-md border border-white/[0.12] text-sm font-medium text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          <ChevronDown className="w-5 h-5" />
          <span>Volver</span>
        </button>

        {/* Right Minimal Utility Controls */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="relative">
            <button
              type="button"
              data-tv-focus="true"
              onClick={() => setShowSleepMenu((s) => !s)}
              className={`tv-focusable-subtle h-10 px-3.5 rounded-full backdrop-blur-md border border-white/[0.12] text-sm font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                sleepMinutesLeft !== null
                  ? 'bg-[#FF2D46]/80 text-white'
                  : 'bg-black/40 hover:bg-black/65 text-zinc-100'
              }`}
              title="Temporizador de apagado"
            >
              <Clock className="w-4 h-4" />
              {sleepMinutesLeft !== null && (
                <span className="tabular-nums">{sleepMinutesLeft} min</span>
              )}
            </button>

            {showSleepMenu && (
              <div className="absolute right-0 mt-2 w-48 rounded-xl bg-[#16161a]/95 backdrop-blur-xl border border-white/[0.14] p-1.5 shadow-2xl z-[60]">
                {SLEEP_OPTIONS.map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    data-tv-focus="true"
                    onClick={() => {
                      onSetSleepTimer(opt.value);
                      setShowSleepMenu(false);
                    }}
                    className="tv-focusable-subtle w-full text-left px-3 py-2 rounded-lg text-sm text-zinc-200 hover:bg-white/[0.1] cursor-pointer"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            data-tv-focus="true"
            onClick={onOpenAmbient}
            aria-label="Modo ambiente"
            title="Modo ambiente"
            className="tv-focusable-subtle w-10 h-10 rounded-full bg-black/40 hover:bg-black/65 backdrop-blur-md border border-white/[0.12] text-zinc-100 flex items-center justify-center cursor-pointer"
          >
            <MoonStar className="w-4 h-4" />
          </button>

          <a
            href={`https://www.youtube.com/watch?v=${encodeURIComponent(activeVideoId || track.id)}`}
            target="_blank"
            rel="noopener noreferrer"
            data-tv-focus="true"
            aria-label="Abrir en YouTube"
            title="Abrir en YouTube"
            className="tv-focusable-subtle hidden sm:flex w-10 h-10 rounded-full bg-black/40 hover:bg-black/65 backdrop-blur-md border border-white/[0.12] text-zinc-100 items-center justify-center"
          >
            <ExternalLink className="w-4 h-4" />
          </a>

          <button
            type="button"
            data-tv-focus="true"
            onClick={onToggleFullscreen}
            aria-label={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
            className="tv-focusable-subtle hidden sm:flex w-10 h-10 rounded-full bg-black/40 hover:bg-black/65 backdrop-blur-md border border-white/[0.12] text-zinc-100 items-center justify-center cursor-pointer"
          >
            {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Center Stage: Audio Focus, Borderless TV Split-Screen Lyrics, or Unobstructed Video */}
      <div
        className={`fixed left-6 lg:left-12 z-[46] flex items-center justify-center pointer-events-none overflow-hidden select-none transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          showDisplayMenu ? 'right-6 lg:right-[412px]' : 'right-6 lg:right-12'
        } ${
          displayMode === 'lyrics'
            ? hudHidden
              ? 'top-10 bottom-10'
              : 'top-20 bottom-[210px] lg:bottom-[230px]'
            : hudHidden && !showingVideoBackdrop
              ? 'top-10 bottom-12'
              : 'top-20 bottom-[245px] lg:bottom-[285px]'
        }`}
        style={{ transform: 'translateZ(0)' }}
      >
        {/* Audio / Cover Focus (matches YouTube Music TV idle artwork screen) */}
        {displayMode === 'artwork' && !showingVideoBackdrop && (
          <div className="flex flex-col items-center justify-center pointer-events-none text-center transition-all duration-500">
            <TrackArtwork
              src={coverSrc}
              videoId={track.coverArt ? undefined : track.id}
              alt={`Portada de ${displayTitle}`}
              highRes={!track.coverArt}
              className={`rounded-2xl shadow-[0_32px_90px_rgba(0,0,0,0.85)] border border-white/[0.1] transition-all duration-500 ${
                hudHidden
                  ? 'w-64 h-64 sm:w-72 sm:h-72 lg:w-[310px] lg:h-[310px]'
                  : 'w-52 h-52 sm:w-60 sm:h-60 lg:w-68 lg:h-68'
              }`}
            />
            <div
              className={`mt-6 max-w-md transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                hudHidden
                  ? 'opacity-100 translate-y-0'
                  : 'opacity-0 translate-y-2 h-0 mt-0 overflow-hidden'
              }`}
            >
              <div className="font-display font-bold text-2xl sm:text-3xl text-white tracking-tight line-clamp-1 drop-shadow-[0_2px_16px_rgba(0,0,0,0.75)]">
                {displayTitle}
              </div>
              <div className="mt-1 text-base text-zinc-200/85 font-medium line-clamp-1 drop-shadow-[0_1px_10px_rgba(0,0,0,0.75)]">
                {artistLabel}
              </div>
            </div>
          </div>
        )}

        {/* Borderless YouTube Music TV Split-Screen Synced Lyrics */}
        {displayMode === 'lyrics' && (
          <div
            className={`w-full max-w-6xl h-full grid items-center gap-8 lg:gap-14 ${
              showDisplayMenu
                ? 'grid-cols-1'
                : 'grid-cols-1 lg:grid-cols-[minmax(0,1fr)_270px] xl:grid-cols-[minmax(0,1fr)_310px]'
            }`}
          >
            {/* Left: Giant borderless synced lyrics floating over blurred album art */}
            <div
              className="pointer-events-auto h-full max-h-[80vh] overflow-y-auto no-scrollbar pr-2 py-16 flex flex-col"
              style={{
                WebkitMaskImage:
                  'linear-gradient(to bottom, transparent 0%, black 14%, black 82%, transparent 100%)',
                maskImage:
                  'linear-gradient(to bottom, transparent 0%, black 14%, black 82%, transparent 100%)',
              }}
            >
              {lyricsLoading || (aiSyncLoading && displaySyncedLyrics.length === 0) ? (
                <div className="my-auto flex items-center gap-3 text-zinc-200/90">
                  <Loader2 className="w-6 h-6 animate-spin" />
                  <span className="font-display text-2xl font-semibold">
                    Sincronizando letra con IA...
                  </span>
                </div>
              ) : displaySyncedLyrics.length > 0 ? (
                <div className="flex flex-col gap-6 lg:gap-8 py-12">
                  {displaySyncedLyrics.map((line: LyricLine, idx: number) => {
                    const active = idx === activeLyricIndex;
                    const past = activeLyricIndex !== -1 && idx < activeLyricIndex;
                    if (line.isInstrumental) {
                      return (
                        <button
                          key={`inst-${line.timeSec}-${idx}`}
                          ref={active ? activeLyricRef : null}
                          type="button"
                          data-tv-focus="true"
                          aria-label="Parte instrumental"
                          onClick={() => onSeek(line.timeSec)}
                          className={`tv-focusable-subtle self-start inline-flex items-center gap-2 rounded-xl px-2 py-1.5 transition-all duration-300 cursor-pointer ${
                            active
                              ? 'text-white opacity-100 scale-110 origin-left drop-shadow-[0_4px_20px_rgba(255,255,255,0.28)]'
                              : past
                                ? 'text-white/30 hover:text-white/70'
                                : 'text-white/40 hover:text-white/80'
                          }`}
                        >
                          <Music
                            className={`shrink-0 ${
                              lyricsSize === 'large'
                                ? 'w-7 h-7 lg:w-9 lg:h-9'
                                : 'w-6 h-6 lg:w-7 lg:h-7'
                            } ${active ? 'animate-pulse' : ''}`}
                          />
                        </button>
                      );
                    }
                    return (
                      <button
                        key={`${line.timeSec}-${idx}`}
                        ref={active ? activeLyricRef : null}
                        type="button"
                        data-tv-focus="true"
                        onClick={() => onSeek(line.timeSec)}
                        className={`tv-focusable-subtle text-left rounded-xl px-2 py-0.5 font-display font-bold tracking-tight leading-[1.2] transition-all duration-300 cursor-pointer ${
                          lyricsSize === 'large'
                            ? 'text-3xl sm:text-4xl lg:text-[42px] xl:text-[48px]'
                            : 'text-2xl sm:text-3xl lg:text-[34px] xl:text-[40px]'
                        } ${
                          active
                            ? 'text-white opacity-100 scale-[1.015] origin-left drop-shadow-[0_4px_24px_rgba(0,0,0,0.45)]'
                            : past
                              ? 'text-white/35 hover:text-white/75'
                              : 'text-white/45 hover:text-white/80'
                        }`}
                      >
                        {line.text}
                      </button>
                    );
                  })}
                </div>
              ) : lyrics.plain.length > 0 ? (
                <div className="flex flex-col gap-4 py-8">
                  {lyrics.plain.map((line, idx) => (
                    <p
                      key={idx}
                      className={`font-display font-semibold leading-snug text-white/90 ${
                        lyricsSize === 'large'
                          ? 'text-2xl lg:text-3xl'
                          : 'text-xl lg:text-2xl'
                      }`}
                    >
                      {line}
                    </p>
                  ))}
                </div>
              ) : (
                <div className="my-auto flex flex-col items-start text-left max-w-lg">
                  <p className="font-display text-3xl lg:text-4xl font-bold text-white">
                    Sin letra sincronizada
                  </p>
                  <p className="mt-2.5 text-base text-zinc-200/75 leading-relaxed">
                    No encontramos una letra verificada para esta pista.
                  </p>
                  {onAiSyncTrack && (
                    <button
                      type="button"
                      data-tv-focus="true"
                      disabled={aiSyncLoading}
                      onClick={onAiSyncTrack}
                      className="tv-focusable-subtle mt-5 inline-flex items-center gap-2.5 px-5 py-2.5 rounded-full bg-white text-black hover:bg-zinc-200 disabled:opacity-60 font-semibold text-sm cursor-pointer"
                    >
                      {aiSyncLoading ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Sparkles className="w-4 h-4" />
                      )}
                      <span>{aiSyncLoading ? 'Buscando...' : 'Buscar letra con IA'}</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Right: Clean Album Artwork + Title + Artist (hidden when Mostrar drawer is open) */}
            {!showDisplayMenu && (
              <div className="hidden lg:flex flex-col items-center justify-center text-center pointer-events-none select-none">
                <TrackArtwork
                  src={coverSrc}
                  videoId={track.coverArt ? undefined : track.id}
                  alt={`Portada de ${displayTitle}`}
                  highRes={!track.coverArt}
                  className="w-56 h-56 xl:w-68 xl:h-68 rounded-2xl shadow-[0_28px_80px_rgba(0,0,0,0.72)] border border-white/[0.1]"
                />
                <div className="mt-5 max-w-full px-2">
                  <div className="font-display font-bold text-xl xl:text-2xl text-white tracking-tight line-clamp-2 drop-shadow-[0_2px_12px_rgba(0,0,0,0.7)]">
                    {displayTitle}
                  </div>
                  <div className="mt-1 text-sm xl:text-base text-zinc-200/80 font-medium line-clamp-1 drop-shadow-[0_1px_8px_rgba(0,0,0,0.7)]">
                    {artistLabel}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right-Side YouTube Music TV "Mostrar" Drawer (Audio / Letra / Video + AI Sync) */}
      {showDisplayMenu && (
        <aside
          ref={displayMenuRef}
          role="dialog"
          aria-label="Mostrar: elegir vista de reproducción"
          className="fixed top-0 right-0 bottom-0 z-[58] w-[380px] max-w-[92vw] flex flex-col px-7 pt-8 pb-8 bg-[#111115]/92 backdrop-blur-2xl border-l border-white/[0.1] shadow-[-24px_0_64px_rgba(0,0,0,0.72)] select-none"
          style={{ transform: 'translateZ(0)' }}
        >
          <div className="flex items-start justify-between gap-4">
            <h2 className="font-display font-bold text-3xl text-white tracking-tight">
              Mostrar
            </h2>
            <div className="flex items-center gap-3 shrink-0 mt-1">
              <span className="text-base font-medium text-zinc-200 tabular-nums">
                {clockText}
              </span>
              <button
                type="button"
                data-tv-focus="true"
                onClick={() => setShowDisplayMenu(false)}
                aria-label="Cerrar menú Mostrar"
                className="tv-focusable-subtle w-8 h-8 rounded-full bg-white/[0.08] hover:bg-white/[0.18] text-zinc-200 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <p className="mt-2.5 text-sm text-zinc-300/90 leading-snug">
            Elige lo que quieres que aparezca en la pantalla mientras reproduces música.
          </p>

          <div className="mt-6 flex flex-col gap-2.5">
            {(
              [
                {
                  mode: 'artwork' as PlayerDisplayMode,
                  label: 'Audio',
                  hint: 'Portada y audio original de estudio',
                  Icon: Music,
                },
                {
                  mode: 'lyrics' as PlayerDisplayMode,
                  label: 'Letra',
                  hint:
                    lyricsLoading || (aiSyncLoading && displayMode === 'lyrics')
                      ? 'Sincronizando letra con IA...'
                      : lyrics.synced.length > 0
                        ? 'Letra sincronizada con la canción'
                        : 'Buscar y sincronizar con IA',
                  Icon: Quote,
                },
                {
                  mode: 'video' as PlayerDisplayMode,
                  label: 'Video',
                  hint: hasCustomVideo
                    ? 'Video de fondo sin audio'
                    : hasOriginalVideo
                      ? 'Videoclip oficial disponible'
                      : 'Buscar videoclip oficial con IA',
                  Icon: Film,
                },
              ] as const
            ).map(({ mode, label, hint, Icon }) => {
              const active = displayMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  data-tv-focus="true"
                  onClick={() => {
                    if (mode === 'video') {
                      if (hasOriginalVideo) onShowOriginalVideo();
                      else onDisplayModeChange('video');
                    } else if (mode === 'artwork') {
                      onSwitchToCover();
                    } else {
                      onDisplayModeChange('lyrics');
                    }
                    setShowDisplayMenu(false);
                  }}
                  className={`tv-focusable-subtle group w-full flex items-center gap-4 px-4 py-4 rounded-2xl border text-left transition-all cursor-pointer ${
                    active
                      ? 'bg-white/[0.16] border-white/[0.22] text-white'
                      : 'bg-white/[0.06] border-white/[0.06] text-zinc-100 hover:bg-white/[0.14]'
                  } focus-visible:bg-white focus-visible:text-black focus-visible:border-white`}
                >
                  <Icon className="w-6 h-6 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="font-display font-semibold text-lg leading-tight">
                      {label}
                    </div>
                    <div className="text-xs opacity-70 truncate mt-0.5">{hint}</div>
                  </div>
                  {active && <Check className="w-5 h-5 shrink-0" />}
                </button>
              );
            })}
          </div>

          {onAiSyncTrack && (
            <div className="mt-auto pt-5 border-t border-white/[0.1]">
              <button
                type="button"
                data-tv-focus="true"
                disabled={aiSyncLoading}
                onClick={() => {
                  setShowDisplayMenu(false);
                  onAiSyncTrack();
                }}
                className="tv-focusable-subtle w-full flex items-center gap-3.5 px-4 py-3.5 rounded-2xl bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.08] disabled:opacity-60 text-left text-white transition-colors cursor-pointer"
              >
                {aiSyncLoading ? (
                  <Loader2 className="w-5 h-5 text-[#FF2D46] shrink-0 animate-spin" />
                ) : (
                  <Sparkles className="w-5 h-5 text-[#FF2D46] shrink-0" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold">
                    {aiSyncLoading ? 'Sincronizando...' : 'Sincronizar con IA'}
                  </div>
                  <div className="text-xs text-zinc-400 truncate mt-0.5">
                    Verificar audio, video oficial y letra
                  </div>
                </div>
              </button>
            </div>
          )}
        </aside>
      )}

      {/* Floating Queue Drawer (on-demand via "Cola" button so video stays unobstructed!) */}
      {showQueue && (
        <aside
          className="fixed top-20 right-6 lg:right-12 bottom-[255px] lg:bottom-[300px] z-[55] w-[340px] max-w-[90vw] flex flex-col bg-[#111115]/90 backdrop-blur-2xl border border-white/[0.12] rounded-2xl overflow-hidden shadow-2xl select-none"
          style={{ transform: 'translateZ(0)' }}
        >
          <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between">
            <div>
              <h2 className="font-display font-semibold text-base text-white">A continuación</h2>
              <p className="text-[11px] text-zinc-400 tabular-nums">
                {queue.length} {queue.length === 1 ? 'canción' : 'canciones'}
              </p>
            </div>
            <button
              type="button"
              data-tv-focus="true"
              onClick={() => setShowQueue(false)}
              aria-label="Cerrar cola"
              className="tv-focusable-subtle w-8 h-8 rounded-full bg-white/[0.08] hover:bg-white/[0.16] text-zinc-200 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto tv-scroll p-2.5 flex flex-col gap-1">
            {queue.length === 0 ? (
              <p className="text-sm text-zinc-400 p-6 text-center">
                La cola se llenará automáticamente con recomendaciones relacionadas.
              </p>
            ) : (
              queue.map((item) => {
                const isCurrent = item.id === track.id;
                const itemTitle = item.cleanTitle || item.title;
                return (
                  <div
                    key={item.id}
                    className={`group flex items-center gap-3 p-2 rounded-xl transition-colors ${
                      isCurrent ? 'bg-white/[0.14]' : 'hover:bg-white/[0.06]'
                    }`}
                  >
                    <button
                      type="button"
                      data-tv-focus="true"
                      onClick={() => onPlayFromQueue(item)}
                      className="tv-focusable-subtle flex items-center gap-3 min-w-0 flex-1 text-left rounded-lg cursor-pointer"
                    >
                      <TrackArtwork
                        src={item.coverArt || item.thumbnail}
                        videoId={item.coverArt ? undefined : item.id}
                        alt={itemTitle}
                        className="w-11 h-11 rounded-md shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div
                          className={`text-sm font-medium truncate ${
                            isCurrent ? 'text-[#FF2D46]' : 'text-zinc-100'
                          }`}
                        >
                          {itemTitle}
                        </div>
                        <div className="text-xs text-zinc-400 truncate mt-0.5">
                          {item.artist} ·{' '}
                          <span className="tabular-nums">
                            {item.isLive ? 'En vivo' : item.duration}
                          </span>
                        </div>
                      </div>
                    </button>

                    {!isCurrent && (
                      <button
                        type="button"
                        onClick={() => onRemoveFromQueue(item.id)}
                        aria-label={`Quitar ${itemTitle} de la cola`}
                        className="w-8 h-8 rounded-lg text-zinc-500 hover:text-white hover:bg-white/[0.1] flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </aside>
      )}

      {/* Bottom Spotify TV Overlay Console */}
      <footer
        className={`fixed bottom-0 left-0 z-[50] px-6 lg:px-12 pb-6 lg:pb-8 pt-2 select-none transition-all duration-300 ${
          showDisplayMenu ? 'right-0 lg:right-[380px]' : 'right-0'
        } ${hudHidden ? 'pointer-events-none' : ''}`}
        style={{ transform: 'translateZ(0)' }}
      >
        {/* Lower-left Original Album Cover + Song Title + Metadata + Stacked Quick Actions */}
        <div
          className={`flex items-center gap-4 sm:gap-5 mb-5 max-w-4xl transition-opacity duration-500 ${
            displayMode === 'lyrics'
              ? 'hidden'
              : hudHidden && !showingVideoBackdrop
                ? 'opacity-0 pointer-events-none'
                : 'opacity-100'
          }`}
        >
          <div
            className={`w-20 h-20 sm:w-24 sm:h-24 lg:w-28 lg:h-28 rounded-xl overflow-hidden bg-[#16161a] border border-white/[0.16] shadow-[0_18px_50px_rgba(0,0,0,0.85)] shrink-0 transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              hudHidden ? 'translate-y-[128px] sm:translate-y-[140px]' : 'translate-y-0'
            }`}
          >
            <TrackArtwork
              src={coverSrc}
              videoId={track.coverArt ? undefined : track.id}
              alt={`Portada de ${displayTitle}`}
              highRes={!track.coverArt}
              className="w-full h-full"
            />
          </div>

          <div
            className={`min-w-0 transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              hudHidden ? 'translate-y-[128px] sm:translate-y-[140px]' : 'translate-y-0'
            }`}
          >
            <h1 className="font-display font-bold text-2xl sm:text-4xl lg:text-5xl text-white tracking-tight leading-[1.05] line-clamp-1 drop-shadow-[0_2px_14px_rgba(0,0,0,0.85)]">
              {displayTitle}
            </h1>
            <div ref={artistMenuRef} className="relative inline-block max-w-full">
              {showArtistMenu && knownArtists.length >= 2 && (
                <div
                  role="menu"
                  aria-label="Seleccionar artista"
                  className="pointer-events-auto absolute bottom-full left-0 mb-2.5 z-[65] min-w-[240px] max-w-[320px] rounded-2xl bg-[#16161b]/95 backdrop-blur-2xl border border-white/[0.14] p-1.5 shadow-[0_20px_50px_rgba(0,0,0,0.85)]"
                >
                  <div className="px-3 py-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                    Artistas
                  </div>
                  <div className="flex flex-col gap-0.5">
                    {knownArtists.map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        role="menuitem"
                        data-tv-focus="true"
                        onClick={() => {
                          setShowArtistMenu(false);
                          onSelectArtist?.(a.id);
                        }}
                        className="tv-focusable-subtle w-full flex items-center gap-3 px-2.5 py-2 rounded-xl hover:bg-white/[0.1] text-left cursor-pointer"
                      >
                        <div className="w-8 h-8 rounded-full overflow-hidden bg-zinc-800 border border-white/[0.1] shrink-0 flex items-center justify-center text-xs font-semibold text-zinc-200">
                          {a.picture ? (
                            <img
                              src={a.picture}
                              alt={a.name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            a.name.charAt(0).toUpperCase()
                          )}
                        </div>
                        <span className="text-sm font-medium text-white truncate flex-1">
                          {a.name}
                        </span>
                        <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="button"
                data-tv-focus="true"
                onClick={() => {
                  void handleArtistClick();
                }}
                title={
                  track.artists && track.artists.length >= 2
                    ? 'Elegir artista para ver su perfil'
                    : `Ver perfil de ${artistLabel}`
                }
                aria-haspopup={track.artists && track.artists.length >= 2 ? 'menu' : undefined}
                aria-expanded={track.artists && track.artists.length >= 2 ? showArtistMenu : undefined}
                className="pointer-events-auto mt-1 block max-w-full text-left text-base sm:text-lg lg:text-xl text-zinc-100 hover:text-white hover:underline underline-offset-4 font-medium truncate drop-shadow-[0_1px_10px_rgba(0,0,0,0.85)] cursor-pointer rounded-md focus-visible:outline-none focus-visible:underline"
              >
                {artistLabel}
              </button>
            </div>
            {releaseLine ? (
              <button
                type="button"
                data-tv-focus="true"
                onClick={onOpenAlbum}
                title={`Ver ${track.album || releaseLine}`}
                className="pointer-events-auto mt-0.5 block max-w-full text-left text-xs sm:text-sm text-zinc-300/90 hover:text-white hover:underline underline-offset-4 truncate cursor-pointer rounded-md focus-visible:outline-none focus-visible:underline"
              >
                {releaseLine}
              </button>
            ) : (
              <p className="mt-0.5 text-xs sm:text-sm text-zinc-300/90 truncate">
                {showingVideoBackdrop ? 'Video oficial' : 'Audio original'}
              </p>
            )}
          </div>

          <div
            className={`flex flex-col gap-2 shrink-0 ml-1 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              hudHidden ? 'opacity-0 translate-y-3 pointer-events-none' : 'opacity-100 translate-y-0'
            }`}
          >
            <button
              type="button"
              data-tv-focus="true"
              onClick={onToggleFavorite}
              title={isFavorite ? 'Quitar de favoritos' : 'Añadir a favoritos'}
              aria-label={isFavorite ? 'Quitar de favoritos' : 'Añadir a favoritos'}
              className={`tv-focusable-subtle w-9 h-9 sm:w-10 sm:h-10 rounded-full backdrop-blur-md border flex items-center justify-center transition-opacity cursor-pointer ${
                isFavorite
                  ? 'opacity-90 hover:opacity-100 bg-[#FF2D46]/25 text-[#FF2D46] border-[#FF2D46]/45'
                  : 'opacity-65 hover:opacity-100 focus-visible:opacity-100 bg-white/[0.08] hover:bg-white/[0.18] text-zinc-100 border-white/[0.1]'
              }`}
            >
              <Heart className={`w-4 h-4 ${isFavorite ? 'fill-current' : ''}`} />
            </button>

            <button
              type="button"
              data-tv-focus="true"
              onClick={onAddToPlaylist}
              title="Añadir a playlist"
              aria-label="Añadir a playlist"
              className="tv-focusable-subtle w-9 h-9 sm:w-10 sm:h-10 rounded-full backdrop-blur-md border border-white/[0.1] bg-white/[0.08] hover:bg-white/[0.18] opacity-65 hover:opacity-100 focus-visible:opacity-100 flex items-center justify-center text-zinc-100 transition-opacity cursor-pointer"
            >
              <ListPlus className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Iconic Spotify TV Row: Prominent Left Play Circle + Full-Width Progress Scrubber */}
        <div
          className={`flex items-center gap-4 sm:gap-5 mb-4 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            hudHidden ? 'opacity-0 translate-y-4 pointer-events-none' : 'opacity-100 translate-y-0'
          }`}
        >
          <button
            type="button"
            data-tv-focus="true"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
            className="tv-focusable-subtle w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-white text-black hover:bg-zinc-200 flex items-center justify-center shadow-[0_10px_32px_rgba(0,0,0,0.65)] shrink-0 cursor-pointer"
          >
            {buffering ? (
              <Loader2 className="w-6 h-6 sm:w-7 sm:h-7 animate-spin" />
            ) : isPlaying ? (
              <Pause className="w-6 h-6 sm:w-7 sm:h-7 fill-current" />
            ) : (
              <Play className="w-6 h-6 sm:w-7 sm:h-7 fill-current ml-0.5" />
            )}
          </button>

          <div className="flex-1 min-w-0 flex flex-col gap-1.5">
            <input
              type="range"
              min={0}
              max={effectiveDuration || 100}
              step={1}
              value={track.isLive ? 100 : Math.min(currentTime, effectiveDuration || 100)}
              disabled={Boolean(track.isLive) || effectiveDuration <= 0}
              onChange={(e) => onSeek(Number(e.target.value))}
              aria-label="Progreso de la canción"
              className="tv-range w-full"
            />
            <div className="flex items-center justify-between text-xs font-medium text-zinc-200/90 tabular-nums">
              <span>{track.isLive ? 'LIVE' : formatTime(currentTime)}</span>
              <span>{track.isLive ? '—' : `-${formatTime(remainingSec)}`}</span>
            </div>
          </div>
        </div>

        {/* Bottom Glass Action Buttons Row (mirrors Spotify TV: controls left, mode buttons center-right, volume right) */}
        <div
          className={`flex flex-wrap items-center justify-between gap-3 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            hudHidden ? 'opacity-0 translate-y-4 pointer-events-none' : 'opacity-100 translate-y-0'
          }`}
        >
          {/* Transport & Library Glass Buttons */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-tv-focus="true"
              onClick={onPrev}
              aria-label="Anterior"
              className="tv-focusable-subtle w-10 h-10 rounded-full bg-white/[0.1] hover:bg-white/[0.2] backdrop-blur-md border border-white/[0.08] flex items-center justify-center text-white cursor-pointer"
            >
              <SkipBack className="w-4 h-4" />
            </button>

            <button
              type="button"
              data-tv-focus="true"
              onClick={onNext}
              aria-label="Siguiente"
              className="tv-focusable-subtle w-10 h-10 rounded-full bg-white/[0.1] hover:bg-white/[0.2] backdrop-blur-md border border-white/[0.08] flex items-center justify-center text-white cursor-pointer"
            >
              <SkipForward className="w-4 h-4" />
            </button>

            <button
              type="button"
              data-tv-focus="true"
              onClick={onToggleShuffle}
              aria-label="Modo aleatorio"
              className={`tv-focusable-subtle w-10 h-10 rounded-full backdrop-blur-md border border-white/[0.08] flex items-center justify-center cursor-pointer ${
                shuffle
                  ? 'bg-[#FF2D46]/85 text-white'
                  : 'bg-white/[0.1] hover:bg-white/[0.2] text-zinc-200'
              }`}
            >
              <Shuffle className="w-4 h-4" />
            </button>

            <button
              type="button"
              data-tv-focus="true"
              onClick={onCycleRepeat}
              aria-label={`Repetir: ${repeat}`}
              className={`tv-focusable-subtle w-10 h-10 rounded-full backdrop-blur-md border border-white/[0.08] flex items-center justify-center cursor-pointer ${
                repeat !== 'off'
                  ? 'bg-[#FF2D46]/85 text-white'
                  : 'bg-white/[0.1] hover:bg-white/[0.2] text-zinc-200'
              }`}
            >
              <RepeatIcon className="w-4 h-4" />
            </button>
          </div>

          {/* Center-Right Unified "Mostrar" Button + Frosted Glass Action Buttons */}
          <div className="flex items-center gap-2.5">
            <button
              ref={displayTriggerRef}
              type="button"
              data-tv-focus="true"
              onClick={() => {
                setShowQueue(false);
                setShowMoreMenu(false);
                setShowDisplayMenu((open) => !open);
              }}
              aria-haspopup="dialog"
              aria-expanded={showDisplayMenu}
              title="Mostrar: Audio, Letra o Video"
              className={`tv-focusable-subtle h-10 px-4 rounded-full backdrop-blur-md border flex items-center gap-2 text-sm font-semibold whitespace-nowrap cursor-pointer ${
                showDisplayMenu
                  ? 'bg-white text-black border-white'
                  : 'bg-white/[0.14] hover:bg-white/[0.24] text-white border-white/[0.14]'
              }`}
            >
              {displayMode === 'video' ? (
                <Film className="w-4 h-4 shrink-0" />
              ) : displayMode === 'lyrics' ? (
                <Quote className="w-4 h-4 shrink-0" />
              ) : (
                <Music className="w-4 h-4 shrink-0" />
              )}
              <span>
                {displayMode === 'video'
                  ? 'Video'
                  : displayMode === 'lyrics'
                    ? 'Letra'
                    : 'Audio'}
              </span>
              <ChevronUp
                className={`w-3.5 h-3.5 opacity-75 transition-transform duration-200 ${
                  showDisplayMenu ? 'rotate-180' : ''
                }`}
              />
            </button>

            <button
              type="button"
              data-tv-focus="true"
              onClick={() => {
                setShowDisplayMenu(false);
                setShowQueue((q) => !q);
              }}
              title="Cola"
              aria-label="Cola"
              className={`tv-focusable-subtle w-10 h-10 rounded-full backdrop-blur-md border flex items-center justify-center cursor-pointer ${
                showQueue
                  ? 'bg-white text-black border-white'
                  : 'bg-white/[0.14] hover:bg-white/[0.24] text-white border-white/[0.12]'
              }`}
            >
              <ListMusic className="w-4 h-4 shrink-0" />
            </button>

            <button
              type="button"
              data-tv-focus="true"
              onClick={() => setDimMode((d) => !d)}
              title="Modo oscuro"
              aria-label="Modo oscuro"
              className={`tv-focusable-subtle w-10 h-10 rounded-full backdrop-blur-md border flex items-center justify-center cursor-pointer ${
                dimMode
                  ? 'bg-white text-black border-white'
                  : 'bg-white/[0.14] hover:bg-white/[0.24] text-white border-white/[0.12]'
              }`}
            >
              <MoonStar className="w-4 h-4 shrink-0" />
            </button>

            {(onOpenVideoPicker || onAiSyncTrack) && (
              <div ref={moreMenuRef} className="relative">
                {showMoreMenu && (
                  <div
                    role="menu"
                    aria-label="Más opciones de reproducción"
                    className="pointer-events-auto absolute bottom-full right-0 mb-2.5 z-[65] w-68 rounded-2xl bg-[#18181d]/95 backdrop-blur-2xl border border-white/[0.14] p-1.5 shadow-[0_20px_50px_rgba(0,0,0,0.85)] flex flex-col gap-1"
                  >
                    {onOpenVideoPicker && (
                      <button
                        type="button"
                        role="menuitem"
                        data-tv-focus="true"
                        onClick={() => {
                          setShowMoreMenu(false);
                          onOpenVideoPicker();
                        }}
                        className="tv-focusable-subtle w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.16] text-left cursor-pointer"
                      >
                        <PlayCircle className="w-5 h-5 text-white shrink-0" />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-white">
                            ¿Video incorrecto?
                          </div>
                          <div className="text-[11px] text-zinc-300 leading-tight mt-0.5">
                            Buscar video oficial o dejar portada
                          </div>
                        </div>
                      </button>
                    )}

                    {onAiSyncTrack && (
                      <button
                        type="button"
                        role="menuitem"
                        data-tv-focus="true"
                        disabled={aiSyncLoading}
                        onClick={() => {
                          setShowMoreMenu(false);
                          onAiSyncTrack();
                        }}
                        className="tv-focusable-subtle w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.14] disabled:opacity-60 text-left cursor-pointer"
                      >
                        {aiSyncLoading ? (
                          <Loader2 className="w-5 h-5 text-[#FF2D46] shrink-0 animate-spin" />
                        ) : (
                          <Sparkles className="w-5 h-5 text-[#FF2D46] shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-white">
                            {aiSyncLoading ? 'Sincronizando...' : 'Sincronizar con IA'}
                          </div>
                          <div className="text-[11px] text-zinc-300 leading-tight mt-0.5">
                            Ajustar canción, video oficial y letra
                          </div>
                        </div>
                      </button>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  data-tv-focus="true"
                  onClick={() => setShowMoreMenu((m) => !m)}
                  title="Más opciones"
                  aria-label="Más opciones"
                  aria-haspopup="menu"
                  aria-expanded={showMoreMenu}
                  className={`tv-focusable-subtle w-10 h-10 rounded-full backdrop-blur-md border flex items-center justify-center cursor-pointer ${
                    showMoreMenu
                      ? 'bg-white text-black border-white'
                      : 'bg-white/[0.14] hover:bg-white/[0.24] text-white border-white/[0.12]'
                  }`}
                >
                  {aiSyncLoading ? (
                    <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
                  ) : (
                    <MoreVertical className="w-4 h-4 shrink-0" />
                  )}
                </button>
              </div>
            )}
          </div>

          {/* Compact Volume Control */}
          <div className="hidden xl:flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-tv-focus="true"
              onClick={onToggleMute}
              aria-label={muted ? 'Activar sonido' : 'Silenciar'}
              className="tv-focusable-subtle w-9 h-9 rounded-full flex items-center justify-center text-zinc-200 hover:text-white cursor-pointer"
            >
              {muted || volume === 0 ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
            </button>
            <input
              type="range"
              min={0}
              max={100}
              value={muted ? 0 : volume}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              aria-label="Volumen"
              className="tv-range w-24"
            />
          </div>
        </div>
      </footer>
    </>
  );
}
