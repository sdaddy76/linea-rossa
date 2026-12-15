import { translateGameText } from './GameSummary';
import { t as tr, useLanguage, displayName, displayText } from '@/i18n';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useOnlineGameStore } from '@/store/onlineGameStore';
import { getObjectiveCardFront } from '@/data/card-graphics';
import { FACTIONS, TRACKS, type Faction, type GlobalTrack, type TrackChange } from './catalog-types';
import { BOT_CARDS, BOT_INFLUENCE, CORRELATIONS, EVENTS, FACTION_CARDS, TERRITORIES, UNITS } from './catalog';
import { canDeploy, canPeek, attackCost, currentActor, deployCost, maintainableUnits, MAINTENANCE_COST, hormuzBlocked, influenceCost, canInfluence, territoryPresence, territoryController, occupiedSlots, MODE_THRESHOLDS, usesOfficialRules, usesLatestRules, reduce, type EngineState, type Command } from './engine';
import { aiStep, commitCommand, readTabletop, resumeSeat, substituteSeat, syncTabletop, type SavedTabletop } from './online';
import { HIDDEN, mergePrivate, TURN_LIMIT_MS, type PrivateView } from './server-core';
import { GameChat } from './GameChat';
import { GameSummary } from './GameSummary';
import { PushToggle } from './PushToggle';
import { isLineaRossaAdmin } from '@/lib/admin';
import { objectiveStatus } from './objectives';
import { COLORS, FactionBoard, TabletopBoard, UnitImage } from './Boards';
import { Materials } from './Materials';
import { PlayerAid } from './PlayerAid';
import { CardMotion, useCardMotion } from './CardMotion';
import { FactionCardFace } from './FactionCardFace';
import { InfluenceAction } from './InfluenceAction';
import { viewerFaction } from './player-visibility';
import { botFrontArt, eventFrontArt, RULEBOOK_FILENAME } from './art';
import { rulebookFor } from './variants';
import { canSubmitCube } from './cubes';
import { CubeCardFace, CubeGamePlay } from './CubePlay';
import '../pages/game/game-readability.css';
import { useReadability } from '@/pages/lobby/Readability';
import { Sun } from 'lucide-react';

/** Colori delle fazioni leggibili su fondo chiaro (alta leggibilità). */
const DARK_COLORS: Record<Faction, string> = { Iran: '#15803d', Coalizione: '#1d4ed8', Russia: '#b91c1c', Cina: '#92400e', Europa: '#6d28d9' };

