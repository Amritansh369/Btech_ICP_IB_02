import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { Chess } from 'chess.js';
import { buildPgnFilename, exportGamePgn, isValidPgn } from '../src/services/pgn.service.js';

describe('PGN export service', () => {
  test('exports completed game with player names, result, date, metadata, and move history', () => {
    const game = {
      _id: new mongoose.Types.ObjectId(),
      white: { name: 'Riya', ratings: { blitz: 1219 } },
      black: { name: 'Kabir', ratings: { blitz: 1241 } },
      timeControl: '3+2',
      category: 'blitz',
      rated: true,
      mode: 'MATCHMAKING',
      status: 'FINISHED',
      result: '1-0',
      reason: 'CHECKMATE',
      ratingBefore: { w: 1200, b: 1260 },
      pgn: '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7#',
      endedAt: new Date('2026-12-01T10:05:00Z'),
    };

    const pgn = exportGamePgn(game);
    assert.equal(isValidPgn(pgn), true);

    const parsed = new Chess();
    parsed.loadPgn(pgn);
    const headers = parsed.getHeaders();

    assert.equal(headers.Event, 'Gambit Arena Rated blitz game');
    assert.equal(headers.Site, 'Gambit Arena');
    assert.equal(headers.Date, '2026.12.01');
    assert.equal(headers.White, 'Riya');
    assert.equal(headers.Black, 'Kabir');
    assert.equal(headers.Result, '1-0');
    assert.equal(headers.TimeControl, '3+2');
    assert.equal(headers.WhiteElo, '1200');
    assert.equal(headers.BlackElo, '1260');
    assert.equal(headers.Termination, 'CHECKMATE');
    assert.deepEqual(parsed.history(), ['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6', 'Qxf7#']);
  });

  test('reconstructs move history from game.moves (SAN and UCI) when game.pgn is empty', () => {
    const gameFromSan = {
      _id: new mongoose.Types.ObjectId(),
      white: { name: 'Alice' },
      black: { name: 'Bob' },
      timeControl: '5+0',
      category: 'blitz',
      rated: false,
      mode: 'CHALLENGE',
      status: 'FINISHED',
      result: '1/2-1/2',
      reason: 'AGREEMENT',
      pgn: '',
      moves: [{ san: 'd4' }, { san: 'd5' }, { san: 'c4' }, { san: 'e6' }],
      endedAt: new Date('2026-12-02T09:00:00Z'),
    };

    const sanPgn = exportGamePgn(gameFromSan);
    assert.equal(isValidPgn(sanPgn), true);
    const chessSan = new Chess();
    chessSan.loadPgn(sanPgn);
    assert.deepEqual(chessSan.history(), ['d4', 'd5', 'c4', 'e6']);
    assert.equal(chessSan.getHeaders().Result, '1/2-1/2');

    const gameFromUci = {
      _id: new mongoose.Types.ObjectId(),
      white: { name: 'Alice' },
      black: { name: 'Bob' },
      timeControl: '10+0',
      category: 'rapid',
      rated: true,
      status: 'FINISHED',
      result: '0-1',
      reason: 'RESIGN',
      pgn: '',
      moves: [{ uci: 'e2e4' }, { uci: 'c7c5' }, { uci: 'g1f3' }],
      endedAt: new Date('2026-12-02T10:00:00Z'),
    };

    const uciPgn = exportGamePgn(gameFromUci);
    assert.equal(isValidPgn(uciPgn), true);
    const chessUci = new Chess();
    chessUci.loadPgn(uciPgn);
    assert.deepEqual(chessUci.history(), ['e4', 'c5', 'Nf3']);
    assert.equal(chessUci.getHeaders().Result, '0-1');
  });

  test('labels AI opponent properly for AI games', () => {
    const aiGame = {
      _id: new mongoose.Types.ObjectId(),
      white: { name: 'Riya', ratings: { rapid: 1250 } },
      black: null,
      aiLevel: 5,
      timeControl: '10+0',
      category: 'rapid',
      rated: false,
      mode: 'AI',
      status: 'FINISHED',
      result: '0-1',
      reason: 'CHECKMATE',
      pgn: '1. f3 e5 2. g4 Qh4#',
      endedAt: new Date('2026-12-03T10:00:00Z'),
    };

    const pgn = exportGamePgn(aiGame);
    assert.equal(isValidPgn(pgn), true);

    const parsed = new Chess();
    parsed.loadPgn(pgn);
    const headers = parsed.getHeaders();
    assert.equal(headers.Event, 'Gambit Arena vs AI (Level 5)');
    assert.equal(headers.White, 'Riya');
    assert.equal(headers.Black, 'Gambit AI (Level 5)');
    assert.equal(headers.WhiteElo, '1250');
    assert.equal(headers.Result, '0-1');
  });

  test('handles unfinished (ACTIVE / WAITING) and ABORTED games with Result "*"', () => {
    const ongoing = {
      _id: new mongoose.Types.ObjectId(),
      white: { name: 'Riya' },
      black: { name: 'Kabir' },
      timeControl: '3+2',
      category: 'blitz',
      rated: true,
      status: 'ACTIVE',
      result: null,
      reason: null,
      pgn: '1. e4 e5',
      createdAt: new Date('2026-12-03T11:00:00Z'),
    };

    const ongoingPgn = exportGamePgn(ongoing);
    assert.equal(isValidPgn(ongoingPgn), true);
    const parsedOngoing = new Chess();
    parsedOngoing.loadPgn(ongoingPgn);
    assert.equal(parsedOngoing.getHeaders().Result, '*');
    assert.equal(parsedOngoing.getHeaders().Termination, 'UNTERMINATED');
    assert.deepEqual(parsedOngoing.history(), ['e4', 'e5']);

    const aborted = {
      _id: new mongoose.Types.ObjectId(),
      white: { name: 'Riya' },
      black: { name: 'Kabir' },
      timeControl: '1+0',
      category: 'bullet',
      rated: true,
      status: 'ABORTED',
      result: null,
      reason: 'ABORT',
      pgn: '1. e4',
      endedAt: new Date('2026-12-03T11:05:00Z'),
    };

    const abortedPgn = exportGamePgn(aborted);
    assert.equal(isValidPgn(abortedPgn), true);
    const parsedAborted = new Chess();
    parsedAborted.loadPgn(abortedPgn);
    assert.equal(parsedAborted.getHeaders().Result, '*');
    assert.equal(parsedAborted.getHeaders().Termination, 'ABORT');
    assert.deepEqual(parsedAborted.history(), ['e4']);
  });

  test('buildPgnFilename produces expected filename', () => {
    const id = new mongoose.Types.ObjectId();
    assert.equal(buildPgnFilename({ _id: id }), `game-${id}.pgn`);
    assert.equal(buildPgnFilename(null), 'game-export.pgn');
  });
});
