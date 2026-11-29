// Adattatore di Linea Rossa per la libreria agente-giochi (github:sdaddy76/agente-giochi).
// Tutto ciò che l'agente generico deve sapere del gioco passa da qui.
import type { Game } from 'agente-giochi';
import { currentActor, reduce, type Command, type EngineState } from '../engine';
import { runBots } from '../server-core';
import { FACTIONS, type Faction } from '../catalog-types';
import { describe, legalCommands } from './legal';
import { determinize, reward, rollout } from './agent';

export const lineaRossa: Game<EngineState, Command, Faction> = {
  name: 'Linea Rossa',
  players: s => FACTIONS.filter(f => !s.players[f].neutral),
  currentPlayer: s => (s.phase === 'ended' ? null : currentActor(s)),
  // Elenco confermato dal motore; i BOT del gioco avanzano da soli (autoAdvance).
  legalMoves: (s, rng) => legalCommands({ ...s, log: [] }, rng),
  apply: (s, command, rng) => reduce(s, currentActor(s)!, command, rng),
  isOver: s => s.phase === 'ended',
  reward: (s, p) => reward(s, p),
  determinize: (s, viewer, rng) => determinize(s, viewer, rng),
  autoAdvance: (s, rng) => runBots(s, rng, 100000),
  isAutomatic: (s, p) => s.players[p].bot || s.players[p].neutral,
  // Simulazioni veloci: l'agente spende gli OP in corso, poi tutti giocano come BOT.
  rollout: (s, viewer, rng) => rollout(s, viewer, rng),
  moveKey: c => JSON.stringify(c),
  describe,
};
