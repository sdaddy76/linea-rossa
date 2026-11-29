import test from 'node:test';
import assert from 'node:assert/strict';
import { FACTIONS } from '../catalog-types';
import { createGame, currentActor, reduce, type EngineState } from '../engine';
import { runBots } from '../server-core';
import { candidateCommands, legalMoves } from './legal';
import { decide } from 'agente-giochi';
import { determinize } from './agent';
import { lineaRossa } from './adapter';

function seeded(seed = 7) { let x = seed; return () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; }; }
const humans = (rng: () => number, bots: typeof FACTIONS[number][] = []) =>
  createGame({ bots, mode: 'breve', rulesRevision: '2026-11-21', botInfluenceEdition: '2026-11-22' }, rng);

test('mosse legali: partite casuali tra 5 giocatori arrivano sempre alla fine', () => {
  for (let g = 0; g < 4; g++) {
    const rng = seeded(100 + g);
    let s: EngineState = humans(rng), steps = 0;
    while (s.phase !== 'ended') {
      const moves = legalMoves(s, rng);
      assert.ok(moves.length > 0, `nessuna mossa in fase ${s.phase} per ${currentActor(s)}`);
      s = { ...moves[Math.floor(rng() * moves.length)].next, log: [] };
      assert.ok(++steps < 5000, 'partita senza fine');
    }
    assert.ok(s.result);
  }
});

test('mosse legali: ogni mossa elencata è accettata dal motore e i BOT hanno solo advance-bot', () => {
  const rng = seeded(3);
  let s = humans(rng, ['Russia', 'Cina', 'Europa']);
  for (let i = 0; i < 40 && s.phase !== 'ended'; i++) {
    const actor = currentActor(s)!;
    if (s.players[actor].bot) { assert.deepEqual(candidateCommands(s, rng), [{ type: 'advance-bot' }]); s = runBots(s, rng); continue; }
    const moves = legalMoves(s, rng);
    for (const m of moves) assert.doesNotThrow(() => reduce(s, actor, m.command, seeded(1)));
    s = moves.find(m => m.command.type === 'begin-ops')?.next ?? moves[0].next;
  }
});

test('agente: le informazioni nascoste vengono rimescolate senza toccare la propria mano', () => {
  const rng = seeded(9), s = humans(rng);
  const d = determinize(s, 'Iran', seeded(4));
  assert.deepEqual(d.players.Iran.hand, s.players.Iran.hand);
  for (const f of FACTIONS.filter(f => f !== 'Iran')) assert.equal(d.players[f].hand.length, s.players[f].hand.length);
  const all = (x: EngineState) => [...x.deck, ...FACTIONS.flatMap(f => x.players[f].hand)].sort();
  assert.deepEqual(all(d), all(s));
});

test('agente-giochi: con l\'adattatore sceglie una mossa legale contro i BOT', () => {
  const rng = seeded(11);
  const s = runBots(humans(rng, ['Iran', 'Russia', 'Cina', 'Europa']), rng);
  assert.equal(lineaRossa.currentPlayer(s), 'Coalizione');
  const choice = decide(lineaRossa, s, rng, { budget: 8 });
  assert.ok(legalMoves(s, rng).some(m => JSON.stringify(m.command) === JSON.stringify(choice.move)));
  assert.doesNotThrow(() => reduce(s, currentActor(s)!, choice.move, rng));
});
