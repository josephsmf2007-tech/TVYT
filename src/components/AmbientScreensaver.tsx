import { useEffect, useState } from 'react';
import { Music, Pause, Play } from 'lucide-react';
import type { LyricLine, Track } from '../types/music';
import { formatClock } from '../utils/format';
import { TrackArtwork } from './TrackArtwork';

interface AmbientScreensaverProps {
  track: Track;
  isPlaying: boolean;
  currentTime: number;
  syncedLyrics: LyricLine[];
  onDismiss: () => void;
  onTogglePlay: () => void;
}

export function AmbientScreensaver({
  track,
  isPlaying,
  currentTime,
  syncedLyrics,
  onDismiss,
  onTogglePlay,
}: AmbientScreensaverProps) {
  const [clock, setClock] = useState(() => formatClock(new Date()));

  useEffect(() => {
    const timer = window.setInterval(() => setClock(formatClock(new Date())), 10000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === ' ') {
        event.preventDefault();
        onTogglePlay();
        return;
      }
      event.preventDefault();
      onDismiss();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onDismiss, onTogglePlay]);

  let activeLyric: LyricLine | null = null;
  if (syncedLyrics.length > 0) {
    for (let i = syncedLyrics.length - 1; i >= 0; i--) {
      if (currentTime >= syncedLyrics[i].timeSec - 0.25) {
        activeLyric = syncedLyrics[i];
        break;
      }
    }
  }

  return (
    <div
      className="fixed inset-0 z-[70] bg-[#050507] overflow-hidden cursor-pointer select-none"
      onClick={onDismiss}
      role="dialog"
      aria-label="Modo ambiente"
    >
      {/* Atmospheric blurred artwork backdrop */}
      <div className="absolute inset-0 scale-125 opacity-40 blur-3xl">
        <TrackArtwork
          src={track.coverArt || track.thumbnail}
          videoId={track.coverArt ? undefined : track.id}
          alt=""
          highRes={!track.coverArt}
          className="w-full h-full"
        />
      </div>
      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/75" />

      {/* Top right huge crisp clock */}
      <div className="absolute top-12 right-14 text-right">
        <div className="font-display font-medium text-6xl lg:text-7xl tracking-tight text-white/90 tabular-nums">
          {clock}
        </div>
      </div>

      {/* Gentle drifting album + metadata (burn-in safe) */}
      <div className="relative z-10 h-full flex flex-col justify-end p-14 lg:p-20 ambient-drift">
        {activeLyric && (
          activeLyric.isInstrumental || activeLyric.text.trim() === '♪' ? (
            <div className="mb-10 text-white/80" aria-label="Parte instrumental">
              <Music className="w-10 h-10 lg:w-12 lg:h-12 animate-pulse" />
            </div>
          ) : (
            <p className="font-display font-semibold text-3xl lg:text-5xl leading-tight text-white/95 max-w-4xl mb-10 text-balance">
              {activeLyric.text}
            </p>
          )
        )}

        <div className="flex items-end gap-8">
          <TrackArtwork
            src={track.coverArt || track.thumbnail}
            videoId={track.coverArt ? undefined : track.id}
            alt={track.cleanTitle || track.title}
            highRes={!track.coverArt}
            className="w-36 h-36 lg:w-48 lg:h-48 rounded-2xl shadow-2xl shrink-0 border border-white/[0.1]"
          />
          <div className="min-w-0 pb-2">
            {(track.releaseType || track.album) && (
              <p className="text-sm text-zinc-300/90 mb-1.5">
                {[track.releaseType, track.album, track.releaseYear].filter(Boolean).join(' · ')}
              </p>
            )}
            <h2 className="font-display font-bold text-3xl lg:text-5xl text-white tracking-tight line-clamp-2">
              {track.cleanTitle || track.title}
            </h2>
            <p className="mt-2 text-lg lg:text-2xl text-zinc-300 truncate">{track.artist}</p>
            <div className="mt-5 flex items-center gap-3 text-sm text-zinc-400">
              {isPlaying ? <Play className="w-4 h-4 fill-current text-[#FF2D46]" /> : <Pause className="w-4 h-4" />}
              <span>{isPlaying ? 'Reproduciendo' : 'En pausa'}</span>
              <span aria-hidden="true">·</span>
              <span>Pulsa cualquier botón para volver</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
