import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, reduce, currentActor, type EngineState, type Command } from './engine';
import { FACTIONS, TRACKS, FACTION_CARDS, BOT_CARDS, UNITS, INITIAL_TRACKS } from './catalog';
import { canSubmitCube, cubeIncome, cubeCost, canAfford, winningOption, startCubeRound, type CubeSlot } from './cubes';
import { candidateCommands } from './ai/legal';
import { botPlan } from './bots';
const rng = () => 0.31;
const card = FACTION_CARDS.find(c => c.origin === 'Iran' && !c.special && c.cost >= 2)!;
function fixture(): EngineState {
  const s = createGame({bots: [], variant: 'v14'}, rng);
  s.order = [...FACTIONS]; s.turnIndex = 0; s.phase = 'activation'; s.globals = {Nucleare: 4, Sanzioni: 3, 'Crisi Bellica': 7, Opinione: 0};
  for (const f of FACTIONS) { s.players[f].tracks = {...INITIAL_TRACKS[f]}; s.players[f].hand = [card.id]; }
  s.cube!.contest = 'turn'; s.cube!.advance = 5; return s;
}
function contest(s = fixture()): EngineState {
  for (const f of [...FACTIONS].reverse()) s = reduce(s, f, {type: 'commit-card', cardId: card.id}, rng);
  assert.equal(s.cube!.stage, 'contest'); return s;
}
function ops(s = fixture()): EngineState {
  s.cube!.stage = 'operations'; s.phase = 'ops'; s.ops = {actor: 'Iran', card: '', remaining: 0, pressured: []}; s.continuation = 'ops'; return s;
}
function passContest(s: EngineState): EngineState {
  for (let n = 0; n < 20 && s.cube!.stage === 'contest'; n++) s = reduce(s, currentActor(s)!, {type: 'contest-pass'}, rng);
  while (s.pending?.kind === 'veto') s = reduce(s, s.pending.actor, {type: 'veto', use: false}, rng);
  return s;
}
test('v14 is opt-in; classic saves and defaults do not acquire cube state', () => {
  const classic = createGame({bots: []}, rng);
  assert.equal(classic.variant, undefined); assert.equal(classic.cube, undefined); assert.equal(classic.rulesRevision, '2026-11-16');
  const s = fixture(); assert.equal(s.rulesRevision, '2026-11-21'); assert.equal(s.botInfluenceEdition, '2026-11-22');
  assert.throws(() => reduce(s, currentActor(s)!, {type: 'begin-ops', cardId: card.id}, rng));
});
test('income is 1/2/3, caps each colour at six, and neutrals get none', () => {
  assert.deepEqual([cubeIncome(1),cubeIncome(3),cubeIncome(4),cubeIncome(7),cubeIncome(8),cubeIncome(10)], [1,1,2,2,3,3]);
  const s = fixture(); s.players.Europa.neutral = true; s.cube!.pools.Europa = {Economia: 0, Militare: 0, Diplomazia: 0, Consenso: 0};
  for (let n = 0; n < 5; n++) startCubeRound(s);
  for (const t of TRACKS) assert.equal(s.cube!.pools.Iran[t], 6);
  for (const t of TRACKS) assert.equal(s.cube!.pools.Europa[t], 0);
});
test('commits may arrive out of order, remain hidden until all commit, and lose provenance on reveal', () => {
  let s = fixture();
  assert(canSubmitCube(s, 'Europa', 'commit-card'));
  s = reduce(s, 'Europa', {type: 'commit-card', cardId: card.id}, rng);
  assert.equal(s.cube!.slots.length, 0); assert.equal(s.cube!.committed.Europa, card.id);
  assert.throws(() => reduce(s, 'Europa', {type: 'commit-card', cardId: card.id}, rng));
  for (const f of FACTIONS.filter(f => f !== 'Europa')) s = reduce(s, f, {type: 'commit-card', cardId: card.id}, rng);
  assert.equal(s.cube!.slots.length, 5); assert(Object.values(s.cube!.committed).every(v => v === null));
  assert(s.cube!.slots.every(slot => !('actor' in slot) && !('owner' in slot)));
  assert(!s.log.some(line => line.includes('Europa') && line.includes(card.id)));
});
test('turn contest enforces one option and per-faction printed cap, and rejection is immutable', () => {
  let s = contest(); s.cube!.pools.Iran[card.options[0].boost.track] = 6;
  s = reduce(s, 'Iran', {type: 'contest-bid', slot: 0, option: 0}, rng);
  for (const f of FACTIONS.slice(1)) s = reduce(s, f, {type: 'contest-pass'}, rng);
  const saved = JSON.stringify(s);
  assert.throws(() => reduce(s, 'Iran', {type: 'contest-bid', slot: 0, option: 1}, rng)); assert.equal(JSON.stringify(s), saved);
  for (let n = 1; n < card.cost; n++) s = reduce(s, 'Iran', {type: 'contest-bid', slot: 0, option: 0}, rng);
  assert.throws(() => reduce(s, 'Iran', {type: 'contest-bid', slot: 0, option: 0}, rng));
  assert.throws(() => reduce(s, 'Europa', {type: 'contest-bid', slot: 1, option: 0}, rng));
});
test('tie favours option faction order, not bidder order; no bids favours card origin', () => {
  const s = fixture(), a = card.options[0].boost.faction, b = card.options[1].boost.faction;
  s.order = [b, a, ...FACTIONS.filter(f => f !== a && f !== b)];
  const slot: CubeSlot = {cardId: card.id, bids: {Iran: {option: 0, count: 1}, Europa: {option: 1, count: 1}}};
  assert.equal(winningOption(s, slot), 1);
  assert.equal(winningOption(s, {cardId: card.id, bids: {}}), card.options.findIndex(o => o.boost.faction === 'Iran'));
});
test('sealed bids can arrive simultaneously; stocks remain unchanged until reveal; wrong colours are refunded', () => {
  let s = contest(); s.cube!.contest = 'secret'; const before = structuredClone(s.cube!.pools);
  const wrong = TRACKS.find(t => t !== card.options[0].boost.track)!;
  s = reduce(s, 'Europa', {type: 'secret-bid', slot: 0, option: 0, count: 1, color: wrong}, rng);
  s = reduce(s, 'Iran', {type: 'secret-bid', slot: 0, option: 0, count: 1}, rng);
  assert.deepEqual(s.cube!.pools, before); assert.deepEqual(s.cube!.slots[0].bids, {});
  assert.throws(() => reduce(s, 'Iran', {type: 'secret-bid', slot: 0, count: 0}, rng));
  for (const f of FACTIONS.filter(f => f !== 'Europa' && f !== 'Iran')) s = reduce(s, f, {type: 'secret-bid', slot: 0, count: 0}, rng);
  assert.equal(s.cube!.secretSlot, 1); assert.equal(s.cube!.slots[0].bids.Iran!.count, 1);
  assert.equal(s.cube!.slots[0].bids.Europa, undefined); assert.deepEqual(s.cube!.pools.Europa, before.Europa);
  assert.equal(s.cube!.pools.Iran[card.options[0].boost.track], before.Iran[card.options[0].boost.track] - 1);
});
test('operations spend coloured cubes, return them to reserve, and rotate exactly one actor', () => {
  let s = ops(); const cost = cubeCost(s, 'Iran', {type: 'develop', track: 'Economia', correlation: 0});
  assert.equal(cost.Economia, 2); assert(canAfford(s.cube!.pools.Iran, cost));
  const before = s.cube!.reserve.Economia;
  s = reduce(s, 'Iran', {type: 'develop', track: 'Economia', correlation: 0}, rng);
  assert.equal(s.cube!.pools.Iran.Economia, 0); assert.equal(s.cube!.reserve.Economia, before + 2);
  assert.equal(currentActor(s), 'Coalizione'); assert.equal(s.lap, 1); assert.equal(s.cube!.stage, 'operations');
});
test('unit cost splits military and economy and ignores old economy-zone discount', () => {
  const s = ops(), u = UNITS.find(u => u.faction === 'Coalizione' && u.name === 'Convenzionale')!;
  s.players.Coalizione.tracks.Economia = 10;
  assert.deepEqual(cubeCost(s, 'Coalizione', {type: 'deploy', unitId: u.id, territoryId: 'kuwait'}), {Economia: 1, Militare: 1, Diplomazia: 0, Consenso: 0});
  assert.equal(cubeCost(s, 'Iran', {type: 'pressure', track: 'Nucleare', delta: 1}).Consenso, 2);
  assert.equal(cubeCost(s, 'Iran', {type: 'destabilize', influenceId: 'x'}).Diplomazia, 2);
  assert.equal(cubeCost(s, 'Iran', {type: 'maintain', unitId: 'x'}).Economia, 1);
});
test('two passes only, marker advances once by event amount, never by card costs', () => {
  let s = passContest(contest()); assert.equal(s.cube!.stage, 'operations'); assert.equal(s.turnMarker, 0);
  for (const f of FACTIONS) s = reduce(s, f, {type: 'pass-operation'}, rng);
  assert.equal(s.lap, 2); assert.equal(s.cube!.stage, 'commit'); assert.equal(s.turnMarker, 0);
  for (const f of FACTIONS) s.players[f].hand = [card.id];
  s = passContest(contest(s));
  for (const f of FACTIONS) s = reduce(s, f, {type: 'pass-operation'}, rng);
  while (s.pending?.kind === 'discard') s = reduce(s, s.pending.actor, {type: 'discard', cardIds: s.players[s.pending.actor].hand.slice(0, s.pending.count)}, rng);
  assert.equal(s.turnMarker, 5); assert.equal(s.actualRound, 2); assert.equal(s.lap, 1); assert.equal(s.cube!.stage, 'commit');
});
test('veto saved during v14 development resumes next operation, not classic activation', () => {
  let s = ops(); s.players.Europa.tracks.Diplomazia = 8;
  s = reduce(s, 'Iran', {type: 'develop', track: 'Economia', correlation: 1}, rng);
  assert.equal(s.phase, 'veto'); const pendingActor = s.pending!.actor;
  s = reduce(JSON.parse(JSON.stringify(s)), pendingActor, {type: 'veto', use: true}, rng);
  assert.equal(s.phase, 'ops'); assert.equal(currentActor(s), 'Coalizione'); assert.equal(s.lap, 1); assert.equal(s.turnIndex, 1);
});
test('legal candidates for v14 commit and ops use v14 commands, not classic OP', () => {
  assert(candidateCommands(fixture(), rng).every(c => c.type === 'commit-card'));
  const candidates = candidateCommands(ops(), rng);
  assert(candidates.some(c => c.type === 'pass-operation')); assert(!candidates.some(c => c.type === 'finish-ops'));
  for (const c of candidates) assert.doesNotThrow(() => reduce(ops(), 'Iran', c as Command, rng));
});
test('resolution dividends pay participating humans once per round, never BOTs', () => {
  let s = contest(); const favored = card.options[0].boost.faction;
  const helper = FACTIONS.find(f => f !== favored)!;
  s.cube!.slots = [0, 1].map(() => ({cardId: card.id, bids: {[helper]: {option: 0, count: 1}}}));
  const before = s.players[helper].points; s = passContest(s);
  assert.equal(s.players[helper].points, before + 1); assert.equal(s.players[helper].dividendUsed, true);
  const b = contest(); b.players[helper].bot = true;
  b.cube!.slots = [{cardId: card.id, bids: {[helper]: {option: 0, count: 1}}}];
  b.cube!.passed = FACTIONS.filter(f => f !== 'Iran'); b.turnIndex = 0;
  const resolved = reduce(b, 'Iran', {type: 'contest-pass'}, rng);
  assert.equal(resolved.players[helper].points, 0);
});
test('card resolution veto survives serialization, releases bids only once and starts operations once', () => {
  const negative = FACTION_CARDS.find(c => c.origin !== 'Neutrale' && c.options.some(o => o.correlation.delta < 0))!;
  const option = negative.options.findIndex(o => o.correlation.delta < 0), o = negative.options[option];
  let s = contest(); s.cube!.slots = [{cardId: negative.id, bids: {Iran: {option, count: 1}}}];
  s.players[o.correlation.faction].tracks.Diplomazia = 8;
  for (const f of FACTIONS) s = reduce(s, f, {type: 'contest-pass'}, rng);
  assert.equal(s.phase, 'veto'); assert.equal(s.cube!.cursor, 1);
  const reserve = structuredClone(s.cube!.reserve);
  s = reduce(JSON.parse(JSON.stringify(s)), s.pending!.actor, {type: 'veto', use: false}, rng);
  assert.equal(s.cube!.stage, 'operations'); assert.equal(currentActor(s), 'Iran'); assert.equal(s.turnIndex, 0);
  assert.deepEqual(s.cube!.reserve, reserve); assert.equal(s.discard.filter(id => id === negative.id).length, 1);
});
test('combat support and casualty interruptions resume the next v14 operation actor', () => {
  let s = ops();
  for (const [f, name] of [['Iran','Forze convenzionali'],['Coalizione','Convenzionale'],['Russia','Consiglieri militari']] as const) {
    const u = UNITS.find(u => u.faction === f && u.name === name)!;
    s.units.push({id: 'u' + s.nextUnit++, type: u.id, faction: f, territory: 'iraq', placedRound: 1, rotated: false});
  }
  s.cube!.pools.Iran.Militare = 4;
  s = reduce(s, 'Iran', {type: 'attack', territoryId: 'iraq'}, rng);
  assert.equal(s.phase, 'support'); assert.equal(s.pending!.actor, 'Russia');
  s = reduce(JSON.parse(JSON.stringify(s)), 'Russia', {type: 'support', side: 'none'}, rng);
  assert.equal(s.phase, 'casualty');
  const p = s.pending!; assert.equal(p.kind, 'casualty');
  if (p.kind !== 'casualty') throw new Error('casualties');
  s = reduce(JSON.parse(JSON.stringify(s)), p.actor, {type: 'casualties', unitIds: p.unitIds.slice(0, p.count)}, rng);
  assert.equal(s.phase, 'ops'); assert.equal(currentActor(s), 'Coalizione'); assert.equal(s.turnIndex, 1); assert.equal(s.lap, 1);
});
test('pressure limit is per global per faction per pass, despite alternating operations', () => {
  let s = ops(); s.cube!.pools.Iran.Consenso = 6;
  s = reduce(s, 'Iran', {type: 'pressure', track: 'Nucleare', delta: 1}, rng);
  for (const f of FACTIONS.slice(1)) s = reduce(s, f, {type: 'pass-operation'}, rng);
  assert.equal(currentActor(s), 'Iran');
  const saved = JSON.stringify(s); assert.throws(() => reduce(s, 'Iran', {type: 'pressure', track: 'Nucleare', delta: 1}, rng));
  assert.equal(JSON.stringify(s), saved);
  s = reduce(s, 'Iran', {type: 'pressure', track: 'Opinione', delta: -1}, rng);
  assert.equal(s.globals.Opinione, -1);
});
test('neutrals neither commit nor collect income; their options remain supportable', () => {
  const s = createGame({bots: [], neutrals: ['Iran','Coalizione','Russia','Cina'], variant: 'v14'}, rng);
  assert.equal(currentActor(s), 'Europa'); assert(!canSubmitCube(s, 'Iran', 'commit-card'));
  for (const t of TRACKS) assert.equal(s.cube!.pools.Iran[t], 0);
  assert.throws(() => reduce(s, 'Iran', {type: 'commit-card'}, rng));
});
test('all 30 zero-cube Neutral cards use the Event-order tie, not a fixed default', () => {
  const s = fixture();
  for (const c of FACTION_CARDS.filter(c => c.origin === 'Neutrale')) {
    for (const order of [FACTIONS,[...FACTIONS].reverse(),['Europa','Iran','Russia','Cina','Coalizione'] as const]) {
      s.order=[...order];
      const favored=s.order.find(f=>c.options.some(o=>o.boost.faction===f))!;
      assert.equal(c.options[winningOption(s,{cardId:c.id,bids:{}})].boost.faction,favored,c.id);
    }
    assert.equal(winningOption(s, {cardId: c.id, bids: {Iran: {option: 1, count: 1}}}), 1);
  }
});
test('zero-bid Neutral peace cards still apply their global effect',()=>{
  let s=contest(); const peace=FACTION_CARDS.find(c=>c.id==='NT09')!;
  s.order=['Europa',...FACTIONS.filter(f=>f!=='Europa')]; s.turnIndex=0;
  s.cube!.slots=[{cardId:peace.id,bids:{}}];
  const before=s.globals['Crisi Bellica']; s=passContest(s);
  assert.equal(s.cube!.slots[0].winner,0);
  assert.equal(s.globals['Crisi Bellica'],before+1);
  assert.ok(s.discard.includes(peace.id)); assert.equal(s.cube!.stage,'operations');
});
function seeded(seed: number) {
  let x = seed; return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 4294967296);
}
function checkCubes(s: EngineState) {
  const c = s.cube!;
  const unpaid = c.stage === 'contest' ? c.slots : c.stage === 'resolve' ? c.slots.slice(c.cursor) : [];
  for (const t of TRACKS) {
    for (const f of FACTIONS) assert(c.pools[f][t] >= 0 && c.pools[f][t] <= 6, f + '/' + t);
    const escrow = unpaid.reduce((n, slot) => {
      const def = FACTION_CARDS.find(d => d.id === slot.cardId)!;
      return n + Object.values(slot.bids).reduce((k, b) => k + (b && def.options[b.option].boost.track === t ? b.count : 0), 0);
    }, 0);
    assert.equal(c.reserve[t] + FACTIONS.reduce((n, f) => n + c.pools[f][t], 0) + escrow, 30, t + ' conservation');
  }
}
test('18 full-deck BOT games in all durations terminate without blocked manoeuvres or cube leaks', () => {
  for (const mode of ['breve','media','lunga'] as const) for (let seed = 1; seed <= 6; seed++) {
    const random = seeded(seed); let s = createGame({bots: [...FACTIONS], variant: 'v14', mode}, random);
    let n = 0;
    for (; n < 2500 && !s.result; n++) {
      checkCubes(s); const actor = currentActor(s); assert(actor, 'BOT waiting actor');
      s = reduce(s, actor, {type: 'advance-bot'}, random);
    }
    assert(s.result, mode + '/' + seed + ' must terminate within bound');
    assert(n < 2500); assert(s.actualRound >= 2); checkCubes(s);
  }
});
test('BOT pays for development, does not trigger correlations, and rotates to next actor', () => {
  let s = ops(); s.players.Iran.bot = true;
  const bot = BOT_CARDS.find(b => b.faction === 'Iran' && b.track === 'Economia')!;
  s.lastBotCards = {Iran: bot.id}; s.cube!.botActions.Iran = [{kind: 'develop', track: 'Economia'}];
  const base = UNITS.find(u => u.faction === 'Iran' && u.name === 'Forze convenzionali')!;
  s.units.push({id: 'u' + s.nextUnit++, type: base.id, faction: 'Iran', territory: 'iran', placedRound: 1, rotated: false});
  const china = s.players.Cina.tracks.Economia, eu = s.players.Europa.tracks.Economia;
  s = reduce(s, 'Iran', {type: 'advance-bot'}, rng);
  assert.equal(s.players.Iran.tracks.Economia, 5); assert.equal(s.cube!.pools.Iran.Economia, 0);
  assert.equal(s.players.Cina.tracks.Economia, china); assert.equal(s.players.Europa.tracks.Economia, eu);
  assert.equal(currentActor(s), 'Coalizione');
});
test('BOT free maintenance is once per ROUND across both real passes; other rotated units expire', () => {
  const random = seeded(3); let s = createGame({bots: [...FACTIONS], variant: 'v14', mode: 'lunga'}, random);
  const base = UNITS.find(u => u.faction === 'Iran' && u.name === 'Forze convenzionali')!;
  const ids = ['old-a', 'old-b'];
  for (const id of ids) s.units.push({id, type: base.id, faction: 'Iran', territory: 'iran', placedRound: 0, rotated: true});
  let renewals = 0, passTwo = false;
  for (let n = 0; n < 500 && s.actualRound === 1 && !s.result; n++) {
    const before = s.units.filter(u => ids.includes(u.id) && u.rotated).map(u => u.id);
    const actor = currentActor(s)!; s = reduce(s, actor, {type: 'advance-bot'}, random);
    renewals += before.filter(id => s.units.some(u => u.id === id && !u.rotated)).length;
    if (s.lap === 2 && s.actualRound === 1) { passTwo = true; assert(s.cube!.botMaintained.includes('Iran')); }
  }
  assert(passTwo); assert.equal(renewals, 1); assert.equal(s.actualRound, 2);
  assert.equal(s.units.filter(u => ids.includes(u.id)).length, 1);
});
test('BOT fallback obeys minimum presence and cannot deploy free units when cubes are missing', () => {
  let s = ops(); s.players.Iran.bot = true;
  const bot = BOT_CARDS.find(b => b.faction === 'Iran' && b.track === 'Economia')!;
  s.lastBotCards = {Iran: bot.id}; s.cube!.botActions.Iran = [{kind: 'deploy', unit: 'IRGC', territory: 'iran'}];
  s.cube!.pools.Iran.Militare = 0; s.cube!.pools.Iran.Economia = 2;
  s = reduce(s, 'Iran', {type: 'advance-bot'}, rng);
  assert.equal(s.units.length, 0); assert(s.cube!.passed.includes('Iran')); assert.equal(s.cube!.pools.Iran.Economia, 2);
});
test('all 120 BOT cards execute both printed manoeuvres with and without initial presence, bounded to one pass', () => {
  for (const bot of BOT_CARDS) for (const priority of [bot.priority1,bot.priority2]) for (const present of [false,true]) {
    let s = ops(); const actor = bot.faction; s.turnIndex = s.order.indexOf(actor); s.ops!.actor = actor;
    for (const f of FACTIONS) { s.players[f].neutral = f !== actor; s.players[f].bot = f === actor; }
    s.lastBotCards = {[actor]: bot.id}; s.cube!.pools[actor] = {Economia: 6, Militare: 6, Diplomazia: 6, Consenso: 6};
    s.cube!.botActions[actor] = botPlan(s, actor, priority, bot.condition);
    if (present) {
      const base = UNITS.find(u => u.faction === actor)!;
      s.units.push({id:'base', type:base.id, faction:actor, territory:'iran', placedRound:1, rotated:false});
    }
    let n = 0;
    for (; n < 32 && s.cube!.stage === 'operations' && !s.result; n++) {
      assert.equal(currentActor(s), actor, bot.id);
      s = reduce(s, actor, {type:'advance-bot'}, rng);
    }
    assert(n < 32, bot.id + ' bounded manoeuvre');
    assert(s.result || s.cube!.stage === 'commit', bot.id + ' must pass legally');
    for (const t of TRACKS) assert(s.cube!.pools[actor][t] >= 0, bot.id + ' pays all cubes');
  }
});
test('zero and ten event advances apply once, only after pass two', () => {
  for (const advance of [0,10]) {
    let s = fixture(); s.cube!.advance = advance;
    for (let pass = 1; pass <= 2; pass++) {
      for (const f of FACTIONS) s.players[f].hand = [card.id];
      s = passContest(contest(s));
      assert.equal(s.turnMarker, 0);
      for (const f of FACTIONS) s = reduce(s, f, {type:'pass-operation'}, rng);
    }
    assert.equal(s.turnMarker, advance); assert.equal(s.actualRound, 2);
  }
});
