// Typed error for game rules. `code` is sent to the client as game:error { code }.
export class GameError extends Error {
  constructor(code, message = code) {
    super(message);
    this.name = 'GameError';
    this.code = code;
  }
}

export const GAME_ERRORS = Object.freeze({
  GAME_NOT_FOUND: 'GAME_NOT_FOUND',
  GAME_OVER: 'GAME_OVER',
  NOT_A_PLAYER: 'NOT_A_PLAYER',
  NOT_YOUR_TURN: 'NOT_YOUR_TURN',
  ILLEGAL_MOVE: 'ILLEGAL_MOVE',
  STALE_MOVE: 'STALE_MOVE',
  GAME_NOT_STARTED: 'GAME_NOT_STARTED',
  CANNOT_ABORT: 'CANNOT_ABORT',
  NO_DRAW_OFFER: 'NO_DRAW_OFFER',
  BAD_REQUEST: 'BAD_REQUEST',
  RATE_LIMITED: 'RATE_LIMITED',
});
