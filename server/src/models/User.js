import mongoose from 'mongoose';

const wdlSchema = new mongoose.Schema(
  {
    wins: { type: Number, default: 0 },
    losses: { type: Number, default: 0 },
    draws: { type: Number, default: 0 },
  },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 50 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ['player', 'admin'], default: 'player' },
    ratings: {
      bullet: { type: Number, default: 1200 },
      blitz: { type: Number, default: 1200 },
      rapid: { type: Number, default: 1200 },
    },
    gamesPlayed: {
      bullet: { type: Number, default: 0 },
      blitz: { type: Number, default: 0 },
      rapid: { type: Number, default: 0 },
    },
    stats: {
      bullet: { type: wdlSchema, default: () => ({}) },
      blitz: { type: wdlSchema, default: () => ({}) },
      rapid: { type: wdlSchema, default: () => ({}) },
      vsAI: { type: wdlSchema, default: () => ({}) },
    },
    isBanned: { type: Boolean, default: false },
    flagged: { type: Boolean, default: false },
  },
  { timestamps: true }
);

export const User = mongoose.models.User || mongoose.model('User', userSchema);
