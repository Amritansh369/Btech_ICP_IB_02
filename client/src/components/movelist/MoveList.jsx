import { useEffect, useMemo, useRef } from 'react';
import { CLASSIFICATION_META } from '../review/classificationMeta.js';

export default function MoveList({ moves = [], activePly = 0, onSelectPly }) {
  const activeRef = useRef(null);

  useEffect(() => {
    activeRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }, [activePly]);

  const pairs = useMemo(() => {
    const out = [];
    for (let i = 0; i < moves.length; i += 2) {
      out.push({
        moveNumber: i / 2 + 1,
        white: moves[i] ? { ...moves[i], ply: i + 1 } : null,
        black: moves[i + 1] ? { ...moves[i + 1], ply: i + 2 } : null,
      });
    }
    return out;
  }, [moves]);

  if (pairs.length === 0) {
    return <p className="text-xs text-neutral-500">No moves recorded yet.</p>;
  }

  const renderMoveBtn = (item) => {
    if (!item) return <span />;
    const isActive = activePly === item.ply;
    const meta = item.classification ? CLASSIFICATION_META[item.classification] : null;
    return (
      <button
        key={item.ply}
        ref={isActive ? activeRef : undefined}
        type="button"
        onClick={() => onSelectPly?.(item.ply)}
        aria-label={`Ply ${item.ply}: ${item.san}${meta ? `, ${meta.label}` : ''}`}
        className={`flex items-center justify-between gap-1 rounded px-2 py-1 text-left font-mono text-sm transition ${
          isActive
            ? 'bg-[#F5A524]/25 text-[#F5A524] ring-1 ring-[#F5A524]/50'
            : 'text-neutral-200 hover:bg-white/5'
        }`}
      >
        <span className="truncate">{item.san}</span>
        {meta && (
          <span
            title={meta.label}
            className={`inline-flex items-center rounded border px-1 text-[10px] font-semibold ${meta.badgeClass}`}
          >
            {meta.symbol}
          </span>
        )}
      </button>
    );
  };

  return (
    <div
      className="max-h-72 overflow-y-auto grid grid-cols-[2.25rem_1fr_1fr] gap-1 pr-1"
      role="list"
      aria-label="Chess move list"
    >
      {pairs.map((pair) => (
        <div key={pair.moveNumber} className="contents" role="listitem">
          <span className="self-center text-xs font-mono text-neutral-500">
            {pair.moveNumber}.
          </span>
          {renderMoveBtn(pair.white)}
          {renderMoveBtn(pair.black)}
        </div>
      ))}
    </div>
  );
}
