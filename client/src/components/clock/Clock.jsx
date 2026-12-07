// Displays a clock value computed by the parent from server data. Never drives game logic.
export function formatClock(ms) {
  const t = Math.max(0, ms);
  if (t < 10_000) return (t / 1000).toFixed(1);
  const total = Math.ceil(t / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export default function Clock({ ms, running }) {
  const low = ms < 10_000;
  return (
    <span
      aria-label={`Clock ${formatClock(ms)}`}
      className={`min-w-[88px] rounded-md px-3 py-1.5 text-right font-mono text-xl font-semibold tabular-nums transition ${
        running
          ? low
            ? 'bg-red-600 text-white'
            : 'bg-[#F5A524] text-black'
          : low
            ? 'bg-red-900/40 text-red-200'
            : 'bg-[#262421] text-neutral-300'
      }`}
    >
      {formatClock(ms)}
    </span>
  );
}
