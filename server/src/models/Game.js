import mongoose from 'mongoose';

// Schema follows the contract in docs/TEAM_PROMPTS.md (Member 2, phase 1).
// Member 2 owns this file: extend it, keep the field names.

const STATUSES = ['WAITING', 'ACTIVE', 'ABORTED', 'FINISHED', 'VOIDED'];
const REASONS = [
  'CHECKMATE',
  'RESIGN',
  'TIMEOUT',
  'STALEMATE',
  'THREEFOLD',
  'FIFTY_MOVE',
  'INSUFFICIENT',
  'AGREEMENT',
  'ABORT',
];

const moveSchema = new mongoose.Schema(
  {
    san: { type: String, required: true },
    uci: { type: String, required: true },
    fen: { type: String, required: true },
    moveNo: { type: Number, required: true }, // 1-based ply number
    ts: { type: Date, required: true }, // server time the move was accepted
  },
  { _id: false }
);

const gameSchema = new mongoose.Schema(
  {
    white: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    black: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    aiLevel: { type: Number, default: null },
    timeControl: { type: String, required: true }, // "3+2"
    category: { type: String, enum: ['bullet', 'blitz', 'rapid'], required: true },
    rated: { type: Boolean, default: true },
    mode: { type: String, enum: ['MATCHMAKING', 'CHALLENGE', 'AI'], default: 'MATCHMAKING' },
    status: { type: String, enum: STATUSES, default: 'WAITING', index: true },
    fen: { type: String, default: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1' },
    pgn: { type: String, default: '' },
    moves: { type: [moveSchema], default: [] },
    clocks: {
      w: { type: Number, required: true }, // ms left
      b: { type: Number, required: true },
    },
    incMs: { type: Number, default: 0 },
    lastMoveAt: { type: Date, default: null },
    turn: { type: String, enum: ['w', 'b'], default: 'w' },
    result: { type: String, enum: ['1-0', '0-1', '1/2-1/2', null], default: null },
    reason: { type: String, enum: [...REASONS, null], default: null },
    ratingBefore: {
      w: { type: Number, default: null },
      b: { type: Number, default: null },
    },
    ratingDelta: {
      w: { type: Number, default: 0 },
      b: { type: Number, default: 0 },
    },
    drawOfferBy: { type: String, enum: ['w', 'b', null], default: null },
    endedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

gameSchema.index({ white: 1, endedAt: -1 });
gameSchema.index({ black: 1, endedAt: -1 });

// Games the clock ticker must watch (used to rebuild state on boot).
gameSchema.statics.findLive = function findLive() {
  return this.find({ status: { $in: ['WAITING', 'ACTIVE'] } });
};

export const Game = mongoose.models.Game || mongoose.model('Game', gameSchema);
