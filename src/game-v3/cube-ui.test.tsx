import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { CubePlay, CubePaymentLabel, cubeBidLimit, cubePlayModel, type CubePlayModel, type CubePlayProps, type CubeSlotView } from './CubePlay';
import { FACTIONS, TRACKS } from './catalog-types';
import { FACTION_CARDS } from './catalog';
import { createGame, currentActor, reduce } from './engine';
import { setLanguage } from '@/i18n';
import { canSubmitCube } from './cubes';
import TabletopGamePage from './TabletopGamePage';
import { uiFixture } from './test-ui-store';

afterEach(() => setLanguage('it'));

const card = FACTION_CARDS.find(c => c.options.length === 3 && c.cost >= 2 && c.options.some(option => option.boost.faction === c.origin))!;
const inventory = Object.fromEntries(FACTIONS.map(f => [f, Object.fromEntries(TRACKS.map(t => [t, 4]))])) as CubePlayModel['inventory'];
const model = (patch: Partial<CubePlayModel> = {}): CubePlayModel => ({
  key: 'round-1-lap-1', stage: 'commit', own: 'Iran', actor: 'Iran', canAct: true, busy: false,
  inventory: structuredClone(inventory), order: [...FACTIONS], participants: [...FACTIONS], ready: [], passed: [],
  hand: [card.id], slots: [], sealed: [], operations: [], ...patch,
});
const callbacks: Omit<CubePlayProps, 'model'> = { onCommit() {}, onBid() {}, onSeal() {}, onPass() {}, onOperation() {} };
const render = (patch: Partial<CubePlayModel> = {}) => renderToStaticMarkup(<CubePlay model={model(patch)} {...callbacks} />);
test('zero-cube Neutral outcomes are Event-order ties, never origin defaults',()=>{
  const s=createGame({bots:[],variant:'v14'},()=>0.3);
  const neutral=FACTION_CARDS.find(c=>c.origin==='Neutrale')!;
  s.pending=null; s.cube!.stage='operations';
  s.cube!.slots=[{cardId:neutral.id,bids:{},winner:1}];
  assert.equal(cubePlayModel(s,'Iran',true,false)!.slots[0].outcome!.reason,'tie');
});

test('cube inventory is labelled per faction and track without relying on colour alone', () => {
  const html = render();
  for (const faction of FACTIONS) for (const track of TRACKS) assert.ok(html.includes(`${faction} · ${track}: 4`));
  for (const track of TRACKS) assert.ok(html.includes(`data-track="${track}"`));
  assert.ok(html.includes('Conferma carta coperta'));
  assert.ok(html.includes('aria-pressed="false"'));
  assert.ok(!html.includes(' OP'));
});

test('ready card commits show readiness only, not the committed card or its owner', () => {
  const html = render({ ready: ['Iran'], hand: [card.id] });
  assert.ok(html.includes('La tua carta coperta è pronta'));
  assert.ok(html.includes('Iran · Pronta ✓'));
  assert.ok(!html.includes(card.id));
  assert.ok(!html.includes('Conferma carta coperta'));
});

test('bid availability enforces the option colour, the printed per-card cap and one option per faction', () => {
  const track = card.options[0].boost.track;
  const counts = { Economia: 0, Militare: 0, Diplomazia: 0, Consenso: 0, [track]: 1 };
  const slot: CubeSlotView = { index: 0, cardId: card.id, bids: [] };
  assert.equal(cubeBidLimit(slot, 'Iran', counts, 0), 1);
  assert.equal(cubeBidLimit(slot, null, counts, 0), 0);
  assert.equal(cubeBidLimit({ ...slot, bids: [{ faction: 'Iran', option: 0, quantity: card.cost }] }, 'Iran', inventory.Iran, 0), 0);
  assert.equal(cubeBidLimit({ ...slot, bids: [{ faction: 'Iran', option: 1, quantity: 1 }] }, 'Iran', inventory.Iran, 0), 0);
  assert.equal(cubeBidLimit({ ...slot, bids: [{ faction: 'Coalizione', option: 1, quantity: card.cost }] }, 'Iran', inventory.Iran, 0), card.cost);
});

