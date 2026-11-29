// Confronto agente contro BOT: l'agente guida una fazione, le altre sono BOT.
// Uso: node scripts/ai-eval.mjs  [FAZIONI=Coalizione,Iran] [PARTITE=10] [BUDGET=60]
import { createGame } from '../engine';
import { playGame } from './agent';
import { FACTIONS, type Faction } from '../catalog-types';

function seeded(seed: number) { let x = seed; return () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; }; }
const env = (k: string, d: string) => (typeof process !== 'undefined' && process.env[k]) || d;
const factions = env('FAZIONI', FACTIONS.join(',')).split(',') as Faction[];
const games = Number(env('PARTITE', '10')), budget = Number(env('BUDGET', '60'));
const wins: Record<string, number> = {};
for (let i = 0; i < games; i++) for (const me of factions) {
  const rng = seeded(50000 + i * 97), t0 = Date.now();
  const start = createGame({ bots: FACTIONS.filter(f => f !== me), mode: 'media', rulesRevision: '2026-11-21', botInfluenceEdition: '2026-11-22' }, rng);
  const { state } = playGame(start, [me], { budget, rng });
  const r = state.result!;
  if (r.winners.includes(me)) wins[me] = (wins[me] ?? 0) + 1 / r.winners.length;
  console.log(`${me.padEnd(10)} partita ${i + 1}: ${r.winners.includes(me) ? 'VINCE' : 'perde'} · ${FACTIONS.map(f => `${f} ${r.scores[f]}`).join(' · ')} · ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
for (const f of factions) console.log(`${f}: ${(wins[f] ?? 0).toFixed(1)} vittorie su ${games} (${Math.round(100 * (wins[f] ?? 0) / games)}%)`);
