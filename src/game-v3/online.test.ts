import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { initializeTabletop, commitCommand, readTabletop, syncTabletop, toSaved } from './online';
import { database, server } from './test-client';
import { currentActor } from './engine';
import { HIDDEN } from './server-core';

beforeEach(() => {
  database.game = { created_by: 'host', status: 'lobby' };
  database.members = [{ faction: 'Iran', player_id: 'host', is_bot: false }];
  database.state = null; database.calls = [];
  server.row = null; server.user = 'host'; server.faction = 'Iran'; server.calls = []; server.fail = '';
});
test('l’avvio passa dal server: il browser non scrive lo stato della partita', async () => {
  const view = await initializeTabletop('game', 'host');
  assert.equal(server.calls[0].action, 'start');
  assert.ok(!database.calls.some(c => c.table === 'game_state' && c.operation !== 'select'));
  assert.equal(view.mine!.hand.length, 5);
  assert.equal(view.mine!.objectives.length, 3);
  assert.equal(Object.values(view.state.players).filter(p => p.bot).length, 4);
  assert.equal(database.game.status, 'active');
  assert.equal(database.game.track_limit, 60);
});
test('la durata scelta dall’host arriva al server', async () => {
  await initializeTabletop('game', 'host', 'breve');
  assert.equal(server.row!.state.mode, 'breve');
  assert.equal(database.game.track_limit, 30);
});
test('v14 arriva al server separata dalla durata e viene fissata nel salvataggio', async () => {
  const view = await initializeTabletop('game','host','breve',[],{},'v14');
  assert.equal(server.calls[0].action,'capabilities');
  assert.equal(server.calls[1].action,'start');
  assert.equal(server.calls[1].variant,'v14');
  assert.equal(view.state.variant,'v14');
  assert.equal(server.row!.state.mode,'breve');
  assert.equal(database.game.track_limit,30);
});
test('server precedente: v14 rifiutata prima di avviare per errore una Classica',async()=>{
  server.fail='Partita mancante.';
  await assert.rejects(initializeTabletop('game','host','media',[],{},'v14'),/aggiornamento del server/);
  assert.equal(server.row,null);
  assert.equal(database.game.status,'lobby');
  assert.ok(!server.calls.some(c=>c.action==='start'));
});
test('una modalità sconosciuta è rifiutata senza richieste al server',async()=>{
  await assert.rejects(initializeTabletop('game','host','media',[],{},'other' as never),/sconosciuta/);
  assert.equal(server.calls.length,0);
});
test('neutrali solo nei posti vuoti, e solo l’host avvia', async () => {
  await assert.rejects(initializeTabletop('game', 'host', 'media', ['Iran']), /senza giocatore/);
  server.user = 'other';
  await assert.rejects(initializeTabletop('game', 'other'), /creatore/);
});
test('il browser vede la propria mano e solo segnaposto per le altre', async () => {
  database.members.push({ faction: 'Europa', player_id: 'eu', is_bot: false });
  await initializeTabletop('game', 'host');
  const mine = await syncTabletop('game', 'Iran');
  assert.ok(mine.state.players.Iran.hand.every(c => c !== HIDDEN));
  assert.ok(mine.state.players.Europa.hand.every(c => c === HIDDEN));
  assert.ok(mine.state.players.Europa.objectives.every(c => c === HIDDEN));
});
test('una mossa con revisione superata è rifiutata con un messaggio chiaro', async () => {
  const start = toSaved(await initializeTabletop('game', 'host'), 'Iran');
  const actor = currentActor(start.state)!;
  const card = start.state.players.Iran.hand[0];
  const next = await commitCommand('game', start, actor, { type: 'begin-ops', cardId: card });
  assert.equal(next.revision, start.revision + 1);
  assert.equal(next.state.phase, 'ops');
  await assert.rejects(commitCommand('game', start, actor, { type: 'begin-ops', cardId: card }), /altro giocatore/);
});
test('il server rifiuta le mosse per conto di altre fazioni', async () => {
  database.members.push({ faction: 'Europa', player_id: 'eu', is_bot: false });
  const start = toSaved(await initializeTabletop('game', 'host'), 'Iran');
  const actor = currentActor(start.state)!;
  const other = actor === 'Iran' ? { user: 'eu', faction: 'Europa' as const } : { user: 'host', faction: 'Iran' as const };
  server.user = other.user; server.faction = other.faction;
  await assert.rejects(commitCommand('game', start, actor, { type: 'skip' }, other.faction), /solo la tua fazione/);
});
test('JSON sconosciuto o di edizioni precedenti non viene scambiato per la nuova edizione', () => {
  assert.equal(readTabletop(null), null);
  assert.equal(readTabletop({ special_uses: { veto_russia: 3 } }), null);
  assert.equal(readTabletop({ special_uses: { tabletop_v3: { revision: 0, state: { version: 2 } } } }), null);
});
test('posti IA: scelti all’avvio, mani nascoste, il server li fa muovere finché tocca a loro', async () => {
  const { aiStep } = await import('./online');
  const { aiActor } = await import('./server-core');
  const view = await initializeTabletop('game', 'host', 'breve', [], { Coalizione: 'facile', Cina: 'medio' });
  assert.deepEqual(server.row!.state.ai, { Coalizione: 'facile', Cina: 'medio' });
  assert.equal(server.row!.state.players.Coalizione.bot, false);
  assert.equal(server.row!.state.players.Russia.bot, true);
  assert.ok(view.state.players.Coalizione.hand.every(c => c === HIDDEN), 'la mano dell’IA resta coperta');
  const after = await aiStep('game', 'Iran');
  assert.equal(aiActor(server.row!.state), null);
  assert.equal(server.calls.at(-1)!.action, 'ai-step');
  assert.ok(after.revision >= view.revision);
});
test('posti IA: un giocatore che si siede ha la precedenza sull’IA', async () => {
  database.members.push({ faction: 'Europa', player_id: 'eu', is_bot: false });
  await initializeTabletop('game', 'host', 'breve', [], { Europa: 'difficile', Russia: 'facile' });
  assert.deepEqual(server.row!.state.ai, { Russia: 'facile' });
  assert.equal(server.row!.state.players.Europa.bot, false);
});
