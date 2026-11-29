// Agente "che pensa avanti" (2026-11-29): Monte Carlo con determinizzazione (ISMCTS a un livello).
// A ogni decisione prova le mosse legali; per ciascuna gioca partite simulate fino alla fine, dopo aver
// rimescolato ciò che non può conoscere (mazzi, mani avversarie, mazzi BOT). Sceglie la mossa che vince
// più spesso. Nelle simulazioni i giocatori umani vengono sostituiti dai BOT (stessa regola delle sostituzioni).
import { currentActor, reduce, type Command, type EngineState } from '../engine';
import { runBots } from '../server-core';
import { FACTIONS, TRACKS, type Faction } from '../catalog-types';
import { legalMoves, candidateCommands } from './legal';

type RNG = () => number;
export interface AgentOptions { budget?: number; rng?: RNG; /** Passi massimi con cui l'agente spende gli OP rimasti nelle simulazioni. */ opsSteps?: number }

function shuffle<T>(list: T[], rng: RNG): T[] {
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  return list;
}
/** Copia dello stato in cui le informazioni nascoste a `me` sono rimescolate in modo coerente. */
export function determinize(state: EngineState, me: Faction, rng: RNG): EngineState {
  const s: EngineState = structuredClone({ ...state, log: [], history: [] });
  const hidden = FACTIONS.filter(f => f !== me && !s.players[f].bot && !s.players[f].neutral);
  const pool = [...s.deck, ...hidden.flatMap(f => s.players[f].hand)];
  shuffle(pool, rng);
  for (const f of hidden) { const n = s.players[f].hand.length; s.players[f].hand = pool.splice(0, n); }
  s.deck = pool;
  shuffle(s.eventDeck, rng);
  for (const f of FACTIONS) for (const t of TRACKS) if (s.botDecks[f]?.[t]) shuffle(s.botDecks[f][t], rng);
  return s;
}
/** Premio per `me` a fine partita: soprattutto la vittoria, un po' il distacco in PV. */
export function reward(s: EngineState, me: Faction): number {
  const r = s.result;
  if (!r) return 0;
  const win = r.winners.includes(me) ? 1 / r.winners.length : 0;
  const best = Math.max(...FACTIONS.filter(f => f !== me && !s.players[f].neutral).map(f => r.scores[f]));
  const margin = r.scores[me] - best;
  return 0.75 * win + 0.25 / (1 + Math.exp(-margin / 4));
}
/** Prosegue la partita fino alla fine: l'agente spende gli OP in corso, poi tutti giocano come BOT. */
export function rollout(start: EngineState, me: Faction, rng: RNG, opsSteps = 6): EngineState {
  let s = start;
  for (let step = 0; step < opsSteps && s.phase === 'ops' && s.ops && !s.players[s.ops.actor].bot; step++) {
    const moves = candidateCommands(s, rng).filter(c => c.type !== 'finish-ops' && c.type !== 'peek');
    if (!moves.length) break;
    shuffle(moves, rng);
    let moved = false;
    for (const c of moves.slice(0, 8)) {
      try { s = reduce(s, s.ops!.actor, c, rng); moved = true; break; } catch { /* prova la successiva */ }
    }
    if (!moved) break;
  }
  if (s.phase === 'ended') return s;
  s = structuredClone(s);
  for (const f of FACTIONS) if (!s.players[f].bot && !s.players[f].neutral) { s.players[f].bot = true; s.players[f].standIn = true; }
  return runBots(s, rng, 100000);
}

export interface Decision { command: Command; value: number; visits: number; alternatives: number }
/** Sceglie la mossa per la fazione di turno con un budget di partite simulate (dimezzamento successivo). */
export function decide(state: EngineState, options: AgentOptions = {}): Decision {
  const rng = options.rng ?? Math.random, budget = options.budget ?? 120;
  const me = currentActor(state);
  if (!me) throw new Error('Nessuna fazione di turno');
  const moves = legalMoves({ ...state, log: [] }, rng);
  if (!moves.length) throw new Error('Nessuna mossa legale');
  if (moves.length === 1) return { command: moves[0].command, value: 0, visits: 0, alternatives: 1 };
  const stats = moves.map(m => ({ command: m.command, total: 0, visits: 0 }));
  let alive = stats.map((_, i) => i);
  const rounds = Math.max(1, Math.ceil(Math.log2(stats.length)));
  for (let round = 0; round < rounds && alive.length > 1; round++) {
    const each = Math.max(1, Math.floor(budget / rounds / alive.length));
    for (const i of alive) for (let k = 0; k < each; k++) {
      const d = determinize(state, me, rng);
      let next: EngineState;
      try { next = reduce(d, me, stats[i].command, rng); } catch { stats[i].visits++; continue; }
      stats[i].total += reward(rollout(next, me, rng, options.opsSteps), me);
      stats[i].visits++;
    }
    alive.sort((a, b) => stats[b].total / Math.max(1, stats[b].visits) - stats[a].total / Math.max(1, stats[a].visits));
    alive = alive.slice(0, Math.ceil(alive.length / 2));
  }
  const best = stats[alive[0]];
  return { command: best.command, value: best.total / Math.max(1, best.visits), visits: best.visits, alternatives: stats.length };
}

/** Gioca una partita intera: `agents` sono guidate dall'agente, le altre fazioni dai BOT. */
export function playGame(start: EngineState, agents: Faction[], options: AgentOptions & { maxDecisions?: number } = {}): { state: EngineState; decisions: number } {
  const rng = options.rng ?? Math.random;
  let s = runBots(start, rng, 100000), decisions = 0;
  while (s.phase !== 'ended' && decisions < (options.maxDecisions ?? 2000)) {
    const actor = currentActor(s)!;
    if (!agents.includes(actor)) throw new Error(`Fazione ${actor} senza controllo`);
    s = runBots(reduce(s, actor, decide(s, options).command, rng), rng, 100000);
    decisions++;
  }
  return { state: s, decisions };
}