test('turn bidding exposes exactly one-cube actions and a permanent contest pass', () => {
  const html = render({ stage: 'turn-bid', slots: [{ index: 0, cardId: card.id, bids: [] }] });
  assert.ok(html.includes('Offri 1 cubo'));
  assert.ok(html.includes('Passa · niente altre offerte in questo giro'));
  assert.ok(html.includes('Slot pubblici mescolati · nessun proprietario'));
  assert.ok(!html.includes('Gioca evento'));
  assert.ok(!html.includes(' OP'));
});

test('secret offers have a labelled integer quantity, seal action and public ready indicators only', () => {
  const patch: Partial<CubePlayModel> = { stage: 'secret-bid', secretSlot: 0, slots: [{ index: 0, cardId: card.id, bids: [] }], sealed: ['Coalizione'] };
  const html = render(patch);
  assert.ok(html.includes('Quantità segreta'));
  assert.ok(html.includes('type="number" min="0" max="0" step="1"'));
  assert.ok(html.includes('Sigilla offerta'));
  assert.ok(html.includes('Coalizione · Pronta ✓'));
  const ready = render({ ...patch, sealed: ['Iran', 'Coalizione'] });
  assert.ok(ready.includes('Offerta sigillata'));
  assert.ok(!ready.includes('Sigilla offerta'));
  assert.ok(!ready.includes('Quantità segreta'));
});

test('public reveals explain majority, turn-order ties and origin-faction defaults', () => {
  for (const [reason, explanation] of [
    ['most', 'Questa opzione ha ricevuto più cubi.'],
    ['tie', 'Pareggio: vince la fazione favorita'],
    ['default', 'Nessun cubo: si applica l’opzione della fazione di origine.'],
  ] as const) {
    const html = render({ stage: 'reveal', slots: [{ index: 0, cardId: card.id, bids: [{ faction: 'Iran', option: 0, quantity: 1 }], outcome: { option: 0, reason, resolved: true } }] });
    assert.ok(html.includes(explanation));
    assert.ok(html.includes('Opzione vincente: 1'));
    assert.ok(html.includes('cubi restituiti alla riserva comune'));
  }
});

test('operations display engine-provided split payments and disabled affordability reasons', () => {
  const html = render({ stage: 'operations', operations: [
    { id: 'deploy', title: { it: 'Schieramento', en: 'Deployment' }, payment: { Militare: 3, Economia: 1 }, available: true },
    { id: 'influence', title: { it: 'Influenza', en: 'Influence' }, payment: { Diplomazia: 2 }, available: false, unavailableReason: { it: 'Diplomazia insufficiente', en: 'Insufficient Diplomacy' } },
  ] });
  assert.ok(html.includes('3 Militare'));
  assert.ok(html.includes('1 Economia'));
  assert.ok(html.includes('2 Diplomazia'));
  assert.ok(html.includes('Diplomazia insufficiente'));
  assert.ok(html.includes('disabled="">Influenza</button>'));
  assert.ok(html.includes('Passa Operazioni'));
  assert.ok(!html.includes(' OP'));
  assert.ok(renderToStaticMarkup(<CubePaymentLabel payment={{ Economia: 0 }} />).includes('Nessun cubo'));
});

test('busy and spectator views expose no enabled gameplay actions and no private hand', () => {
  const busy = render({ busy: true });
  assert.ok(busy.includes('Salvataggio della mossa'));
  assert.ok(busy.includes('disabled="" aria-pressed'));
  const spectator = render({ own: null, canAct: false, hand: [] });
  assert.ok(!spectator.includes('La tua mano'));
  assert.ok(!spectator.includes('Conferma carta coperta'));
  assert.ok(!spectator.includes(card.id));
});

test('v14 layout is local, theme-aware and uses no controls-covering overlay', () => {
  const css = readFileSync('src/game-v3/cube-play.css', 'utf8');
  assert.ok(css.includes('data-readability="high"'));
  assert.ok(css.includes(':focus-visible'));
  assert.ok(css.includes('min-height: 44px'));
  assert.ok(css.includes('@media (max-width: 600px)'));
  assert.ok(!css.includes('position: fixed'));
  assert.ok(!css.includes('!important'));
});

