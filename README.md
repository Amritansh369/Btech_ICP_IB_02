# Gambit Arena — PS 02 | Team <Team Name>

Real-time rated chess against humans or an adaptive AI, with an engine-backed Game Review and an AI coach that explains your blunders.

## Team
| Name | Roll No. | GitHub | Primary responsibility |
|------|----------|--------|------------------------|
| | | | Realtime lead |
| | | | Game logic |
| | | | Frontend lead |
| | | | Analysis / AI |

## Live Links
- Frontend: https://...
- Backend : https://...
- Demo video: https://...

## Tech Stack
React (Vite), Tailwind, react-chessboard, chess.js, Zustand, Recharts, howler, Stockfish (WASM, Web Worker), Node.js, Express, Socket.io, MongoDB + Mongoose, zod, JWT, bcrypt, helmet.

## Features
- [ ] AUTH-1 JWT auth (REST + socket)
- [ ] PLAY-1 Matchmaking with widening rating band
- [ ] PLAY-2 Server-validated moves
- [ ] PLAY-3 Server-owned clocks + timeout
- [ ] PLAY-4 All game-end conditions
- [ ] PLAY-5 Reconnection with full state restore
- [ ] AI-1 / AI-2 Play vs AI (6+ levels, Web Worker)
- [ ] RATE-1 Elo per category + history
- [ ] REV-1 Game Review (eval graph, classification, accuracy)
- [ ] PROF-1 Profile + PGN export

## Architecture
See `SPEC.md`.

## Local Setup
1. `git clone <repo-url> && cd gambit-arena`
2. `cd server && npm install && cp .env.example .env` (fill values)
3. `npm run seed && npm run dev`
4. `cd ../client && npm install && cp .env.example .env && npm run dev`

## Test Credentials
- admin@demo.com / Admin@123 (role: admin)
- riya@demo.com / Player@123 (role: player)
- kabir@demo.com / Player@123 (role: player)

## API Documentation
See `docs/` (Postman collection) and the socket event table in `SPEC.md`.

## Known Limitations
TBD
