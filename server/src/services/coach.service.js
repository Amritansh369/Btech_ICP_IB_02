import { Chess } from 'chess.js';
import { AppError } from '../utils/appError.js';

const MAX_WORDS = 80;
const MAX_CACHE_SIZE = 1000;
const UCI_RE = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/;

const coachCache = new Map();

export function clearCoachCache() {
  coachCache.clear();
}

function cacheKey(fenBefore, played) {
  return `${fenBefore}::${played}`;
}

function setCache(key, value) {
  if (coachCache.size >= MAX_CACHE_SIZE) {
    const oldest = coachCache.keys().next().value;
    coachCache.delete(oldest);
  }
  coachCache.set(key, value);
}

function applyUciOrSan(chess, moveStr) {
  const m = UCI_RE.exec(moveStr);
  if (m) {
    return chess.move({ from: m[1], to: m[2], promotion: m[3] || undefined });
  }
  return chess.move(moveStr);
}

export function resolveSanContext({ fenBefore, played, best, pv }) {
  let baseChess;
  try {
    baseChess = new Chess(fenBefore);
  } catch {
    throw new AppError(400, 'INVALID_FEN', 'Invalid fenBefore');
  }

  let playedSan = played;
  try {
    const c = new Chess(fenBefore);
    const m = applyUciOrSan(c, played);
    if (m?.san) playedSan = m.san;
  } catch {
    throw new AppError(400, 'INVALID_MOVE', 'Invalid played move for fenBefore');
  }

  let bestSan = best;
  try {
    const c = new Chess(fenBefore);
    const m = applyUciOrSan(c, best);
    if (m?.san) bestSan = m.san;
  } catch {
    // keep raw best string if not directly applicable
  }

  const pvSan = [];
  const pvChess = new Chess(fenBefore);
  for (const mv of pv) {
    try {
      const m = applyUciOrSan(pvChess, mv);
      if (!m?.san) break;
      pvSan.push(m.san);
    } catch {
      break;
    }
  }
  if (pvSan.length === 0 && bestSan) {
    pvSan.push(bestSan);
  }

  const allowedSans = new Set();
  const allowedSquares = new Set();
  const registerSan = (san) => {
    if (!san) return;
    const clean = san.replace(/[+#!?]+$/g, '');
    allowedSans.add(clean);
    const sqMatch = clean.match(/([a-h][1-8])(?:=[QRBN])?$/);
    if (sqMatch) allowedSquares.add(sqMatch[1]);
  };

  registerSan(playedSan);
  registerSan(bestSan);
  for (const s of pvSan) registerSan(s);

  return {
    turn: baseChess.turn() === 'w' ? 'White' : 'Black',
    playedSan,
    bestSan,
    pvSan,
    allowedSans,
    allowedSquares,
  };
}

function formatEval(evalVal) {
  if (typeof evalVal === 'number') {
    const pawns = evalVal / 100;
    return `${pawns >= 0 ? '+' : ''}${pawns.toFixed(2)}`;
  }
  if (evalVal?.mate != null) {
    return evalVal.mate > 0 ? `Mate in ${evalVal.mate}` : `Mated in ${Math.abs(evalVal.mate)}`;
  }
  const cp = Number(evalVal?.cp ?? 0);
  const pawns = cp / 100;
  return `${pawns >= 0 ? '+' : ''}${pawns.toFixed(2)}`;
}

export function extractCandidateMoves(text) {
  const candidates = [];
  const patterns = [
    /\bO-O-O\b/g,
    /\bO-O\b/g,
    /\b[KQRBN][a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?/g,
    /\b[a-h]x[a-h][1-8](?:=[QRBN])?[+#]?/g,
    /\b[a-h][1-8]=[QRBN][+#]?/g,
    /\b[a-h][1-8][+#]?/g,
  ];

  for (const re of patterns) {
    let match;
    while ((match = re.exec(text)) !== null) {
      candidates.push(match[0]);
    }
  }
  return candidates;
}

export function validateCoachReply(text, { allowedSans, allowedSquares }) {
  if (typeof text !== 'string') {
    return { valid: false, reason: 'Empty reply' };
  }
  const trimmed = text.trim();
  if (!trimmed) {
    return { valid: false, reason: 'Empty reply' };
  }

  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length > MAX_WORDS) {
    return { valid: false, reason: `Exceeds ${MAX_WORDS} words (${words.length})` };
  }

  const candidates = extractCandidateMoves(trimmed);
  for (const token of candidates) {
    const clean = token.replace(/[+#!?.,;:)'"]+$/g, '');
    if (allowedSans.has(clean)) continue;
    // Allow referencing destination squares already involved in the PV or played move
    if (/^[a-h][1-8]$/.test(clean) && allowedSquares?.has(clean)) continue;
    return { valid: false, reason: `Move not in PV: ${clean}` };
  }

  return { valid: true, text: trimmed };
}

export function buildFallbackExplanation({ playedSan, bestSan, pvSan, evalBefore, evalAfter }) {
  const line = pvSan.slice(0, 4).join(' ');
  const beforeStr = formatEval(evalBefore);
  const afterStr = formatEval(evalAfter);
  const msg = `${playedSan} worsens the evaluation from ${beforeStr} to ${afterStr}. ${bestSan} was stronger, leading to the continuation ${line || bestSan}, keeping better control and piece coordination.`;
  const words = msg.split(/\s+/);
  return words.slice(0, MAX_WORDS).join(' ');
}

function buildSystemPrompt() {
  return [
    'You are a concise chess coach explaining a move to an intermediate player.',
    'STRICT RULES:',
    '1. Write at most 80 words in plain, clear language.',
    '2. Explain why the played move is worse and what the best move achieves.',
    '3. ONLY mention chess moves that appear in the provided played move, best move, or PV.',
    '4. Never invent or mention any move outside the PV.',
  ].join('\n');
}

function buildUserPrompt({ fenBefore, turn, playedSan, bestSan, pvSan, evalBefore, evalAfter }) {
  return [
    `FEN before move: ${fenBefore}`,
    `Side to move: ${turn}`,
    `Played move: ${playedSan}`,
    `Best move: ${bestSan}`,
    `Engine PV (SAN): ${pvSan.join(' ')}`,
    `Evaluation before (White POV): ${formatEval(evalBefore)}`,
    `Evaluation after (White POV): ${formatEval(evalAfter)}`,
    'Explain why the played move is worse than the best move in <= 80 words without mentioning moves outside the PV.',
  ].join('\n');
}

async function defaultCallLlm({ systemPrompt, userPrompt }) {
  const apiKey = process.env.AI_API_KEY?.trim();
  if (!apiKey) return null;

  const isGemini = apiKey.startsWith('AIza');
  if (isGemini) {
    const model = process.env.AI_MODEL || 'gemini-2.0-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(12_000),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: { maxOutputTokens: 180, temperature: 0.3 },
      }),
    });
    if (!res.ok) throw new Error(`LLM HTTP ${res.status}`);
    const data = await res.json();
    return data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
  }

  const isGroq = apiKey.startsWith('gsk_');
  const endpoint = isGroq
    ? 'https://api.groq.com/openai/v1/chat/completions'
    : 'https://api.openai.com/v1/chat/completions';
  const model = process.env.AI_MODEL || (isGroq ? 'llama-3.3-70b-versatile' : 'gpt-4o-mini');

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    signal: AbortSignal.timeout(12_000),
    body: JSON.stringify({
      model,
      max_tokens: 180,
      temperature: 0.3,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });
  if (!res.ok) throw new Error(`LLM HTTP ${res.status}`);
  const data = await res.json();
  return data?.choices?.[0]?.message?.content?.trim() || null;
}

export async function explainMove(input, { callLlm = defaultCallLlm } = {}) {
  const { fenBefore, played, best, pv, evalBefore, evalAfter } = input;
  const key = cacheKey(fenBefore, played);
  if (coachCache.has(key)) {
    return { explanation: coachCache.get(key), cached: true };
  }

  const ctx = resolveSanContext({ fenBefore, played, best, pv });
  const systemPrompt = buildSystemPrompt();
  const basePrompt = buildUserPrompt({ fenBefore, ...ctx, evalBefore, evalAfter });

  let reply = null;
  let lastReason = null;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const userPrompt =
      attempt === 0
        ? basePrompt
        : `${basePrompt}\n\nPrevious draft violated rules (${lastReason}). Rewrite in <= 80 words using ONLY moves from: ${ctx.pvSan.join(' ')} and ${ctx.playedSan}.`;

    try {
      const candidate = await callLlm({ systemPrompt, userPrompt });
      if (!candidate) break;
      const check = validateCoachReply(candidate, ctx);
      if (check.valid) {
        reply = check.text;
        break;
      }
      lastReason = check.reason;
    } catch {
      break;
    }
  }

  const explanation = reply || buildFallbackExplanation({ ...ctx, evalBefore, evalAfter });
  setCache(key, explanation);
  return { explanation, cached: false };
}
