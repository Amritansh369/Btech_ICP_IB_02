import {
  Area,
  AreaChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { evalToClampedCp } from '../../review/classify.js';
import { CLASSIFICATION_META } from './classificationMeta.js';

function EvalTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const pt = payload[0].payload;
  const meta = pt.classification ? CLASSIFICATION_META[pt.classification] : null;
  return (
    <div className="rounded bg-[#161512] border border-white/15 px-2.5 py-1.5 text-xs shadow-lg">
      <div className="font-mono font-semibold text-[#EEEED2]">
        Ply {pt.ply} {pt.san ? `· ${pt.san}` : '(Start)'}
      </div>
      <div className="text-neutral-300 font-mono">Eval: {pt.label}</div>
      {meta && (
        <div className="mt-0.5 font-semibold" style={{ color: meta.dotColor }}>
          {meta.symbol} {meta.label}
        </div>
      )}
    </div>
  );
}

export default function EvalGraph({ plies = [], activePly = 0, onSelectPly }) {
  const data = [
    {
      ply: 0,
      san: '',
      pawns: 0,
      label: '0.0',
      classification: null,
    },
    ...plies.map((p, idx) => {
      const cp = evalToClampedCp(p.evalAfter);
      const pawns = Number((cp / 100).toFixed(2));
      const label =
        p.evalAfter?.mate != null
          ? `M${p.evalAfter.mate}`
          : `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`;
      return {
        ply: idx + 1,
        san: p.san || p.played,
        pawns,
        label,
        classification: p.classification,
      };
    }),
  ];

  const handleClick = (state) => {
    const clickedPly = state?.activePayload?.[0]?.payload?.ply;
    if (typeof clickedPly === 'number') {
      onSelectPly?.(clickedPly);
    }
  };

  return (
    <div className="w-full h-44 rounded-lg bg-[#262421] border border-white/10 p-3">
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs font-semibold text-neutral-300">Evaluation Graph</span>
        <span className="text-[11px] text-neutral-400">Click a point to jump</span>
      </div>
      <ResponsiveContainer width="100%" height="85%">
        <AreaChart data={data} onClick={handleClick} margin={{ top: 6, right: 8, left: -24, bottom: 0 }}>
          <defs>
            <linearGradient id="evalFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#EEEED2" stopOpacity={0.65} />
              <stop offset="95%" stopColor="#EEEED2" stopOpacity={0.05} />
            </linearGradient>
          </defs>
          <XAxis dataKey="ply" tick={{ fill: '#9ca3af', fontSize: 10 }} tickLine={false} />
          <YAxis
            domain={[-10, 10]}
            ticks={[-10, -5, 0, 5, 10]}
            tick={{ fill: '#9ca3af', fontSize: 10 }}
            tickLine={false}
          />
          <ReferenceLine y={0} stroke="#525252" strokeDasharray="3 3" />
          <ReferenceLine x={activePly} stroke="#F5A524" strokeWidth={2} />
          <Tooltip content={<EvalTooltip />} />
          <Area
            type="monotone"
            dataKey="pawns"
            stroke="#F5A524"
            strokeWidth={2}
            fill="url(#evalFill)"
            isAnimationActive={false}
            activeDot={{ r: 5, fill: '#F5A524', stroke: '#161512', strokeWidth: 2 }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
