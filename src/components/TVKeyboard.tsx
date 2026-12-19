import { Delete, CornerDownLeft, Space } from 'lucide-react';

interface TVKeyboardProps {
  onType: (char: string) => void;
  onBackspace: () => void;
  onClear: () => void;
  onSubmit: () => void;
}

const ROWS = [
  ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'],
  ['K', 'L', 'M', 'N', 'Ñ', 'O', 'P', 'Q', 'R', 'S'],
  ['T', 'U', 'V', 'W', 'X', 'Y', 'Z', '0', '1', '2'],
  ['3', '4', '5', '6', '7', '8', '9', '-', '&', '\''],
];

export function TVKeyboard({ onType, onBackspace, onClear, onSubmit }: TVKeyboardProps) {
  return (
    <div className="bg-[#141417] border border-white/[0.08] rounded-2xl p-4 select-none">
      <div className="flex flex-col gap-2">
        {ROWS.map((row, rowIdx) => (
          <div key={rowIdx} className="grid grid-cols-10 gap-1.5">
            {row.map((key) => (
              <button
                key={key}
                type="button"
                data-tv-focus="true"
                onClick={() => onType(key.toLowerCase())}
                className="tv-focusable-subtle h-11 rounded-lg bg-white/[0.05] hover:bg-white/[0.14] text-sm font-semibold text-zinc-100 flex items-center justify-center cursor-pointer"
              >
                {key}
              </button>
            ))}
          </div>
        ))}

        {/* Control row */}
        <div className="grid grid-cols-10 gap-1.5 mt-1">
          <button
            type="button"
            data-tv-focus="true"
            onClick={() => onType(' ')}
            className="tv-focusable-subtle col-span-4 h-11 rounded-lg bg-white/[0.06] hover:bg-white/[0.15] text-xs font-medium text-zinc-200 flex items-center justify-center gap-2 cursor-pointer"
          >
            <Space className="w-4 h-4" />
            <span>Espacio</span>
          </button>

          <button
            type="button"
            data-tv-focus="true"
            onClick={onBackspace}
            className="tv-focusable-subtle col-span-2 h-11 rounded-lg bg-white/[0.06] hover:bg-white/[0.15] text-xs font-medium text-zinc-200 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Delete className="w-4 h-4" />
            <span>Borrar</span>
          </button>

          <button
            type="button"
            data-tv-focus="true"
            onClick={onClear}
            className="tv-focusable-subtle col-span-2 h-11 rounded-lg bg-white/[0.06] hover:bg-white/[0.15] text-xs font-medium text-zinc-200 flex items-center justify-center cursor-pointer"
          >
            Limpiar
          </button>

          <button
            type="button"
            data-tv-focus="true"
            onClick={onSubmit}
            className="tv-focusable-subtle col-span-2 h-11 rounded-lg bg-[#FF2D46] hover:bg-[#ff4259] text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <CornerDownLeft className="w-4 h-4" />
            <span>Buscar</span>
          </button>
        </div>
      </div>
    </div>
  );
}
