import mongoose from 'mongoose';

const challengeSchema = new mongoose.Schema(
  {
    from: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    to: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    token: { type: String, required: true, unique: true },
    timeControl: { type: String, required: true },
    category: { type: String, enum: ['bullet', 'blitz', 'rapid'], required: true },
    rated: { type: Boolean, default: true },
    colour: { type: String, enum: ['w', 'b', 'random'], default: 'random' },
    status: {
      type: String,
      enum: ['PENDING', 'ACCEPTED', 'CANCELLED', 'EXPIRED'],
      default: 'PENDING',
    },
    game: { type: mongoose.Schema.Types.ObjectId, ref: 'Game', default: null },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

challengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Challenge =
  mongoose.models.Challenge || mongoose.model('Challenge', challengeSchema);