test('real v14 page retains shared board, objectives and log while hiding classic controls', () => {
  uiFixture.state = createGame({ bots: [], variant: 'v14' }, () => 0.3);
  uiFixture.own = 'Iran'; uiFixture.member = true;
  const html = renderToStaticMarkup(<TabletopGamePage onBack={() => {}} />);
  assert.ok(html.includes('v14 · Carte simultanee e cubi colorati'));
  assert.ok(html.includes('Conferma carta coperta'));
  assert.ok(html.includes('Registro pubblico'));
  assert.ok(html.includes('I tuoi obiettivi segreti'));
  assert.ok(html.includes('Zoom della mappa'));
  assert.ok(html.includes('/assets/tabletop-v14/regolamento_v14_it.pdf'));
  assert.ok(!html.includes('OP disponibili'));
  assert.ok(!html.includes('scegli evento oppure OP'));
  assert.ok(!html.includes('Gioca evento'));
  assert.ok(!html.includes('card-motion-layer'));
});

test('actual engine commits are simultaneous and only public readiness crosses the UI adapter', () => {
  let s = createGame({ bots: [], variant: 'v14' }, () => 0.3);
  s.order = [...FACTIONS]; s.turnIndex = 0;
  assert.equal(currentActor(s), 'Iran');
  assert.equal(canSubmitCube(s, 'Europa', 'commit-card'), true);
  const id = s.players.Europa.hand[0];
  s = reduce(s, 'Europa', { type: 'commit-card', cardId: id }, () => 0.3);
  const view = cubePlayModel(s, 'Iran', true, false)!;
  assert.ok(view.ready.includes('Europa'));
  assert.equal(view.slots.length, 0);
  assert.ok(!Object.keys(view).includes('committed'));
  assert.equal(s.cube!.committed.Europa, id);
  for (const faction of FACTIONS.filter(f => f !== 'Europa')) s = reduce(s, faction, { type: 'commit-card', cardId: s.players[faction].hand[0] }, () => 0.3);
  const publicView = cubePlayModel(s, 'Iran', true, false)!;
  assert.equal(publicView.slots.length, 5);
  for (const slot of publicView.slots) assert.deepEqual(Object.keys(slot).sort(), ['bids', 'cardId', 'index']);
  assert.ok(Object.values(s.cube!.committed).every(value => value === null));
});

test('engine secret choices never cross the adapter, and readiness renders without their values', () => {
  let s = createGame({ bots: [], variant: 'v14' }, () => 0.3);
  s.cube!.contest = 'secret';
  for (const faction of FACTIONS) s = reduce(s, faction, { type: 'commit-card', cardId: s.players[faction].hand[0] }, () => 0.3);
  const slot = s.cube!.secretSlot;
  s = reduce(s, 'Coalizione', { type: 'secret-bid', slot, option: 0, count: 1 }, () => 0.3);
  const view = cubePlayModel(s, 'Iran', true, false)!;
  assert.deepEqual(view.sealed, ['Coalizione']);
  assert.ok(!Object.keys(view).includes('secret'));
  assert.ok(view.slots.every(slot => slot.bids.length === 0));
  const html = renderToStaticMarkup(<CubePlay model={view} {...callbacks} />);
  assert.ok(html.includes('Coalizione · Pronta ✓'));
  assert.ok(html.includes('Sigilla offerta'));
  for (const faction of FACTIONS.filter(f => f !== 'Coalizione')) s = reduce(s, faction, { type: 'secret-bid', slot, count: 0 }, () => 0.3);
  const revealed = cubePlayModel(s, 'Iran', true, false)!;
  assert.equal(revealed.secretSlot, slot + 1);
  assert.deepEqual(revealed.sealed, []);
  assert.deepEqual(revealed.slots[slot].bids, [{ faction: 'Coalizione', option: 0, quantity: 1 }]);
});

