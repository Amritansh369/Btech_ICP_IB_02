// In-memory stand-in for the Game/Chat collections so tests need no MongoDB.
import { mock } from 'node:test';
import mongoose from 'mongoose';
import { Game, Chat } from '../../src/models/index.js';

export function installFakeDb() {
  const games = new Map();
  const chats = [];

  mock.method(Game, 'findById', async (id) => games.get(String(id)) ?? null);
  mock.method(Game, 'findLive', async () =>
    [...games.values()].filter((g) => g.status === 'WAITING' || g.status === 'ACTIVE')
  );
  mock.method(Chat, 'recent', async (gameId) =>
    chats.filter((c) => String(c.game) === String(gameId))
  );
  mock.method(Chat, 'create', async (doc) => {
    const row = { ...doc, createdAt: new Date() };
    chats.push(row);
    return row;
  });

  function createGame(overrides = {}) {
    const game = new Game({
      white: new mongoose.Types.ObjectId(),
      black: new mongoose.Types.ObjectId(),
      timeControl: '3+2',
      category: 'blitz',
      clocks: { w: 180_000, b: 180_000 },
      incMs: 2000,
      createdAt: new Date(0),
      ...overrides,
    });
    game.saves = 0;
    game.save = async function save() {
      this.saves += 1;
      return this;
    };
    game.populate = async function populate() {
      return this;
    };
    games.set(String(game._id), game);
    return game;
  }

  return { games, chats, createGame, restore: () => mock.restoreAll() };
}

export const ids = (game) => ({
  id: String(game._id),
  w: String(game.white),
  b: String(game.black),
});
