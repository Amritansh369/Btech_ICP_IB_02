# SPEC — Gambit Arena (PS 02: Online Chess Arena, AI Based)

Paste this file into every AI session for context.

## Stack
React (Vite) + Tailwind + react-chessboard + chess.js + Zustand + Recharts · Node/Express + Socket.io + Mongoose + zod · Stockfish WASM in a Web Worker · MongoDB Atlas · Render (server) + Vercel (client).

## Core principle
**The server is the referee.** Client only proposes moves. Server validates (chess.js), owns clocks (server timestamps only), detects every game end, updates ratings in a MongoDB transaction. `applyMove()` in `game.service.js` is the only code path that changes a game.

## Collections
users · games · analyses · ratinghistory · challenges · reports · chats (fields per PS section 11).

## Game status machine
WAITING → ACTIVE (first White move) · WAITING → ABORTED (no move in 20 s) · ACTIVE → FINISHED · FINISHED → VOIDED (admin, revert deltas).

## Socket events
| Dir | Event | Payload |
|---|---|---|
| C→S | queue:join / queue:leave | { timeControl: "3+2", rated } |
| S→C | match:found | { gameId, colour, opponent } |
| C→S | game:join | { gameId } → game:state (also used to reconnect; works for spectators) |
| S→C | game:state | full state + { you: 'w'\|'b'\|'spectator', presence:{w,b}, spectators, chat[], serverTs } |
| C→S | game:leave | { gameId } |
| C→S | game:move | { gameId, uci, promotion?, moveNo } — moveNo = 1-based ply being played (moves.length + 1) |
| S→C | game:moved | { gameId, san, uci, fen, clocks:{w,b}, turn, moveNo, serverTs } |
| S→C | game:error | { gameId, code: ILLEGAL_MOVE \| NOT_YOUR_TURN \| GAME_OVER \| STALE_MOVE \| NOT_A_PLAYER \| GAME_NOT_FOUND \| GAME_NOT_STARTED \| CANNOT_ABORT \| NO_DRAW_OFFER \| BAD_REQUEST \| RATE_LIMITED } |
| C→S | game:resign / game:draw-offer / game:draw-accept / game:draw-decline / game:abort | { gameId } |
| S→C | game:draw-offered / game:draw-declined | { gameId, by: 'w'\|'b' } |
| S→C | game:over | { gameId, result, reason, ratingDelta:{w,b} } |
| S→C | opponent:status | { gameId, colour, connected, since } |
| S→C | game:spectators | { gameId, count } |
| both | chat:message | C→S { gameId, text } · S→C { gameId, userId, colour, text, ts } (players only, 5 msgs / 10 s) |

Every C→S event accepts an optional ack callback that receives `{ ok: true }` or `{ ok: false, code }`.

## Ratings
Elo, flat **K = 32** (documented choice). expected = 1/(1+10^((Rb−Ra)/400)); delta = round(K·(score−expected)). Categories: bullet (1+0), blitz (3+2, 5+0), rapid (10+0).

## Matchmaking
Band ±100, widens by 50 every 10 s (max ±400 at 60 s, then offer "Play AI").

## Clocks
elapsed = now − lastMoveAt; timeLeft −= elapsed; if ≤ 0 → TIMEOUT (draw if winner has insufficient material); else += incMs. Ticker scans ACTIVE games every 250 ms.

## Review
Depth 12–14 per ply, cached in `analyses`. Classification by eval loss (pawns): Best ≤0.05, Excellent ≤0.2, Good ≤0.5, Inaccuracy ≤1.0, Mistake ≤2.0, Blunder >2.0. Lichess-style accuracy formula (PS section 12).

## AI coach
Input only {fenBefore, played, best, pv, evalBefore, evalAfter}. ≤ 80 words, never mention moves outside the PV.
