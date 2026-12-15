import { t as tr, useLanguage, displayName, displayText, assetUrl, hasEnglishAsset } from '@/i18n';
import { translateGameText } from './GameSummary';
import {useEffect, useState, type CSSProperties, type ReactNode, type ImgHTMLAttributes} from 'react';
import {TERRITORIES, UNITS} from './catalog';
import {FACTIONS, TRACKS, type Faction, type GlobalTrack, type Track} from './catalog-types';
import {BOARD_ART, factionBoardArt, unitFrontArt} from './art';
import {territorySlot,perimeterPoint,globalTrackPoint,unitStackPoint,unitAnchorDescription,UNIT_ANCHORS,UNIT_TOKEN} from './board-layout';
import {occupiedSlots, territoryController, usesOfficialRules, usesLatestRules, type PlacedInfluence, type EngineState} from './engine';

export const COLORS: Record<Faction,string> = {Iran:'#4ade80',Coalizione:'#60a5fa',Russia:'#f87171',Cina:'#fbbf24',Europa:'#c4b5fd'};
export const SHORT: Record<Faction,string> = {Iran:'IR',Coalizione:'CO',Russia:'RU',Cina:'CN',Europa:'EU'};
export interface BoardUnit {id:string;faction:Faction;type:string;territory:string;deployedAt:number;slot?:number;rotated?:boolean}
/** Diametro dei gettoni PV e del segna-turni, in % della larghezza del tabellone. */
const MARKER_TOKEN=2.6;
const markerTokenArt=(name:Faction|'Turno')=>`/assets/tabletop-v3/emblems/${name}.png?v=2026-11-28`;
function Point({x,y,label,color,children}: {x:number;y:number;label:string;color:string;children:ReactNode}) {
  const { language } = useLanguage();
  return <span data-track-point title={tr(label)} aria-label={tr(label)} style={{left:`${x}%`,top:`${y}%`,background:color,transform:'translate(-50%, -50%)',transition:'left var(--guide-duration, 400ms) ease, top var(--guide-duration, 400ms) ease'}}
    className="absolute rounded border border-white text-black font-black text-[clamp(7px,0.7vw,12px)] px-1 min-w-4 text-center leading-tight shadow-md pointer-events-none">{children}</span>;
}
export function TabletopBoard({globals,elapsed,units,influence=[],gameState,pv,selected,onSelect}: {
  globals:Record<GlobalTrack,number>;round:number;elapsed:number;units:BoardUnit[];
  influence?:PlacedInfluence[]; gameState?:EngineState;
  pv:Record<Faction,number>;selected:string;onSelect:(id:string)=>void;
}) {
  const { language } = useLanguage();
  const [zoom,setZoom]=useState(100);
  const [openStack,setOpenStack]=useState<{territory:string;faction:Faction}|null>(null);
  useEffect(()=>{ if(!openStack) return; const close=(e:KeyboardEvent)=>{ if(e.key==='Escape') setOpenStack(null); }; window.addEventListener('keydown',close); return ()=>window.removeEventListener('keydown',close); },[openStack]);
  const latest = !!gameState && usesLatestRules(gameState);
  const territory=TERRITORIES.find(t=>t.id===selected);
  const perimeterMarkers=FACTIONS.map(f=>({value:pv[f],get label() { return tr("{v0}: {v1} PV").replace("{v0}", () => String(tr(f))).replace("{v1}", () => String(pv[f])); },text:SHORT[f],color:COLORS[f],get art() { return assetUrl(markerTokenArt(f)); }}));
  if(gameState&&usesOfficialRules(gameState))perimeterMarkers.push({value:gameState.turnMarker??0,get label() { return tr("Segna-turni {v0}").replace("{v0}", () => String((gameState.turnMarker ?? 0))); },text:'T',color:'#facc15',get art() { return assetUrl(markerTokenArt('Turno')); }});
  const markerCells=[...new Set(perimeterMarkers.map(m=>Math.min(100,Math.max(0,Math.floor(m.value)))))];
  return <section aria-label={tr("Mappa delle unità schierate")} className="min-w-0 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="font-bold text-lg">{tr("Plancia generale · unità sui territori")}</h2>
        <p className="text-sm text-slate-300" aria-live="polite">{(territory ? displayName(territory!) : undefined)} · {territory ? occupiedSlots(gameState ?? {rulesRevision:'2026-11-16',units:units.map(u=>({...u,placedRound:u.deployedAt,rotated:false})),influence}, selected).length : 0}/{territory?.capacity}{tr(" riquadri occupati")}{(territory && gameState && tr(" · controllo: {v0}").replace("{v0}", () => String((tr(territoryController(gameState, selected) ?? tr("conteso"))))))}</p></div>
      <div role="group" aria-label={tr("Zoom della mappa")} className="flex gap-2">
        {[100,150,200].map(value=><button key={value} type="button" aria-pressed={zoom===value} onClick={()=>setZoom(value)}
          className={`rounded-lg border px-3 py-2 text-sm focus-visible:outline-white ${zoom===value?'border-emerald-400 bg-emerald-950':'border-slate-600 bg-slate-900'}`}>{value}%</button>)}
      </div>
    </div>
    <div className="overflow-x-auto rounded-xl border border-slate-700" tabIndex={0} role="region" aria-label={tr("Tabellone scorrevole")}>
      <div data-board-map style={{width:`${zoom}%`,minWidth:zoom===100?undefined:`${Math.round(640*zoom/100)}px`}} className="relative">
        <img data-image-slot="tabletop.board" src={assetUrl(BOARD_ART)} alt={tr("Tabellone ufficiale: territori, allineamenti, PV e tracciati globali")} className="w-full h-auto"/>
        {(['Nucleare','Sanzioni','Crisi Bellica','Opinione'] as GlobalTrack[]).map((track,i)=><Point key={track}
          {...globalTrackPoint(track,globals[track])} label={tr("{v0} {v1}").replace("{v0}", () => String(tr(track))).replace("{v1}", () => String(globals[track]))} color={['#facc15','#fb923c','#f87171','#f9a8d4'][i]}>{globals[track]}</Point>)}
        {markerCells.map(value=>{
          // Gettoni tondi con il simbolo della fazione; più gettoni nella stessa casella si sovrappongono a ventaglio.
          const markers=perimeterMarkers.filter(m=>Math.min(100,Math.max(0,Math.floor(m.value)))===value),pos=perimeterPoint(value);
          const crowd=markers.length>2, fan=(markers.length-1)/2, cols=Math.min(3,markers.length), rows=Math.ceil(markers.length/3);
          const place=(k:number)=>crowd
            ? {width:'62%',height:'62%',left:`${19+((k%3)-(cols-1)/2)*58}%`,top:`${19+(Math.floor(k/3)-(rows-1)/2)*58}%`}
            : {width:'100%',height:'100%',left:'0',top:'0',transform:`translate(${(k-fan)*40}%, ${(k-fan)*14}%)`};
          return <span key={value} data-track-cell={value} data-track-point className="absolute pointer-events-none"
            style={{left:`${pos.x}%`,top:`${pos.y}%`,width:`${MARKER_TOKEN}%`,aspectRatio:'1',transform:'translate(-50%, -50%)'}}>
            {markers.map((m,k)=><img key={m.label} src={m.art} alt={tr(m.label)} title={tr(m.label)} data-marker-token={m.text}
              className="absolute rounded-full"
              style={{...place(k),zIndex:k+1,boxShadow:`0 0 0 2px ${m.color}, 0 2px 6px rgba(0,0,0,.8)`}}/>)}
          </span>;
        })}
        {TERRITORIES.flatMap(t=>{
          const local=latest ? [] : units.filter(u=>u.territory===t.id);
          const localInfluence=influence.filter(i=>i.territory===t.id);
          return Array.from({length:t.capacity},(_,i)=>{
            const u=local.find(unit=>unit.slot===i) ?? (local.every(unit=>unit.slot===undefined) ? local[i] : undefined);
            const marker=localInfluence.find(item=>item.slot===i), pos=territorySlot(t.id,i);
            const definition = u ? UNITS.find(d => d.id === u.type) : undefined;
            const name = definition ? displayName(definition) : u?.type ?? '';
            const rotated=!!u&&(u.rotated ?? u.deployedAt<elapsed);
            return <button key={`${t.id}-${i}`} type="button" onClick={()=>onSelect(t.id)}
              data-territory={t.id} data-slot={i+1} data-unit-id={u?.id} data-influence-id={marker?.id} data-faction={u?.faction ?? marker?.faction} data-rotated={u?rotated:undefined}
              aria-pressed={selected===t.id}
              aria-label={tr("{v0}, riquadro {v1}: {v2}").replace("{v0}", () => String(displayName(t))).replace("{v1}", () => String((i + 1))).replace("{v2}", () => String((u ? tr("{v0}, {v1}{v2}").replace("{v0}", () => String(tr(u.faction))).replace("{v1}", () => String(tr(name))).replace("{v2}", () => String((rotated ? tr(", ruotata") : ""))) : (marker ? tr("Influenza {v0}").replace("{v0}", () => String(tr(marker.faction))) : tr("libero")))))}
              title={tr("{v0} · {v1}").replace("{v0}", () => String(displayName(t))).replace("{v1}", () => String((u ? tr("{v0} · {v1} · {v2}").replace("{v0}", () => String(tr(u.faction))).replace("{v1}", () => String(tr(name))).replace("{v2}", () => String((rotated ? tr("ruotata, rientra a fine round salvo Mantenimento") : tr("attiva")))) : (marker ? tr("Influenza {v0} · permanente").replace("{v0}", () => String(tr(marker.faction))) : tr("riquadro libero: seleziona questo territorio")))))}
              className={`absolute min-w-0 p-0 -translate-x-1/2 -translate-y-1/2 rounded-sm border-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white ${selected===t.id?'ring-2 ring-yellow-300':'hover:ring-2 hover:ring-white'}`}
              style={{left:`${pos.x}%`,top:`${pos.y}%`,width:'1.5%',height:'2.25%',background:u?COLORS[u.faction]:marker?COLORS[marker.faction]:'transparent',borderColor:u?COLORS[u.faction]:marker?COLORS[marker.faction]:'transparent'}}>
              {u&&<><UnitArtwork id={u.type} alt={tr("{v0}: {v1}").replace("{v0}", () => String(tr(u.faction))).replace("{v1}", () => String(tr(name)))} draggable={false}
                className="block w-full h-full object-contain" style={{transform:rotated?'rotate(90deg)':'none'}}/>
                <span aria-hidden="true" className="absolute -bottom-1 -right-1 rounded-sm px-0.5 leading-tight font-black text-slate-950"
                  style={{background:COLORS[u.faction],fontSize:'clamp(6px, 0.6vw, 10px)'}}>{tr(SHORT[u.faction])}</span></>}
              {!u&&marker&&<span className="block text-slate-950 font-black text-[clamp(7px,0.8vw,12px)]" aria-hidden="true">{tr("I")}</span>}
            </button>;
          });
        })}
        {latest && TERRITORIES.flatMap(t => {
          const present = FACTIONS.filter(f => units.some(u => u.territory === t.id && u.faction === f));
          return present.map((f, index) => {
          const stack = units.filter(u => u.territory === t.id && u.faction === f);
          // In uno spazio libero della mappa: nomi, città e allineamenti restano leggibili.
          const position = unitStackPoint(t.id, index, present.length);
          const rotated = stack.every(u => u.rotated);
          const label = tr("{v0}: {v1}, {v2} unità").replace('{v0}', () => displayName(t)).replace('{v1}', () => tr(f)).replace('{v2}', () => String(stack.length));
          return <button key={`${t.id}-${f}-units`} data-unit-stack={t.id} data-faction={f}
            aria-label={tr(label)} title={((tr(label) + " · ") + stack.map(u => ((((UNITS.find(d => d.id === u.type) ? displayName(UNITS.find(d => d.id === u.type)!) : undefined) ?? tr(u.type))) + ((u.rotated ? tr(" (ruotata)") : "")))).join(', '))}
            onClick={()=>{onSelect(t.id);setOpenStack({territory:t.id,faction:f});}} aria-haspopup="dialog"
            className="board-unit-stack absolute -translate-x-1/2 -translate-y-1/2 rounded-sm border-2 shadow-md shadow-black/70 hover:scale-150 hover:z-10 focus-visible:scale-150 focus-visible:z-10 transition-transform focus-visible:outline-white"
            style={{left:`${position.x}%`,top:`${position.y}%`,width:`${UNIT_TOKEN.width}%`,height:`${UNIT_TOKEN.height}%`,borderColor:COLORS[f],background:COLORS[f]}}>
            <UnitArtwork id={stack[0].type} alt={""} className="w-full h-full object-contain" style={{transform:rotated?'rotate(90deg)':'none'}}/>
            {stack.length>1&&<span className="absolute -top-1.5 -right-1.5 min-w-[1.2em] text-center text-slate-950 font-black leading-tight rounded-full border border-slate-950"
              style={{background:COLORS[f],fontSize:'clamp(6px,0.55vw,11px)'}}>{stack.length}</span>}
          </button>;
          });
        })}
      </div>
    </div>
    {openStack && (()=>{
      const t=TERRITORIES.find(x=>x.id===openStack.territory)!, stack=units.filter(u=>u.territory===openStack.territory&&u.faction===openStack.faction);
      return <div role="dialog" aria-modal="true" aria-label={tr("Unità di {v0} in {v1}").replace("{v0}", () => String(tr(openStack.faction))).replace("{v1}", () => String(displayName(t)))} className="fixed inset-0 z-40 bg-black/80 flex items-center justify-center p-4" onClick={()=>setOpenStack(null)}>
        <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-xl border border-slate-600 bg-slate-900 p-5 space-y-4" onClick={e=>e.stopPropagation()}>
          <div className="flex items-center justify-between gap-3"><h3 className="text-lg font-bold"><span style={{color:COLORS[openStack.faction]}}>{tr(openStack.faction)}</span> · {displayName(t)} · {stack.length} {(stack.length===1 ? tr("unità") : tr("unità"))}</h3>
            <button autoFocus className="rounded-lg border border-slate-500 px-3 py-1.5 text-sm" onClick={()=>setOpenStack(null)}>{tr("Chiudi")}</button></div>
          <BoardLocator territory={t.id} name={t.name} capacity={t.capacity} faction={openStack.faction}/>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">{stack.map(u=>{const d=UNITS.find(x=>x.id===u.type);return <figure key={u.id} className="rounded-lg border border-slate-700 p-2 space-y-1">
            <UnitArtwork id={u.type} alt={((d ? displayName(d!) : undefined) ?? tr(u.type))} className="w-full h-auto rounded" style={{transform:u.rotated?'rotate(90deg)':'none'}}/>
            <figcaption className="text-sm"><strong>{((d ? displayName(d!) : undefined) ?? tr(u.type))}</strong><br/><span className="text-xs text-slate-400">{(u.rotated ? tr("Ruotata: rientra a fine round, salvo Mantenimento") : tr("Attiva"))} · {tr(u.id)}</span>
              {d&&<span className="block text-xs text-slate-300 mt-1">{displayText(d, "effect")}</span>}</figcaption></figure>;})}</div>
        </div></div>;})()}
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label={tr("Colori delle fazioni")}>{FACTIONS.map(f=><span key={f} className="faction-legend-item" style={{'--faction-color':COLORS[f]} as CSSProperties}>{tr(SHORT[f])} · {tr(f)} · {units.filter(u=>u.faction===f).length}{tr(" unità")}</span>)}</div>
    <p className="my-2 text-xs text-slate-400">{(latest ? tr("I riquadri sono riservati all’Influenza. Le unità sono raggruppate per fazione in uno spazio libero vicino allo Stato, senza coprire nomi e simboli: il numero indica quante sono; seleziona un segnalino per ingrandirlo e vedere dove si trova.") : tr("Unità e Influenza condividono i riquadri in questo salvataggio precedente."))}{tr(" L’Influenza è permanente. Le unità ruotate rientrano a fine round, salvo Mantenimento: giocatori 1 OP per unità nelle Operazioni; BOT gratis, 1 unità ruotata per attivazione.")}</p>
    <div data-board-territories className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">{TERRITORIES.map(t=><button key={t.id} onClick={()=>onSelect(t.id)} aria-pressed={selected===t.id} className={`text-xs text-left rounded-lg border px-3 py-2 min-h-11 ${selected===t.id?'border-emerald-400 bg-emerald-950':'border-slate-700 bg-slate-900'}`}>{displayName(t)} · {units.filter(u=>u.territory===t.id).length}{tr(" unità · ")}{influence.filter(i=>i.territory===t.id).length}/{t.capacity}{tr(" Influenza")}</button>)}</div>
  </section>;
}
/** Ritaglio del tabellone ingrandito sullo Stato, con il punto in cui si trovano i segnalini. */
function BoardLocator({territory,name,capacity,faction}:{territory:string;name:string;capacity:number;faction:Faction}) {
  const { language } = useLanguage();
  const definition = TERRITORIES.find(item => item.id === territory);
  name = definition ? displayName(definition) : tr(name);
  const Z=3.2, slot=territorySlot(territory,0), last=territorySlot(territory,Math.max(capacity-1,0)), anchor=UNIT_ANCHORS[territory] ?? slot;
  const cx=(slot.x+anchor.x)/2, cy=(slot.y+anchor.y)/2, span=100/Z;
  const left=Math.min(Math.max(cx-span/2,0),100-span), top=Math.min(Math.max(cy-span/2,0),100-span);
  const at=(x:number,y:number)=>({left:`${(x-left)*Z}%`,top:`${(y-top)*Z}%`});
  return <figure className="grid sm:grid-cols-[minmax(0,1fr)_14rem] gap-3 items-center">
    <div data-board-locator={territory} role="img" aria-label={tr("Posizione sul tabellone: {v0}").replace("{v0}", () => String(tr(name)))}
      className="relative w-full aspect-[3/2] rounded-lg border border-slate-600 overflow-hidden"
      style={{backgroundImage:`url(${BOARD_ART})`,backgroundSize:`${Z*100}% auto`,backgroundPosition:`${left/(100-span)*100}% ${top/(100-span)*100}%`}}>
      <span className="absolute -translate-x-1/2 -translate-y-1/2 rounded-md border-2 border-white/90 animate-pulse" style={{...at((slot.x+last.x)/2,slot.y),width:`${(last.x-slot.x+2.4)*Z}%`,height:`${3.6*Z}%`}}/>
      <span className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] shadow-lg shadow-black" style={{...at(anchor.x,anchor.y),width:'9%',aspectRatio:'1',borderColor:COLORS[faction],boxShadow:`0 0 0 3px #0f172a, 0 0 18px ${COLORS[faction]}`}}/>
    </div>
    <figcaption className="text-sm text-slate-300 space-y-1">
      <strong className="block text-slate-100">{tr("Dove si trova sul tabellone")}</strong>
      <span className="block">{tr("Stato: ")}<strong>{tr(name)}</strong> {tr(" (riquadro bianco: i suoi riquadri dell’Influenza).")}</span>
      <span className="block">{tr("Segnalino unità: cerchio colorato, ")}{tr(unitAnchorDescription(territory))}{tr(" dei riquadri dell’Influenza.")}</span>
    </figcaption>
  </figure>;
}
export function FactionBoard({faction,tracks,pv}: {faction:Faction;tracks:Record<Track,number>;pv:number}) {
  const { language } = useLanguage();
  return <div className="overflow-x-auto rounded-xl border border-slate-700">
    <div className="relative min-w-[700px]">
      <FactionArtwork faction={faction}/>
      {TRACKS.map((track,i)=><Point key={track} x={(i%2===0?4.6:53.25)+(tracks[track]-1)*4.67} y={i<2?22.3:40.85} label={tr("{v0} {v1}").replace("{v0}", () => String(tr(track))).replace("{v1}", () => String(tracks[track]))} color={COLORS[faction]}>{tracks[track]}</Point>)}
      <Point x={91.8} y={93.3} label={tr("{v0} PV").replace("{v0}", () => String(pv))} color={COLORS[faction]}>{pv}{tr(" PV")}</Point>
    </div>
  </div>;
}
function FactionArtwork({faction}: {faction:Faction}) {
  const { language } = useLanguage();
  switch(faction) {
    case 'Iran': return <img data-image-slot="tabletop.board.iran" src={factionBoardArt(faction)} alt={tr("Plancia Iran")} className="w-full h-auto"/>;
    case 'Coalizione': return <img data-image-slot="tabletop.board.coalizione" src={factionBoardArt(faction)} alt={tr("Plancia Coalizione")} className="w-full h-auto"/>;
    case 'Russia': return <img data-image-slot="tabletop.board.russia" src={factionBoardArt(faction)} alt={tr("Plancia Russia")} className="w-full h-auto"/>;
    case 'Cina': return <img data-image-slot="tabletop.board.cina" src={factionBoardArt(faction)} alt={tr("Plancia Cina")} className="w-full h-auto"/>;
    case 'Europa': return <img data-image-slot="tabletop.board.europa" src={factionBoardArt(faction)} alt={tr("Plancia Europa")} className="w-full h-auto"/>;
  }
}
/** English text card for a component whose official English artwork is unavailable. */
export function UnitArtwork({id, alt, className, style, ...imageProps}: Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & {id:string}) {
  const { language } = useLanguage();
  const src = unitFrontArt(id);
  const definition = UNITS.find(unit => unit.id === id);
  if (language === 'en' && !hasEnglishAsset(src) && definition) {
    return <span role="img" aria-label={alt || displayName(definition)} title={displayName(definition) + ' · ' + displayText(definition, 'effect')}
      className={'inline-flex aspect-square flex-col items-center justify-center gap-2 overflow-hidden rounded border border-emerald-500 bg-slate-950 p-2 text-center text-slate-100 ' + (className ?? '')} style={style}>
      <strong className="text-[clamp(7px,1.2vw,18px)] leading-tight">{displayName(definition)}</strong>
      <small className="text-[clamp(6px,1vw,14px)]">{definition.cost} OP · A{definition.attack} / D{definition.defense}</small>
      <span className="text-[clamp(6px,1vw,14px)] leading-snug">{displayText(definition, 'effect')}</span>
    </span>;
  }
  return <img {...imageProps} src={src} alt={alt ?? (definition ? displayName(definition) : id)} className={className} style={style}/>;
}
export function UnitImage({id,name}: {id:string;name:string}) {
  const { language } = useLanguage();
  const definition = UNITS.find(unit => unit.id === id);
  name = definition ? displayName(definition) : translateGameText(name);
  const [open,setOpen]=useState(false);
  useEffect(()=>{
    if(!open)return;
    const close=(event:KeyboardEvent)=>{if(event.key==='Escape')setOpen(false);};
    window.addEventListener('keydown',close);
    return ()=>window.removeEventListener('keydown',close);
  },[open]);
  return <>
    <button className="relative block w-full" onClick={()=>setOpen(true)} aria-label={tr("Ingrandisci {v0}").replace("{v0}", () => String(tr(name)))}>
      <UnitArtwork id={id} alt={tr(name)} className="w-full h-auto object-contain" loading="lazy"/>
      {id==='IR-U04'&&<span className="absolute bottom-0 inset-x-0 bg-slate-950 text-[10px] px-2 py-1 text-white">{tr("Solo attacco · Lo Scudo annulla il bonus · Max 2 per territorio")}</span>}
    </button>
    {open&&<div role="dialog" aria-modal="true" aria-label={tr(name)} className="fixed inset-0 z-50 bg-black/95 overflow-auto p-5">
      <button autoFocus onClick={()=>setOpen(false)} className="rounded border bg-slate-800 px-4 py-2 mb-4">{tr("Chiudi ")}{tr(name)}</button>
      <div className="relative max-w-2xl mx-auto"><UnitArtwork id={id} alt={tr(name)} className="w-full h-auto"/>{id==='IR-U04'&&<p className="absolute bottom-0 inset-x-0 bg-slate-950 p-4 text-white">{tr("Solo attacco. Lo Scudo Missilistico difendente annulla il bonus +4. Massimo 2 per territorio.")}</p>}</div>
    </div>}
  </>;
}
