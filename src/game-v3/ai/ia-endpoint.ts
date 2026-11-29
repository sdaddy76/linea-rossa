// Funzione Vercel /api/ia (2026-11-29): calcola la mossa di un posto guidato dall'IA.
// La chiama solo la funzione "tabletop" di Supabase, che custodisce lo stato completo, applica la mossa
// con il motore (che la convalida come quella di un giocatore) e la salva. Qui non si salva nulla.
// Sorgente: questo file. `node scripts/build-ia.mjs` genera api/ia.js (un unico file, senza dipendenze).
import { decide, LEVELS } from 'agente-giochi';
import { lineaRossa } from './adapter';
import { aiActor } from '../server-core';
import type { EngineState } from '../engine';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export function GET() { return json({ ok: true, servizio: 'IA di Linea Rossa' }); }

export async function POST(request: Request) {
  try {
    if (Number(request.headers.get('content-length') ?? 0) > 4_000_000) return json({ error: 'Stato troppo grande.' }, 413);
    const { state } = await request.json() as { state?: EngineState };
    if (!state || state.version !== 3) return json({ error: 'Stato di gioco mancante.' }, 400);
    const ai = aiActor(state);
    if (!ai) return json({ error: 'Non è il turno di una fazione guidata dall’IA.' }, 409);
    const t0 = Date.now();
    const d = decide(lineaRossa, state, Math.random, LEVELS[ai.level]);
    return json({ faction: ai.faction, level: ai.level, command: d.move, value: d.value, alternatives: d.alternatives, ms: Date.now() - t0 });
  } catch (e) {
    return json({ error: (e as Error).message ?? 'Errore' }, 500);
  }
}
