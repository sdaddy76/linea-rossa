import { UnitArtwork } from '../Boards';
import { translateGameText } from '../GameSummary';
import { t as tr, useLanguage, displayName, assetUrl } from '@/i18n';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, Play, Check, ChevronDown, CircleHelp, Flag, RotateCcw, Shield, SkipForward, Sparkles, Swords, Trophy } from 'lucide-react';
import { TabletopBoard, FactionBoard, COLORS } from '../Boards';
import { FACTIONS, TRACKS, EVENTS, UNITS, type Faction, type GlobalTrack, type Track } from '../catalog';
import { MODE_THRESHOLDS, zone } from '../engine';
import { eventFrontArt, unitFrontArt, RULEBOOK_URL, RULEBOOK_FILENAME } from '../art';
import { getFactionCardFront } from '../../data/card-graphics';
import { FactionCardFace } from '../FactionCardFace';
import { LESSONS, STORAGE_KEY, back, cardFor, changeLabel, choose, choicesFor, currentLesson, deploymentPreview, freshSession, guidedEventChanges, guidedEventGlobals, parseSession, recommendedChoice, replaySession, type Session, type Speed } from './model';
import ComponentsIntro, { INTRO_SEEN_KEY } from './ComponentsIntro';
import RoundIntro, { ROUND_SEEN_KEY } from './RoundIntro';
import CombatIntro, { COMBAT_SEEN_KEY } from './CombatIntro';
import RuleIntro, { RULE_INTROS, type RuleIntroId } from './RulesIntros';
import { ANIMATION_LIST } from './animations';

type IntroId = 'components' | 'round' | 'combat' | RuleIntroId;
const ANIMATIONS: [IntroId, string][] = ANIMATION_LIST.map(a => [a.id, a.title]);
/** Animazioni che si aprono da sole la prima volta che la partita guidata arriva a quella lezione. */
const AUTO_OPEN: Record<string, IntroId> = { declare: 'combat', tension1: 'endRound', development: 'develop', summary: 'scoring' };
const seenKey = (id: IntroId) => id === 'combat' ? COMBAT_SEEN_KEY : id === 'components' ? INTRO_SEEN_KEY : id === 'round' ? ROUND_SEEN_KEY : RULE_INTROS[id].seenKey;
import './guided-game.css';

