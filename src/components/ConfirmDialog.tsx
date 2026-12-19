import { AlertTriangle, X } from 'lucide-react';
import type { ReactNode } from 'react';

interface ConfirmDialogProps {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  children?: ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  title,
  description,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  destructive = false,
  busy = false,
  children,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/75 backdrop-blur-md p-6"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-tv-modal="true"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-[#141417] border border-white/[0.12] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            {destructive && (
              <span className="w-10 h-10 rounded-full bg-[#FF2D46]/15 text-[#FF2D46] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </span>
            )}
            <div>
              <h2 className="font-display font-semibold text-lg text-white leading-snug">
                {title}
              </h2>
              <p className="mt-1.5 text-sm text-zinc-400 leading-relaxed">{description}</p>
            </div>
          </div>
          <button
            type="button"
            data-tv-focus="true"
            disabled={busy}
            onClick={onCancel}
            aria-label="Cerrar"
            className="tv-focusable-subtle w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.14] disabled:opacity-40 text-zinc-300 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {children && <div className="mt-4">{children}</div>}

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            data-tv-focus="true"
            disabled={busy}
            onClick={onCancel}
            className="tv-focusable-subtle h-10 px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 text-sm font-medium text-zinc-200 cursor-pointer"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            data-tv-focus="true"
            disabled={busy}
            onClick={onConfirm}
            className={`tv-focusable-subtle h-10 px-5 rounded-xl text-sm font-semibold text-white disabled:opacity-50 cursor-pointer ${
              destructive
                ? 'bg-[#FF2D46] hover:bg-[#ff4259]'
                : 'bg-[#FF2D46] hover:bg-[#ff4259]'
            }`}
          >
            {busy ? 'Procesando...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
