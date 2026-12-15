import { useSyncExternalStore } from 'react';
import official from './official-en.json';
import publicEnglish from './public-en.json';
import gameEnglish from './game-en.json';
import engineEnglish from './engine-en.json';
import englishAssets from '../../public/assets/tabletop-v3/en/manifest.json';

export type Language = 'it' | 'en';
const STORAGE_KEY = 'linea-rossa-language';
const listeners = new Set<() => void>();
export function resolveLanguage(href: string, stored: string | null): Language {
  const query = new URL(href).searchParams.get('lang');
  return query === 'en' || query === 'it' ? query : stored === 'en' ? 'en' : 'it';
}
function initialLanguage(): Language {
  if (typeof window === 'undefined') return 'it';
  try {
    return resolveLanguage(window.location.href, window.localStorage.getItem(STORAGE_KEY));
  } catch { return 'it'; }
}
let currentLanguage: Language = initialLanguage();
export const getLanguage = (): Language => currentLanguage;
function subscribe(callback: () => void) {
  listeners.add(callback);
  return () => { listeners.delete(callback); };
}
function updateDocument() {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = currentLanguage;
  document.title = currentLanguage === 'en' ? 'Red Line — Crisis in the Gulf' : 'Linea Rossa — Crisi nel Golfo';
  document.querySelector('meta[name="description"]')?.setAttribute('content', currentLanguage === 'en'
    ? 'Play Red Line — Crisis in the Gulf. A strategic board game for 1–5 players: five factions, diplomacy and deterrence.'
    : 'Gioca a Linea Rossa — Crisi nel Golfo. Un gioco da tavolo strategico per 1–5 giocatori: cinque fazioni, diplomazia e deterrenza.');
}
export function setLanguage(language: Language): void {
  if (language !== 'it' && language !== 'en') return;
  const changed = currentLanguage !== language;
  currentLanguage = language;
  try {
    window.localStorage.setItem(STORAGE_KEY, language);
    const url = new URL(window.location.href);
    url.searchParams.set('lang', language);
    window.history.replaceState(window.history.state, '', url);
  } catch { /* Storage is optional in private browsing. */ }
  updateDocument();
  if (changed) for (const callback of listeners) callback();
}
export function useLanguage() {
  const language = useSyncExternalStore(subscribe, getLanguage, getLanguage);
  return { language, setLanguage };
}
if (typeof window !== 'undefined') {
  updateDocument();
  window.addEventListener('storage', event => {
    if (event.key !== STORAGE_KEY) return;
    const next = event.newValue === 'en' ? 'en' : 'it';
    if (next !== currentLanguage) {
      currentLanguage = next;
      updateDocument();
      for (const callback of listeners) callback();
    }
  });
}
const common: Record<string,string> = {
  'LINEA ROSSA':'RED LINE','Linea Rossa':'Red Line','CRISI NEL GOLFO':'CRISIS IN THE GULF',
  'Crisi nel Golfo':'Crisis in the Gulf','Iran':'Iran','Coalizione':'Coalition','Cina':'China',
  'Europa':'Europe','Russia':'Russia','Neutrale':'Neutral','Neutrali':'Neutral',
  'Economia':'Economy','Militare':'Military','Diplomazia':'Diplomacy','Consenso':'Support',
  'Nucleare':'Nuclear','Sanzioni':'Sanctions','Crisi Bellica':'War Crisis','Opinione':'World Opinion',
  'PV':'VP','PF':'IP','Fazione':'Faction','Fazioni':'Factions','Tracciati':'Tracks',
  'Chiudi':'Close','Annulla':'Cancel','Conferma':'Confirm','Indietro':'Back','Avanti':'Next',
  'Caricamento…':'Loading…','Caricamento...':'Loading…','Errore':'Error','Riprova':'Try again',
  'Tabellone':'Game board','Tabellone e plance':'Board and faction boards','Carte fazione':'Faction cards',
  'Eventi':'Events','Obiettivi':'Objectives','Unità':'Units','Influenza':'Influence',
  'Stretto di Hormuz':'Strait of Hormuz','Emirati':'UAE','Emirati Arabi':'UAE',
  'Arabia Saudita':'Saudi Arabia','Mar Rosso':'Red Sea','Golfo Persico':'Persian Gulf',
  'Oceano Indiano':'Indian Ocean','Mediterraneo':'Mediterranean','Bahrein':'Bahrain',
  'Libano':'Lebanon','Siria':'Syria','Israele':'Israel','Turchia':'Turkey',
  'Amico':'Friendly','Nemico':'Hostile','Crisi':'Crisis','Stabile':'Stable','Forte':'Strong',
  'Attacco':'Attack','Difesa':'Defence','Costo':'Cost','Costo OP':'OP cost',
  'Giocatore':'Player','Giocatori':'Players','Tu':'You','Vittoria':'Victory','Sconfitta':'Defeat',
  'Guerra totale':'Total war','Pace':'Peace','Passa':'Pass','Operazioni':'Operations','Evento':'Event',
  'Mano':'Hand','Scarti':'Discard pile','Mazzo':'Deck','Materiali':'Materials','Regolamento':'Rulebook',
  'partita':'game','partite':'games','unità':'units','carta':'card','carte':'cards',
  'libero':'empty','conteso':'contested','attiva':'active','ruotata':'rotated',
  'Sviluppo':'Develop','Schiera':'Deploy','Attacca':'Attack','Mantenimento':'Maintenance',
  'Blocco di Hormuz':'Hormuz Blockade','Forze convenzionali':'Conventional Forces',
};
const dictionary: Record<string,string> = { ...official.terms, ...publicEnglish, ...gameEnglish, ...engineEnglish, ...common };
const terms = Object.entries({...official.terms,...common})
  .filter(([key,value]) => key !== value && key.length > 2)
  .sort(([a],[b]) => b.length - a.length);
