// Parti dell'agente specifiche di Linea Rossa (2026-11-29). La ricerca vera e propria sta nella libreria
// agente-giochi (github:sdaddy76/agente-giochi); qui restano le tre cose che solo il gioco sa fare:
// rimescolare le informazioni nascoste, valutare l'esito e finire in fretta una partita simulata
// (i giocatori umani vengono sostituiti dai BOT, come nelle sostituzioni).
import { reduce, type EngineState } from '../engine';
import { runBots } from '../server-core';
import { FACTIONS, TRACKS, type Faction } from '../catalog-types';
import { FACTION_CARDS } from '../catalog';
import { candidateCommands } from './legal';

type RNG = () => number;

function shuffle<T>(list: T[], rng: RNG): T[] {
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  return list;
}
/** Copia dello stato in cui le informazioni nascoste a `me` sono rimescolate in modo coerente. */
export function determinize(state: EngineState, me: Faction, rng: RNG): EngineState {
  const s: EngineState = structuredClone({ ...state, log: [], history: [] });
  const hidden = FACTIONS.filter(f => f !== me && !s.players[f].bot && !s.players[f].neutral);
  const committed = s.variant === 'v14' && s.cube?.stage === 'commit'
    ? FACTIONS.filter(f => f !== me && typeof s.cube!.committed[f] === 'string') : [];
  const pool = [...s.deck, ...hidden.flatMap(f => s.players[f].hand), ...committed.map(f => s.cube!.committed[f]!)];
  shuffle(pool, rng);
  for (const f of hidden) { const n = s.players[f].hand.length; s.players[f].hand = pool.splice(0, n); }
  for (const f of committed) s.cube!.committed[f] = pool.shift()!;
  if (s.variant === 'v14' && s.cube?.stage === 'contest' && s.cube.contest === 'secret') {
    // Opponents' sealed submissions are hidden information, not search oracles.
    const card = FACTION_CARDS.find(c => c.id === s.cube!.slots[s.cube!.secretSlot]?.cardId);
    if (card) for (const f of FACTIONS) if (f !== me && s.cube.secret[f]) {
      const option = Math.floor(rng() * card.options.length), color = card.options[option].boost.track;
      const max = Math.min(card.cost, s.cube.pools[f][color]);
      s.cube.secret[f] = {option, count: Math.floor(rng() * (max + 1))};
    }
  }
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
