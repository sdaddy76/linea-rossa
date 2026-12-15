import test, {afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {renderToStaticMarkup as render} from 'react-dom/server';
import {setLanguage,t} from '@/i18n';
import {VariantPicker,isGameVariant,rulebookFor} from './variants';
import {Materials} from './Materials';
afterEach(()=>setLanguage('it'));
test('v14 logs translate at render time without changing saved text',()=>{
  setLanguage('en');
  assert.equal(t('Carte anonime rivelate: 5; contesa secret.'),'Anonymous cards revealed: 5; secret contest.');
  assert.equal(t('Segna-turni v14: 5 → 10 (Evento).'),'v14 turn marker: 5 → 10 (Event).');
  assert.equal(t('Slot v14: [NT09] opzione 1, a favore di Europa.'),'v14 slot: [NT09] option 1, favouring Europe.');
});
test('ruleset is a separate pre-start choice from duration, default Classic',()=>{
  const classic=render(<VariantPicker value="classic" onChange={()=>{}}/>);
  assert.match(classic,/name="game-variant"[^>]*checked=""[^>]*value="classic"|value="classic"[^>]*checked=""/);
  assert.ok(classic.includes('Classica · Carte e OP'));
  assert.ok(classic.includes('v14 · Cubi e carte simultanee'));
  assert.ok(!classic.includes('value="media"'));
  assert.equal(isGameVariant('v14'),true);
  assert.equal(isGameVariant('classic'),true);
  assert.equal(isGameVariant('media'),false);
  setLanguage('en');
  const en=render(<VariantPicker value="v14" onChange={()=>{}}/>);
  assert.ok(en.includes('Cubes &amp; simultaneous cards'));
  assert.ok(en.includes('rulebook_v14_en.pdf'));
});
test('each variant links the appropriate language-specific official PDF',()=>{
  assert.equal(rulebookFor('classic','it'),'/assets/tabletop-v3/regolamento.pdf');
  assert.equal(rulebookFor('classic','en'),'/assets/tabletop-v3/en/regolamento.pdf');
  assert.equal(rulebookFor('v14','it'),'/assets/tabletop-v14/regolamento_v14_it.pdf');
  assert.equal(rulebookFor('v14','en'),'/assets/tabletop-v14/rulebook_v14_en.pdf');
  for(const [file,hash] of [['regolamento_v14_it.pdf','dc759e866a64ebe5e68ccf78e2d49479aa44422f7065be409eed070f29b4ca0d'],['rulebook_v14_en.pdf','538c2d95a53183c5e41593cd9ede14f7d9781de6c89ebc1bb844464c6b64c008']]) {
    // Digests of the exact source uploads; no agent-only paths in CI.
    const bytes=readFileSync('public/assets/tabletop-v14/'+file);
    assert.ok(bytes.subarray(0,5).toString()==='%PDF-');
    assert.ok(bytes.length>10000);
    assert.equal(createHash('sha256').update(bytes).digest('hex'),hash);
  }
  const it=render(<Materials variant="v14" onClose={()=>{}}/>);
  assert.ok(it.includes('regolamento_v14_it.pdf'));
  assert.ok(it.includes('indicazioni OP non valgono'));
  setLanguage('en');
  const en=render(<Materials variant="v14" onClose={()=>{}}/>);
  assert.ok(en.includes('rulebook_v14_en.pdf'));
  assert.ok(en.includes('OP labels do not apply'));
});
