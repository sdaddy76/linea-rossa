import { UnitArtwork } from './Boards';
import { t as tr, useLanguage, displayName, assetUrl } from '@/i18n';
import {useEffect,useState} from 'react';
import {BOT_CARDS, BOT_INFLUENCE, TERRITORIES, EVENTS, FACTIONS, FACTION_CARDS, OBJECTIVES, UNITS} from './catalog';
import {FactionCardFace} from './FactionCardFace';
import {getFactionCardBack, getObjectiveCardBack, getObjectiveCardFront} from '@/data/card-graphics';
import type {Faction} from './catalog-types';
import release from '../../public/assets/tabletop-v3/release.json';
import {PlayerAid} from './PlayerAid';
import {rulebookFor, type GameVariant} from './variants';
import {BOARD_ART, EVENT_BACK, RULEBOOK_URL, RULEBOOK_FILENAME, UNIT_REFERENCE_URL,
  botBackArt, botFrontArt, eventFrontArt, factionBoardArt, unitBackArt, unitFrontArt} from './art';

type Category = 'Tabellone e plance' | 'Carte fazione' | 'Eventi' | 'BOT' | 'Obiettivi' | 'Unità';
export function Materials({onClose, initialCategory = 'Tabellone e plance', initialFaction = 'Iran', initialBack = false, variant = 'classic'}: {
  onClose: () => void; initialCategory?: Category; initialFaction?: Faction; initialBack?: boolean; variant?: GameVariant;
}) {
  const { language } = useLanguage();
  const rulebook = rulebookFor(variant,language);
  const [category,setCategory] = useState<Category>(initialCategory);
  const [faction,setFaction] = useState<Faction>(initialFaction);
  const [back,setBack] = useState(initialBack);
  const [aid,setAid] = useState(false);
  const [zoom,setZoom] = useState<{src:string;title:string}|null>(null);
  const [cardZoom,setCardZoom] = useState<string|null>(null);
  useEffect(()=>{
    const close=(event:KeyboardEvent)=>{if(event.key==='Escape'){if(cardZoom)setCardZoom(null);else if(zoom)setZoom(null);else onClose();}};
    window.addEventListener('keydown',close);
    return ()=>window.removeEventListener('keydown',close);
  },[zoom,cardZoom,onClose]);
  const cards = FACTION_CARDS.filter(c=>c.origin===faction||c.origin==='Neutrale');
  const enlarged = FACTION_CARDS.find(c=>c.id===cardZoom);
  const images = category === 'Tabellone e plance'
    ? [{id:'board',title:'Tabellone',src:assetUrl(BOARD_ART)}, ...FACTIONS.map(f=>({id:f,get title() { return tr("Plancia {v0}").replace("{v0}", () => String(tr(f))); },src:factionBoardArt(f)}))]
    : category === 'Eventi'
      ? EVENTS.map(e=>({id:e.id,get title() { return tr("{v0} · {v1}").replace("{v0}", () => String(tr(e.id))).replace("{v1}", () => String(displayName(e))); },src:back?assetUrl(EVENT_BACK):eventFrontArt(e.id)}))
      : category === 'BOT'
        ? BOT_CARDS.filter(c=>c.faction===faction).map(c=>({id:c.id,get title() { return tr("{v0} · {v1} · Influenza → {v2}").replace("{v0}", () => String(tr(c.id))).replace("{v1}", () => String(displayName(c))).replace("{v2}", () => String(displayName(TERRITORIES.find(t=>t.id===BOT_INFLUENCE[c.id])!))); },src:back?botBackArt(c.faction,c.track):botFrontArt(c.id)}))
        : category === 'Obiettivi'
          ? OBJECTIVES.filter(o=>o.faction===faction).map(o=>({id:o.id,get title() { return tr("{v0} · {v1} · {v2} PV").replace("{v0}", () => String(tr(o.id))).replace("{v1}", () => String(displayName(o))).replace("{v2}", () => String(o.points)); },src:(back?getObjectiveCardBack(o.faction):getObjectiveCardFront(o.id))!}))
          : [...UNITS.filter(u=>u.faction===faction).map(u=>({id:u.id,get title() { return tr("{v0} · {v1} OP · A{v2} / D{v3}").replace("{v0}", () => String(displayName(u))).replace("{v1}", () => String(u.cost)).replace("{v2}", () => String(u.attack)).replace("{v3}", () => String(u.defense)); },src:back?unitBackArt(u.faction):unitFrontArt(u.id)})),
          {id:'dummy',title:'Dummy — variante opzionale unità coperte, non attiva nella partita standard',src:back?unitBackArt(faction):unitFrontArt(`${({Iran:'IR',Coalizione:'CO',Russia:'RU',Cina:'CN',Europa:'EU'})[faction]}-U${faction==='Iran'?'08':'07'}`)}];
  return <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950 text-slate-100" role="dialog" aria-modal="true" aria-label={tr("Materiali ufficiali")}>
    <div className="mx-auto max-w-7xl p-4 md:p-8">
      <header className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div><p className="text-xs uppercase tracking-widest text-emerald-400">{tr("Linea Rossa · ")}{tr(release.release)}</p><h1 className="text-2xl font-bold">{tr("Materiali del gioco da tavolo")}</h1></div>
        <button className="rounded-lg border border-slate-600 px-4 py-2" onClick={onClose}>{tr("Chiudi")}</button>
      </header>
      <div className="flex flex-wrap gap-3 mb-5 text-sm">
        <a href={rulebook} target="_blank" rel="noreferrer" className="underline text-emerald-300">{tr("Apri il regolamento PDF")}{variant === 'v14' ? ' · v14' : ''}</a>
        <a href={rulebook} download={variant === 'v14' ? (language === 'en' ? 'rulebook_v14_en.pdf' : 'regolamento_v14_it.pdf') : language === 'en' ? 'LineaRossa_Rulebook_EN.pdf' : RULEBOOK_FILENAME} className="underline text-emerald-300">{tr("Scarica il manuale PDF")}</a>
        <a href={assetUrl(UNIT_REFERENCE_URL)} target="_blank" rel="noreferrer" className="underline text-emerald-300">{tr("Scheda unità PDF")}</a>
        <button onClick={()=>setAid(true)} className="underline text-emerald-300">{tr("Consulta aiuto giocatore")}</button>
      </div>
      {variant === 'v14' && <p className="mb-4 rounded-lg border border-amber-500 p-3 text-sm text-amber-100">{language === 'en' ? 'v14 rules: use the v14 rulebook for cube costs, contests and BOTs. The displayed card images and player aid belong to the Classic edition; their OP labels do not apply to v14. The live interface shows the cube costs and v14 contest data.' : 'Regole v14: consulta il regolamento v14 per costi in cubi, contesa e BOT. Le immagini delle carte e l’aiuto giocatore qui esposti appartengono all’edizione Classica: le indicazioni OP non valgono nella v14. L’interfaccia di gioco mostra costi in cubi e dati di contesa v14.'}</p>}
      <p className="mb-4 text-sm text-slate-400">{variant === 'v14' ? (language === 'en' ? 'The official v14 rulebook is available in Italian and English. Games already started retain their saved ruleset.' : 'Il regolamento ufficiale v14 è disponibile in italiano e inglese. Le partite già avviate conservano le regole del loro salvataggio.') : tr("Materiali ufficiali del gioco da tavolo: mazzo base completo con 347 fronti originali e retro comune, eventi, BOT, obiettivi e unità. Il manuale v3.11 e l’aiuto giocatore sono consultabili e scaricabili. Le partite già avviate conservano le regole del loro salvataggio.")}</p>
      <nav className="flex flex-wrap gap-2 mb-4" aria-label={tr("Tipo di materiale")}>
        {(['Tabellone e plance','Carte fazione','Eventi','BOT','Obiettivi','Unità'] as Category[]).map(c=><button key={c} onClick={()=>{setCategory(c);setBack(false);}} aria-pressed={c===category} className={`rounded-lg px-4 py-2 border ${category===c?'border-emerald-400 bg-emerald-950':'border-slate-700'}`}>{tr(c)}</button>)}
      </nav>
      <div className="flex flex-wrap items-center gap-4 mb-6">
        {(category==='BOT'||category==='Unità'||category==='Carte fazione'||category==='Obiettivi')&&<label>{tr("Fazione ")}<select className="ml-2 rounded bg-slate-800 p-2" value={faction} onChange={e=>setFaction(e.target.value as Faction)}>{FACTIONS.map(f=><option key={f} value={f}>{tr(f)}</option>)}</select></label>}
        {category!=='Tabellone e plance'&&<button onClick={()=>setBack(!back)} className="rounded border border-slate-600 px-4 py-2">{(back ? tr("Mostra fronti") : tr("Mostra retri"))}</button>}
        <span className="text-sm text-slate-400">{category==='Carte fazione'?cards.length:images.length}{tr(" elementi · tocca per ingrandire")}</span>
      </div>
      {category==='BOT'&&<p className="text-sm text-emerald-200 mb-5">{tr("Nuovo mazzo: 120 fronti e 20 retri originali. Tutte le 120 carte indicano lo Stato dell’Influenza a fine round; nelle nuove partite il piazzamento è automatico. Le partite precedenti conservano la scelta manuale, con la destinazione ora consultabile sulla carta.")}</p>}
      {category==='Obiettivi'&&<p className="text-sm text-emerald-200 mb-5">{tr("Mazzo completo: 75 fronti originali e 5 retri di fazione. Scegli una fazione, consulta le sue 15 carte e tocca una carta per ingrandirla. Durante la partita ciascun giocatore vede soltanto i propri obiettivi assegnati.")}</p>}
      {category==='Carte fazione' ? <><p className="text-sm text-slate-400 mb-5">{tr("Mazzo base completo: 347 fronti originali e un retro comune. Iran 70/70 · Coalizione 73/73 · Russia 58/58 · Cina 58/58 · Europa 58/58 · Neutrali 30/30. La stessa grafica è usata nella mano, negli ingrandimenti, nella partita guidata e nelle animazioni. Le 30 carte Neutrali sono incluse con ogni fazione.")}</p>
        <div className="tabletop-hand-grid">{cards.map(card=><button key={card.id} className="tabletop-hand-card" onClick={()=>back?setZoom({src:getFactionCardBack(card.origin)!,get title() { return tr("{v0} · retro comune del mazzo base").replace("{v0}", () => String(tr(card.id))); }}):setCardZoom(card.id)} aria-label={tr("Ingrandisci {v0} · {v1}").replace("{v0}", () => String(tr(card.id))).replace("{v1}", () => String((back ? tr("retro comune") : displayName(card))))}>
          {back?<span className="faction-card-original"><img src={getFactionCardBack(card.origin)!} alt={tr("{v0} · retro comune del mazzo base").replace("{v0}", () => String(tr(card.id)))} loading="lazy" draggable={false}/></span>:<FactionCardFace card={card}/>}
          <span className="tabletop-hand-hint">{tr("Ingrandisci ")}{(back ? tr("retro") : tr("carta"))}</span></button>)}</div>
      </> : <div className={`grid gap-5 ${category==='Tabellone e plance'?'md:grid-cols-2':'grid-cols-2 md:grid-cols-4 lg:grid-cols-5'}`}>
        {images.map(item=><button key={item.id} onClick={()=>setZoom(item)} className="text-left rounded-xl overflow-hidden border border-slate-700 bg-slate-900 focus-visible:outline-emerald-300">
          {!back && UNITS.some(unit => unit.id === item.id) ? <UnitArtwork id={item.id} alt={tr(item.title)} loading="lazy" className="w-full h-auto object-contain"/> : <img src={assetUrl(item.src)} alt={tr(item.title)} loading="lazy" className="w-full h-auto object-contain"/>}
          <span className="block p-3 text-xs">{tr(item.title)}</span>
        </button>)}
      </div>}
    </div>
    {zoom&&<div className="fixed inset-0 z-[60] overflow-auto bg-black/95 p-4" role="dialog" aria-modal="true" aria-label={tr(zoom.title)}>
      <button autoFocus onClick={()=>setZoom(null)} className="sticky top-0 rounded-lg bg-slate-800 border px-5 py-2">{tr("Torna ai materiali")}</button>
      <p className="my-3">{tr(zoom.title)}</p>
      <img src={assetUrl(zoom.src.replace('/assets/tabletop-v3/en/', '/assets/tabletop-v3/'))} alt={tr(zoom.title)} className="mx-auto max-w-full h-auto"/>
    </div>}
    {aid&&<PlayerAid onClose={()=>setAid(false)}/>}
    {enlarged&&<div className="fixed inset-0 z-[60] overflow-auto bg-black/95 p-4" role="dialog" aria-modal="true" aria-label={displayName(enlarged)}>
      <button autoFocus onClick={()=>setCardZoom(null)} className="sticky top-0 rounded-lg bg-slate-800 border px-5 py-2">{tr("Torna ai materiali")}</button>
      <div className="tabletop-card-enlarged mt-4"><FactionCardFace card={enlarged}/></div>
    </div>}
  </div>;
}
