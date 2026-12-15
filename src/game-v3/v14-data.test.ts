import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import metadata from './v14-data.json';
import catalog from './catalog-data.json';
import { TRACKS } from './catalog-types';

/**
 * Authoritative v14 data only: both supplied PDFs, Appendix B pp.36-40 and
 * Appendix C pp.41-43. Regenerate/audit with scripts/import-v14-data.py.
 * Markdown loses colors and many counts; EN Markdown misreads CN-D5 as 3,
 * whereas BOTH original PDFs print 4. IT EU-C6 is a non-table continuation.
 * Core operation payment colors are audited by the importer on PDF p.12.
 */
const secret = new Set([
  'E01', 'E04', 'E05', 'E06', 'E09', 'E10', 'E17', 'E18', 'E20', 'E24',
  'E25', 'E26', 'E32', 'E33', 'E42', 'E43', 'E46', 'E53', 'E58', 'E62',
  'E63', 'E64', 'E70', 'E72',
]);
const ten = new Set([
  'E03', 'E04', 'E06', 'E10', 'E12', 'E20', 'E25', 'E33', 'E34', 'E36',
  'E39', 'E40', 'E42', 'E43', 'E48', 'E49', 'E53', 'E55', 'E56', 'E58',
  'E59', 'E64', 'E66', 'E72', 'E73',
]);

test('v14 metadata has exactly the existing 75 event IDs and 120 BOT IDs', () => {
  assert.deepEqual(Object.keys(metadata).sort(), ['bots', 'events']);
  assert.equal(Object.keys(metadata.events).length, 75);
  assert.equal(Object.keys(metadata.bots).length, 120);
  for (const kind of ['events', 'bots'] as const) {
    assert.deepEqual(Object.keys(metadata[kind]).sort(),
      catalog[kind].map(row => row.id).sort());
  }
});

test('all 75 event modes and advances match Appendix C, including printed +0', () => {
  for (const [id, value] of Object.entries(metadata.events)) {
    assert.deepEqual(Object.keys(value).sort(), ['advance', 'contest'], id);
    assert.equal(value.contest, secret.has(id) ? 'secret' : 'turn', id);
    assert.equal(value.advance, id === 'E71' || id === 'E74' ? 0 : ten.has(id) ? 10 : 5, id);
  }
  assert.equal(secret.size, 24);
  assert.equal(ten.size, 25);
  assert.equal(Object.values(metadata.events).filter(e => e.advance === 5).length, 48);
});

test('all 120 BOT rows contain two ordered real track colors and a printed count', () => {
  for (const [id, value] of Object.entries(metadata.bots)) {
    assert.deepEqual(Object.keys(value).sort(), ['colors', 'count'], id);
    assert.equal(value.colors.length, 2, id);
    assert.equal(new Set(value.colors).size, 2, id);
    for (const color of value.colors) assert.ok((TRACKS as readonly string[]).includes(color), id);
    assert.ok([2, 3, 4].includes(value.count), id);
  }
});

test('every six-card BOT deck retains its printed 2,2,3,3,4,4 cube budget', () => {
  for (const faction of ['IR', 'CO', 'RU', 'CN', 'EU']) {
    for (const track of ['E', 'M', 'D', 'C']) {
      const ids = Array.from({ length: 6 }, (_, i) => 'BOT-' + faction + '-' + track + (i + 1));
      const records = metadata.bots as Record<string, { colors: string[]; count: number }>;
      assert.deepEqual(ids.map(id => records[id]?.count), [2, 2, 3, 3, 4, 4]);
    }
  }
});

test('all 20 printed BOT color-priority pairs are preserved for all 120 cards', () => {
  // This is transcribed from vector symbols, NOT synthesized from track choice.
  const pairs = {
    IR: { E: ['Economia', 'Militare'], M: ['Militare', 'Economia'],
      D: ['Diplomazia', 'Militare'], C: ['Consenso', 'Militare'] },
    CO: { E: ['Economia', 'Diplomazia'], M: ['Militare', 'Diplomazia'],
      D: ['Diplomazia', 'Militare'], C: ['Consenso', 'Diplomazia'] },
    RU: { E: ['Economia', 'Militare'], M: ['Militare', 'Economia'],
      D: ['Diplomazia', 'Economia'], C: ['Consenso', 'Economia'] },
    CN: { E: ['Economia', 'Diplomazia'], M: ['Militare', 'Economia'],
      D: ['Diplomazia', 'Economia'], C: ['Consenso', 'Economia'] },
    EU: { E: ['Economia', 'Diplomazia'], M: ['Militare', 'Diplomazia'],
      D: ['Diplomazia', 'Consenso'], C: ['Consenso', 'Diplomazia'] },
  };
  const records = metadata.bots as Record<string, { colors: string[]; count: number }>;
  for (const [faction, decks] of Object.entries(pairs)) {
    for (const [track, colors] of Object.entries(decks)) {
      for (let i = 1; i <= 6; i++) {
        const id = 'BOT-' + faction + '-' + track + i;
        assert.deepEqual(records[id].colors, colors, id);
      }
    }
  }
});

test('BOT continuation headers and damaged Markdown cannot remove or corrupt rows', () => {
  assert.deepEqual(metadata.bots['BOT-CN-D5'], { colors: ['Diplomazia', 'Economia'], count: 4 });
  assert.deepEqual(metadata.bots['BOT-EU-C6'], { colors: ['Consenso', 'Diplomazia'], count: 4 });
});

test('complete bilingual-PDF metadata fingerprints protect all 195 source records', () => {
  const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  assert.equal(hash(metadata.events), '3b1b5046702531a06d3b4643be9dd8197aeb7fc820a50000b2504b9ec1701723');
  assert.equal(hash(metadata.bots), 'b09650b8f11cc3d8b6963c69a26f6eb0f7a7aaaee920c5924f35de1cea926a9c');
});
