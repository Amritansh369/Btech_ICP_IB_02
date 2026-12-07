export const CLASSIFICATION_META = {
  Best: {
    label: 'Best',
    symbol: '★',
    badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
    dotColor: '#10b981',
  },
  Excellent: {
    label: 'Excellent',
    symbol: '!',
    badgeClass: 'bg-teal-500/20 text-teal-300 border-teal-500/40',
    dotColor: '#14b8a6',
  },
  Good: {
    label: 'Good',
    symbol: '✓',
    badgeClass: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
    dotColor: '#38bdf8',
  },
  Inaccuracy: {
    label: 'Inaccuracy',
    symbol: '?!',
    badgeClass: 'bg-[#F5A524]/20 text-[#F5A524] border-[#F5A524]/40',
    dotColor: '#F5A524',
  },
  Mistake: {
    label: 'Mistake',
    symbol: '?',
    badgeClass: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
    dotColor: '#f97316',
  },
  Blunder: {
    label: 'Blunder',
    symbol: '??',
    badgeClass: 'bg-[#E5484D]/20 text-[#E5484D] border-[#E5484D]/40',
    dotColor: '#E5484D',
  },
};

export const CLASSIFICATION_ORDER = [
  'Best',
  'Excellent',
  'Good',
  'Inaccuracy',
  'Mistake',
  'Blunder',
];
