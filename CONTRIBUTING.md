# Team workflow

- Everyone commits from their **own** GitHub account. Commit history is checked.
- One branch per feature: `feature/auth`, `feature/realtime-game`, `feature/ai-review`, `feature/lobby-ui`.
- Commit messages follow Conventional Commits: `feat(auth): add JWT login`, `fix(clock): deduct increment after move`.
- Open a PR into `main`; one teammate reviews before merge.
- Add every important AI prompt to `PROMPTS.md` as you go.
- Never commit `.env`. Update `.env.example` whenever a new variable is added.

## Ownership (4 members)

| Member | Role | Owns |
|---|---|---|
| Member 1 | Realtime lead | Socket auth, game handlers, per-game lock, server clocks, reconnection, spectating |
| Member 2 | Game logic | Matchmaking queue, end-condition detection, Elo + transactions, AI game saving, admin APIs |
| Member 3 | Frontend lead | Board UX, clocks UI, game room, lobby, profile, sounds, mobile layout |
| Member 4 | Analysis / AI | Stockfish worker, Play vs AI, review page, classification + accuracy, AI coach |
| Everyone | — | Edge cases, seed data, README, demo video |
