import type { Faction, Track, GlobalTrack } from './catalog-types';
import { FACTIONS, TRACKS } from './catalog-types';
import { FACTION_CARDS, BOT_CARDS, BOT_INFLUENCE, UNITS, TERRITORIES } from './catalog';
import { attackCost, influenceCost, interference, hormuzBlocked, canDeploy, canInfluence, canPeek, presidio, chooseBotMaintenance, BOT_BASE_UNIT, type Command, type EngineState, type RNG } from './engine';
import { weakestTrack, botCondition, botPlan, chooseBotCorrelation, type BotAction } from './bots';
import metadata from './v14-data.json';
export type CubePool = Record<Track, number>;
export interface CubeBid { option: number; count: number }
export interface CubeSlot { cardId: string; bids: Partial<Record<Faction, CubeBid>>; winner?: number }
export interface CubeState {
  stage: 'commit' | 'contest' | 'resolve' | 'operations';
  pools: Record<Faction, CubePool>; reserve: CubePool;
  committed: Partial<Record<Faction, string | null>>;
  slots: CubeSlot[]; passed: Faction[]; cursor: number;
  contest: 'turn' | 'secret'; advance: number; markerAdvanced: boolean;
  secretSlot: number; secret: Partial<Record<Faction, CubeBid & {color?: Track}>>;
  pressured: Partial<Record<Faction, GlobalTrack[]>>; operationPending: boolean;
  botSpent: Partial<Record<Faction, number>>; botActions: Partial<Record<Faction, import('./bots').BotAction[]>>; botMaintained: Faction[];
}
export type CubeCommand =
  | {type: 'commit-card'; cardId?: string}
  | {type: 'contest-bid'; slot: number; option: number}
  | {type: 'contest-pass'}
  | {type: 'secret-bid'; slot: number; option?: number; count: number; color?: Track}
  | {type: 'pass-operation'};