const TRACK_HELP: Record<Track, string> = {
  Economia: 'Costo unità: Crisi +1 OP · Stabile +0 · Forte −1 OP.',
  Militare: 'Combattimento: Crisi −1 · Stabile +0 · Forte +1.',
  Diplomazia: 'Pressione: Crisi 3 OP · Stabile 2 · Forte 1. Forte dà il Veto una volta per round, pagando −1 Diplomazia.',
  Consenso: 'Pesca a fine round: Crisi 1 carta · Stabile 2 · Forte 3.',
};
const GLOBAL_HELP: Record<GlobalTrack, string> = {
  Nucleare: 'Da 1 a 15. A 15 vince immediatamente l’Iran.',
  Sanzioni: 'Da 1 a 10. A 10 vince immediatamente la Coalizione.',
  'Crisi Bellica': 'Da 1 a 10. A 1 guerra totale: chi la provoca è escluso dalla vittoria; le altre fazioni calcolano il punteggio finale. Se causata da Eventi o Tensione, nessun responsabile e −5 PV a tutte le fazioni in gara. Costo unità: 2–4 +2 OP; 5–7 +1; 8–10 +0.',
  Opinione: 'Da −10 a +10. Le soglie estreme influenzano la Diplomazia a fine round.',
};
const GLOBALS: GlobalTrack[] = ['Nucleare', 'Sanzioni', 'Crisi Bellica', 'Opinione'];
const SPEED_MS: Record<Speed, number> = { lenta: 1800, normale: 1100, veloce: 600 };
const ZONE_LABEL = { crisis: 'Crisi', stable: 'Stabile', strong: 'Forte' };
const FACTION_COLOR: Record<Faction, string> = { Iran: '#1f8a4c', Coalizione: '#2457b8', Russia: '#b3261e', Cina: '#d48a00', Europa: '#5a3fb5' };
function load() {
  try { return parseSession(typeof window === 'undefined' ? null : window.localStorage.getItem(STORAGE_KEY)); }
  catch { return freshSession(); }
}
function Dice({ value, label }: { value: number; label: string }) {
  const { language } = useLanguage();
  return <div className="guide-die-wrap"><div className={`guide-die guide-die-${value}`} aria-label={tr("{v0}: dado {v1}").replace("{v0}", () => String(tr(label))).replace("{v1}", () => String(value))}>
    {Array.from({ length: 9 }, (_, i) => <i key={i} className={([0, 2, 3, 5, 6, 8].includes(i) && value === 6) || ([0, 8].includes(i) && value === 2) ? 'is-pip' : ''} />)}
  </div><span>{tr(label)} · {value}</span></div>;
}
const KEY_RULES = [
  ['Correlazioni', 'Un aumento può spostare un tracciato di un’altra fazione: leggi entrambe le conseguenze.'],
  ['Dividendo diplomatico', 'Giocare l’opzione che favorisce un’altra fazione ti dà +1 PV, al massimo una volta per round.'],
  ['Influenza e controllo', 'I riquadri sono riservati all’Influenza permanente, che determina i punti territoriali finali. Le unità sono accanto allo Stato e non occupano riquadri.'],
  ['Unità a due round', 'Non si muovono: prima si ruotano, poi tornano nella riserva. Mantenimento: un’unità ruotata resta un altro round; i giocatori pagano 1 OP, i BOT ne mantengono gratis una per attivazione.'],
  ['Presenza minima BOT', 'Quando non ha unità sul tabellone e la sua priorità non prevede Schieramento, il BOT sostituisce il primo Sviluppo con la propria unità base nello Stato stampato sulla carta BOT.'],
  ['Combattimento', 'Contano solo le unità locali; ogni attacco riduce la Crisi Bellica.'],
  ['Durata della partita', 'Il segna-turni avanza degli OP delle carte delle fazioni Avanza: soglia 30, 60 o 80.'],
];

