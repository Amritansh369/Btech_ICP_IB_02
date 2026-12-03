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
| C→S | game:join | { gameId } → game:state |
| C→S | game:move | { gameId, uci, promotion?, moveNo } |
| S→C | game:moved | { san, fen, clocks:{w,b}, turn, moveNo, serverTs } |
| S→C | game:error | { code: ILLEGAL_MOVE \| NOT_YOUR_TURN \| GAME_OVER } |
| C→S | game:resign / game:draw-offer / game:draw-accept / game:abort | — |
| S→C | game:over | { result, reason, ratingDelta:{w,b} } |
| S→C | opponent:status | { connected, since } |
| both | chat:message | { gameId, text } |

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