export type CubeOperation = Extract<Command, {type: 'develop' | 'pressure' | 'deploy' | 'influence' | 'destabilize' | 'maintain' | 'attack'}>;
export interface CubeHooks {
  draw(s: EngineState, rng: RNG): string | undefined;
  dispose(s: EngineState, id: string): void;
  resolve(s: EngineState, slot: CubeSlot, option: number): void;
  drain(s: EngineState, rng: RNG): void;
  endRound(s: EngineState, rng: RNG): void;
  develop(s: EngineState, actor: Faction, track: Track, correlation: number): void;
  pressure(s: EngineState, actor: Faction, track: GlobalTrack, delta: 1 | -1): void;
  deploy(s: EngineState, actor: Faction, command: Extract<Command, {type: 'deploy'}>): void;
  influence(s: EngineState, actor: Faction, territory: string): void;
  maintain(s: EngineState, actor: Faction, id: string): void;
  attack(s: EngineState, actor: Faction, territory: string, rng: RNG): void;
}
const check: (value: unknown, message: string) => asserts value = (value, message) => { if (!value) throw new Error(message); };
const emptyPool = (): CubePool => ({ Economia: 0, Militare: 0, Diplomazia: 0, Consenso: 0 });
export const isV14 = (s: Pick<EngineState, 'variant'>) => s.variant === 'v14';
export const cubeIncome = (value: number): number => value <= 3 ? 1 : value >= 8 ? 3 : 2;
export function canAfford(pool: Partial<CubePool> | undefined, cost: Partial<CubePool>): boolean {
  return !!pool && TRACKS.every(t => Number.isFinite(cost[t] ?? 0) && (cost[t] ?? 0) >= 0 && (pool[t] ?? 0) >= (cost[t] ?? 0));
}
/** Colours verified from chapter 9's vector fills in the authoritative PDF. */
export function cubeCost(s: EngineState, actor: Faction, command: CubeOperation): CubePool {
  const cost = emptyPool();
  switch (command.type) {
    case 'develop': check(TRACKS.includes(command.track), 'Tracciato non valido'); cost[command.track] = 2; break;
    case 'pressure': cost.Consenso = actor === 'Europa' && s.units.some(u => u.faction === actor && UNITS.find(d => d.id === u.type)?.name === 'Diplomazia UE') ? 1 : 2; break;
    case 'influence': cost.Diplomazia = influenceCost(s, actor, command.territoryId); break;
    case 'destabilize': cost.Diplomazia = 2; break;
    case 'maintain': cost.Economia = 1; break;
    case 'attack': cost.Militare = attackCost(s, command.territoryId); break;
    case 'deploy': {
      const u = UNITS.find(u => u.id === command.unitId), t = TERRITORIES.find(t => t.id === command.territoryId);
      check(u && t && u.faction === actor, 'Schieramento sconosciuto');
      cost.Militare = u.cost + t.alignment[actor] + (interference(s, actor, t.id) ? 1 : 0) + (actor === 'Coalizione' && hormuzBlocked(s) ? 1 : 0);
      cost.Economia = s.globals['Crisi Bellica'] <= 4 ? 2 : s.globals['Crisi Bellica'] <= 7 ? 1 : 0;
      break;
    }
  }
  return cost;
}
function pay(s: EngineState, actor: Faction, cost: Partial<CubePool>) {
  const c = s.cube!; check(canAfford(c.pools[actor], cost), 'Cubi insufficienti');
  for (const t of TRACKS) { c.pools[actor][t] -= cost[t] ?? 0; c.reserve[t] += cost[t] ?? 0; }
}
const active = (s: EngineState) => s.order.filter(f => !s.players[f].neutral);
function select(s: EngineState, factions: Faction[]) {
  for (let n = 1; n <= s.order.length; n++) {
    const i = (s.turnIndex + n) % s.order.length;
    if (factions.includes(s.order[i])) { s.turnIndex = i; return; }
  }
}
function first(s: EngineState, factions: Faction[]) { s.turnIndex = -1; select(s, factions); }
export function cubeActor(s: EngineState): Faction | null {
  if (s.pending) return s.pending.actor;
  const c = s.cube; if (!c || s.phase === 'ended' || s.roundClosure || c.stage === 'resolve') return null;
  return s.order[s.turnIndex] ?? null;
}
/** Simultaneous commits/sealed bids may come from any eligible own faction. */
export function canSubmitCube(s: EngineState, actor: Faction, type: string): boolean {
  const c = s.cube;
  return !!c && !s.pending && !s.roundClosure && s.phase !== 'ended' && !!s.players[actor] && !s.players[actor].neutral &&
    (type === 'commit-card' && c.stage === 'commit' && !(actor in c.committed) ||
      type === 'secret-bid' && c.stage === 'contest' && c.contest === 'secret' && !(actor in c.secret));
}
/** Shared API contract for server/UI:
 * - commit-card and secret-bid: any eligible own unsubmitted faction, not just currentActor.
 * - redaction: mask other factions' committed VALUES and secret VALUES, retain key presence.
 * - sealed bids do not change pools/reserve/botSpent until all reveal.
 * - slots have no owner/provenance, and committed values are destroyed after shuffle.
 * - phase remains activation during commit/contest, ops during alternating operations.
 * - all slot/option indices zero based. Empty-hand commitment omits cardId.
 */
