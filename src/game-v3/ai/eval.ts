// Confronto agente contro BOT: l'agente (libreria agente-giochi) guida una fazione, le altre sono BOT.
// Uso: node scripts/ai-eval.mjs  [FAZIONI=Coalizione,Iran] [PARTITE=10] [LIVELLO=medio | BUDGET=60]
import { playMatch, searchAgent, seeded, type Level } from 'agente-giochi';
import { createGame } from '../engine';
import { lineaRossa } from './adapter';
import { FACTIONS, type Faction } from '../catalog-types';

const env = (k: string, d: string) => process.env[k] || d;
const factions = env('FAZIONI', FACTIONS.join(',')).split(',') as Faction[];
const games = Number(env('PARTITE', '10'));
const agent = process.env.BUDGET ? searchAgent(lineaRossa, { budget: Number(process.env.BUDGET) }) : searchAgent(lineaRossa, env('LIVELLO', 'medio') as Level);
const wins: Record<string, number> = {};
for (let i = 0; i < games; i++) for (const me of factions) {
  const rng = seeded(50000 + i * 97);
  const start = createGame({ bots: FACTIONS.filter(f => f !== me), mode: 'media', rulesRevision: '2026-11-21', botInfluenceEdition: '2026-11-22' }, rng);
  const { state, ms, decisions } = playMatch(lineaRossa, start, f => (f === me ? agent : undefined), rng);
  const r = state.result!;
  if (r.winners.includes(me)) wins[me] = (wins[me] ?? 0) + 1 / r.winners.length;
  console.log(`${me.padEnd(10)} partita ${i + 1}: ${r.winners.includes(me) ? 'VINCE' : 'perde'} · ${FACTIONS.map(f => `${f} ${r.scores[f]}`).join(' · ')} · ${decisions} decisioni, ${(ms / 1000).toFixed(0)} s`);
}
for (const f of factions) console.log(`${f}: ${(wins[f] ?? 0).toFixed(1)} vittorie su ${games} (${Math.round(100 * (wins[f] ?? 0) / games)}%)`);
