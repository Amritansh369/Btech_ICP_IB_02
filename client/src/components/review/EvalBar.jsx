import { winPct } from '../../review/accuracy.js';
import { evalToClampedCp } from '../../review/classify.js';

function formatEvalLabel(evalVal) {
  if (!evalVal) return '0.0';
  if (evalVal.mate != null && evalVal.mate !== 0) {
    return `M${Math.abs(evalVal.mate)}`;
  }
  const pawns = (evalVal.cp ?? 0) / 100;
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`;
}

export default function EvalBar({ evalVal, orientation = 'white' }) {
  const whitePct =
    evalVal?.mate != null && evalVal.mate !== 0
      ? evalVal.mate > 0
        ? 100
        : 0
      : Math.max(4, Math.min(96, winPct(evalToClampedCp(evalVal))));

  const flipped = orientation === 'black' || orientation === 'b';
  const label = formatEvalLabel(evalVal);
  const whiteWinning =
    evalVal?.mate != null ? evalVal.mate > 0 : (evalVal?.cp ?? 0) >= 0;

  return (
    <div
      className="relative flex flex-col w-8 h-full min-h-[320px] rounded-md overflow-hidden border border-white/15 bg-[#2d2b28] select-none"
      aria-label={`Position evaluation ${label}`}
    >
      {flipped ? (
        <>
          <div
            className="w-full bg-[#EEEED2] transition-all duration-300"
            style={{ height: `${whitePct}%` }}
          />
          <div className="flex-1 bg-[#262421]" />
        </>
      ) : (
        <>
          <div className="flex-1 bg-[#262421]" />
          <div
            className="w-full bg-[#EEEED2] transition-all duration-300"
            style={{ height: `${whitePct}%` }}
          />
        </>
      )}
      <span
        className={`absolute left-0 right-0 text-center text-[10px] font-mono font-bold px-0.5 ${
          whiteWinning
            ? flipped
              ? 'top-1 text-[#161512]'
              : 'bottom-1 text-[#161512]'
            : flipped
              ? 'bottom-1 text-[#EEEED2]'
              : 'top-1 text-[#EEEED2]'
        }`}
      >
        {label}
      </span>
    </div>
  );
}