export function startCubeRound(s: EngineState) {
  const previous = s.cube;
  s.cube = {
    stage: 'commit', pools: previous?.pools ?? Object.fromEntries(FACTIONS.map(f => [f, emptyPool()])) as Record<Faction, CubePool>,
    reserve: previous?.reserve ?? { Economia: 30, Militare: 30, Diplomazia: 30, Consenso: 30 },
    committed: {}, slots: [], passed: [], cursor: 0, contest: 'turn', advance: 0, markerAdvanced: false,
    secretSlot: 0, secret: {}, pressured: {}, operationPending: false, botSpent: {}, botActions: {}, botMaintained: [],
  };
  for (const f of FACTIONS) if (!s.players[f].neutral) for (const t of TRACKS) {
    const n = Math.min(cubeIncome(s.players[f].tracks[t]), 6 - s.cube.pools[f][t], s.cube.reserve[t]);
    s.cube.pools[f][t] += n; s.cube.reserve[t] -= n;
  }
}
export function beginCubePass(s: EngineState) {
  const c = s.cube!;
  c.stage = 'commit'; c.committed = {}; c.slots = []; c.passed = []; c.secret = {}; c.secretSlot = 0; c.pressured = {}; c.botSpent = {}; c.botActions = {}; c.operationPending = false;
  s.phase = 'activation'; s.ops = null; s.continuation = 'ops'; first(s, active(s));
}
export function configureCubeEvent(s: EngineState) {
  const e = metadata.events[s.event as keyof typeof metadata.events];
  check(e && ['turn', 'secret'].includes(e.contest) && [0, 5, 10].includes(e.advance), 'Metadati Evento v14 mancanti o non validi');
  s.cube!.contest = e.contest as 'turn' | 'secret'; s.cube!.advance = e.advance; beginCubePass(s);
}
function reveal(s: EngineState, rng: RNG) {
  const c = s.cube!, cards = Object.values(c.committed).filter((id): id is string => !!id);
  for (let i = cards.length - 1; i > 0; i--) { const n = rng(); check(Number.isFinite(n) && n >= 0 && n < 1, 'RNG non valido'); const j = Math.floor(n * (i + 1)); [cards[i], cards[j]] = [cards[j], cards[i]]; }
  c.slots = cards.map(cardId => ({ cardId, bids: {} }));
  // Destroy ownership association; log never carries card-to-owner provenance.
  c.committed = Object.fromEntries(active(s).map(f => [f, null])); c.stage = 'contest'; c.passed = [];
  s.log.push('Carte anonime rivelate: ' + cards.length + '; contesa ' + c.contest + '.'); first(s, active(s));
}
function addBid(s: EngineState, actor: Faction, slot: number, option: number, count: number) {
  const c = s.cube!, target = c.slots[slot]; check(Number.isInteger(slot) && target, 'Slot non valido');
  const card = FACTION_CARDS.find(d => d.id === target.cardId)!;
  const o = card.options[option], previous = target.bids[actor];
  check(Number.isInteger(option) && o, 'Opzione non valida');
  check(Number.isInteger(count) && count > 0 && count + (previous?.count ?? 0) <= card.cost, 'Limite Costo della carta superato');
  check(!previous || previous.option === option, 'Una sola opzione per fazione e carta');
  check(c.pools[actor][o.boost.track] >= count, 'Cubi insufficienti'); c.pools[actor][o.boost.track] -= count;
  target.bids[actor] = { option, count: count + (previous?.count ?? 0) }; c.botSpent[actor] = (c.botSpent[actor] ?? 0) + count;
}
export function winningOption(s: EngineState, slot: CubeSlot): number {
  const card = FACTION_CARDS.find(c => c.id === slot.cardId); check(card, 'Carta sconosciuta');
  const totals = card.options.map((_, i) => Object.values(slot.bids).reduce((n, b) => n + (b?.option === i ? b.count : 0), 0));
  // Author's ruling: neutral cards at zero cubes use the Event-order tie.
  if (Math.max(0, ...totals) === 0 && card.origin !== 'Neutrale') {
    const origin = card.options.findIndex(o => o.boost.faction === card.origin);
    check(origin >= 0, 'Carta senza opzione della fazione di origine: ' + card.id); return origin;
  }
  return card.options.map((o, i) => ({ i, total: totals[i], rank: s.order.indexOf(o.boost.faction) })).sort((a, b) => b.total - a.total || a.rank - b.rank)[0].i;
}
function beginResolution(s: EngineState, h: CubeHooks, rng: RNG) {
  s.cube!.stage = 'resolve'; s.cube!.cursor = 0; s.phase = 'activation'; resumeCubes(s, h, rng);
}
function nextOperation(s: EngineState, h: CubeHooks, rng: RNG) {
  const c = s.cube!; c.operationPending = false;
  const remaining = active(s).filter(f => !c.passed.includes(f));
  if (!remaining.length) {
    s.ops = null;
    if (s.lap === 1) { s.lap = 2; beginCubePass(s); }
    else {
      if (!c.markerAdvanced) { const before = s.turnMarker ?? 0; s.turnMarker = before + c.advance; c.markerAdvanced = true; s.log.push('Segna-turni v14: ' + before + ' → ' + s.turnMarker + ' (Evento).'); }
      h.endRound(s, rng);
    }
    return;
  }
  select(s, remaining); const actor = s.order[s.turnIndex];
  s.phase = 'ops'; s.activation++; s.ops = { actor, card: '', remaining: 0, pressured: c.pressured[actor] ?? [] };
}
/** Serialized continuation after a veto/support/casualty; never calls classic finish(). */
export function resumeCubes(s: EngineState, h: CubeHooks, rng: RNG) {
  if (s.pending || s.result || s.roundClosure) return;
  const c = s.cube!;
  if (c.stage === 'resolve') {
    const slot = c.slots[c.cursor++];
    if (slot) {
      slot.winner = winningOption(s, slot); const card = FACTION_CARDS.find(d => d.id === slot.cardId)!;
      for (const bid of Object.values(slot.bids)) if (bid) c.reserve[card.options[bid.option].boost.track] += bid.count;
      h.dispose(s, slot.cardId); h.resolve(s, slot, slot.winner); h.drain(s, rng);
    } else { c.stage = 'operations'; c.passed = []; s.turnIndex = s.order.length - 1; nextOperation(s, h, rng); }
  } else if (c.stage === 'operations' && c.operationPending) nextOperation(s, h, rng);
}
function pressureAllowed(actor: Faction, track: GlobalTrack, delta: number) {
  return ['Nucleare', 'Sanzioni', 'Crisi Bellica', 'Opinione'].includes(track) && (delta === 1 || delta === -1) &&
    (track !== 'Nucleare' || (delta === 1 ? actor === 'Iran' : actor === 'Coalizione' || actor === 'Europa')) &&
    (track !== 'Sanzioni' || (delta === 1 ? actor === 'Coalizione' || actor === 'Europa' : actor === 'Iran' || actor === 'Russia' || actor === 'Cina'));
}
function operation(s: EngineState, actor: Faction, command: CubeOperation, h: CubeHooks, rng: RNG) {
  const c = s.cube!; check(c.stage === 'operations' && s.phase === 'ops', 'Non è la fase Operazioni');
  pay(s, actor, cubeCost(s, actor, command)); c.operationPending = true;
  switch (command.type) {
    case 'develop': h.develop(s, actor, command.track, command.correlation); break;
    case 'pressure': {
      check(pressureAllowed(actor, command.track, command.delta), 'Pressione non consentita');
      const used = c.pressured[actor] ??= []; check(!used.includes(command.track), 'Massimo un passo per tracciato globale per giro'); used.push(command.track);
      h.pressure(s, actor, command.track, command.delta); break;
    }
    case 'deploy': h.deploy(s, actor, command); break;
    case 'influence': h.influence(s, actor, command.territoryId); break;
    case 'destabilize': {
      const marker = s.influence?.find(i => i.id === command.influenceId);
      check(marker && marker.faction !== actor, 'Scegli Influenza avversaria');
      check(!presidio(s, marker.faction, marker.territory), 'Presidio: Influenza protetta');
      s.influence = s.influence!.filter(i => i.id !== marker.id); break;
    }
    case 'maintain': h.maintain(s, actor, command.unitId); break;
    case 'attack': h.attack(s, actor, command.territoryId, rng); break;
    default: throw new Error('Operazione sconosciuta');
  }
  if (!s.pending && !s.result) h.drain(s, rng);
}
export function reduceCubes(s: EngineState, actor: Faction, command: CubeCommand | CubeOperation | {type: 'advance-bot'}, h: CubeHooks, rng: RNG): void {
  const c = s.cube!; check(c && !s.roundClosure && !s.pending, 'Stato v14 non disponibile');
  check((actor === cubeActor(s) || canSubmitCube(s, actor, command.type)) && !s.players[actor].neutral, 'Non è il turno della fazione');
  if (command.type === 'advance-bot') { check(s.players[actor].bot, 'Non è un BOT'); advanceCubeBot(s, actor, h, rng); return; }
  check(!s.players[actor].bot, 'Usa advance-bot per il BOT'); applyCubeCommand(s, actor, command, h, rng);
}
function applyCubeCommand(s: EngineState, actor: Faction, command: CubeCommand | CubeOperation, h: CubeHooks, rng: RNG) {
  const c = s.cube!;
  if (command.type === 'commit-card') {
    check(c.stage === 'commit' && !(actor in c.committed), 'Carta già impegnata o fase errata');
    const p = s.players[actor]; let id = command.cardId;
    if (p.bot && !p.standIn) id = h.draw(s, rng);
    else if (p.hand.length) { check(id && p.hand.includes(id), 'Carta non in mano'); p.hand.splice(p.hand.indexOf(id), 1); }
    else check(!id, 'Mano vuota');
    c.committed[actor] = id ?? null;
    if (p.bot) {
      const track = weakestTrack(s, actor), deck = s.botDecks[actor][track], botId = deck.shift(); check(botId, 'Mazzo BOT vuoto'); deck.push(botId); (s.lastBotCards ??= {})[actor] = botId;
    }
    const remaining = active(s).filter(f => !(f in c.committed));
    if (remaining.length) first(s, remaining);
    else { reveal(s, rng); if (!c.slots.length) beginResolution(s, h, rng); }
  } else if (command.type === 'contest-bid') {
    check(c.stage === 'contest' && c.contest === 'turn' && !c.passed.includes(actor), 'Contesa a turno non disponibile');
    addBid(s, actor, command.slot, command.option, 1); select(s, active(s).filter(f => !c.passed.includes(f)));
  } else if (command.type === 'contest-pass') {
    check(c.stage === 'contest' && c.contest === 'turn' && !c.passed.includes(actor), 'Passaggio non valido'); c.passed.push(actor);
    const remaining = active(s).filter(f => !c.passed.includes(f)); if (remaining.length) select(s, remaining); else beginResolution(s, h, rng);
  } else if (command.type === 'secret-bid') {
    check(c.stage === 'contest' && c.contest === 'secret' && command.slot === c.secretSlot && !(actor in c.secret), 'Offerta segreta non disponibile');
    check(Number.isInteger(command.count) && command.count >= 0, 'Numero cubi non valido');
    const card = FACTION_CARDS.find(d => d.id === c.slots[c.secretSlot]?.cardId); check(card && command.count <= card.cost, 'Limite Costo superato');
    if (command.count) {
      check(Number.isInteger(command.option) && card.options[command.option!], 'Opzione non valida');
      const color = command.color ?? card.options[command.option!].boost.track; check(TRACKS.includes(color) && c.pools[actor][color] >= command.count, 'Cubi insufficienti o colore non valido');
    }
    // No inventory changes until simultaneous reveal: stock cannot expose sealed counts.
    c.secret[actor] = { option: command.option ?? 0, count: command.count, ...(command.color ? { color: command.color } : {}) };
    const remaining = active(s).filter(f => !(f in c.secret));
    if (remaining.length) first(s, remaining);
    else {
      for (const f of active(s)) { const bid = c.secret[f]!; if (bid.count && (!bid.color || bid.color === card.options[bid.option].boost.track)) addBid(s, f, c.secretSlot, bid.option, bid.count); }
      c.secret = {}; c.secretSlot++;
      if (c.secretSlot === c.slots.length) beginResolution(s, h, rng); else first(s, active(s));
    }
  } else if (command.type === 'pass-operation') {
    check(c.stage === 'operations' && s.phase === 'ops' && !c.passed.includes(actor), 'Passaggio Operazioni non valido');
    c.passed.push(actor); nextOperation(s, h, rng);
  } else operation(s, actor, command, h, rng);
}
function botBid(s: EngineState, actor: Faction): {slot: number; option: number} | undefined {
  const c = s.cube!, id = s.lastBotCards?.[actor];
  const rule = metadata.bots[id as keyof typeof metadata.bots]; check(rule, 'Metadati Contesa BOT v14 mancanti');
  if ((c.botSpent[actor] ?? 0) >= rule.count) return;
  const leader = active(s).slice().sort((a, b) => s.players[b].points - s.players[a].points)[0];
  const slots = c.contest === 'secret' ? [c.secretSlot] : c.slots.map((_, i) => i);
  for (const own of [true, false]) for (const color of rule.colors as Track[]) for (const slot of slots) {
    if (c.pools[actor][color] < 1) continue;
    const card = FACTION_CARDS.find(d => d.id === c.slots[slot].cardId)!, previous = c.slots[slot].bids[actor];
    if ((previous?.count ?? 0) >= card.cost) continue;
    const option = card.options.findIndex((o, i) => o.boost.track === color && (!previous || previous.option === i) &&
      (own ? o.boost.faction === actor : o.correlation.faction === leader && o.correlation.delta < 0));
    if (option >= 0) return {slot, option};
  }
}
function botOperation(s: EngineState, actor: Faction, action: BotAction): CubeOperation | undefined {
  if (action.kind === 'develop') {
    if (!s.units.some(u => u.faction === actor)) {
      const unit = UNITS.find(u => u.faction === actor && u.name === BOT_BASE_UNIT[actor]), territoryId = BOT_INFLUENCE[s.lastBotCards![actor]!];
      if (unit && canDeploy(s, actor, unit.id, territoryId)) return {type: 'deploy', unitId: unit.id, territoryId};
    }
    return {type: 'develop', track: action.track, correlation: chooseBotCorrelation(s, actor, action.track)};
  }
  if (action.kind === 'global') {
    const delta = action.delta === 'zero' ? -Math.sign(s.globals.Opinione) : action.delta;
    if ((delta === 1 || delta === -1) && pressureAllowed(actor, action.track, delta) && !s.cube!.pressured[actor]?.includes(action.track)) return {type: 'pressure', track: action.track, delta};
  }
  if (action.kind === 'track' && action.change.faction === actor && action.change.delta > 0) return {type: 'develop', track: action.change.track, correlation: chooseBotCorrelation(s, actor, action.change.track)};
  if (action.kind === 'deploy') {
    const unit = UNITS.find(u => u.faction === actor && u.name.toLowerCase() === action.unit.toLowerCase()); if (!unit) return;
    const candidates = [action.territory, ...(unit.naval ? [unit.name === 'Flotta nel Mediterraneo' ? 'siria' : 'hormuz'] : TERRITORIES.filter(t => t.alignment[actor] === 0).map(t => t.id))];
    const territoryId = candidates.find(t => !!t && canDeploy(s, actor, unit.id, t));
    if (territoryId) return {type: 'deploy', unitId: unit.id, territoryId, ...(/intelligence|satelliti/i.test(unit.name) ? {target: FACTIONS.find(f => f !== actor)!} : {})};
  }
  if (action.kind === 'attack' && (actor === 'Iran' || actor === 'Coalizione') && s.globals['Crisi Bellica'] > 3) {
    const enemy = actor === 'Iran' ? 'Coalizione' : 'Iran';
    const territoryId = TERRITORIES.find(t => (!action.territory || action.territory === t.id) && s.units.some(u => u.faction === actor && u.territory === t.id) && s.units.some(u => u.faction === enemy && u.territory === t.id))?.id;
    if (territoryId) return {type: 'attack', territoryId};
  }
}
function advanceCubeBot(s: EngineState, actor: Faction, h: CubeHooks, rng: RNG) {
  const c = s.cube!;
  if (c.stage === 'commit') { applyCubeCommand(s, actor, {type: 'commit-card', cardId: s.players[actor].hand[0]}, h, rng); return; }
  // A human seat may have switched to stand-in after committing its card.
  if (!s.lastBotCards?.[actor]) {
    const deck = s.botDecks[actor][weakestTrack(s, actor)], id = deck.shift(); check(id, 'Mazzo BOT vuoto');
    deck.push(id); (s.lastBotCards ??= {})[actor] = id;
  }
  if (c.stage === 'contest') {
    const bid = botBid(s, actor);
    if (c.contest === 'turn') applyCubeCommand(s, actor, bid ? {type: 'contest-bid', ...bid} : {type: 'contest-pass'}, h, rng);
    else {
      const id = s.lastBotCards![actor]!, rule = metadata.bots[id as keyof typeof metadata.bots];
      const card = bid && FACTION_CARDS.find(d => d.id === c.slots[bid.slot].cardId)!;
      const count = bid && card ? Math.min(rule.count - (c.botSpent[actor] ?? 0), card.cost, c.pools[actor][card.options[bid.option].boost.track]) : 0;
      applyCubeCommand(s, actor, {type: 'secret-bid', slot: c.secretSlot, option: bid?.option, count}, h, rng);
    }
    return;
  }
  check(c.stage === 'operations', 'BOT fuori fase');
  if (!c.botMaintained.includes(actor)) { const u = chooseBotMaintenance(s, actor); if (u) { h.maintain(s, actor, u.id); c.botMaintained.push(actor); } }
  if (!c.botActions[actor]) {
    const card = BOT_CARDS.find(b => b.id === s.lastBotCards?.[actor]); check(card, 'Carta BOT mancante');
    c.botActions[actor] = botPlan(s, actor, botCondition(s, actor, card.condition) ? card.priority1 : card.priority2, card.condition);
  }
  const action = c.botActions[actor]!.shift(); let command = action && botOperation(s, actor, action);
  if (action && (!command || !canAfford(c.pools[actor], cubeCost(s, actor, command)))) {
    const card = BOT_CARDS.find(b => b.id === s.lastBotCards?.[actor])!;
    // Presence-minimum applies to the fallback's first Development as well.
    command = botOperation(s, actor, {kind: 'develop', track: card.track}); c.botActions[actor] = [];
    if (!command || !canAfford(c.pools[actor], cubeCost(s, actor, command))) command = undefined;
  }
  if (command) operation(s, actor, command, h, rng); else applyCubeCommand(s, actor, {type: 'pass-operation'}, h, rng);
}

