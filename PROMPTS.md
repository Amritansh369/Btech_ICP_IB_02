# PROMPTS.md

The 10–20 most important prompts the team used, in order.

| # | Author | Prompt (summary or full) | What it produced |
|---|---|---|---|
| 1 | brijesh0006 | Implement Stockfish WASM worker (`stockfish.worker.js` with queue, stop, White-POV eval normalisation), `useEngine()` hook, `aiLevels.js` (levels 1–8), and `/play/ai` page with local `chess.js` + `react-chessboard`. | `client/src/workers/stockfish.worker.js`, `uciParser.js`, `useEngine.js`, `aiLevels.js`, `PlayAI.jsx`, and `engine.test.js` |
| 2 | brijesh0006 | Build Game Review core (`analyseGame.js` with progress & cancellation, `classify.js` thresholds + mate handling, `accuracy.js` Lichess win% formula) and `GET`/`POST /api/v1/games/:id/analysis` caching endpoints. | `client/src/review/{analyseGame,classify,accuracy}.js`, `client/tests/review.test.js`, `server/src/services/analysis.service.js`, and `server/tests/analysis.test.js` |
