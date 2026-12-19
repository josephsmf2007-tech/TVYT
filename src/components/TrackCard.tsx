import { Heart, ListPlus, Play } from 'lucide-react';
import type { Track } from '../types/music';
import { TrackArtwork } from './TrackArtwork';

interface TrackCardProps {
  track: Track;
  isCurrent?: boolean;
  isFavorite: boolean;
  onPlay: (track: Track) => void;
  onToggleFavorite: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
  className?: string;
}

export function TrackCard({
  track,
  isCurrent = false,
  isFavorite,
  onPlay,
  onToggleFavorite,
  onAddToPlaylist,
  className = '',
}: TrackCardProps) {
  const displayTitle = track.cleanTitle || track.title;
  const artSrc = track.coverArt || track.thumbnail;

  return (
    <article className={`group flex flex-col ${className}`}>
      <div className="relative">
        <button
          type="button"
          data-tv-focus="true"
          onClick={() => onPlay(track)}
          className={`tv-focusable relative block w-full aspect-square rounded-2xl overflow-hidden bg-[#141417] text-left cursor-pointer border border-white/[0.06] ${
            isCurrent ? 'ring-2 ring-[#FF2D46]' : ''
          }`}
          aria-label={`Reproducir ${displayTitle} de ${track.artist}`}
        >
          <TrackArtwork
            src={artSrc}
            videoId={track.coverArt ? undefined : track.id}
            alt={displayTitle}
            fallbackLabel={track.artist}
            className="w-full h-full transition-transform duration-300 group-hover:scale-105"
          />

          {/* Subtle bottom contrast scrim */}
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent opacity-60 group-hover:opacity-95 transition-opacity" />

          {/* Center play affordance on hover */}
          <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
            <span className="w-12 h-12 rounded-full bg-[#FF2D46] text-white flex items-center justify-center shadow-xl">
              <Play className="w-5 h-5 fill-current ml-0.5" />
            </span>
          </div>

          {/* Unboxed clean duration */}
          <span className="absolute bottom-2.5 right-3 text-xs font-medium text-white tabular-nums drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]">
            {track.isLive ? 'En vivo' : track.duration}
          </span>
        </button>

        {/* Quick actions visible on hover/focus */}
        <div className="absolute top-2.5 right-2.5 flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity z-10">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite(track);
            }}
            aria-label={isFavorite ? 'Quitar de favoritos' : 'Añadir a favoritos'}
            className={`w-8 h-8 rounded-full bg-black/75 backdrop-blur-md flex items-center justify-center transition-colors cursor-pointer ${
              isFavorite ? 'text-[#FF2D46]' : 'text-white hover:bg-black/95'
            }`}
          >
            <Heart className={`w-4 h-4 ${isFavorite ? 'fill-current' : ''}`} />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onAddToPlaylist(track);
            }}
            aria-label="Añadir a playlist"
            className="w-8 h-8 rounded-full bg-black/75 backdrop-blur-md text-white hover:bg-black/95 flex items-center justify-center transition-colors cursor-pointer"
          >
            <ListPlus className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Zero-pill clean typography metadata */}
      <div className="mt-3 px-0.5 min-w-0">
        <h3
          className={`font-display font-semibold text-[15px] leading-snug line-clamp-1 ${
            isCurrent ? 'text-[#FF2D46]' : 'text-zinc-100'
          }`}
        >
          {displayTitle}
        </h3>
        <p className="mt-0.5 text-[13px] text-zinc-400 truncate">
          {track.artist}
          {track.variantLabel && (
            <>
              <span aria-hidden="true"> · </span>
              <span className="text-zinc-200 font-medium">{track.variantLabel}</span>
            </>
          )}
          {!track.variantLabel && track.releaseType && (
            <>
              <span aria-hidden="true"> · </span>
              <span>{track.releaseType}</span>
            </>
          )}
          {track.releaseYear && (
            <>
              <span aria-hidden="true"> · </span>
              <span className="tabular-nums">{track.releaseYear}</span>
            </>
          )}
        </p>
      </div>
    </article>
  );
}