/** Bounded candidates; reduce() remains the final legality authority. */
export function cubeCandidates(s: EngineState, actor: Faction): Command[] {
  const c = s.cube; if (!c || s.pending || s.roundClosure) return [];
  if (s.players[actor].neutral || c.stage === 'commit' && actor in c.committed ||
    c.stage === 'contest' && (c.contest === 'secret' ? actor in c.secret : c.passed.includes(actor)) ||
    c.stage === 'operations' && c.passed.includes(actor)) return [];
  if (s.players[actor].bot) return [{type: 'advance-bot'}];
  if (c.stage === 'commit') return s.players[actor].hand.length ? s.players[actor].hand.map(cardId => ({type: 'commit-card', cardId})) : [{type: 'commit-card'}];
  if (c.stage === 'contest') {
    const out: Command[] = c.contest === 'turn' ? [{type: 'contest-pass'}] : [{type: 'secret-bid', slot: c.secretSlot, count: 0}];
    for (const [slot, target] of c.slots.entries()) {
      if (c.contest === 'secret' && slot !== c.secretSlot) continue;
      const card = FACTION_CARDS.find(d => d.id === target.cardId)!;
      card.options.forEach((o, option) => {
        const previous = target.bids[actor]; if (previous && previous.option !== option) return;
        const max = Math.min(card.cost - (previous?.count ?? 0), c.pools[actor][o.boost.track]);
        if (c.contest === 'turn' && max > 0) out.push({type: 'contest-bid', slot, option});
        else if (c.contest === 'secret') for (let count = 1; count <= max; count++) out.push({type: 'secret-bid', slot, option, count});
      });
    }
    return out;
  }
  if (c.stage !== 'operations') return [];
  const out: Command[] = [{type: 'pass-operation'}];
  const add = (command: CubeOperation) => { if (canAfford(c.pools[actor], cubeCost(s, actor, command))) out.push(command); };
  for (const track of TRACKS) for (const correlation of [0, 1]) add({type: 'develop', track, correlation});
  for (const track of ['Nucleare', 'Sanzioni', 'Crisi Bellica', 'Opinione'] as GlobalTrack[]) if (!c.pressured[actor]?.includes(track)) for (const delta of [1, -1] as const) if (pressureAllowed(actor, track, delta)) add({type: 'pressure', track, delta});
  for (const t of TERRITORIES) {
    if (canInfluence(s, t.id)) add({type: 'influence', territoryId: t.id});
    for (const u of UNITS) if (u.faction === actor && canDeploy(s, actor, u.id, t.id)) {
      if (/intelligence|satelliti/i.test(u.name)) for (const target of FACTIONS) add({type: 'deploy', unitId: u.id, territoryId: t.id, target});
      else add({type: 'deploy', unitId: u.id, territoryId: t.id});
    }
    if ((actor === 'Iran' || actor === 'Coalizione') && s.units.some(u => u.faction === actor && u.territory === t.id) && s.units.some(u => u.faction === (actor === 'Iran' ? 'Coalizione' : 'Iran') && u.territory === t.id)) add({type: 'attack', territoryId: t.id});
  }
  for (const i of s.influence ?? []) if (i.faction !== actor && !presidio(s, i.faction, i.territory)) add({type: 'destabilize', influenceId: i.id});
  for (const u of s.units) if (u.faction === actor && u.rotated) add({type: 'maintain', unitId: u.id});
  for (const target of FACTIONS) if (canPeek(s, actor, target)) out.push({type: 'peek', target});
  return out;
}
