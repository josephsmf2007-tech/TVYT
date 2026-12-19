import { useState } from 'react';
import { CheckCircle2, CloudUpload, Globe, Link2, Lock, X } from 'lucide-react';
import {
  exportPlaylistToYouTube,
  YouTubeApiError,
  type ExportProgress,
} from '../services/youtubeApi';
import type { Track, YouTubePlaylist, YouTubePlaylistPrivacy } from '../types/music';

interface ExportToYouTubeModalProps {
  accessToken: string;
  initialName: string;
  initialDescription?: string;
  tracks: Track[];
  onClose: () => void;
  onSuccess: (playlist: YouTubePlaylist, added: number, failed: number) => void;
  onAuthExpired: () => void;
}

const PRIVACY_OPTIONS: { id: YouTubePlaylistPrivacy; label: string; icon: typeof Lock }[] = [
  { id: 'private', label: 'Privada', icon: Lock },
  { id: 'unlisted', label: 'No listada', icon: Link2 },
  { id: 'public', label: 'Pública', icon: Globe },
];

export function ExportToYouTubeModal({
  accessToken,
  initialName,
  initialDescription = '',
  tracks,
  onClose,
  onSuccess,
  onAuthExpired,
}: ExportToYouTubeModalProps) {
  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState(initialDescription);
  const [privacy, setPrivacy] = useState<YouTubePlaylistPrivacy>('private');
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [doneResult, setDoneResult] = useState<{ added: number; failed: number } | null>(null);

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || exporting) return;
    setError(null);
    setExporting(true);
    setProgress({ done: 0, total: tracks.length, added: 0, failed: 0, currentTitle: '' });
    try {
      const result = await exportPlaylistToYouTube(
        accessToken,
        name.trim(),
        description.trim(),
        tracks,
        privacy,
        (next) => setProgress(next)
      );
      setDoneResult({ added: result.added, failed: result.failed });
      onSuccess(result.playlist, result.added, result.failed);
    } catch (err) {
      if (err instanceof YouTubeApiError && err.isAuthError) {
        onAuthExpired();
        onClose();
        return;
      }
      setError(
        err instanceof Error
          ? err.message
          : 'No pudimos exportar la playlist a YouTube.'
      );
    } finally {
      setExporting(false);
    }
  };

  const pct = progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/75 backdrop-blur-md p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Exportar playlist a YouTube"
      data-tv-modal="true"
      onClick={() => {
        if (!exporting) onClose();
      }}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-[#141417] border border-white/[0.12] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-white/[0.08]">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-full bg-[#FF2D46]/15 text-[#FF2D46] flex items-center justify-center shrink-0">
              {doneResult ? <CheckCircle2 className="w-5 h-5" /> : <CloudUpload className="w-5 h-5" />}
            </span>
            <div>
              <h2 className="font-display font-semibold text-lg text-white">
                {doneResult ? 'Playlist exportada' : 'Exportar a YouTube / YouTube Music'}
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5 tabular-nums">
                {tracks.length} {tracks.length === 1 ? 'canción' : 'canciones'} se crearán en tu cuenta de Google
              </p>
            </div>
          </div>
          <button
            type="button"
            data-tv-focus="true"
            disabled={exporting}
            onClick={onClose}
            aria-label="Cerrar"
            className="tv-focusable-subtle w-9 h-9 rounded-full bg-white/[0.06] hover:bg-white/[0.14] disabled:opacity-40 text-zinc-300 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {doneResult ? (
          <div className="pt-5">
            <p className="text-sm text-zinc-200 leading-relaxed">
              Se añadieron <strong className="text-white tabular-nums">{doneResult.added}</strong>{' '}
              {doneResult.added === 1 ? 'canción' : 'canciones'} a la nueva playlist{' '}
              <strong className="text-white">“{name.trim()}”</strong> en tu cuenta de YouTube y YouTube Music.
              {doneResult.failed > 0 && (
                <span className="block mt-1.5 text-zinc-400">
                  {doneResult.failed} {doneResult.failed === 1 ? 'canción no pudo' : 'canciones no pudieron'} ubicarse en YouTube.
                </span>
              )}
            </p>
            <div className="mt-6 flex justify-end">
              <button
                type="button"
                data-tv-focus="true"
                onClick={onClose}
                className="tv-focusable-subtle h-10 px-5 rounded-xl bg-[#FF2D46] hover:bg-[#ff4259] text-sm font-semibold text-white cursor-pointer"
              >
                Listo
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleConfirm} className="pt-5 flex flex-col gap-4">
            <label className="block">
              <span className="text-xs font-medium text-zinc-400">Nombre en YouTube</span>
              <input
                type="text"
                value={name}
                disabled={exporting}
                onChange={(e) => setName(e.target.value)}
                maxLength={120}
                required
                className="mt-1.5 w-full h-11 rounded-xl bg-white/[0.06] border border-white/[0.12] px-4 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/50 disabled:opacity-50"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-zinc-400">Descripción (opcional)</span>
              <input
                type="text"
                value={description}
                disabled={exporting}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Creada desde Sonido TV"
                maxLength={300}
                className="mt-1.5 w-full h-11 rounded-xl bg-white/[0.06] border border-white/[0.12] px-4 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/50 disabled:opacity-50"
              />
            </label>

            <div>
              <span className="text-xs font-medium text-zinc-400">Privacidad</span>
              <div className="mt-1.5 grid grid-cols-3 gap-2">
                {PRIVACY_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = privacy === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={exporting}
                      data-tv-focus="true"
                      onClick={() => setPrivacy(opt.id)}
                      className={`tv-focusable-subtle h-10 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                        active
                          ? 'bg-white text-black border-white'
                          : 'bg-white/[0.05] text-zinc-300 border-white/[0.08] hover:bg-white/[0.1]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {exporting && progress && (
              <div className="rounded-xl bg-white/[0.04] border border-white/[0.08] p-3.5">
                <div className="flex items-center justify-between text-xs text-zinc-300 mb-2">
                  <span className="truncate pr-2">
                    {progress.currentTitle ? `Añadiendo: ${progress.currentTitle}` : 'Creando playlist...'}
                  </span>
                  <span className="tabular-nums shrink-0">
                    {progress.done}/{progress.total}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-white/[0.1] overflow-hidden">
                  <div
                    className="h-full bg-[#FF2D46] transition-all duration-300"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            )}

            {error && (
              <p className="text-xs text-[#FF6B7D] bg-[#FF2D46]/10 border border-[#FF2D46]/25 rounded-xl px-3.5 py-2.5">
                {error}
              </p>
            )}

            <div className="mt-2 flex items-center justify-end gap-2.5">
              <button
                type="button"
                data-tv-focus="true"
                disabled={exporting}
                onClick={onClose}
                className="tv-focusable-subtle h-10 px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 text-sm font-medium text-zinc-200 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                data-tv-focus="true"
                disabled={exporting || !name.trim() || tracks.length === 0}
                className="tv-focusable-subtle h-10 px-5 rounded-xl bg-[#FF2D46] hover:bg-[#ff4259] disabled:opacity-50 text-sm font-semibold text-white cursor-pointer"
              >
                {exporting ? 'Exportando...' : `Crear y exportar (${tracks.length})`}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
