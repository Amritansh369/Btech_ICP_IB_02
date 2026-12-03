import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { User } from '../models/index.js';
import { AppError } from '../utils/appError.js';

const BCRYPT_ROUNDS = 10;

export function sanitizeUser(user) {
  return {
    id: String(user._id),
    _id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    ratings: user.ratings,
    gamesPlayed: user.gamesPlayed,
    stats: user.stats,
    isBanned: user.isBanned,
    createdAt: user.createdAt,
  };
}

export function signToken(user) {
  return jwt.sign({ sub: String(user._id), role: user.role }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '1d',
  });
}

export async function register({ name, email, password }) {
  const existing = await User.findOne({ email });
  if (existing) {
    throw new AppError(409, 'EMAIL_EXISTS', 'Email is already registered');
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const user = await User.create({ name, email, passwordHash });

  return {
    token: signToken(user),
    user: sanitizeUser(user),
  };
}

export async function login({ email, password }) {
  const user = await User.findOne({ email }).select('+passwordHash');
  if (!user) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  if (user.isBanned) {
    throw new AppError(403, 'ACCOUNT_BANNED', 'Your account has been banned');
  }

  return {
    token: signToken(user),
    user: sanitizeUser(user),
  };
}
