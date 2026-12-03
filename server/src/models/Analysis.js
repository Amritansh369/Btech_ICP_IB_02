import mongoose from 'mongoose';

const CLASSIFICATIONS = ['Best', 'Excellent', 'Good', 'Inaccuracy', 'Mistake', 'Blunder'];

const plySchema = new mongoose.Schema(
  {
    fen: { type: String, required: true },
    played: { type: String, required: true },
    best: { type: String, required: true },
    pv: { type: [String], default: [] },
    evalBefore: { type: mongoose.Schema.Types.Mixed, required: true },
    evalAfter: { type: mongoose.Schema.Types.Mixed, required: true },
    classification: { type: String, enum: CLASSIFICATIONS, required: true },
  },
  { _id: false }
);

const analysisSchema = new mongoose.Schema(
  {
    game: { type: mongoose.Schema.Types.ObjectId, ref: 'Game', required: true, unique: true },
    depth: { type: Number, required: true },
    plies: { type: [plySchema], default: [] },
    accuracy: {
      w: { type: Number, required: true },
      b: { type: Number, required: true },
    },
  },
  { timestamps: true }
);

export const Analysis = mongoose.models.Analysis || mongoose.model('Analysis', analysisSchema);
