export const AI_LEVELS = [
  {
    level: 1,
    label: 'Beginner',
    elo: 600,
    skill: 0,
    depth: 2,
    movetime: 150,
    delayMs: [500, 950],
  },
  {
    level: 2,
    label: 'Casual',
    elo: 850,
    skill: 2,
    depth: 4,
    movetime: 250,
    delayMs: [450, 850],
  },
  {
    level: 3,
    label: 'Novice',
    elo: 1100,
    skill: 5,
    depth: 6,
    movetime: 400,
    delayMs: [400, 750],
  },
  {
    level: 4,
    label: 'Intermediate',
    elo: 1350,
    skill: 8,
    depth: 8,
    movetime: 550,
    delayMs: [350, 650],
  },
  {
    level: 5,
    label: 'Club',
    elo: 1600,
    skill: 11,
    depth: 10,
    movetime: 750,
    delayMs: [250, 500],
  },
  {
    level: 6,
    label: 'Expert',
    elo: 1850,
    skill: 14,
    depth: 12,
    movetime: 1000,
    delayMs: [200, 400],
  },
  {
    level: 7,
    label: 'Master',
    elo: 2150,
    skill: 17,
    depth: 14,
    movetime: 1300,
    delayMs: [150, 300],
  },
  {
    level: 8,
    label: 'Grandmaster',
    elo: 2450,
    skill: 20,
    depth: 16,
    movetime: 1600,
    delayMs: [100, 220],
  },
];

export const AI_TIME_CONTROLS = [
  { value: '1+0', label: '1+0 Bullet', baseMs: 60_000, incMs: 0 },
  { value: '3+2', label: '3+2 Blitz', baseMs: 180_000, incMs: 2_000 },
  { value: '5+0', label: '5+0 Blitz', baseMs: 300_000, incMs: 0 },
  { value: '10+0', label: '10+0 Rapid', baseMs: 600_000, incMs: 0 },
];

export function getAiLevel(level) {
  return AI_LEVELS.find((item) => item.level === Number(level)) || AI_LEVELS[3];
}

export function getThinkDelayMs(levelConfig) {
  const [min, max] = levelConfig?.delayMs || [200, 400];
  return Math.floor(min + Math.random() * (max - min + 1));
}