export default function GuidedGame({ onExit, onPlay }: { onExit: () => void; onPlay: () => void }) {
  const { language } = useLanguage();
  const [session, setSession] = useState<Session>(load);
  const [expandedFaction, setExpandedFaction] = useState<Faction | null>(null);
  const [selectedTerritory, setSelectedTerritory] = useState('iraq');
  const [error, setError] = useState('');
  const [saveUnavailable, setSaveUnavailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [systemReduced, setSystemReduced] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [zoom, setZoom] = useState<{ src: string; name: string } | null>(null);
  const [showIntro, setShowIntro] = useState<IntroId | null>(() => {
    if (typeof window === 'undefined' || session.cursor !== 0) return null;
    try {
      if (!window.localStorage.getItem(INTRO_SEEN_KEY)) return 'components';
      return window.localStorage.getItem(ROUND_SEEN_KEY) ? null : 'round';
    } catch { return 'components'; }
  });
  const busyRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lessonHeading = useRef<HTMLHeadingElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const closeZoomButton = useRef<HTMLButtonElement>(null);
  const reduced = reduceMotion || systemReduced;
  const t = useMemo(() => replaySession(session), [session]);
  const previous = useMemo(() => replaySession({ ...session, cursor: Math.max(0, session.cursor - 1) }), [session]);
  const s = t.game, l = currentLesson(t), card = cardFor(t), choices = choicesFor(t), recommended = recommendedChoice(t);
  const pending = s.pending;
  const deploy = deploymentPreview(t);
  const active = pending?.kind === 'veto' ? pending.actor : l.actor;
  const shownFaction = expandedFaction ?? active ?? 'Iran';
  const summary = l.id === 'summary';
  const event = l.event ? EVENTS.find(e => e.id === l.event) : null;
  const originalCard = card ? getFactionCardFront(card.id, card.origin) : null;
  const art = event ? eventFrontArt(event.id) : originalCard;
  const milliseconds = reduced ? 0 : SPEED_MS[session.speed];
  const boardUnits = s.units.map(u => ({ ...u, deployedAt: u.rotated ? s.actualRound - 1 : s.actualRound }));
  const points = Object.fromEntries(FACTIONS.map(f => [f, s.players[f].points])) as Record<Faction, number>;
  const ranking = [...FACTIONS].sort((a, b) => points[b] - points[a]);
  const combatVisible = l.id === 'outcome' && s.combat;
  const lastChoice = session.choices[session.cursor - 1] ?? '';
  const priorCard = cardFor(previous);
  const correlation = lastChoice.startsWith('event:') ? priorCard?.options[Number(lastChoice.split(':')[1])]?.correlation :
    lastChoice.startsWith('correlation:') ? null : undefined;

  useEffect(() => {
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session)); setSaveUnavailable(false); }
    catch { setSaveUnavailable(true); }
  }, [session]);
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!media) return;
    const update = () => setSystemReduced(media.matches);
    media.addEventListener?.('change', update);
    return () => media.removeEventListener?.('change', update);
  }, []);
  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); }, []);
  useEffect(() => {
    const id = AUTO_OPEN[l.id];
    if (!id) return;
    try { if (!window.localStorage.getItem(seenKey(id))) setShowIntro(id); } catch { /* nessun salvataggio */ }
  }, [l.id]);
  useEffect(() => {
    if (!zoom) return;
    previousFocus.current = document.activeElement as HTMLElement | null;
    closeZoomButton.current?.focus();
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setZoom(null);
      // Only the close button is interactive in this image-only dialog.
      if (event.key === 'Tab') { event.preventDefault(); closeZoomButton.current?.focus(); }
    };
    window.addEventListener('keydown', close);
    return () => { window.removeEventListener('keydown', close); previousFocus.current?.focus(); };
  }, [zoom]);
  function release() {
    if (timerRef.current) clearTimeout(timerRef.current);
    busyRef.current = false; setBusy(false);
  }
  function pick(id: string) {
    if (busyRef.current) return;
    try {
      const next = choose(session, id);
      setError(''); setSession(next); setExpandedFaction(null);
      if (milliseconds) {
        busyRef.current = true; setBusy(true);
        timerRef.current = setTimeout(release, milliseconds);
      }
      lessonHeading.current?.focus({ preventScroll: true });
    } catch (e) { setError(e instanceof Error ? e.message : 'Scelta non disponibile.'); }
  }
  function remember(key: string) { try { window.localStorage.setItem(key, '1'); } catch { /* salvataggio non disponibile */ } }
  function closeIntro() { setShowIntro(null); remember(INTRO_SEEN_KEY); }
  function closeRound() { setShowIntro(null); remember(INTRO_SEEN_KEY); remember(ROUND_SEEN_KEY); }
  function closeAnimation() { if (showIntro) remember(seenKey(showIntro)); setShowIntro(null); }
  function componentsDone() { remember(INTRO_SEEN_KEY); setShowIntro('round'); }
  function goBack() { release(); setError(''); setSession(back(session)); }
  function restart() { release(); setError(''); setSession({ ...freshSession(), speed: session.speed }); setExpandedFaction(null); }
  const changed = FACTIONS.flatMap(f => TRACKS.flatMap(track => {
    const delta = s.players[f].tracks[track] - previous.game.players[f].tracks[track];
    return delta ? [`${f} ${track} ${delta > 0 ? '+' : ''}${delta}`] : [];
  }));
  const duration = { '--guide-duration': `${milliseconds}ms` } as CSSProperties;
  return <main className={`guided-game ${l.id === 'intro' ? 'guide-intro' : ''}`} style={duration} data-reduced-motion={reduced}>
    <div className="guide-shell">
      <header className="guide-header">
        <button className="guide-backlink" onClick={onExit}><ArrowLeft size={16} /> {tr(" Torna a Linea Rossa")}</button>
        <span className="guide-intro-buttons"><button className="guide-components-button" onClick={() => setShowIntro('components')}><BookOpen size={16} /> {tr(" I componenti del gioco")}</button>
          <details className="guide-anim-menu"><summary className="guide-components-button"><Play size={16} /> {tr(" Animazioni delle regole")}</summary>
            <div>{ANIMATIONS.map(([id, label]) => <button key={id} onClick={e => { (e.currentTarget.closest('details') as HTMLDetailsElement | null)?.removeAttribute('open'); setShowIntro(id); }}>{tr(label)}</button>)}</div></details></span>
        <span className="guide-offline"><span /> {tr(" Simulazione locale · nessuna partita online modificata")}</span>
      </header>
      <div className="guide-title-row">
        <div><p className="guide-eyebrow"><Flag size={14} /> {tr(" Impara giocando")}</p><h1>{tr("Partita ")}<span>{tr("guidata")}</span></h1><p className="guide-subtitle">{tr("Un copione guidato per capire le fasi e le scelte della crisi.")}</p></div>
        <div className="guide-round-pill"><span>{tr("SEGNA-TURNI")}</span><strong>{s.turnMarker ?? 0}<small> / {MODE_THRESHOLDS[s.mode ?? 'media']}</small></strong><p>{tr("Demo breve · due round")}</p></div>
      </div>
      <nav className="guide-progress" aria-label={tr("Avanzamento della partita guidata")}>
        <div><span>{tr("Passo ")}{l.number}{tr(" di 15")}</span><strong>{(summary ? tr("Tutorial completato") : (l.number < 8 ? tr("Round 1 · costruire gli equilibri") : tr("Round 2 · mettere alla prova le alleanze")))}</strong><span>{Math.round(t.step / (LESSONS.length - 1) * 100)}%</span></div>
        <progress max={LESSONS.length - 1} value={t.step} aria-label={tr("Passo {v0} di 15").replace("{v0}", () => String(l.number))} />
      </nav>
      {session.cursor > 0 && !summary && <p className="guide-save-note">{(saveUnavailable ? tr("Il browser non consente il salvataggio. Puoi continuare, ma chiudendo perderai il progresso.") : tr("Progresso salvato in questo browser. Puoi uscire e riprendere da qui."))}</p>}
      <div className="guide-layout">
        <div className="guide-table-area">
          <section className="guide-globals" aria-label={tr("Tracciati globali")}>
            {GLOBALS.map(track => <div key={track} tabIndex={0} title={tr(GLOBAL_HELP[track])} className={`guide-global ${track === 'Crisi Bellica' ? 'is-crisis' : ''}`}>
              <span>{tr(track)}</span><strong key={`${track}-${s.globals[track]}`}>{(track === 'Opinione' && s.globals[track] > 0 ? "+" : "")}{s.globals[track]}<small> / {(track === 'Nucleare' ? "15" : (track === 'Opinione' ? "±10" : "10"))}</small></strong>
              <span className="guide-tooltip" role="tooltip">{tr(GLOBAL_HELP[track])}</span>
            </div>)}
          </section>
          <section className="guide-board" aria-label={tr("Tabellone della partita guidata")}>
            <div className="guide-section-label"><span><span className="guide-live-dot" /> {tr(" Teatro della crisi")}</span><span>{s.units.length}{tr(" unità schierate")}</span></div>
            <TabletopBoard globals={s.globals} round={s.round} elapsed={s.actualRound} units={boardUnits} influence={s.influence} gameState={s} pv={points} selected={selectedTerritory} onSelect={setSelectedTerritory} />
          </section>
          <section className="guide-iraq" aria-label={tr("Unità in Iraq")}>
            <div><p className="guide-eyebrow">{tr("Focus territorio")}</p><h2>{tr("Iraq ")}<span>{s.units.filter(u => u.territory === 'iraq').length}{tr(" unità")}</span></h2><p>{tr("Iran e Russia: Amico · Coalizione: Neutrale")}</p></div>
            <div className="guide-units">
              {s.units.filter(u => u.territory === 'iraq').map(u => {
                const def = UNITS.find(d => d.id === u.type)!;
                return <div className="guide-unit-entry" key={u.id}><button style={{ '--faction': FACTION_COLOR[u.faction] } as CSSProperties} onClick={() => setZoom({ src: unitFrontArt(u.type), name: `${u.faction} · ${def.name}` })} aria-label={tr("Ingrandisci {v0}, {v1}").replace("{v0}", () => String(displayName(def))).replace("{v1}", () => String((u.rotated ? tr("ruotata, rientra alla prossima fine round") : tr("nuova"))))} className="guide-unit">
                  <UnitArtwork id={u.type} alt={tr("{v0}: {v1}").replace("{v0}", () => String(tr(u.faction))).replace("{v1}", () => String(displayName(def)))} style={{ transform: u.rotated ? 'rotate(90deg)' : 'none' }} />
                </button><span>{displayName(def)}</span><small>{(u.rotated ? tr("Ruotata · ultimo round") : tr("Nuova · due round"))}</small></div>;
              })}
              {!s.units.length && <p className="guide-empty"><Shield size={24} /> {tr(" Nessuna unità sul territorio")}{(summary ? tr(" · tutte in riserva") : "")}</p>}
            </div>
          </section>
          <section className="guide-factions" aria-label={tr("Le cinque plance fazione")}>
            {FACTIONS.map(f => <article key={f} style={{ '--faction': FACTION_COLOR[f], '--faction-light': COLORS[f] } as CSSProperties} className={`guide-faction ${active === f ? 'is-active' : ''}`}>
              <button className="guide-faction-heading" onClick={() => setExpandedFaction(expandedFaction === f ? null : f)} aria-expanded={shownFaction === f} aria-label={tr("Mostra plancia originale {v0}").replace("{v0}", () => String(tr(f)))}>
                <span>{tr(f)}{active === f && <small>{tr("Attiva")}</small>}</span><strong>{points[f]} <small>{tr("PV")}</small></strong>
              </button>
              {points[f] !== previous.game.players[f].points && <span className="guide-pv-fly" key={`pv-${session.cursor}`}>{(points[f] - previous.game.players[f].points > 0 ? "+" : "")}{points[f] - previous.game.players[f].points}{tr(" PV")}</span>}
              {TRACKS.map(track => {
                const value = s.players[f].tracks[track], before = previous.game.players[f].tracks[track], z = zone(value), entering = z !== zone(before);
                return <div key={track} title={tr("{v0} Zone: Crisi 1–3; Stabile 4–7; Forte 8–10.").replace("{v0}", () => String(tr(TRACK_HELP[track])))} tabIndex={0} className={`guide-track zone-${z} ${entering ? 'zone-entering' : ''}`}>
                  <div><span>{(track === 'Economia' ? tr("Economia · PO") : tr(track))}</span><strong>{value}</strong></div>
                  <div className="guide-track-bar">{Array.from({ length: 10 }, (_, i) => <i key={i} className={i < 3 ? 'is-low' : i > 6 ? 'is-high' : ''} />)}<b style={{ left: `${(value - 1) / 9 * 100}%`, transitionTimingFunction: `steps(${Math.max(1, Math.abs(value - before))}, end)` }} /></div>
                  <span className="guide-tooltip" role="tooltip">{tr(ZONE_LABEL[z])} · {tr(TRACK_HELP[track])}</span>
                </div>;
              })}
              <p>{s.players[f].hand.length}{tr(" carte in mano")}{(f === 'Cina' && s.advancers.includes(f) ? tr(" · Avanza") : "")}</p>
            </article>)}
          </section>
          <details className="guide-original-board" open={!!active || !!expandedFaction} key={shownFaction}>
            <summary>{tr("Plancia originale · ")}{tr(shownFaction)}<ChevronDown size={16} /></summary>
            <FactionBoard faction={shownFaction} tracks={s.players[shownFaction].tracks} pv={points[shownFaction]} />
          </details>
          {summary && <section className="guide-summary">
            <h2><Trophy size={21} /> {tr(" La tua classifica")}</h2>
            <div className="guide-ranking">{ranking.map((f, i) => <div key={f}><span>{i + 1}</span><strong style={{ color: COLORS[f] }}>{tr(f)}</strong><b>{points[f]}{tr(" PV")}</b></div>)}</div>
            <div className="guide-final-table"><table><caption>{tr("Stato finale dei tracciati della tua partita")}</caption><thead><tr><th>{tr("Fazione")}</th>{TRACKS.map(track => <th key={track}>{tr(track)}</th>)}<th>{tr("PV")}</th></tr></thead><tbody>{FACTIONS.map(f => <tr key={f}><th scope="row">{tr(f)}</th>{TRACKS.map(track => <td key={track}>{s.players[f].tracks[track]}</td>)}<td>{points[f]}</td></tr>)}</tbody></table></div>
            <div className="guide-key-rules">{KEY_RULES.map(([title, text]) => <article key={title}><Check size={17} /><h3>{tr(title)}</h3><p>{tr(text)}</p></article>)}</div>
          </section>}
        </div>
        <aside className="guide-instruction" aria-label={tr("Istruzioni e scelte")}>
          <section className="guide-lesson" aria-labelledby="guide-lesson-title">
            <div className="guide-lesson-kicker"><span>{(pending?.kind === 'veto' ? tr("Decisione di Veto") : tr("Passo {v0}").replace("{v0}", () => String(tr(l.number.toString().padStart(2, '0')))))}</span><span>{(tr(active ?? ((summary ? tr("Debriefing") : tr("La crisi")))))}</span></div>
            <h2 id="guide-lesson-title" ref={lessonHeading} tabIndex={-1}>{(pending?.kind === 'veto' ? tr("{v0}: proteggi la correlazione?").replace("{v0}", () => String(tr(pending.actor))) : translateGameText(l.title))}</h2>
            <p>{(pending?.kind === 'veto' ? tr("{v0}. La Diplomazia Forte permette di annullare solo questa correlazione pagando −1 Diplomazia.").replace("{v0}", () => String(translateGameText(changeLabel(pending.change)))) : translateGameText(l.text))}</p>
            {l.id === 'intro' && <div className="guide-scenario-note"><BookOpen size={19} /><p><strong>{tr("Una simulazione didattica, regole aggiornate.")}</strong> {tr(" Per brevità, in questa partita guidata ogni fazione si attiva ")}<strong>{tr("una volta per round")}</strong> {tr(" (nella partita vera due volte). Guarda il segna-turni: avanza solo quando gioca la fazione evidenziata sull’evento. Carte, eventi e dadi sono fissati per imparare; il copione copre due round, non una partita completa.")}</p></div>}
            {(card || event) && <div className="guide-card-stage">
              <div className="guide-card-title"><span>{(tr(event?.id ?? tr(card?.id)))}</span><strong>{((event ? displayName(event!) : undefined) ?? (card ? displayName(card!) : undefined))}</strong>{card && <b>{card.cost}{tr(" OP")}</b>}</div>
              {art ? <button className="guide-card-art" onClick={() => setZoom({ src: art, name: event?.name ?? card!.name })} aria-label={tr("Ingrandisci {v0}").replace("{v0}", () => String(((event ? displayName(event!) : undefined) ?? (card ? displayName(card!) : undefined))))}><img key={art} src={art} alt={tr("Fronte originale: {v0}").replace("{v0}", () => String(((event ? displayName(event!) : undefined) ?? (card ? displayName(card!) : undefined))))} /><span>{tr("Tocca per ingrandire")}</span></button> :
                card && <FactionCardFace card={card}/>}
              {card && l.id === 'intro' && <div className="guide-preview-options">{card.options.map((o, i) => <p key={i}><b>{tr('ABC'[i])}</b><span>{translateGameText(changeLabel(o.boost))}<small>▸ {translateGameText(changeLabel(o.correlation))}</small></span></p>)}</div>}
              {originalCard && <p className="guide-original-caption">{tr("Le opzioni applicate sono quelle del catalogo aggiornato riportate nei pulsanti.")}</p>}
              {card && (l.mandatory || ['development', 'correlation'].includes(l.id)) && <details className="guide-muted-options"><summary title={tr("Non selezionabili in questo passo")}>{tr("Opzioni Evento · non selezionabili qui")}</summary>{card.options.map((o, i) => <p key={i}>{tr('ABC'[i])}) {translateGameText(changeLabel(o.boost))} ▸ {translateGameText(changeLabel(o.correlation))}{o.globals.map(g => tr(" · {v0} {v1}{v2}").replace("{v0}", () => String(tr(g.track))).replace("{v1}", () => String((g.delta > 0 ? "+" : ""))).replace("{v2}", () => String(g.delta))).join('')}</p>)}</details>}
              {event && <div className="guide-event-effects">{guidedEventGlobals(event.id).map(g => <span key={g.track}>{tr(g.track)} <b>{(g.delta > 0 ? "+" : "")}{g.delta}</b></span>)}{guidedEventChanges(event.id).map(c => <span key={`${c.faction}-${c.track}`}>{translateGameText(changeLabel(c))}</span>)}</div>}
            </div>}
            {deploy && <div className="guide-cost"><p>{tr("Calcolo dal motore · Iraq ")}{tr(deploy.alignment)}</p><strong>{deploy.cost} <small>{tr("OP totali")}</small></strong><span>{tr("Base ")}{deploy.unit.cost}{tr(" + Crisi ")}{deploy.crisisCost}{tr(" + Economia ")}{deploy.economyCost}{tr(" + Allineamento ")}{deploy.alignmentCost} = {deploy.cost}</span><span>{tr("Carta: ")}{deploy.available}{tr(" OP · residuo ")}{deploy.available - deploy.cost}</span></div>}
            {s.phase === 'ops' && s.ops && !['special', 'dice', 'outcome'].includes(l.id) && <div className="guide-op-budget"><strong>{s.ops.remaining}{tr(" OP rimasti")}</strong><span>{(s.ops.pressured.length ? tr("Già modificati: {v0}").replace("{v0}", () => String(tr(s.ops.pressured.join(', ')))) : tr("Nessun globale ancora modificato"))}</span></div>}
            {l.mandatory && <p className="guide-mandatory"><Shield size={15} /> {tr(" In questo tutorial questa mossa è obbligatoria per mostrarti il combattimento.")}</p>}
            {combatVisible && <div className="guide-combat-result">
              <div className="guide-dice-row"><Dice value={s.combat!.dice![0]} label={tr("Coalizione")} /><Swords size={24} /><Dice value={s.combat!.dice![1]} label={tr("Iran")} /></div>
              <div><span>{tr("Attacco Coalizione")}</span><strong>{s.combat!.attack}</strong></div><div><span>{tr("Difesa Iran")}</span><strong>{s.combat!.defense}</strong></div>
              <p>{tr("Unità + modificatore Militare + dado. Sostegno russo: ")}{(t.selectedSupport === 'defender' ? tr("Iran · +1 Difesa") : (t.selectedSupport === 'attacker' ? tr("Coalizione · +1 Attacco") : tr("nessuno · la Difesa non riceve +1")))}.</p>
              <strong className="guide-winner">{tr("Vince ")}{tr(s.combat!.winner)}</strong>
            </div>}
            <div className="guide-choices" role="group" aria-label={tr("Scegli la mossa")}>
              {choices.map(c => <button key={c.id} className={`guide-choice ${c.recommended ? 'is-recommended' : ''}`} onClick={() => pick(c.id)} disabled={busy || !!c.unavailableReason}>
                {c.recommended && <small><Sparkles size={12} /> {tr(" Consigliata")}</small>}<span>{translateGameText(c.label)}<ArrowRight size={16} /></span>{c.detail && <p>{translateGameText(c.detail)}</p>}{c.unavailableReason && <p>{translateGameText(c.unavailableReason)}</p>}
              </button>)}
            </div>
            {summary && <div className="guide-summary-actions"><button className="guide-primary" onClick={onPlay}><Flag size={17} /> {tr(" Inizia una partita vera")}</button><button onClick={restart}><RotateCcw size={16} /> {tr(" Rigioca il tutorial")}</button></div>}
            <div className="guide-why"><h3><CircleHelp size={18} /> {tr(" Perché?")}</h3><p>{translateGameText(l.why)}</p></div>
            <div className="guide-feedback" role="status" aria-live="polite" aria-atomic="true">
              {t.feedback && <><Check size={15} /><div><strong>{translateGameText(t.feedback)}</strong>{changed.length > 0 && <p>{changed.map(value => tr(value)).join(' · ')}</p>}</div></>}
            </div>
            {correlation && <div className="guide-correlation" key={`correlation-${session.cursor}`} aria-label={tr("Correlazione: {v0}").replace("{v0}", () => String(translateGameText(changeLabel(correlation))))}><span>{tr(priorCard!.options[Number(lastChoice.split(':')[1])].boost.faction)}</span><svg viewBox="0 0 100 20" aria-hidden="true"><path d="M0 10H95M85 2L95 10L85 18" /></svg><span>{translateGameText(changeLabel(correlation))}</span></div>}
            {error && <p className="guide-error" role="alert">{translateGameText(error)}</p>}
          </section>
          <div className="guide-rule-link"><a href={assetUrl(RULEBOOK_URL)} target="_blank" rel="noreferrer"><BookOpen size={16} /> {tr(" Apri regolamento ")}<ArrowRight size={14} /></a><a href={assetUrl(RULEBOOK_URL)} download={language === 'en' ? 'LineaRossa_Rulebook_EN.pdf' : RULEBOOK_FILENAME}><BookOpen size={16} /> {tr(" Scarica manuale")}</a><p>{tr("Crisi 1–3 · Stabile 4–7 · Forte 8–10")}</p></div>
          <details className="guide-history"><summary>{tr("Registro della simulazione")}</summary><ol>{s.log.slice(-12).map((line, i) => <li key={`${i}-${line}`}>{translateGameText(line)}</li>)}</ol></details>
        </aside>
      </div>
    </div>
    <footer className="guide-controls" aria-label={tr("Controlli del tutorial")}>
      <div className="guide-controls-inner">
        <div className="guide-navigation"><button onClick={goBack} disabled={session.cursor === 0}><ArrowLeft size={16} /> {tr(" Indietro")}</button><button className="guide-primary" onClick={() => recommended && pick(recommended.id)} disabled={!recommended || busy}>{tr("Avanti ")}<ArrowRight size={16} /></button></div>
        <div className="guide-settings"><button onClick={restart} title={tr("Riparti dallo stato iniziale")}><RotateCcw size={16} /><span>{tr("Ricomincia")}</span></button><label>{tr("Velocità ")}<select aria-label={tr("Velocità animazioni")} value={session.speed} onChange={e => { release(); setSession({ ...session, speed: e.target.value as Speed }); }}><option value="lenta">{tr("Lenta")}</option><option value="normale">{tr("Normale")}</option><option value="veloce">{tr("Veloce")}</option></select></label><label className="guide-reduced"><input type="checkbox" checked={reduced} disabled={systemReduced} onChange={e => setReduceMotion(e.target.checked)} /> {tr(" Riduci movimento")}</label><button className="guide-skip" onClick={onExit}><SkipForward size={16} /><span>{tr("Salta il tutorial")}</span></button></div>
      </div>
    </footer>
    {zoom && <div className="guide-zoom" role="dialog" aria-modal="true" aria-label={tr(zoom.name)} onClick={() => setZoom(null)}><button ref={closeZoomButton} onClick={() => setZoom(null)}>{tr("Chiudi · ")}{tr(zoom.name)}</button><img src={assetUrl(zoom.src.replace('/assets/tabletop-v3/en/', '/assets/tabletop-v3/'))} alt={tr(zoom.name)} onClick={e => e.stopPropagation()} /></div>}
    {showIntro === 'components' && <ComponentsIntro onClose={closeIntro} onFinish={componentsDone} finalLabel={tr("Avanti: un round di gioco")} reduced={reduced} />}
    {showIntro === 'round' && <RoundIntro onClose={closeRound} reduced={reduced} />}
    {showIntro === 'combat' && <CombatIntro onClose={closeAnimation} finalLabel={tr("Torna alla partita guidata")} reduced={reduced} />}
    {showIntro && showIntro in RULE_INTROS && <RuleIntro key={showIntro} id={showIntro as RuleIntroId} onClose={closeAnimation} finalLabel={tr("Torna alla partita guidata")} reduced={reduced} />}
  </main>;
}
