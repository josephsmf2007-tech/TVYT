import { Heart, Loader2, Maximize2, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import type { Track } from '../types/music';
import { formatTime } from '../utils/format';
import { TrackArtwork } from './TrackArtwork';

interface MiniPlayerProps {
  track: Track;
  isPlaying: boolean;
  buffering: boolean;
  currentTime: number;
  duration: number;
  isFavorite: boolean;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onToggleFavorite: () => void;
  onExpand: () => void;
  onSeek: (time: number) => void;
}

export function MiniPlayer({
  track,
  isPlaying,
  buffering,
  currentTime,
  duration,
  isFavorite,
  onTogglePlay,
  onNext,
  onPrev,
  onToggleFavorite,
  onExpand,
  onSeek,
}: MiniPlayerProps) {
  const effectiveDuration = duration || track.durationSec || 0;
  const progressPct =
    effectiveDuration > 0 ? Math.min(100, (currentTime / effectiveDuration) * 100) : 0;

  return (
    <div className="shrink-0 relative bg-[#121216]/95 backdrop-blur-xl border-t border-white/[0.08] px-4 lg:px-8 py-3 z-40">
      {/* Hairline Interactive Progress Bar on Top Edge */}
      <button
        type="button"
        aria-label="Cambiar posición de reproducción"
        onClick={(e) => {
          if (effectiveDuration <= 0) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          onSeek(ratio * effectiveDuration);
        }}
        className="absolute top-0 left-0 right-0 h-1.5 -translate-y-1/2 bg-white/[0.08] cursor-pointer group"
      >
        <div
          className="h-full bg-[#FF2D46] transition-[width] duration-300"
          style={{ width: `${progressPct}%` }}
        />
      </button>

      <div className="flex items-center justify-between gap-4">
        {/* Track Identity (click to expand Now Playing) */}
        <button
          type="button"
          data-tv-focus="true"
          onClick={onExpand}
          className="tv-focusable-subtle flex items-center gap-3.5 min-w-0 flex-1 max-w-md rounded-xl p-1 -ml-1 text-left cursor-pointer"
        >
          <TrackArtwork
            src={track.coverArt || track.thumbnail}
            videoId={track.coverArt ? undefined : track.id}
            alt={track.cleanTitle || track.title}
            className="w-12 h-12 rounded-lg shrink-0"
          />
          <div className="min-w-0">
            <div className="font-display font-semibold text-[15px] text-white truncate">
              {track.cleanTitle || track.title}
            </div>
            <div className="text-xs text-zinc-400 truncate mt-0.5">
              {track.artist}
              {track.album && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span>{track.album}</span>
                </>
              )}
              {!track.isLive && effectiveDuration > 0 && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="tabular-nums">
                    {formatTime(currentTime)} / {formatTime(effectiveDuration)}
                  </span>
                </>
              )}
            </div>
          </div>
        </button>

        {/* Playback Transport */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            data-tv-focus="true"
            onClick={onPrev}
            aria-label="Anterior"
            className="tv-focusable-subtle w-10 h-10 rounded-full flex items-center justify-center text-zinc-300 hover:text-white hover:bg-white/[0.08] cursor-pointer"
          >
            <SkipBack className="w-5 h-5" />
          </button>

          <button
            type="button"
            data-tv-focus="true"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
            className="tv-focusable-subtle w-12 h-12 rounded-full bg-white text-black hover:bg-zinc-200 flex items-center justify-center cursor-pointer"
          >
            {buffering ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : isPlaying ? (
              <Pause className="w-5 h-5 fill-current" />
            ) : (
              <Play className="w-5 h-5 fill-current ml-0.5" />
            )}
          </button>

          <button
            type="button"
            data-tv-focus="true"
            onClick={onNext}
            aria-label="Siguiente"
            className="tv-focusable-subtle w-10 h-10 rounded-full flex items-center justify-center text-zinc-300 hover:text-white hover:bg-white/[0.08] cursor-pointer"
          >
            <SkipForward className="w-5 h-5" />
          </button>
        </div>

        {/* Right Actions */}
        <div className="hidden sm:flex items-center justify-end gap-2 shrink-0 w-44">
          <button
            type="button"
            data-tv-focus="true"
            onClick={onToggleFavorite}
            aria-label={isFavorite ? 'Quitar de favoritos' : 'Añadir a favoritos'}
            className={`tv-focusable-subtle w-10 h-10 rounded-full flex items-center justify-center cursor-pointer ${
              isFavorite ? 'text-[#FF2D46]' : 'text-zinc-400 hover:text-white hover:bg-white/[0.08]'
            }`}
          >
            <Heart className={`w-[19px] h-[19px] ${isFavorite ? 'fill-current' : ''}`} />
          </button>

          <button
            type="button"
            data-tv-focus="true"
            onClick={onExpand}
            aria-label="Abrir reproductor completo"
            className="tv-focusable-subtle px-3 py-2 rounded-lg text-xs font-medium text-zinc-200 hover:text-white hover:bg-white/[0.08] flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Maximize2 className="w-4 h-4" />
            <span className="hidden lg:inline">Pantalla</span>
          </button>
        </div>
      </div>
    </div>
  );
}
