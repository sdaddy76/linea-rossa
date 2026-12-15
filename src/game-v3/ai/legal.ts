// Mosse legali (2026-11-29): l'elenco completo dei comandi che il motore accetta in un dato momento.
// I candidati vengono generati dalle regole e poi confermati dal motore stesso (reduce), così l'elenco
// non può divergere dal regolamento: se una regola cambia, cambia anche ciò che l'agente può fare.
import { reduce, currentActor, canDeploy, canInfluence, canPeek, deployCost, influenceCost, attackCost, usesOfficialRules,
  type Command, type EngineState } from '../engine';
import { FACTION_CARDS, TERRITORIES, UNITS } from '../catalog';
import { FACTIONS, TRACKS, type Faction, type GlobalTrack } from '../catalog-types';
import { isV14, cubeCandidates } from '../cubes';

export interface LegalMove { command: Command; next: EngineState }
type RNG = () => number;
const GLOBALS: GlobalTrack[] = ['Nucleare', 'Sanzioni', 'Crisi Bellica', 'Opinione'];
/** Oltre questo numero di combinazioni (scarti, perdite) se ne propone un campione rappresentativo. */
const MAX_COMBOS = 24;

function combinations<T>(items: T[], k: number): T[][] {
  const out: T[][] = [];
  const walk = (start: number, acc: T[]) => {
    if (out.length > 400) return;
    if (acc.length === k) { out.push([...acc]); return; }
    for (let i = start; i < items.length; i++) { acc.push(items[i]); walk(i + 1, acc); acc.pop(); }
  };
  walk(0, []);
  return out;
}
function limited<T>(list: T[], rng: RNG): T[] {
  if (list.length <= MAX_COMBOS) return list;
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [copy[i], copy[j]] = [copy[j], copy[i]]; }
  return copy.slice(0, MAX_COMBOS);
}

/** Candidati per la fazione di turno, prima della conferma del motore. Una fazione BOT ha solo `advance-bot`. */
export function candidateCommands(s: EngineState, rng: RNG = Math.random): Command[] {
  const actor = currentActor(s);
  if (!actor) return [];
  const p = s.players[actor];
  if (isV14(s) && !s.pending && !s.roundClosure) return cubeCandidates(s, actor);
  if (p.bot || p.neutral) return [{ type: 'advance-bot' }];
  const pending = s.pending;
  const out: Command[] = [];
  const peeks = () => FACTIONS.filter(f => canPeek(s, actor, f)).map(target => ({ type: 'peek', target }) as Command);
  switch (s.phase) {
    case 'veto': return [{ type: 'veto', use: true }, { type: 'veto', use: false }];
    case 'support': return [{ type: 'support', side: 'attacker' }, { type: 'support', side: 'defender' }, { type: 'support', side: 'none' }];
    case 'casualty':
      if (pending?.kind !== 'casualty') return [];
      return limited(combinations(pending.unitIds, pending.count), rng).map(unitIds => ({ type: 'casualties', unitIds }));
    case 'discard':
      if (pending?.kind !== 'discard') return [];
      return limited(combinations(p.hand, pending.count), rng).map(cardIds => ({ type: 'discard', cardIds }));
    case 'control':
      if (pending?.kind !== 'control') return [];
      return pending.choices.map(track => ({ type: 'control-bonus', track }));
    case 'activation': {
      if (!p.hand.length) return [{ type: 'skip' }];
      for (const id of p.hand) {
        const card = FACTION_CARDS.find(c => c.id === id);
        if (!card) continue;
        card.options.forEach((_, option) => out.push({ type: 'play-event', cardId: id, option }));
        out.push({ type: 'begin-ops', cardId: id });
      }
      return [...out, ...peeks()];
    }
    case 'ops': {
      const ops = s.ops;
      if (!ops) return [];
      const left = ops.remaining;
      out.push({ type: 'finish-ops' });
      if (left >= 2) for (const track of TRACKS) for (const correlation of [0, 1]) out.push({ type: 'develop', track, correlation });
      for (const track of GLOBALS) if (!ops.pressured.includes(track)) for (const delta of [1, -1] as const) {
        if (track === 'Nucleare' && !(delta === 1 ? actor === 'Iran' : actor === 'Coalizione' || actor === 'Europa')) continue;
        if (track === 'Sanzioni' && !(delta === 1 ? actor === 'Coalizione' || actor === 'Europa' : actor === 'Iran' || actor === 'Russia' || actor === 'Cina')) continue;
        out.push({ type: 'pressure', track, delta });
      }
      for (const unit of UNITS.filter(u => u.faction === actor)) for (const t of TERRITORIES) {
        if (!canDeploy(s, actor, unit.id, t.id) || deployCost(s, actor, unit.id, t.id) > left) continue;
        if (/intelligence|satelliti/i.test(unit.name)) for (const target of FACTIONS) out.push({ type: 'deploy', unitId: unit.id, territoryId: t.id, target });
        else out.push({ type: 'deploy', unitId: unit.id, territoryId: t.id });
      }
      if (usesOfficialRules(s)) {
        for (const t of TERRITORIES) if (canInfluence(s, t.id) && influenceCost(s, actor, t.id) <= left) out.push({ type: 'influence', territoryId: t.id });
        if (left >= 2) for (const marker of s.influence ?? []) if (marker.faction !== actor) out.push({ type: 'destabilize', influenceId: marker.id });
      }
      if (left >= 1) for (const u of s.units) if (u.faction === actor && u.rotated) out.push({ type: 'maintain', unitId: u.id });
      if (actor === 'Iran' || actor === 'Coalizione') {
        const enemy = actor === 'Iran' ? 'Coalizione' : 'Iran';
        for (const t of TERRITORIES) if (attackCost(s, t.id) <= left && s.units.some(u => u.territory === t.id && u.faction === actor) && s.units.some(u => u.territory === t.id && u.faction === enemy))
          out.push({ type: 'attack', territoryId: t.id });
      }
      return [...out, ...peeks()];
    }
    default: return [];
  }
}

/** Mosse legali con lo stato risultante; `rng` serve agli effetti casuali (combattimenti, pescate). */
export function legalMoves(s: EngineState, rng: RNG = Math.random): LegalMove[] {
  const actor = currentActor(s);
  if (!actor) return [];
  const moves: LegalMove[] = [];
  for (const command of candidateCommands(s, rng)) {
    try { moves.push({ command, next: reduce(s, actor, command, rng) }); } catch { /* scartata dal motore */ }
  }
  return moves;
}
export function legalCommands(s: EngineState, rng: RNG = Math.random): Command[] {
  return legalMoves(s, rng).map(m => m.command);
}
/** Descrizione breve di un comando, per log e interfaccia. */
export function describe(c: Command): string {
  switch (c.type) {
    case 'play-event': return `evento ${c.cardId} opz.${c.option + 1}`;
    case 'begin-ops': return `OP con ${c.cardId}`;
    case 'develop': return `Sviluppo ${c.track} (corr. ${c.correlation + 1})`;
    case 'pressure': return `Pressione ${c.track} ${c.delta > 0 ? '+1' : '-1'}`;
    case 'deploy': return `schiera ${c.unitId} in ${c.territoryId}${c.target ? ` → ${c.target}` : ''}`;
    case 'influence': return `Influenza in ${c.territoryId}`;
    case 'destabilize': return `Destabilizza ${c.influenceId}`;
    case 'maintain': return `Mantenimento ${c.unitId}`;
    case 'attack': return `Attacco in ${c.territoryId}`;
    default: return c.type;
  }
}