const GLOBALS: GlobalTrack[] = ['Nucleare', 'Sanzioni', 'Crisi Bellica', 'Opinione'];
const changeText = (c: TrackChange) => tr("{v0} · {v1} {v2}{v3}").replace("{v0}", () => String(tr(c.faction))).replace("{v1}", () => String(tr(c.track))).replace("{v2}", () => String((c.delta > 0 ? "+" : ""))).replace("{v3}", () => String(c.delta));
const globalText = (rows: { track: GlobalTrack; delta: number }[]) => (rows.map(c => tr("{v0} {v1}{v2}").replace("{v0}", () => String(tr(c.track))).replace("{v1}", () => String((c.delta > 0 ? "+" : ""))).replace("{v2}", () => String(c.delta))).join(' · ') || tr("Nessuna variazione globale"));
function Panel({ title, children }: { title: string; children: ReactNode }) {
  const { language } = useLanguage();
  return <section className="rounded-xl border border-slate-700 bg-slate-900/80 p-4 md:p-5 space-y-3"><h2 className="font-bold text-lg">{tr(title)}</h2>{children}</section>;
}
const button = 'rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-sm hover:border-slate-300 disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-300';
const selectStyle = 'bg-slate-800 border border-slate-600 rounded-lg p-2 w-full text-sm';
function TurnClock({ s, actor, own, startedAt, now, canSubstitute, busy, tone, onResume, onSubstitute }: {
  s: EngineState; actor: Faction; own: Faction | null; startedAt?: string; now: number; canSubstitute: boolean; busy: boolean;
  tone: Record<Faction, string>; onResume: () => void; onSubstitute: () => void;
}) {
  const { language } = useLanguage();
  const mineStandIn = !!own && !!s.players[own].standIn;
  const aiLevel = !s.players[actor].bot ? s.ai?.[actor] : undefined;
  const human = !s.players[actor].bot && !s.players[actor].neutral && !aiLevel;
  const left = startedAt ? Math.max(0, Date.parse(startedAt) + TURN_LIMIT_MS - now) : null;
  const hours = left === null ? null : Math.floor(left / 3600000), minutes = left === null ? null : Math.floor(left % 3600000 / 60000);
  return <div className="rounded-lg border border-slate-700 bg-slate-900/60 p-3 text-sm flex flex-wrap items-center gap-3" role="status">
    {mineStandIn ? <><span className="text-amber-200">{tr("Un BOT sta giocando al tuo posto (tempo scaduto o sostituzione). La tua mano e i tuoi obiettivi sono al sicuro.")}</span>
      <button className={button + ' border-emerald-500'} disabled={busy} onClick={onResume}>{tr("Riprendi il controllo")}</button></>
    : human && left !== null ? <span>{tr("Tempo per il turno di ")}<strong style={{ color: tone[actor] }}>{tr(actor)}</strong>: {(left > 0 ? tr("{v0} h {v1} min").replace("{v0}", () => String(hours)).replace("{v1}", () => String(minutes)) : tr("scaduto, il BOT subentra alla prossima apertura della partita"))}{tr(". Dopo 24 ore senza mosse gioca un BOT al suo posto.")}</span>
    : aiLevel ? <span className="text-sky-200" aria-live="polite"><strong style={{ color: tone[actor] }}>{tr(actor)}</strong> {tr(" è guidata dall’IA (")}{(aiLevel === 'medio' ? tr("media") : tr(aiLevel))}{tr("): sta valutando le mosse…")}</span>
    : <span className="text-slate-400">{tr("Turno di una fazione automatica: il server la fa giocare da sola.")}</span>}
    {canSubstitute && human && <button className={button} disabled={busy} onClick={onSubstitute}>{tr("Fai giocare un BOT al posto di ")}{tr(actor)}</button>}
    {Object.entries(s.players).filter(([, p]) => p.standIn).map(([f]) => f !== own && <span key={f} className="text-xs text-slate-400">{tr(f)}{tr(": BOT sostituto")}</span>)}
  </div>;
}
export default function TabletopGamePage({ onBack, previewState }: {
  onBack: () => void; previewState?: EngineState;
}) {
  const { language } = useLanguage();
  const { game, gameState, myFaction, profile, players } = useOnlineGameStore();
  const gameId = previewState ? 'readability-local-demo' : game?.id;
  const [saved, setSaved] = useState<SavedTabletop | null>(() => previewState
    ? { revision: 0, state: previewState } : readTabletop(gameState));
  const motion = useCardMotion(saved, gameId);
  // Stessa preferenza della pagina principale: attivarla qui la attiva anche nella lobby, e viceversa.
  const readability = useReadability();
  const tone = readability.high ? DARK_COLORS : COLORS;
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState('');
  const [autoPaused, setAutoPaused] = useState(false);
  const [materials, setMaterials] = useState(false);
  const [tools, setTools] = useState(false);   // menu dell'intestazione su cellulare
  const [aid, setAid] = useState(false);
  const [selected, setSelected] = useState('iran');
  const [boardFaction, setBoardFaction] = useState<Faction>((myFaction as Faction) || 'Iran');
  const [cardId, setCardId] = useState<string | null>(null);
  const [marked, setMarked] = useState<string[]>([]);
  const [unitId, setUnitId] = useState('');
  const [target, setTarget] = useState<Faction>('Coalizione');
  const [diplomacyEffect, setDiplomacyEffect] = useState<'sanctions' | 'opinion'>('sanctions');
  const [botTerritory, setBotTerritory] = useState('iraq');
  useEffect(() => {
    if (!cardId) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setCardId(null); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [cardId]);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const own = previewState ? 'Iran' : viewerFaction(profile?.id,players);
  /** Mano, obiettivi e Rete informativa del proprio posto: li vede solo il proprietario. */
  const loadMine = useCallback(async (): Promise<(PrivateView & { revision: number }) | null> => {
    if (previewState || !gameId || !own) return null;
    const result = await supabase.from('tabletop_private').select('revision, hand, objectives, intel').eq('game_id', gameId).eq('faction', own).maybeSingle();
    if (result.error) throw new Error(result.error.message);
    return (result.data as (PrivateView & { revision: number }) | null) ?? null;
  }, [gameId, own, previewState]);
  const refresh = useCallback(async () => {
    if (previewState || !gameId) return;
    const next = await syncTabletop(gameId, own);
    if (mounted.current) setSaved(old => !old || next.revision >= old.revision ? next : old);
  }, [gameId, previewState, own]);
  useEffect(() => {
    if (previewState) return;
    const next = readTabletop(gameState);
    if (!next) return;
    let live = true;
    // La copia pubblica arriva in tempo reale; la propria mano si rilegge alla stessa revisione.
    loadMine().then(mine => {
      if (!live || !mounted.current) return;
      const merged = { ...next, state: mergePrivate(next.state, own, mine && mine.revision >= next.revision ? mine : null) };
      setSaved(old => !old || next.revision > old.revision ? merged : old);
    }).catch(() => { if (live && mounted.current) setSaved(old => !old || next.revision > old.revision ? next : old); });
    return () => { live = false; };
  }, [gameState, previewState, loadMine, own]);
  useEffect(() => {
    if (previewState || !gameId) return;
    // All'apertura il server controlla il tempo limite, fa giocare i BOT e consegna la propria mano.
    void refresh().catch(() => {});
  }, [refresh, previewState, gameId]);
  useEffect(() => {
    if (previewState) return;
    // Realtime remains the primary transport; polling also recovers missed reconnect events.
    const timer = window.setInterval(() => { if (!document.hidden) void refresh().catch(() => {}); }, 60000);
    return () => window.clearInterval(timer);
  }, [refresh, previewState]);
  const s = saved?.state;
  const v14 = s?.variant === 'v14';
  const actor = s ? currentActor(s) : null;
  // Posti IA: chi ha la partita aperta chiede al server di farli muovere (il server convalida e salva).
  const aiTurn = !!s && !!actor && !s.result && !!s.ai?.[actor] && !s.players[actor].bot && !s.players[actor].neutral;
  const aiRunning = useRef(false);
  const [aiRetry, setAiRetry] = useState(0);
  useEffect(() => {
    if (previewState || !gameId || !aiTurn || aiRunning.current) return;
    const t = window.setTimeout(() => {
      aiRunning.current = true;
      // Il server fa muovere l'IA per ~25 secondi alla volta: finito un giro se ne chiede subito un altro
      // (il segnale aiRetry riattiva questo effetto anche quando la revisione non cambia).
      aiStep(gameId, own).then(next => {
        aiRunning.current = false;
        if (!mounted.current) return;
        setSaved(old => !old || next.revision >= old.revision ? next : old);
        setAiRetry(n => n + 1);
      }).catch(() => {
        aiRunning.current = false;
        window.setTimeout(() => { if (mounted.current) setAiRetry(n => n + 1); }, 15000);   // IA non raggiungibile: si riprova
      });
    }, 700);
    return () => window.clearTimeout(t);
  }, [aiTurn, saved?.revision, aiRetry, gameId, own, previewState]);
  const member = own !== null;
  const isBot = !!s && !!actor && (s.players[actor].bot || !!s.players[actor].neutral);
  const needsManualResolution = !!isBot && s?.pending?.kind === 'bot-influence';
  const cubeSubmission = !!s && !!own && !s.players[own].bot && (canSubmitCube(s, own, 'commit-card') || canSubmitCube(s, own, 'secret-bid'));
  const canAct = member && !busy && (!!actor && (actor === own && !isBot || needsManualResolution) || cubeSubmission);
  const send = useCallback(async (command: Command, automatic = false) => {
    if (!saved || !gameId || busyRef.current) return;
    const commandActor = own && canSubmitCube(saved.state, own, command.type) ? own : actor;
    if (!commandActor) return;
    const pendingChoice = saved.state.players[commandActor].bot && saved.state.pending?.kind === 'bot-influence' && command.type === 'bot-influence';
    if (!member || (automatic ? !isBot || command.type!=='advance-bot' : !(commandActor === own && !saved.state.players[commandActor].bot) && !pendingChoice)) return;
    busyRef.current = true; setBusy(true); setError('');
    try {
      // Public preview runs only this local state, with the real rules.
      // It never reads or writes games, profiles or hands from Supabase.
      const next = previewState
        ? { revision: saved.revision + 1, state: reduce(saved.state, commandActor, command) }
        : await commitCommand(gameId, saved, commandActor, command, own);
      if (mounted.current) { setSaved(next); setMarked([]); setCardId(null); }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Operazione non riuscita.';
      if (mounted.current) {
        setError(message);
        if (automatic && !message.includes('altro giocatore')) setAutoPaused(true);
      }
      try { await refresh(); } catch (reloadError) {
        if (mounted.current) setError(message + ' · Ricaricamento non riuscito: ' + (reloadError as Error).message);
      }
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  }, [saved, gameId, actor, own, member, isBot, refresh, previewState]);
  const seatAction = useCallback(async (run: () => Promise<SavedTabletop>) => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setError('');
    try { const next = await run(); if (mounted.current) setSaved(next); }
    catch (err) { if (mounted.current) setError(err instanceof Error ? err.message : 'Operazione non riuscita.'); }
    finally { busyRef.current = false; if (mounted.current) setBusy(false); }
  }, []);
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    if (previewState) return;
    void supabase.auth?.getSession?.().then(r => setAdmin(isLineaRossaAdmin(r.data.session?.user?.email))).catch(() => {});
  }, [previewState]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 60000); return () => window.clearInterval(t); }, []);
  useEffect(() => {
    if (!isBot || !member || busy || autoPaused || needsManualResolution || motion.active) return;
    // I BOT li fa giocare il server: qui si chiede solo di recuperare un turno BOT rimasto fermo.
    const timer = window.setTimeout((): void => { if (previewState) { void send({ type: 'advance-bot' }, true); return; }
      void refresh().catch(err => { if (mounted.current) { setError((err as Error).message); setAutoPaused(true); } }); }, previewState ? 1400 : 4000);
    return () => window.clearTimeout(timer);
  }, [saved?.revision, isBot, member, busy, autoPaused, needsManualResolution, send, motion.active, refresh, previewState]);
  useEffect(() => { setMarked([]); }, [s?.phase, actor]);
  if (!s || (!previewState && !game)) return <main className="game-interface p-8 bg-slate-950 text-white min-h-screen"><p>{tr("Caricamento partita…")}</p><button className={button} onClick={onBack}>{tr("Torna alla lobby")}</button></main>;
  const pending = s.pending;
  const p = own ? s.players[own] : null;
  const event = EVENTS.find(e => e.id === s.event);
  const lastBotId = [...s.log].reverse().map(line => line.match(/\[(BOT-[^\]]+)\]/)?.[1]).find(Boolean);
  const lastBotCard = BOT_CARDS.find(c => c.id === lastBotId);
  const chosen = p?.hand.includes(cardId ?? '') ? FACTION_CARDS.find(c => c.id === cardId) : undefined;
  const opsActor = s.ops?.actor;
  const territory = TERRITORIES.find(t => t.id === selected)!;
  const localUnits = s.units.filter(u => u.territory === selected);
  const localInfluence = (s.influence ?? []).filter(i => i.territory === selected);
  const slotsUsed = occupiedSlots(s, selected).length;
  const controller = territoryController(s, selected);
  const official = usesOfficialRules(s);
  const deployable = UNITS.filter(u => u.faction === opsActor);
  const chosenUnit = deployable.find(u => u.id === unitId) ?? deployable[0];
  const intelligence = !!chosenUnit && /intelligence|satelliti/i.test(chosenUnit.name);
  const placementCyber = !!chosenUnit && !usesLatestRules(s) && /^(cyber russia|cyber unit)$/i.test(chosenUnit.name);
  const targetOptions = intelligence ? [...FACTIONS] : FACTIONS.filter(f => f !== opsActor && (usesLatestRules(s) ? territoryPresence(s,f,selected)>0 : localUnits.some(u => u.faction === f)));
  const deploymentTarget = targetOptions.includes(target) ? target : targetOptions[0];
  const budget = s.ops?.remaining ?? 0;
  const expiringUnits = opsActor ? maintainableUnits(s, opsActor) : [];
  const pressureBase = opsActor ? (s.players[opsActor].tracks.Diplomazia <= 3 ? 3 : s.players[opsActor].tracks.Diplomazia >= 8 ? 1 : 2) : 0;
  // Diplomazia UE sul tabellone: Pressione globale dell'Europa −1 OP (regolamento attuale).
  const pressureCost = opsActor === 'Europa' && usesLatestRules(s) && s.units.some(u => u.faction === 'Europa' && UNITS.find(d => d.id === u.type)?.name === 'Diplomazia UE') ? Math.max(1, pressureBase - 1) : pressureBase;
  const latest = usesLatestRules(s);
  const peekTargets = own && canAct && (s.phase === 'activation' || s.phase === 'ops') ? FACTIONS.filter(f => canPeek(s, own, f)) : [];
  const myIntel = own && latest ? [...s.intel[own]].slice(-3).reverse() : [];
  const toggle = (id: string) => setMarked(old => old.includes(id) ? old.filter(x => x !== id) : [...old, id]);
  const points = Object.fromEntries(FACTIONS.map(f => [f, s.players[f].points])) as Record<Faction, number>;
  const stage = v14 && s.cube && !pending && !s.result && !s.roundClosure
    ? ({ commit: language === 'en' ? 'Face-down card selection' : 'Scelta carta coperta', contest: s.cube.contest === 'secret' ? (language === 'en' ? 'Sealed contest' : 'Contesa segreta') : (language === 'en' ? 'Turn contest' : 'Contesa a turno'), resolve: language === 'en' ? 'Public resolution' : 'Risoluzione pubblica', operations: language === 'en' ? 'Cube operations' : 'Operazioni in cubi' })[s.cube.stage]
    : { activation: 'Scelta carta', ops: 'Operazioni', veto: 'Decisione sul veto', support: 'Scelta del sostegno', casualty: 'Selezione perdite', discard: 'Scarto di fine round', control: 'Bonus controllo territorio', 'bot-influence': 'Influenza BOT · destinazione manuale', ended: 'Partita conclusa' }[s.phase];
  const mode = s.mode ?? 'media', threshold = MODE_THRESHOLDS[mode];
  return <main className="game-interface tabletop-view min-h-screen bg-slate-950 text-white pb-12" data-reduced-motion={motion.reduced} data-readability={readability.high ? 'high' : 'standard'}>
    {previewState && <p className="game-preview-notice" role="status">{tr("Anteprima leggibilità · dati dimostrativi. Le scelte modificano solo questa simulazione locale; nessuna partita online viene letta o modificata.")}</p>}
    <header className="border-b border-slate-700 bg-slate-900 p-4">
      <div className="max-w-[1600px] mx-auto flex flex-wrap gap-4 items-center justify-between">
        <div><p className="text-xs uppercase tracking-[0.2em] text-red-400">{tr("Linea Rossa · Regolamento da tavolo ")}{v14 ? 'v14' : (usesLatestRules(s) ? tr("v3.11") : tr("v3 · salvataggio precedente"))}</p>
          <h1 className="text-xl font-bold mt-1">{tr("Round ")}{s.round} <span className="text-slate-400 font-normal text-sm">· {(official ? tr("modalità {v0} · segna-turni {v1}/{v2}").replace("{v0}", () => String(tr(mode))).replace("{v1}", () => String(s.turnMarker)).replace("{v2}", () => String(threshold)) : tr("legacy · effettivo {v0}/8").replace("{v0}", () => String(s.actualRound)))}{tr(" · giro ")}{s.lap}/2</span></h1></div>
        <div className="flex gap-2 md:hidden">
          <button className={button} aria-expanded={tools} aria-controls="game-tools" onClick={() => setTools(!tools)}>{(tools ? tr("✕ Chiudi menu") : tr("☰ Menu"))}</button>
          <button className={button} onClick={onBack}>{tr("Lobby")}</button></div>
        <div id="game-tools" className={`${tools ? 'flex' : 'hidden'} md:flex flex-wrap gap-2 w-full md:w-auto`}><a href={rulebookFor(v14 ? 'v14' : 'classic', language)} target="_blank" rel="noreferrer" className={button}>{tr("Apri regolamento PDF")}</a>
          <a href={rulebookFor(v14 ? 'v14' : 'classic', language)} download={v14 ? `LineaRossa_v14_${language}.pdf` : language === 'en' ? 'LineaRossa_Rulebook_EN.pdf' : RULEBOOK_FILENAME} className={button}>{tr("Scarica manuale")}</a>
          {!v14 && <button className={button} onClick={() => setAid(true)}>{tr("Aiuto giocatore")}</button>}
          <label className={button + ' flex items-center gap-2'}>{tr("Velocità animazioni ")}<select aria-label={tr("Velocità animazioni carte")} className="bg-slate-950 rounded p-1" value={motion.speed}
              onChange={e => motion.setSpeed(e.target.value)}>
              <option value="slow">{tr("Lenta · 10 s")}</option><option value="normal">{tr("Normale · 6,5 s")}</option><option value="fast">{tr("Veloce · 4 s")}</option>
            </select>
          </label>
          <label className={button + ' flex items-center gap-2 cursor-pointer'}><input type="checkbox"
            checked={motion.reduced} disabled={motion.systemReduced} onChange={e => motion.setReduced(e.target.checked)}/>
            {tr("Riduci animazioni")}</label>
          <button className={button + ' game-readability-toggle inline-flex items-center gap-2'} aria-pressed={readability.high} onClick={readability.toggle}
            title={(readability.high ? tr("Torna al tema scuro") : tr("Tema chiaro, caratteri grandi e contrasto elevato"))}>
            <Sun size={18} aria-hidden="true"/>{(readability.high ? tr("Alta leggibilità: attiva") : tr("Alta leggibilità"))}</button>
          {!previewState && <PushToggle className={button} />}
          <button className={button} onClick={() => setMaterials(true)}>{tr("Materiali")}</button><button className={button + ' hidden md:inline-block'} onClick={onBack}>{tr("Lobby")}</button></div>
      </div>
    </header>
    <div className="max-w-[1600px] mx-auto px-3 md:px-6 space-y-5 mt-5">
      {!previewState && !s.result && actor && <TurnClock s={s} actor={actor} own={own} startedAt={saved?.turnStartedAt} now={now}
        canSubstitute={(game?.created_by === profile?.id || admin) && !!actor && !s.players[actor].bot && !s.players[actor].neutral && actor !== own}
        busy={busy} tone={tone}
        onResume={() => own && gameId && seatAction(() => resumeSeat(gameId, own))}
        onSubstitute={() => gameId && actor && window.confirm(tr('Un BOT giocherà al posto di {0} finché il giocatore non riprende il controllo. Confermi?').replace('{0}',tr(actor))) && seatAction(() => substituteSeat(gameId, actor, own))} />}      {official && <p className={'rounded-lg border p-3 text-sm '+((s.turnMarker??0)>=threshold?'border-amber-500 bg-amber-950/30 text-amber-100':'border-slate-700 text-slate-300')}>
        {((s.turnMarker??0)>=threshold ? (s.result ? tr("Soglia {v0} superata: partita conclusa dopo la chiusura del round, come da regolamento.").replace("{v0}", () => String(threshold)) : tr("Ultimo round: soglia {v0} raggiunta. Si completano entrambi i giri e tutte le fasi di fine round; poi punteggio finale, senza pescare un nuovo Evento. Il segna-turni può superare {v1}.").replace("{v0}", () => String(threshold)).replace("{v1}", () => String(threshold))) : tr("La soglia {v0} avvia la chiusura alla fine del round, non un arresto immediato. Il valore finale può essere superiore; gli Eventi di blocco possono allungare la durata (cap. 7).").replace("{v0}", () => String(threshold)))}
      </p>}
      <div className="grid grid-cols-4 gap-2 sm:flex sm:flex-wrap sm:gap-3">{GLOBALS.map(g => <div key={`${g}-${motion.active?.key ?? 'idle'}`}
        className={'rounded-lg bg-slate-900 border border-slate-700 px-2 py-2 sm:px-4 min-w-0' + (motion.active?.changes.some(c => c.target === g) ? ' tabletop-track-changed' : '')}><span className="text-slate-400 text-xs block">{tr(g)}</span><strong className="text-xl">{s.globals[g]}</strong></div>)}
        {hormuzBlocked(s) && <p className="col-span-4 self-center text-amber-300">{v14 ? (language === 'en' ? 'Hormuz blockade active · Coalition +1 Military cube per deployment' : 'Blocco di Hormuz attivo · Coalizione +1 cubo Militare per Schieramento') : tr("Blocco di Hormuz attivo · Coalizione +1 OP per schierare")}</p>}
      </div>
      <div role="status" className="p-4 rounded-xl border border-red-800 bg-red-950/30">
        <strong>{tr(stage)}</strong>{actor && <span> · <span style={{ color: tone[actor] }}>{tr(actor)}</span>{(s.players[actor].neutral ? tr(" · neutrale") : (isBot ? tr(" · BOT") : (actor === own ? tr(" · tocca a te") : tr(" · in attesa del giocatore"))))}</span>}
        <p className="text-sm text-slate-300 mt-1">{tr("Ordine del round: ")}{tr(s.order.join(' → '))}.{v14 ? (language === 'en' ? ` Event turn-marker advance: +${s.cube?.advance ?? 0}.` : ` Avanzamento del segna-turni dell’Evento: +${s.cube?.advance ?? 0}.`) : (official ? tr(" Avanza il segna-turni: {v0}; valgono gli OP della carta giocata.").replace("{v0}", () => String((tr(s.advancers.join(', ')) || tr("nessuna fazione")))) : tr(" Pesca extra legacy: {v0}.").replace("{v0}", () => String((tr(s.advancers.join(', ')) || tr("nessuna")))))}{(s.roundBlocked ? tr(" Questo evento blocca l’avanzamento del segna-turni.") : "")}</p>
        {canAct && <a href="#azioni-partita" className="inline-block underline text-red-200 mt-2 text-sm">{tr("Vai alle tue scelte ↓")}</a>}
        {busy && <p className="text-sm mt-1">{tr("Salvataggio della mossa…")}</p>}
      </div>
      {error && <div role="alert" className="p-4 rounded-lg border border-amber-600 text-amber-200"><p>{translateGameText(error)}</p><button className={button + ' mt-2'} onClick={async () => { try { await refresh(); setError(''); setAutoPaused(false); } catch (err) { setError((err as Error).message); } }}>{tr("Ricarica e riprendi")}</button></div>}
      {s.result && <Panel title={(s.result.winners.length ? tr("Vittoria: {v0}").replace("{v0}", () => String(tr(s.result.winners.join(' e ')))) : tr("Crisi Bellica a 1 · tutti perdono"))}>
        <p>{tr(({ war: 'La crisi è degenerata in guerra generale.', nuclear: 'Il Nucleare ha raggiunto 15.', sanctions: 'Le Sanzioni hanno raggiunto 10.', points: `Punteggio finale: ${official ? 'Influenza, obiettivi e tracciati al massimo' : 'unità, obiettivi e tracciati al massimo'} inclusi. A parità si confrontano somma dei tracciati e Consenso.` })[s.result.reason])}</p>
        <div className="grid sm:grid-cols-5 gap-3">{FACTIONS.map(f => {
          const objectives = objectiveStatus(s, f);
          const objectivePoints = objectives.reduce((n, o) => n + (o.complete ? o.points : 0), 0);
          const unitPoints = official ? (s.influence ?? []).filter(u => u.faction === f).reduce((n, u) => n + 1 + TERRITORIES.find(t => t.id === u.territory)!.alignment[f], 0)
            : s.units.filter(u => u.faction === f).reduce((n, u) => n + 1 + TERRITORIES.find(t => t.id === u.territory)!.alignment[f], 0);
          const maximums = TRACKS.filter(t => s.players[f].tracks[t] === 10).length * 2;
          return <div key={f} className="border border-slate-700 p-3 rounded-lg"><strong style={{ color: tone[f] }}>{tr(f)}: {s.result!.scores[f]}{tr(" PV")}</strong>
            {s.result!.reason === 'points' && <p className="text-xs mt-2 text-slate-300">{tr("Round/dividendi: ")}{s.players[f].points - unitPoints - objectivePoints - maximums}<br />{(official ? tr("Influenza") : tr("Unità"))}: {unitPoints}{tr(" · Obiettivi: ")}{objectivePoints}{tr(" · Tracciati 10: ")}{maximums}</p>}</div>;
        })}</div>
        <GameSummary s={s} tone={tone} />
      </Panel>}
      <TabletopBoard globals={s.globals} round={s.round} elapsed={s.actualRound}
            units={s.units.map(u => ({ ...u, deployedAt: u.placedRound }))} influence={s.influence} gameState={s} pv={points} selected={selected} onSelect={setSelected} />
      <div className="grid xl:grid-cols-[minmax(0,1fr)_340px] gap-5">
        <div className="space-y-5 min-w-0">
          <Panel title={tr("{v0} · {v1}/{v2} riquadri · controllo {v3}").replace("{v0}", () => String(displayName(territory))).replace("{v1}", () => String(slotsUsed)).replace("{v2}", () => String(territory.capacity)).replace("{v3}", () => String((tr(controller ?? tr("conteso")))))}>
            <p className="text-xs text-slate-400">{tr("Allineamento e valore finale: ")}{FACTIONS.map(f => tr("{v0} {v1} ({v2} PF)").replace("{v0}", () => String(tr(f))).replace("{v1}", () => String(tr(['amico', 'neutrale', 'nemico'][territory.alignment[f]]))).replace("{v2}", () => String((1 + territory.alignment[f])))).join(' · ')}</p>
            {!localUnits.length && <p className="text-slate-400 text-sm">{tr("Nessuna unità schierata.")}</p>}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">{localUnits.map(u => {
              const definition = UNITS.find(d => d.id === u.type)!;
              return <div key={u.id} className="rounded-lg border p-2 space-y-2" style={{ borderColor: tone[u.faction] }}><UnitImage id={u.type} name={definition.name} />
                <p className="text-xs">{tr(u.faction)} · {(u.rotated ? (v14 ? (language === 'en' ? 'Rotated: returns at round end unless maintained (1 Economy cube; one free BOT maintenance per round).' : 'Ruotata: rientra a fine round, salvo Mantenimento (1 cubo Economia; 1 mantenimento BOT gratuito per round).') : s.players[u.faction].bot ? tr("Ruotata: rientra a fine round, salvo Mantenimento automatico BOT (gratis, 1 unità per attivazione)") : tr("Ruotata: rientra a fine round, salvo Mantenimento (1 OP)")) : tr("Attiva: rientra a fine round successivo"))}</p></div>;
            })}</div>
            {localInfluence.length > 0 && <p className="text-sm">{tr("Influenza permanente: ")}{localInfluence.map(i => <span key={i.id} className="mr-3" style={{color:tone[i.faction]}}>{tr(i.faction)}{tr(" · riquadro ")}{i.slot + 1}</span>)}</p>}
            <p className="text-xs text-slate-400">{tr("Presenza: ")}{FACTIONS.map(f => tr("{v0} {v1}").replace("{v0}", () => String(tr(f))).replace("{v1}", () => String(territoryPresence(s, f, selected)))).join(' · ')}</p>
          </Panel>
          <Panel title={tr("Plance dei giocatori")}>
            <div className="flex flex-wrap gap-2">{FACTIONS.map(f => <button key={f} className={button} aria-pressed={boardFaction === f} style={{ borderColor: boardFaction === f ? tone[f] : undefined }} onClick={() => setBoardFaction(f)}>{tr(f)} · {s.players[f].points}{tr(" PV ")}{(s.players[f].neutral ? tr("Neutrale") : (s.players[f].bot ? tr("BOT") : ""))}</button>)}</div>
            <div className="flex gap-4 flex-wrap text-sm">{TRACKS.map(t => <span key={`${t}-${motion.active?.key ?? 'idle'}`}
              className={motion.active?.changes.some(c => c.target === `${boardFaction} · ${t}`) ? 'tabletop-track-changed' : undefined}>{tr(t)}: <strong>{s.players[boardFaction].tracks[t]}</strong></span>)}<span>{tr("Carte in mano: ")}{s.players[boardFaction].hand.length}</span></div>
            <FactionBoard faction={boardFaction} tracks={s.players[boardFaction].tracks} pv={s.players[boardFaction].points} />
          </Panel>
        </div>
        <aside className="space-y-5">
          {event && <Panel title={tr("Evento {v0} · {v1}").replace("{v0}", () => String(tr(event.id))).replace("{v1}", () => String(displayName(event)))}><img src={eventFrontArt(event.id)} alt={displayName(event)} className="w-full h-auto rounded" />
            <p className="text-sm">{tr(globalText(event.globals))}</p>{event.changes.map((c, i) => <p key={i} className="text-sm">{tr(changeText(c))}</p>)}</Panel>}
          {lastBotCard && <Panel title={tr("Ultima carta BOT · {v0}").replace("{v0}", () => String(tr(lastBotCard.faction)))}><img src={botFrontArt(lastBotCard.id)} alt={displayName(lastBotCard)} className="w-full h-auto rounded" /><p className="text-sm">{displayText(lastBotCard, "condition")}</p></Panel>}
          <Panel title={tr("Registro pubblico")}><ol className="text-xs space-y-2 max-h-96 overflow-y-auto">{s.log.slice(-45).reverse().map((line, i) => <li key={s.log.length - i} className="border-b border-slate-800 pb-2">{translateGameText(line)}</li>)}</ol></Panel>
          {s.combat && <Panel title={tr("Combattimento in corso")}><p>{tr(s.combat.attacker)}{tr(" attacca ")}{tr(s.combat.defender)} · {tr(s.combat.territory)}</p>
            <p className="text-sm">{tr("Sostegno: ")}{(Object.entries(s.combat.support).map(([f, side]) => tr("{v0}: {v1}").replace("{v0}", () => String(tr(f))).replace("{v1}", () => String((side === 'attacker' ? tr("attaccante") : (side === 'defender' ? tr("difensore") : tr("neutrale")))))).join(' · ') || tr("in attesa"))}</p>
            {s.combat.dice && <p>{tr("Attacco ")}{s.combat.attack}{tr(" / difesa ")}{s.combat.defense}{tr(" · dadi ")}{tr(s.combat.dice.join(' / '))}</p>}</Panel>}
        </aside>
      </div>
      <div id="azioni-partita" className="scroll-mt-4" />
      {canAct && pending?.kind === 'veto' && <Panel title={tr("Veto diplomatico")}><p>{tr("Correlazione avversa: ")}{tr(changeText(pending.change))}{tr(". Il veto costa −1 Diplomazia e si può usare una volta per round.")}</p>
        <div className="flex gap-3"><button className={button} onClick={() => send({ type: 'veto', use: true })}>{tr("Usa il veto")}</button><button className={button} onClick={() => send({ type: 'veto', use: false })}>{tr("Accetta la correlazione")}</button></div></Panel>}
      {canAct && pending?.kind === 'control' && <Panel title={tr("Bonus di controllo · {v0}").replace("{v0}", () => String((TERRITORIES.find(t => t.id === (pending?.kind === 'control' ? pending.territoryId : '')) ? displayName(TERRITORIES.find(t => t.id === (pending?.kind === 'control' ? pending.territoryId : ''))!) : undefined)))}>
        <p>{tr(actor)}{tr(" controlla il territorio con unità e Influenza presenti. Scegli il bonus stampato:")}</p>
        <div className="flex gap-3 flex-wrap">{pending.choices.map(choice => <button key={choice} className={button} onClick={() => send({ type: 'control-bonus', track: choice })}>{tr("{v0} +1").replace("{v0}", () => String(tr(choice)))}</button>)}</div>
      </Panel>}
      {canAct && pending?.kind === 'bot-influence' && <Panel title={tr("Influenza BOT · {v0}").replace("{v0}", () => String(tr(pending.actor)))}>
        <p>{tr("Questo salvataggio precedente conserva la scelta manuale. Il nuovo fronte di ")}{tr(pending.cardId)}{tr(" indica Influenza → ")}{(TERRITORIES.find(t=>t.id===BOT_INFLUENCE[pending?.kind==='bot-influence'?pending.cardId:'']) ? displayName(TERRITORIES.find(t=>t.id===BOT_INFLUENCE[pending?.kind==='bot-influence'?pending.cardId:''])!) : undefined)}{tr(". Seleziona lo Stato stampato sulla carta; in uno Stato pieno l’Influenza segue le regole di sostituzione.")}</p>
        <div className="max-w-64"><img src={botFrontArt(pending.cardId)} alt={tr("Carta {v0} · destinazione Influenza").replace("{v0}", () => String(tr(pending.cardId)))}/></div>
        <label className="block text-sm">{tr("Stato")}<select className={selectStyle} value={botTerritory} onChange={e => {setBotTerritory(e.target.value);setSelected(e.target.value);}}>{TERRITORIES.map(t=><option key={t.id} value={t.id}>{displayName(t)} · {occupiedSlots(s,t.id).length}/{t.capacity}</option>)}</select></label>
        <button className={button} onClick={() => send({type:'bot-influence',territoryId:botTerritory})}>{tr("Piazza l’Influenza BOT")}</button>
      </Panel>}
      {canAct && s.phase === 'support' && <Panel title={tr("Scegli il sostegno")}><p>{tr("Le tue unità nel territorio possono sostenere una parte senza subire perdite.")}</p><div className="flex flex-wrap gap-3">{(['attacker', 'defender', 'none'] as const).map(side => <button key={side} className={button} onClick={() => send({ type: 'support', side })}>{tr(({ attacker: 'Sostieni attaccante', defender: 'Sostieni difensore', none: 'Non intervenire' })[side])}</button>)}</div></Panel>}
      {canAct && pending?.kind === 'casualty' && <Panel title={tr("Scegli {v0} unità da rimuovere").replace("{v0}", () => String(pending.count))}>
        <div className="flex flex-wrap gap-3">{pending.unitIds.map(id => {
          const u = s.units.find(x => x.id === id)!; return <button key={id} className={button} aria-pressed={marked.includes(id)} onClick={() => toggle(id)}>{(marked.includes(id) ? "✓ " : "")}{(UNITS.find(d => d.id === u.type) ? displayName(UNITS.find(d => d.id === u.type)!) : undefined)} · {tr(id)}</button>;
        })}</div><button disabled={marked.length !== pending.count} className={button} onClick={() => send({ type: 'casualties', unitIds: marked })}>{tr("Conferma perdite (")}{marked.length}/{pending.count})</button></Panel>}
      {v14 && <CubeGamePlay s={s} own={own} canAct={canAct} busy={busy} selected={selected} onSelect={setSelected} onCommand={command => { void send(command); }} />}
      {!v14 && canAct && s.phase === 'ops' && opsActor && <Panel title={tr("Operazioni · {v0} OP disponibili").replace("{v0}", () => String(budget))}>
        <div className="grid lg:grid-cols-3 gap-5">
          <div><h3 className="font-semibold mb-2">{tr("Sviluppo · 2 OP")}</h3><p className="text-xs text-slate-400 mb-3">{tr("+1 al tuo tracciato. Scegli la correlazione obbligatoria.")}</p>
            <div className="space-y-3">{TRACKS.map(track => <div key={track}><p className="text-sm mb-1">{tr(track)}</p><div className="flex flex-col gap-1">{CORRELATIONS[opsActor][track].map((c, i) => <button key={i} disabled={budget < 2} className={button + ' text-left'} onClick={() => send({ type: 'develop', track, correlation: i })}>{tr(changeText(c))}</button>)}</div></div>)}</div>
          </div>
          <div><h3 className="font-semibold mb-2">{tr("Pressione · ")}{pressureCost}{tr(" OP")}</h3><p className="text-xs text-slate-400 mb-3">{tr("Massimo un passo per ciascun tracciato globale in questa attivazione.")}</p>
            {GLOBALS.map(track => <div key={track} className="mb-3"><p className="text-sm">{tr(track)}</p><div className="flex gap-2">{([-1, 1] as const).map(delta => {
              const allowed = track === 'Nucleare' ? (delta > 0 ? opsActor === 'Iran' : ['Coalizione', 'Europa'].includes(opsActor)) : track === 'Sanzioni' ? (delta > 0 ? ['Coalizione', 'Europa'].includes(opsActor) : ['Iran', 'Russia', 'Cina'].includes(opsActor)) : true;
              return <button key={delta} disabled={!allowed || budget < pressureCost || s.ops!.pressured.includes(track)} className={button} onClick={() => send({ type: 'pressure', track, delta })}>{(delta > 0 ? "+1" : "−1")}</button>;
            })}</div></div>)}
            <h3 className="font-semibold mt-5 mb-2">{tr("Attacco · ")}{attackCost(s, selected)}{tr(" OP")}</h3><p className="text-xs text-slate-400 mb-2">{tr("Nel territorio selezionato devono esserci unità di Iran e Coalizione. Crisi Bellica −1 immediato.")}</p>
            <button className={button} disabled={budget < attackCost(s, selected) || !['Iran', 'Coalizione'].includes(opsActor) || !localUnits.some(u => u.faction === 'Iran') || !localUnits.some(u => u.faction === 'Coalizione')} onClick={() => send({ type: 'attack', territoryId: selected })}>{tr("Attacca in ")}{displayName(territory)}</button>
            {official && <><h3 className="font-semibold mt-5 mb-2">{tr("Influenza · ")}{influenceCost(s, opsActor, selected)}{tr(" OP")}</h3><p className="text-xs text-slate-400 mb-2">{tr("Base: 1 OP amico, 2 neutrale, 3 nemico.")}{(usesLatestRules(s) && tr(" Si applicano i modificatori Militare per Russia/Cina/Europa e Opinione per Iran/Coalizione; minimo 1 OP. Destabilizzare costa 2 OP, in qualsiasi Stato."))}</p>
              <InfluenceAction key={`${gameId}-${saved.revision}-${opsActor}-${selected}`} proposal={{revision:saved.revision,actor:opsActor,territoryId:selected,territoryName:territory.name,cost:influenceCost(s,opsActor,selected),budget}}
                disabled={!canAct || !canInfluence(s,selected) || budget<influenceCost(s,opsActor,selected)} onConfirm={()=>{void send({type:'influence',territoryId:selected});}}/>
              {localInfluence.filter(marker => marker.faction !== opsActor && (usesLatestRules(s) || territoryPresence(s, opsActor, selected) > 0)).map(marker=><button key={marker.id} className={button+' ml-2'} disabled={budget<2} onClick={()=>send({type:'destabilize',influenceId:marker.id})}>{tr("Destabilizza ")}{tr(marker.faction)}{tr(" · 2 OP")}</button>)}
            </>}
          </div>
          <div><h3 className="font-semibold mb-2">{tr("Schieramento")}</h3><p className="text-xs text-slate-400 mb-3">{tr("Seleziona il territorio sulla mappa. Costi comprensivi di Economia, Crisi Bellica, allineamento e Hormuz.")}</p>
            <label className="block text-sm">{tr("Unità")}<select className={selectStyle} value={chosenUnit?.id ?? ''} onChange={e => setUnitId(e.target.value)}>{deployable.map(u => <option key={u.id} value={u.id}>{displayName(u)} · {deployCost(s, opsActor, u.id, selected)}{tr(" OP")}</option>)}</select></label>
            <label className="block text-sm mt-3">{tr("Territorio")}<select className={selectStyle} value={selected} onChange={e => setSelected(e.target.value)}>{TERRITORIES.map(t => <option key={t.id} value={t.id}>{displayName(t)} ({occupiedSlots(s,t.id).length}/{t.capacity})</option>)}</select></label>
            {chosenUnit && <><p className="text-sm my-3">{displayText(chosenUnit, "effect")}</p>
              {(intelligence || placementCyber) && <label className="block text-sm">{tr("Fazione bersaglio")}<select className={selectStyle} value={deploymentTarget ?? ''} onChange={e => setTarget(e.target.value as Faction)}>{!targetOptions.length && <option value="">{tr("Nessun avversario presente nel territorio")}</option>}{targetOptions.map(f => <option key={f} value={f}>{tr(f)}</option>)}</select></label>}
              {!latest && /diplomatic/i.test(chosenUnit.name) && <label className="block text-sm">{tr("Effetto diplomatico")}<select className={selectStyle} value={diplomacyEffect} onChange={e => setDiplomacyEffect(e.target.value as 'sanctions' | 'opinion')}><option value="sanctions">{tr("Sanzioni −1")}</option><option value="opinion">{tr("Opinione +1")}</option></select></label>}
              <button className={button + ' mt-3 w-full'} disabled={!canDeploy(s, opsActor, chosenUnit.id, selected) || deployCost(s, opsActor, chosenUnit.id, selected) > budget || ((intelligence || placementCyber) && !deploymentTarget)}
                onClick={() => send({ type: 'deploy', unitId: chosenUnit.id, territoryId: selected, target: deploymentTarget, diplomacyEffect })}>{tr("Schiera · ")}{deployCost(s, opsActor, chosenUnit.id, selected)}{tr(" OP")}</button>
              <div className="max-w-48 mt-3"><UnitImage id={chosenUnit.id} name={chosenUnit.name} /></div></>}
          </div>
        </div>
        {expiringUnits.length > 0 && <div className="mt-4" aria-label={tr("Mantenimento delle unità")}><h3 className="font-semibold mb-2">{tr("Mantenimento · ")}{MAINTENANCE_COST}{tr(" OP per unità")}</h3>
          <p className="text-xs text-slate-400 mb-3">{tr("Queste unità tornano in riserva al prossimo fine round. Paga ")}{MAINTENANCE_COST}{tr(" OP per tenerne una un altro round. Al punteggio finale contano solo le unità ancora sul tabellone. I BOT mantengono gratuitamente 1 unità ruotata per attivazione, privilegiando il controllo degli Stati e poi le unità più costose.")}</p>
          <div className="flex flex-wrap gap-2">{expiringUnits.map(u => <button key={u.id} data-maintain-unit={u.id} className={button} disabled={!canAct || budget < MAINTENANCE_COST}
            onClick={() => send({ type: 'maintain', unitId: u.id })}>{tr("Mantieni ")}{(UNITS.find(d => d.id === u.type) ? displayName(UNITS.find(d => d.id === u.type)!) : undefined)} · {(TERRITORIES.find(t => t.id === u.territory) ? displayName(TERRITORIES.find(t => t.id === u.territory)!) : undefined)} · {tr(u.id)} · {MAINTENANCE_COST}{tr(" OP")}</button>)}</div></div>}
        <button className={button + ' border-red-500'} onClick={() => send({ type: 'finish-ops' })}>{tr("Termina attivazione")}{(budget ? tr(" · rinuncia a {v0} OP").replace("{v0}", () => String(budget)) : "")}</button>
      </Panel>}
      {own && latest && (peekTargets.length > 0 || myIntel.length > 0) && <Panel title={tr("Rete informativa · solo per te")}>
        <p className="text-xs text-slate-400">{tr("Intelligence e Satelliti: a ogni tua attivazione puoi guardare la mano di una fazione presente in uno Stato dove hai una di queste unità.")}</p>
        {peekTargets.length > 0 && <div className="flex flex-wrap gap-2 my-2">{peekTargets.map(f => <button key={f} className={button} onClick={() => send({ type: 'peek', target: f })}>{tr("Guarda la mano di ")}{tr(f)}</button>)}</div>}
        {myIntel.map((entry, i) => <p key={i} className="text-sm mt-1"><strong>{tr(entry.target)}</strong> {tr(" (attivazione ")}{entry.activation}): {(entry.hand.length ? entry.hand.map(id => ((FACTION_CARDS.find(c => c.id === id) ? displayName(FACTION_CARDS.find(c => c.id === id)!) : undefined) ?? tr(id))).join(' · ') : tr("mano vuota"))}</p>)}
      </Panel>}
      {p && own && (!v14 || pending?.kind === 'discard') && <Panel title={tr("La tua mano · {v0} · {v1} carte").replace("{v0}", () => String(tr(own))).replace("{v1}", () => String(p.hand.length))}>
        {pending?.kind === 'discard' && actor === own && <div className="text-amber-200"><p>{tr("Seleziona ")}{pending.count}{tr(" carte da scartare. Limite mano: ")}{pending.limit}.</p>
          <button className={button + ' mt-2'} disabled={!canAct || marked.length !== pending.count} onClick={() => send({ type: 'discard', cardIds: marked })}>{tr("Conferma scarto (")}{marked.length}/{pending.count})</button></div>}
        {!p.hand.length && <p className="text-slate-400">{tr("Mano vuota.")}{canAct && s.phase === 'activation' && <button className={button + ' ml-3'} onClick={() => send({ type: 'skip' })}>{tr("Passa attivazione")}</button>}</p>}
        <p className="text-xs text-slate-400">{v14 ? (language === 'en' ? 'Only you see this hand. Select the required cards to discard.' : 'Solo tu vedi questa mano. Seleziona le carte richieste da scartare.') : tr("Questa è soltanto la tua mano. Cambiare la plancia consultata non mostra le carte degli altri giocatori. Tocca un fronte originale per ingrandirlo e scegliere evento o OP.")}</p>
        {p.hand.includes(HIDDEN) && <p className="text-sm text-slate-400">{tr("Caricamento della tua mano dal server…")}</p>}
        <div className="tabletop-hand-grid">{p.hand.map(id => {
          const c = FACTION_CARDS.find(x => x.id === id);
          if (!c) return null;
          return <button key={id} className="tabletop-hand-card" aria-label={v14 ? `${marked.includes(id) ? (language === 'en' ? 'Selected · ' : 'Selezionata · ') : ''}${c.id} · ${displayName(c)} · ${language === 'en' ? 'cube limit' : 'limite cubi'} ${c.cost}` : tr("{v0}{v1} · {v2} · {v3} OP").replace("{v0}", () => String((marked.includes(id) ? tr("Selezionata · ") : ""))).replace("{v1}", () => String(tr(c.id))).replace("{v2}", () => String(displayName(c))).replace("{v3}", () => String(c.cost))} aria-pressed={marked.includes(id)}
            onClick={() => s.phase === 'discard' && actor === own ? toggle(id) : setCardId(id)}>
            {v14 ? <CubeCardFace card={c}/> : <FactionCardFace card={c}/>}
            <span className="tabletop-hand-hint">{(s.phase === 'discard' && actor === own ? (marked.includes(id) ? tr("✓ Selezionata per lo scarto") : tr("Seleziona per lo scarto")) : tr("Ingrandisci · scegli evento oppure OP"))}</span>
          </button>;
        })}</div>
      </Panel>}
      {own && <Panel title={tr("I tuoi obiettivi segreti")}><p className="text-xs text-slate-400">{tr("Valutati solo a fine partita. Le condizioni attualmente soddisfatte possono cambiare.")}</p><div className="grid md:grid-cols-3 gap-4">{objectiveStatus(s, own).map(o => {
        const front = getObjectiveCardFront(o.id);
        return <div key={o.id} className="rounded-lg border border-slate-700 p-3">{front && <img src={front} alt={tr("{v0} · {v1}").replace("{v0}", () => String(tr(o.id))).replace("{v1}", () => String(displayName(o)))} className="w-full h-auto mb-3" loading="lazy" />}<strong>{displayName(o)} · {o.points}{tr(" PV")}</strong><p className="text-sm mt-2">{displayText(o, "condition")}</p><p className={'text-sm mt-2 ' + (o.complete ? 'text-emerald-300' : 'text-slate-400')}>{(o.complete ? tr("Condizione attualmente soddisfatta") : tr("Non ancora soddisfatto"))}</p></div>;
      })}</div></Panel>}
      <p className="text-xs text-slate-500">{v14 ? (language === 'en' ? 'BOTs receive cube income, commit a face-down card and pay cubes for operations. One rotated unit can be maintained free per round. Neutral factions receive no cubes and play no cards; their options may still be supported. Card effects use the structured catalogue; artwork is the original base deck.' : 'I BOT ricevono la rendita, impegnano una carta coperta e pagano le Operazioni in cubi. Un’unità ruotata può essere mantenuta gratis per round. Le fazioni neutrali non ricevono cubi né giocano carte; le loro opzioni restano sostenibili. Gli effetti usano il catalogo strutturato; i fronti sono quelli originali del mazzo base.') : <>{tr("BOT: nessuna mano né obiettivi. Mantenimento gratuito: 1 unità ruotata per attivazione.")}{(usesLatestRules(s) && tr(" Presenza minima: senza unità, una carta BOT priva di Schieramento sostituisce il primo Sviluppo con l’unità base nello Stato stampato."))}{tr(" Sostegno automatico: Russia/Cina per Iran, Europa per Coalizione; perdite meno costose per prime. Regolamento aggiornato: un solo Scudo difendente annulla tutti i Missili balistici attaccanti. La mano usa i fronti originali del mazzo base completo; gli effetti vengono applicati dalle opzioni strutturate del catalogo.")}</>}</p>
    </div>
    {!previewState && gameId && <GameChat gameId={gameId} own={own} tone={tone} players={players as { faction: string | null; player_id: string | null; is_bot: boolean }[]} />}
      {!v14 && chosen && <div role="dialog" aria-modal="true" aria-label={displayName(chosen)} className="fixed inset-0 z-40 overflow-y-auto bg-black/90 p-4 md:p-8">
      <div className="max-w-4xl mx-auto bg-slate-900 border border-slate-600 p-5 rounded-xl space-y-4">
        <button autoFocus className={button} onClick={() => setCardId(null)}>{tr("Chiudi carta")}</button>
        <h2 className="text-xl font-bold">{tr(chosen.id)} · {displayName(chosen)}</h2>
        <div className="tabletop-card-enlarged"><FactionCardFace card={chosen}/></div>
        <p className="text-sm text-slate-300">{tr("Scegli una delle tre opzioni evento oppure usa i ")}{chosen.cost}{tr(" OP. Favorire una fazione diversa dalla tua dà +1 PV")}{(usesLatestRules(s) ? tr(", al massimo una volta per round") : "")}. {(chosen.special ? tr("La speciale viene rimossa dopo l’uso.") : tr("La carta usata va negli scarti."))} {(!usesLatestRules(s) && chosen.unlocksSpecial ? tr("Questa carta sblocca una speciale.") : "")}</p>
        <div className="grid md:grid-cols-3 gap-3">{chosen.options.map((option, i) => <div key={i} className="border border-slate-600 rounded-lg p-4 space-y-3">
          <h3 className="font-bold">{tr("Opzione ")}{i + 1} · {tr(option.boost.faction)}</h3><p>{tr(changeText(option.boost))}</p><p className="text-sm">{tr("Correlazione: ")}{tr(changeText(option.correlation))}</p><p className="text-sm">{tr(globalText(option.globals))}</p>
          <button className={button} disabled={!canAct || s.phase !== 'activation' || !p?.hand.includes(chosen.id)} onClick={() => send({ type: 'play-event', cardId: chosen.id, option: i })}>{tr("Gioca evento")}</button></div>)}</div>
        <button className={button + ' w-full border-red-500'} disabled={!canAct || s.phase !== 'activation' || !p?.hand.includes(chosen.id)} onClick={() => send({ type: 'begin-ops', cardId: chosen.id })}>{tr("Usa per ")}{chosen.cost}{tr(" OP")}</button>
      </div>
    </div>}
    {!v14 && <CardMotion cue={motion.active} reduced={motion.reduced} speed={motion.speed} paused={motion.paused} onPause={motion.togglePaused} onDismiss={motion.dismiss}/>}
    {materials && <Materials variant={s.variant ?? 'classic'} onClose={() => setMaterials(false)} />}
    {aid && <PlayerAid onClose={() => setAid(false)} />}
  </main>;
}