test('engine turn contest reaches interactive cube operations and hides the legacy budget', () => {
  let s = createGame({ bots: [], variant: 'v14' }, () => 0.3);
  s.cube!.contest = 'turn';
  // The 30 origin-less neutral defaults require a separate official ruling;
  // this flow tests only unambiguous origin options and no global endgame.
  const ordinary = FACTION_CARDS.filter(c => c.options.some(option => option.boost.faction === c.origin) && c.options.every(option => option.globals.length === 0));
  FACTIONS.forEach((faction, index) => { s.players[faction].hand = [ordinary[index].id]; });
  for (const faction of FACTIONS) s = reduce(s, faction, { type: 'commit-card', cardId: s.players[faction].hand[0] }, () => 0.3);
  for (let n = 0; n < 30 && s.cube!.stage !== 'operations'; n++) {
    const actor = currentActor(s)!;
    s = reduce(s, actor, s.pending?.kind === 'veto' ? { type: 'veto', use: false } : { type: 'contest-pass' }, () => 0.3);
  }
  assert.equal(s.cube!.stage, 'operations');
  uiFixture.state = s; uiFixture.own = currentActor(s); uiFixture.member = true;
  const html = renderToStaticMarkup(<TabletopGamePage onBack={() => {}} />);
  assert.ok(html.includes('Operazioni · pagamenti in cubi colorati'));
  assert.ok(html.includes('Passa Operazioni'));
  assert.ok(html.includes('Cubi del colore richiesto insufficienti'));
  assert.ok(html.includes('Sviluppo'));
  assert.ok(html.includes('Schiera'));
  assert.ok(!html.includes('OP disponibili'));
});

test('v14 shared interruptions stay interactive, including discard with no action-point labels', () => {
  for (const phase of ['veto', 'support', 'control', 'discard', 'casualty'] as const) {
    const s = createGame({ bots: [], variant: 'v14' }, () => 0.3);
    s.order = [...FACTIONS]; s.turnIndex = 0; s.phase = phase;
    s.pending = phase === 'veto' ? { kind: 'veto', actor: 'Iran', change: { faction: 'Iran', track: 'Militare', delta: -1 } }
      : phase === 'support' ? { kind: 'support', actor: 'Iran' }
      : phase === 'control' ? { kind: 'control', actor: 'Iran', territoryId: 'iraq', choices: ['Economia', 'Militare'] }
      : phase === 'casualty' ? { kind: 'casualty', actor: 'Iran', count: 1, unitIds: ['loss'] }
      : { kind: 'discard', actor: 'Iran', count: 1, limit: 4 };
    if (phase === 'casualty') s.units = [{ id: 'loss', type: 'IR-U01', faction: 'Iran', territory: 'iran', placedRound: 1, rotated: false }];
    uiFixture.state = s; uiFixture.own = 'Iran'; uiFixture.member = true;
    const html = renderToStaticMarkup(<TabletopGamePage onBack={() => {}} />);
    assert.ok(html.includes(({ veto: 'Usa il veto', support: 'Sostieni attaccante', control: 'Economia +1', discard: 'Conferma scarto', casualty: 'Conferma perdite' })[phase]));
    assert.ok(!/aria-label="[^"]*\bOP\b/.test(html));
  }
});

test('v14 renders actionable English copy and the English rules PDF without shared JSON edits', () => {
  setLanguage('en');
  const html = render();
  assert.ok(html.includes('Confirm face-down card'));
  assert.ok(html.includes('Available cubes · by faction and track'));
  assert.ok(html.includes('green: Support'));
  assert.ok(!html.includes('Conferma carta coperta'));
  uiFixture.state = createGame({ bots: [], variant: 'v14' }, () => 0.3);
  uiFixture.own = 'Iran'; uiFixture.member = true;
  const page = renderToStaticMarkup(<TabletopGamePage onBack={() => {}} />);
  assert.ok(page.includes('/assets/tabletop-v14/rulebook_v14_en.pdf'));
  assert.ok(page.includes('Confirm face-down card'));
});

test('presentation never invents a default winner for an unresolved origin-less neutral card', () => {
  const neutral = FACTION_CARDS.find(c => !c.options.some(option => option.boost.faction === c.origin))!;
  assert.ok(neutral);
  const s = createGame({ bots: [], variant: 'v14' }, () => 0.3);
  s.cube!.stage = 'resolve';
  s.cube!.slots = [{ cardId: neutral.id, bids: {} }];
  const view = cubePlayModel(s, 'Iran', false, false)!;
  assert.equal(view.slots[0].outcome, undefined);
  assert.doesNotThrow(() => renderToStaticMarkup(<CubePlay model={view} {...callbacks} />));
});
