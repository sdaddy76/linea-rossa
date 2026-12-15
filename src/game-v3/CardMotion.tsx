import { translateGameText } from './GameSummary';
import { t as tr, useLanguage, assetUrl } from '@/i18n';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { eventFrontArt, botFrontArt, EVENT_BACK } from './art';
import { FACTION_CARDS } from './catalog';
import { FactionCardFace } from './FactionCardFace';
import { confirmedCues, cueDuration, enqueueCues, openingEvent, motionSpeed, type MotionSpeed, type CardCue } from './card-motion';
import type { SavedTabletop } from './online';
import './card-motion.css';

const PREFERENCE_KEY = 'linea-rossa.card-motion.reduced';
const SPEED_KEY = 'linea-rossa.card-motion.speed';
export function useCardMotion(saved: SavedTabletop | null, gameId?: string) {
  const [queue, setQueue] = useState<CardCue[]>(() => saved ? openingEvent(saved.state) : []);
  const previous = useRef({ saved, gameId });
  const [reduced, setReduced] = useState(false);
  const [systemReduced, setSystemReduced] = useState(false);
  const [speed, setSpeed] = useState<MotionSpeed>('slow');
  const [pausedKey, setPausedKey] = useState<string | null>(null);
  const clock = useRef({ key: '', remaining: 0 });
  useEffect(() => {
    try {
      setReduced(window.localStorage.getItem(PREFERENCE_KEY) === 'true');
      setSpeed(motionSpeed(window.localStorage.getItem(SPEED_KEY)));
    } catch { /* optional */ }
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setSystemReduced(query.matches);
    update(); query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    const old = previous.current;
    if (old.gameId !== gameId || !old.saved) {
      setQueue(saved ? openingEvent(saved.state) : []);
    } else if (saved && saved.revision > old.saved.revision) {
      const incoming = confirmedCues(old.saved.state, saved.state, saved.revision);
      setQueue(queue => enqueueCues(queue, incoming));
    }
    previous.current = { saved, gameId };
  }, [saved, gameId]);
  const active = queue[0];
  const reduceMotion = reduced || systemReduced;
  const paused = !!active && pausedKey === active.key;
  useEffect(() => {
    if (!active) return;
    const key = `${active.key}:${speed}`;
    if (clock.current.key !== key) clock.current = { key, remaining: cueDuration(active, reduceMotion, speed) };
    if (paused) return;
    const started = Date.now();
    const timeout = window.setTimeout(() => setQueue(queue =>
      queue[0]?.key === active.key ? queue.slice(1) : queue), clock.current.remaining);
    return () => {
      window.clearTimeout(timeout);
      clock.current.remaining = Math.max(0, clock.current.remaining - (Date.now() - started));
    };
  }, [active, reduceMotion, speed, paused]);
  return {
    active, reduced: reduceMotion, systemReduced, speed, paused,
    setSpeed(value: string) {
      const next = motionSpeed(value); setSpeed(next);
      try { window.localStorage.setItem(SPEED_KEY, next); } catch { /* optional */ }
    },
    togglePaused() { setPausedKey(paused ? null : active?.key ?? null); },
    setReduced(value: boolean) {
      setReduced(value);
      try { window.localStorage.setItem(PREFERENCE_KEY, String(value)); } catch { /* optional */ }
    },
    dismiss() { setQueue(queue => queue.slice(1)); },
  };
}

export function CardMotion({ cue, reduced, speed = 'slow', paused = false, onPause, onDismiss }: {
  cue?: CardCue; reduced: boolean; speed?: MotionSpeed; paused?: boolean; onPause?: () => void; onDismiss: () => void;
}) {
  useLanguage();
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const definition = FACTION_CARDS.find(c => c.id === cue?.cardId);
  const src = cue?.kind === 'event' ? eventFrontArt(cue.cardId!)
    : cue?.kind === 'bot' ? botFrontArt(cue.cardId!)
    : null;
  // An always-mounted live region announces updates, without focus theft.
  return <div className="card-motion-layer" aria-live="polite" aria-atomic="true" data-reduced-motion={reduced} data-paused={paused}>
    {cue && <section key={cue.key} className={`card-motion-notice card-motion-${cue.kind}${definition?.special && cue.destination.startsWith('Retirata') ? ' card-motion-special' : ''}`} aria-label={tr("Carta confermata")}
      style={{ '--card-motion-duration': `${cueDuration(cue, reduced, speed)}ms` } as CSSProperties}>
      <div className="card-motion-caption">
        <span>{(cue.kind === 'event' ? tr("Evento rivelato") : (cue.actor ? tr("{v0} · carta giocata").replace("{v0}", () => String(tr(cue.actor))) : tr("Tracciati aggiornati")))}</span>
        <span className="card-motion-controls">{onPause && <button type="button" onClick={onPause} aria-pressed={paused} aria-label={(paused ? tr("Riprendi animazione") : tr("Ferma animazione per leggere"))}>{(paused ? tr("Riprendi") : tr("Pausa"))}</button>}
          <button type="button" onClick={onDismiss} aria-label={tr("Salta questa animazione")}>{tr("Salta ×")}</button></span>
      </div>
      {cue.kind !== 'effects' && <div className="card-motion-perspective">
        <div className="card-motion-flip">
          {cue.kind === 'event' && <div className="card-motion-back" aria-hidden="true"><img src={assetUrl(EVENT_BACK)} alt={""}/></div>}
          <div className="card-motion-face">
            {definition ? <FactionCardFace card={definition} compact/> : src && failedImage !== src
              ? <img src={src} alt={translateGameText(cue.title)} onError={() => setFailedImage(src)}/>
              : <div className="card-motion-text-card"><small>{tr(cue.cardId)} · {(tr(definition?.origin ?? tr(cue.actor)))}</small>
                <h2>{translateGameText(cue.title)}</h2>{definition && <strong>{definition.cost}{tr(" OP")}</strong>}
                <p>{translateGameText(cue.detail)}</p></div>}
          </div>
        </div>
      </div>}
      <div className="card-motion-description" tabIndex={cue.changes.length > 5 ? 0 : undefined}>
        <strong>{translateGameText(cue.title)}</strong><p>{translateGameText(cue.detail)}</p>
        {cue.changes.length > 0 && <ul aria-label={tr("Variazioni confermate")}>{cue.changes.map((change, index) =>
          <li key={`${cue.key}-${index}`} style={{animationDelay: `${400 + index * 120}ms`}}
            className={change.after > change.before ? 'card-motion-up' : 'card-motion-down'}>
            <span>{translateGameText(change.target)}</span><b>{(change.after - change.before > 0 ? "+" : "")}{change.after - change.before}</b>
            <small>{change.before} → {change.after}</small>
          </li>)}</ul>}
        {cue.destination && <small className="card-motion-destination">→ {translateGameText(cue.destination)}</small>}
      </div>
    </section>}
  </div>;
}
