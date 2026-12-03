import mongoose from 'mongoose';

const ratingHistorySchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  category: { type: String, enum: ['bullet', 'blitz', 'rapid'], required: true },
  rating: { type: Number, required: true },
  delta: { type: Number, required: true },
  game: { type: mongoose.Schema.Types.ObjectId, ref: 'Game', required: true },
  createdAt: { type: Date, default: Date.now },
});

ratingHistorySchema.index({ user: 1, category: 1, createdAt: 1 });
ratingHistorySchema.index({ game: 1 });

export const RatingHistory =
  mongoose.models.RatingHistory || mongoose.model('RatingHistory', ratingHistorySchema);
