import { useEffect, useState } from 'react';
import { Disc3 } from 'lucide-react';
import { isValidImageUrl } from '../utils/format';

interface TrackArtworkProps {
  src?: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
  highRes?: boolean;
  videoId?: string;
}

export function TrackArtwork({
  src,
  alt,
  className = '',
  fallbackLabel,
  highRes = false,
  videoId,
}: TrackArtworkProps) {
  const preferredSrc =
    highRes && videoId
      ? `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`
      : src;

  const [currentSrc, setCurrentSrc] = useState<string | undefined>(
    isValidImageUrl(preferredSrc) ? preferredSrc : undefined
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const next =
      highRes && videoId
        ? `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`
        : src;
    setCurrentSrc(isValidImageUrl(next) ? next : undefined);
    setFailed(false);
  }, [src, highRes, videoId]);

  const handleError = () => {
    // YouTube maxresdefault may not exist for older videos; fall back cleanly to hqdefault
    if (
      currentSrc &&
      videoId &&
      currentSrc.includes('maxresdefault.jpg')
    ) {
      setCurrentSrc(`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`);
      return;
    }
    setFailed(true);
  };

  if (!currentSrc || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#231418] via-[#17171c] to-[#0f0f12] text-zinc-400 select-none ${className}`}
        aria-label={alt}
      >
        <Disc3 className="w-8 h-8 opacity-45" strokeWidth={1.5} />
        {fallbackLabel && (
          <span className="mt-2 px-3 text-xs text-zinc-400 text-center line-clamp-1">
            {fallbackLabel}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={currentSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={handleError}
      loading="lazy"
      className={`object-cover bg-[#141417] ${className}`}
    />
  );
}