const escape = (value: string) => [...value].map(c => '^$\\.*+?()[]{}|'.includes(c) ? '\\'+c : c).join('');
const termPattern = new RegExp('(?<![\\p{L}\\p{N}_])(?:'+terms.map(([key])=>escape(key)).join('|')+')(?![\\p{L}\\p{N}_])','gu');
const termLookup = Object.fromEntries(terms);
// Translate recorded engine messages at the presentation boundary. The shared
// game JSON and every command/state key remain in their original language.
const templates = Object.entries({...publicEnglish,...gameEnglish,...engineEnglish})
  .filter(([key]) => /\{\d+\}/.test(key))
  .sort(([a],[b]) => b.replace(/\{\d+\}/g,'').length-a.replace(/\{\d+\}/g,'').length)
  .map(([key,value]) => {
    const captures: number[] = [];
    const parts = key.split(/(\{\d+\})/g).map(part => {
      if (/^\{\d+\}$/.test(part)) { captures.push(Number(part.slice(1,-1))); return '(.*?)'; }
      return escape(part);
    });
    return {pattern:new RegExp('^'+parts.join('')+'$','s'),value,captures};
  });
export function t(text: string | number | null | undefined): string {
  return translate(text,0);
}
function translate(text: string | number | null | undefined, depth: number): string {
  if (text == null) return '';
  const original = String(text);
  if (currentLanguage === 'it') return original;
  if (Object.prototype.hasOwnProperty.call(dictionary, original)) return dictionary[original];
  const trimmed = original.trim();
  if (Object.prototype.hasOwnProperty.call(dictionary, trimmed))
    return original.replace(trimmed, dictionary[trimmed]);
  if (depth < 3) for (const template of templates) {
    const match = template.pattern.exec(original);
    if (!match) continue;
    const values: Record<number,string> = {};
    template.captures.forEach((key,index) => { values[key]=translate(match[index+1],depth+1); });
    return template.value.replace(/\{(\d+)\}/g, (token,key) => values[Number(key)] ?? token);
  }
  // Explicit UI boundary only; never call on chat messages, usernames or input.
  return original.replace(termPattern, key => termLookup[key]);
}
const records = official.records as Record<string,Record<string,string>>;
function recordId(id: string): string {
  const alias = id.match(/^OBJ_(IRAN|COAL|RUSS|CINA|EU)_(\d{2})$/);
  return alias ? 'OBJ-'+({IRAN:'IR',COAL:'CO',RUSS:'RU',CINA:'CN',EU:'EU'}[alias[1]])+'-'+alias[2] : id;
}
export function displayName(entity: {id:string;name:string}): string {
  return currentLanguage === 'en' ? records[recordId(entity.id)]?.name ?? t(entity.name) : entity.name;
}
export function displayText<T extends {id:string}>(entity: T, field: string): string {
  const original = String(entity[field as keyof T] ?? '');
  return currentLanguage === 'en' ? records[recordId(entity.id)]?.[field] ?? t(original) : original;
}
const assetFiles = new Set(englishAssets.files);
export function hasEnglishAsset(url: string): boolean {
  const relative = url.replace(/^\/assets\/tabletop-v3\/(?:en\/)?/, '').split('?')[0];
  return assetFiles.has(relative);
}
export function assetUrl(url: string): string {
  if (currentLanguage !== 'en' || !url.startsWith('/assets/tabletop-v3/') || url.includes('/en/')) return url;
  const relative = url.slice('/assets/tabletop-v3/'.length).split('?')[0];
  if (relative === 'scheda-unita.pdf') return '/assets/tabletop-v3/en/aiuto-giocatore.pdf';
  return assetFiles.has(relative) ? '/assets/tabletop-v3/en/'+relative : url;
}
export function LanguageSwitch() {
  const {language} = useLanguage();
  return <div className="flex justify-end bg-slate-950 px-3 py-2 print:hidden"><nav aria-label={language === 'en' ? 'Language' : 'Lingua'} className="inline-flex rounded-xl border border-slate-500 bg-slate-950 p-1 shadow-lg">
    {(['it','en'] as const).map(value => <button key={value} type="button" lang={value}
      aria-label={value === 'it' ? 'Italiano' : 'English'} aria-pressed={language === value}
      onClick={() => setLanguage(value)}
      className={'min-h-10 min-w-11 rounded-lg px-3 py-2 text-sm font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-white '+(language === value ? 'bg-emerald-400 text-slate-950' : 'text-slate-200 hover:bg-slate-700')}>
      {value.toUpperCase()}
    </button>)}
  </nav></div>;
}
