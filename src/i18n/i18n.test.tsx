import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { renderToStaticMarkup as render } from 'react-dom/server';
import { getLanguage, setLanguage, resolveLanguage, t, displayName, displayText, assetUrl, hasEnglishAsset, LanguageSwitch } from './index';
import manifest from '../../public/assets/tabletop-v3/en/manifest.json';
import official from './official-en.json';
import { FACTION_CARDS, BOT_CARDS, EVENTS, OBJECTIVES, UNITS } from '@/game-v3/catalog';
import { createGame } from '@/game-v3/engine';
import { Materials } from '@/game-v3/Materials';
import { UnitArtwork } from '@/game-v3/Boards';
import { FactionCardFace } from '@/game-v3/FactionCardFace';
import { translateGameText } from '@/game-v3/GameSummary';
import GameReadabilityPreview from '@/game-v3/GameReadabilityPreview';
import CoverPage from '@/pages/home/CoverPage';
import RulesLibrary from '@/game-v3/tutorial/RulesLibrary';
import { getFactionCardFront, getObjectiveCardFront } from '@/data/card-graphics';
const officialRecords: Record<string, {name:string}> = official.records;

afterEach(() => { setLanguage('it'); });

test('Italian is default; an explicit language link overrides the saved preference', () => {
  assert.equal(resolveLanguage('https://linea-rossa.vercel.app/', null), 'it');
  assert.equal(resolveLanguage('https://linea-rossa.vercel.app/', 'en'), 'en');
  assert.equal(resolveLanguage('https://linea-rossa.vercel.app/?lang=it', 'en'), 'it');
  assert.equal(resolveLanguage('https://linea-rossa.vercel.app/?lang=en#/partita-guidata', 'it'), 'en');
  assert.equal(resolveLanguage('https://linea-rossa.vercel.app/?lang=xx', 'en'), 'en');
});

test('switch persists the preference and preserves URL route, parameters and saved game state', () => {
  const state=createGame({bots:[]},()=>0.3);
  const before=JSON.stringify(state);
  const values=new Map<string,string>();
  let href='https://linea-rossa.vercel.app/?invite=abc#/partita-guidata';
  const originalWindow=globalThis.window;
  Object.defineProperty(globalThis,'window',{configurable:true,value:{location:{href},localStorage:{setItem:(k:string,v:string)=>values.set(k,v)},history:{state:{navigation:'kept'},replaceState:(s:unknown,_title:string,url:URL)=>{assert.deepEqual(s,{navigation:'kept'});href=String(url);}}}});
  try {
    setLanguage('en');
    assert.equal(getLanguage(),'en');
    assert.equal(values.get('linea-rossa-language'),'en');
    assert.equal(href,'https://linea-rossa.vercel.app/?invite=abc&lang=en#/partita-guidata');
    assert.equal(t('Coalizione'),'Coalition');
    setLanguage('it');
    assert.equal(t('Coalizione'),'Coalizione');
    assert.equal(JSON.stringify(state),before);
  } finally { Object.defineProperty(globalThis,'window',{configurable:true,value:originalWindow}); }
});

test('all official card IDs and every English image/PDF exist, including Hormuz Blockade', () => {
  for(const item of [...FACTION_CARDS,...BOT_CARDS,...EVENTS,...OBJECTIVES,...UNITS]) {
    assert.ok(officialRecords[item.id],item.id);
    setLanguage('en');
    assert.equal(displayName(item),officialRecords[item.id].name,item.id);
  }
  assert.equal(manifest.files.length,702);
  for(const file of manifest.files)assert.ok(existsSync('public/assets/tabletop-v3/en/'+file),file);
  assert.ok(hasEnglishAsset('/assets/tabletop-v3/units/IR-U09.jpg'));
  const html=render(<UnitArtwork id="IR-U09"/>);
  assert.ok(html.includes('<img'));
  assert.ok(html.includes('/en/units/IR-U09.jpg'));
  assert.deepEqual(manifest.missingImages,[]);
});

test('asset resolvers switch fronts, backs and PDF links without changing card IDs', () => {
  const card=FACTION_CARDS[0];
  const original=JSON.stringify(card);
  const italian=getFactionCardFront(card.id,card.origin)!;
  setLanguage('en');
  assert.equal(getFactionCardFront(card.id,card.origin),italian.replace('/tabletop-v3/','/tabletop-v3/en/').split('?')[0]);
  assert.ok(getObjectiveCardFront(OBJECTIVES[0].id)!.includes('/en/'));
  assert.equal(assetUrl('/assets/tabletop-v3/regolamento.pdf'),'/assets/tabletop-v3/en/regolamento.pdf');
  assert.equal(assetUrl('/assets/tabletop-v3/scheda-unita.pdf'),'/assets/tabletop-v3/en/aiuto-giocatore.pdf');
  assert.equal(assetUrl('/shared-logo.svg'),'/shared-logo.svg');
  assert.equal(assetUrl(assetUrl(italian)),assetUrl(italian));
  assert.ok(render(<FactionCardFace card={card}/>).includes('/en/faction-cards/'));
  assert.equal(JSON.stringify(card),original);
  setLanguage('it');
  assert.equal(getFactionCardFront(card.id,card.origin),italian);
});

test('English materials, public pages, tutorial and real game UI render with English copy', () => {
  setLanguage('en');
  const cover=render(<CoverPage onPlay={()=>{}}/>);
  assert.ok(cover.includes('RED'));
  assert.ok(!cover.includes('CRISI NEL GOLFO'));
  const materials=render(<Materials onClose={()=>{}} initialCategory="Obiettivi" initialFaction="Coalizione"/>);
  assert.ok(materials.includes('/en/objectives/'));
  assert.ok(materials.includes('/en/regolamento.pdf'));
  assert.ok(!materials.includes('Materiali del gioco da tavolo'));
  const rules=render(<RulesLibrary onExit={()=>{}} onTutorial={()=>{}}/>);
  assert.ok(!rules.includes('Regole animate'));
  const game=render(<GameReadabilityPreview onBack={()=>{}}/>);
  assert.ok(game.includes(t('Registro pubblico')));
  assert.ok(!game.includes('Registro pubblico'));
  assert.ok(game.includes('/en/board.jpg'));
  assert.ok(render(<LanguageSwitch/>).includes('aria-label="English" aria-pressed="true"'));
});

test('switching back restores Italian UI and original assets', () => {
  setLanguage('en');
  setLanguage('it');
  const html=render(<GameReadabilityPreview onBack={()=>{}}/>);
  assert.ok(html.includes('Registro pubblico'));
  assert.ok(!html.includes('/tabletop-v3/en/'));
  assert.equal(t('Nucleare'),'Nucleare');
});

test('generated messages translate at render time and not in saved logs or user text', () => {
  const state=createGame({bots:[]},()=>0.3);
  const before=JSON.stringify(state);
  setLanguage('en');
  assert.equal(translateGameText('Coalizione'),'Coalition');
  assert.equal(translateGameText('Cina'),'China');
  assert.equal(t('Partita terminata: vince Coalizione (12).'),'Game over: Coalition wins (12).');
  assert.equal(translateGameText(FACTION_CARDS[0].name),displayName(FACTION_CARDS[0]));
  assert.equal(JSON.stringify(state),before);
  const chat=readFileSync('src/game-v3/GameChat.tsx','utf8');
  assert.ok(!/tr\(\s*(?:message|m)\.message/.test(chat));
  const entry=FACTION_CARDS[0];
  assert.equal(displayText(entry,'name'),displayName(entry));
});
