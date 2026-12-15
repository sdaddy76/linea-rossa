import { useEffect, useState } from 'react';
import { displayName, t, useLanguage } from '@/i18n';
import { getFactionCardFront } from '@/data/card-graphics';
import { FACTIONS, TRACKS, type Faction, type FactionCard, type Track } from './catalog-types';
import { FACTION_CARDS, CORRELATIONS, TERRITORIES, UNITS } from './catalog';
import { currentActor, type Command, type EngineState } from './engine';
import { canAfford, cubeCandidates, cubeCost, type CubeOperation } from './cubes';
import './cube-play.css';

/** Presentation-only model. The engine adapter must supply PUBLIC bids only:
 * sealed card identities, card owners and unrevealed offers are deliberately
 * not fields in this model. No engine command/schema is inferred here. */
export type CubeCounts = Record<Track, number>;
export type CubePayment = Partial<CubeCounts>;
export type CubePlayStage = 'commit' | 'turn-bid' | 'secret-bid' | 'reveal' | 'operations';
export interface PublicCubeBid { faction: Faction; option: number; quantity: number }
export interface CubeSlotView {
  index: number;
  cardId: string;
  bids: PublicCubeBid[];
  outcome?: { option: number; reason: 'most' | 'tie' | 'default'; resolved: boolean };
}
export interface CubeOperationView {
  id: string;
  title: { it: string; en: string };
  detail?: { it: string; en: string };
  payment: CubePayment;
  available: boolean;
  unavailableReason?: { it: string; en: string };
}
export interface CubePlayModel {
  key: string;
  stage: CubePlayStage;
  own: Faction | null;
  actor: Faction | null;
  canAct: boolean;
  busy: boolean;
  inventory: Record<Faction, CubeCounts>;
  reserve?: CubeCounts;
  order: Faction[];
  participants: Faction[];
  ready: Faction[];
  passed: Faction[];
  hand: string[];
  slots: CubeSlotView[];
  /** Index of the one card currently being contested secretly. */
  secretSlot?: number;
  /** Ready indicators only, never their option, colour or quantity. */
  sealed: Faction[];
  operations: CubeOperationView[];
}
export interface CubePlayProps {
  model: CubePlayModel;
  onCommit: (cardId: string | null) => void;
  onBid: (slot: number, option: number) => void;
  onSeal: (slot: number, option: number, quantity: number) => void;
  onPass: () => void;
  onOperation: (id: string) => void;
}

export function CubePaymentLabel({ payment }: { payment: CubePayment }) {
  const { language } = useLanguage();
  const tracks = TRACKS.filter(track => (payment[track] ?? 0) > 0);
  return <span className="cube-play__payments">{tracks.length ? tracks.map(track => <span key={track}>
    <i className="cube-token" data-track={track} aria-hidden="true" />{payment[track]} {t(track)}
  </span>) : <span>{language === 'en' ? 'No cubes' : 'Nessun cubo'}</span>}</span>;
}

/** Also used for disabled-state evidence; bidding never chooses a colour:
 * the option's boosted track determines the only legal cube colour. */
export function cubeBidLimit(slot: CubeSlotView, own: Faction | null, counts: CubeCounts, option: number) {
  const card = FACTION_CARDS.find(c => c.id === slot.cardId);
  const choice = card?.options[option];
  if (!own || !card || !choice) return 0;
  const ownBids = slot.bids.filter(bid => bid.faction === own);
  if (ownBids.some(bid => bid.quantity > 0 && bid.option !== option)) return 0;
  return Math.max(0, Math.min(counts[choice.boost.track], card.cost - ownBids.reduce((sum, bid) => sum + bid.quantity, 0)));
}

function CubeCard({ card }: { card: FactionCard }) {
  const src = getFactionCardFront(card.id, card.origin);
  const [failed, setFailed] = useState<string | null>(null);
  return src && failed !== src
    ? <img className="cube-play__card" src={src} alt={`${card.id} · ${displayName(card)}`} loading="lazy" draggable={false} onError={() => setFailed(src)} />
    : <span className="cube-play__card-text"><strong>{card.id} · {displayName(card)}</strong><span>{t(card.origin)}</span></span>;
}
export { CubeCard as CubeCardFace };

export function CubeInventory({ inventory, own, reserve }: Pick<CubePlayModel, 'inventory' | 'own' | 'reserve'>) {
  const { language } = useLanguage();
  const en = language === 'en';
  return <div className="cube-play__table-scroll"><table className="cube-play__inventory">
    <caption>{en ? 'Available cubes · by faction and track' : 'Cubi disponibili · per fazione e tracciato'}</caption>
    <thead><tr><th scope="col">{en ? 'Faction' : 'Fazione'}</th>{TRACKS.map(track => <th key={track} scope="col"><i className="cube-token" data-track={track} aria-hidden="true" />{t(track)}</th>)}</tr></thead>
    <tbody>{FACTIONS.map(faction => <tr key={faction} data-own={faction === own}><th scope="row">{t(faction)}{faction === own ? (en ? ' · you' : ' · tu') : ''}</th>
      {TRACKS.map(track => <td key={track} aria-label={`${t(faction)} · ${t(track)}: ${inventory[faction][track]}`}>{inventory[faction][track]}</td>)}</tr>)}
      {reserve && <tr><th scope="row">{en ? 'Common reserve' : 'Riserva comune'}</th>{TRACKS.map(track => <td key={track}>{reserve[track]}</td>)}</tr>}</tbody>
  </table></div>;
}

export function CubePlay({ model: m, onCommit, onBid, onSeal, onPass, onOperation }: CubePlayProps) {
  const { language } = useLanguage();
  const en = language === 'en';
  const [selectedCard, setSelectedCard] = useState<string | null>(null);
  const [options, setOptions] = useState<Record<number, number>>({});
  const [quantity, setQuantity] = useState(0);
  useEffect(() => { setSelectedCard(null); setOptions({}); setQuantity(0); }, [m.key, m.stage, m.secretSlot, m.own]);
  const ownReady = !!m.own && m.ready.includes(m.own);
  const ownSealed = !!m.own && m.sealed.includes(m.own);
  const actionable = m.canAct && !m.busy && !!m.own;
  const counts = m.own ? m.inventory[m.own] : { Economia: 0, Militare: 0, Diplomazia: 0, Consenso: 0 };
  const stageIndex = m.stage === 'commit' ? 0 : m.stage === 'turn-bid' || m.stage === 'secret-bid' ? 1 : m.stage === 'reveal' ? 2 : 3;
  const steps = en ? ['Face-down cards', 'Contest', 'Resolution', 'Operations'] : ['Carte coperte', 'Contesa', 'Risoluzione', 'Operazioni'];
  const canCommit = actionable && m.stage === 'commit' && !ownReady;
  const secret = m.stage === 'secret-bid';
  const secretCardSlot = m.slots.find(slot => slot.index === m.secretSlot);
  const secretOption = secretCardSlot ? options[secretCardSlot.index] : undefined;
  const secretMax = secretCardSlot && secretOption !== undefined ? cubeBidLimit(secretCardSlot, m.own, counts, secretOption) : 0;
  const sealedQuantity = Math.max(0, Math.min(quantity, secretMax));
  const selected = m.hand.includes(selectedCard ?? '') ? selectedCard : null;

  return <section className="cube-play" aria-label={en ? 'v14 · Cube play' : 'v14 · Gioco con cubi'}>
    <div className="cube-play__panel">
      <h2>{en ? 'v14 · Simultaneous cards & coloured cubes' : 'v14 · Carte simultanee e cubi colorati'}</h2>
      <ol className="cube-play__flow">{steps.map((step, index) => <li key={step} aria-current={stageIndex === index ? 'step' : undefined}>{index + 1}. {step}</li>)}</ol>
      <p className="cube-play__note">{en ? 'Turn order: ' : 'Ordine di turno: '}{m.order.map(faction => t(faction)).join(' → ')}</p>
      <div role="status" aria-live="polite">{m.busy ? (en ? 'Saving your move…' : 'Salvataggio della mossa…')
        : m.stage === 'commit' ? ownReady ? (en ? 'Your face-down card is ready. Waiting for the others.' : 'La tua carta coperta è pronta. In attesa delle altre fazioni.')
          : (en ? 'Select one card, then confirm it face down.' : 'Seleziona una carta e confermala coperta.')
        : secret ? ownSealed ? (en ? 'Offer sealed. Your option and quantity remain hidden until everyone is ready.' : 'Offerta sigillata. Opzione e quantità restano nascoste finché tutti sono pronti.')
          : (en ? 'Choose an option and quantity for the active slot. Zero cubes is allowed.' : 'Scegli opzione e quantità per lo slot attivo. Puoi offrire zero cubi.')
        : m.stage === 'turn-bid' ? (en ? 'Place exactly one cube on an option, or pass for this contest.' : 'Metti esattamente un cubo su un’opzione oppure passa per questa contesa.')
        : m.stage === 'operations' ? (en ? 'One operation at a time, in turn order. Passing ends your operations for this lap.' : 'Un’Operazione alla volta, nell’ordine di turno. Passare termina le tue Operazioni di questo giro.')
        : (en ? 'Cards resolve in slot order. Interruptions are resolved before continuing.' : 'Le carte si risolvono in ordine di slot. Le interruzioni si completano prima di proseguire.')}
        {m.actor && <p>{en ? 'Acting faction: ' : 'Tocca a: '}{t(m.actor)}{m.actor === m.own ? (en ? ' · you' : ' · tu') : ''}</p>}
      </div>
      {(m.stage === 'commit' || secret) && <ul className="cube-play__ready" aria-label={en ? 'Readiness' : 'Stato di prontezza'}>{m.participants.map(faction => {
        const ready = (secret ? m.sealed : m.ready).includes(faction);
        return <li key={faction}>{t(faction)} · {ready ? (en ? 'Ready ✓' : 'Pronta ✓') : (en ? 'Waiting' : 'In attesa')}</li>;
      })}</ul>}
      {!!m.passed.length && <p className="cube-play__note">{en ? 'Passed: ' : 'Hanno passato: '}{m.passed.map(faction => t(faction)).join(', ')}</p>}
      <CubeInventory inventory={m.inventory} own={m.own} reserve={m.reserve} />
      <p className="cube-play__note">{en ? `Yellow: Economy · red: Military · blue: Diplomacy · green: ${t('Consenso')}. Unspent cubes carry over; income is capped at 6 per colour.` : 'Gialli: Economia · rossi: Militare · blu: Diplomazia · verdi: Consenso. I cubi non spesi restano; dopo la rendita il limite è 6 per colore.'}</p>
    </div>

    {m.stage === 'commit' && m.own && !ownReady && <div className="cube-play__panel">
      <h3>{en ? 'Your hand · select a face-down card' : 'La tua mano · seleziona una carta coperta'}</h3>
      <p className="cube-play__note">{en ? 'Only you see this hand. The printed cost is your maximum contribution on that card, not an operation budget.' : 'Solo tu vedi questa mano. Il Costo stampato è il massimo contributo su quella carta, non un budget per le azioni.'}</p>
      <div className="cube-play__hand">{m.hand.map(id => {
        const card = FACTION_CARDS.find(c => c.id === id);
        return card && <button key={id} type="button" className="cube-play__hand-choice" disabled={!canCommit} aria-pressed={selected === id}
          aria-label={`${selected === id ? (en ? 'Selected · ' : 'Selezionata · ') : ''}${id} · ${displayName(card)} · ${en ? 'cube limit' : 'limite cubi'} ${card.cost}`} onClick={() => setSelectedCard(id)}>
          <CubeCard card={card} /><span>{displayName(card)} · {en ? 'limit' : 'limite'} {card.cost}</span>
        </button>;
      })}</div>
      <div className="cube-play__actions"><button type="button" className="cube-play__button cube-play__primary" disabled={!canCommit || !selected} onClick={() => selected && onCommit(selected)}>{en ? 'Confirm face-down card' : 'Conferma carta coperta'}</button>
        {!m.hand.length && <button type="button" className="cube-play__button" disabled={!canCommit} onClick={() => onCommit(null)}>{en ? 'No cards · ready' : 'Nessuna carta · pronto'}</button>}</div>
    </div>}

    {!!m.slots.length && <div className="cube-play__panel">
      <h3>{en ? 'Shuffled public slots · no card owners' : 'Slot pubblici mescolati · nessun proprietario'}</h3>
      <p className="cube-play__note">{en ? 'Any faction may support any option. Use cubes matching the boosted track; one option per faction per card, up to its printed cost.' : 'Ogni fazione può sostenere qualsiasi opzione. Usa il colore del tracciato favorito; una sola opzione per fazione per carta, fino al Costo stampato.'}</p>
      <div className="cube-play__slots">{m.slots.map(slot => {
        const card = FACTION_CARDS.find(c => c.id === slot.cardId);
        if (!card) return null;
        const option = options[slot.index];
        const active = !secret || slot.index === m.secretSlot;
        const canChoose = actionable && active && !ownSealed && (m.stage === 'turn-bid' || secret);
        const optionLimit = option === undefined ? 0 : cubeBidLimit(slot, m.own, counts, option);
        return <article key={slot.index} className="cube-play__slot" data-slot={slot.index + 1} data-active={secret && active}>
          <h3>{en ? 'Slot' : 'Slot'} {slot.index + 1} · {displayName(card)}</h3>
          <details><summary>{en ? 'Original card' : 'Carta originale'}</summary><CubeCard card={card} /></details>
          <p>{en ? 'Contribution limit per faction: ' : 'Limite di cubi per fazione: '}{card.cost}</p>
          <fieldset className="cube-play__options" disabled={!canChoose}><legend>{en ? 'Choose option' : 'Scegli opzione'}</legend>{card.options.map((choice, index) => {
            const total = slot.bids.filter(bid => bid.option === index).reduce((sum, bid) => sum + bid.quantity, 0);
            return <label key={index} className="cube-play__option"><input type="radio" name={`cube-option-${m.key}-${slot.index}`} value={index} checked={option === index}
              disabled={!canChoose || (!secret && cubeBidLimit(slot, m.own, counts, index) < 1)} onChange={() => { setOptions(old => ({ ...old, [slot.index]: index })); setQuantity(0); }} />
              <span><strong>{index + 1} · {t(choice.boost.faction)} · {t(choice.boost.track)} +{choice.boost.delta}</strong>
                <span><i className="cube-token" data-track={choice.boost.track} aria-hidden="true" />{t(choice.boost.track)} · {en ? 'public cubes: ' : 'cubi pubblici: '}{total}</span>
                <span>{en ? 'Correlation: ' : 'Correlazione: '}{t(choice.correlation.faction)} · {t(choice.correlation.track)} {choice.correlation.delta > 0 ? '+' : '−'}{Math.abs(choice.correlation.delta)}</span>
                {!!choice.globals.length && <span>{choice.globals.map(change => `${t(change.track)} ${change.delta > 0 ? '+' : '−'}${Math.abs(change.delta)}`).join(' · ')}</span>}
              </span></label>;
          })}</fieldset>
          {!!slot.bids.length && <ul className="cube-play__bids" aria-label={en ? 'Public contributions' : 'Contributi pubblici'}>{slot.bids.map((bid, index) => <li key={index}>{t(bid.faction)} · {en ? 'option' : 'opzione'} {bid.option + 1} · {bid.quantity}</li>)}</ul>}
          {m.stage === 'turn-bid' && <button type="button" className="cube-play__button cube-play__primary" disabled={!canChoose || option === undefined || optionLimit < 1} onClick={() => option !== undefined && onBid(slot.index, option)}>{en ? 'Bid 1 cube' : 'Offri 1 cubo'}</button>}
          {slot.outcome && <div className="cube-play__outcome"><strong>{en ? 'Winning option: ' : 'Opzione vincente: '}{slot.outcome.option + 1}</strong>
            <p>{slot.outcome.reason === 'default' ? (en ? 'No cubes: the origin faction’s option applies.' : 'Nessun cubo: si applica l’opzione della fazione di origine.')
              : slot.outcome.reason === 'tie' ? (en ? 'Tie: the favoured faction earliest in turn order wins.' : 'Pareggio: vince la fazione favorita che viene prima nell’ordine di turno.')
              : (en ? 'This option received the most cubes.' : 'Questa opzione ha ricevuto più cubi.')}</p>
            <p>{slot.outcome.resolved ? (en ? 'Resolved · cubes returned to the common reserve.' : 'Risolta · cubi restituiti alla riserva comune.') : (en ? 'Awaiting resolution.' : 'In attesa di risoluzione.')}</p>
          </div>}
        </article>;
      })}</div>
      {secret && secretCardSlot && !ownSealed && <div className="cube-play__actions">
        <label className="cube-play__quantity">{en ? 'Secret quantity' : 'Quantità segreta'}<input type="number" min={0} max={secretMax} step={1} value={sealedQuantity} disabled={!actionable || secretOption === undefined} onChange={event => setQuantity(Math.max(0, Math.floor(Number(event.target.value) || 0)))} /></label>
        <button type="button" className="cube-play__button cube-play__primary" disabled={!actionable || (sealedQuantity > 0 && secretOption === undefined)} onClick={() => onSeal(secretCardSlot.index, secretOption ?? 0, sealedQuantity)}>{en ? 'Seal offer' : 'Sigilla offerta'} · {sealedQuantity}</button>
        <p className="cube-play__note">{en ? 'Only readiness is public. Everyone reveals together for this slot.' : 'È pubblica solo la prontezza. Tutti rivelano insieme per questo slot.'}</p>
      </div>}
      {m.stage === 'turn-bid' && <button type="button" className="cube-play__button" disabled={!actionable} onClick={onPass}>{en ? 'Pass · no more bids this lap' : 'Passa · niente altre offerte in questo giro'}</button>}
      <p className="cube-play__note">{en ? 'Most cubes wins. Ties follow the favoured faction’s turn order. With no cubes, faction cards use their origin option; Neutral cards use the same turn-order tie at zero and still apply their effects. Supporting another faction’s winning option earns a diplomatic dividend, at most once per round.' : 'Vince il maggior numero di cubi. I pareggi seguono l’ordine della fazione favorita. Senza cubi, le carte di fazione usano l’opzione d’origine; le Neutrali usano lo stesso pareggio a zero secondo l’ordine di turno, mantenendo i loro effetti. Sostenere l’opzione vincente di un’altra fazione dà il dividendo diplomatico, al massimo una volta per round.'}</p>
    </div>}

    {m.stage === 'operations' && <div className="cube-play__panel">
      <h3>{en ? 'Operations · coloured cube payments' : 'Operazioni · pagamenti in cubi colorati'}</h3>
      <p className="cube-play__note">{en ? 'Select the territory on the shared map. All payments and availability are supplied by the rules engine.' : 'Seleziona il territorio sulla mappa condivisa. Pagamenti e disponibilità sono calcolati dal motore delle regole.'}</p>
      <div className="cube-play__operations">{m.operations.map(operation => <article className="cube-play__operation" key={operation.id}>
        <h3>{operation.title[language]}</h3>{operation.detail && <p>{operation.detail[language]}</p>}
        <CubePaymentLabel payment={operation.payment} />
        <button type="button" className="cube-play__button" disabled={!actionable || !operation.available} onClick={() => onOperation(operation.id)}>{operation.title[language]}</button>
        {!operation.available && operation.unavailableReason && <p className="cube-play__note">{operation.unavailableReason[language]}</p>}
      </article>)}</div>
      <button type="button" className="cube-play__button cube-play__primary" disabled={!actionable} onClick={onPass}>{en ? 'Pass operations' : 'Passa Operazioni'}</button>
    </div>}
  </section>;
}

const operationTypes = ['develop', 'pressure', 'deploy', 'influence', 'destabilize', 'maintain', 'attack'];
const operationKey = (command: Command) => JSON.stringify(Object.fromEntries(Object.entries(command).sort(([a], [b]) => a.localeCompare(b))));

/** The only engine-to-presentation adapter. Sealed values are never copied. */
export function cubePlayModel(s: EngineState, own: Faction | null, canAct: boolean, busy: boolean, operations: CubeOperationView[] = []): CubePlayModel | null {
  const c = s.cube;
  if (s.variant !== 'v14' || !c) return null;
  return {
    key: `${s.round}-${s.lap}`, stage: c.stage === 'contest' ? c.contest === 'secret' ? 'secret-bid' : 'turn-bid' : c.stage === 'resolve' ? 'reveal' : c.stage,
    own, actor: currentActor(s), canAct: canAct && !s.pending && !s.result && !s.roundClosure, busy,
    inventory: c.pools, reserve: c.reserve, order: s.order,
    participants: s.order.filter(f => !s.players[f].neutral), ready: FACTIONS.filter(f => f in c.committed),
    passed: c.passed, hand: own ? s.players[own].hand : [], sealed: FACTIONS.filter(f => f in c.secret), secretSlot: c.secretSlot,
    slots: c.slots.map((slot, index) => {
      const bids: PublicCubeBid[] = FACTIONS.flatMap(faction => slot.bids[faction] ? [{ faction, option: slot.bids[faction]!.option, quantity: slot.bids[faction]!.count }] : []);
      let outcome: CubeSlotView['outcome'];
      // A winner is authoritative only once the engine has assigned it. Do not
      // predict a winner before the engine assigns it.
      if (slot.winner !== undefined) {
        const card = FACTION_CARDS.find(card => card.id === slot.cardId);
        if (card) {
          const totals = card.options.map((_, option) => bids.filter(b => b.option === option).reduce((sum, b) => sum + b.quantity, 0));
          const maximum = Math.max(0, ...totals);
          outcome = { option: slot.winner, reason: maximum === 0 && card.origin !== 'Neutrale' ? 'default' : totals.filter(total => total === maximum).length > 1 ? 'tie' : 'most',
            resolved: slot.winner !== undefined && !(s.pending && c.cursor === index + 1) };
        }
      }
      return { index, cardId: slot.cardId, bids, ...(outcome ? { outcome } : {}) };
    }), operations,
  };
}

export function CubeGamePlay({ s, own, canAct, busy, selected, onSelect, onCommand }: {
  s: EngineState; own: Faction | null; canAct: boolean; busy: boolean; selected: string;
  onSelect: (territory: string) => void; onCommand: (command: Command) => void;
}) {
  const { language } = useLanguage();
  const en = language === 'en';
  const [target, setTarget] = useState<Faction>('Coalizione');
  const actor = s.ops?.actor ?? currentActor(s);
  const operationCommands = new Map<string, CubeOperation>();
  const operations: CubeOperationView[] = [];
  const c = s.cube;
  if (c && actor && c.stage === 'operations') {
    const candidateKeys = new Set(cubeCandidates(s, actor).filter(command => operationTypes.includes(command.type)).map(operationKey));
    const add = (command: CubeOperation, title: CubeOperationView['title'], detail?: CubeOperationView['detail']) => {
      const id = operationKey(command), payment = cubeCost(s, actor, command), affordable = canAfford(c.pools[actor], payment);
      operationCommands.set(id, command);
      operations.push({ id, title, detail, payment, available: affordable && candidateKeys.has(id),
        unavailableReason: !affordable ? { it: 'Cubi del colore richiesto insufficienti.', en: 'Not enough cubes of the required colour.' }
          : { it: 'Non disponibile: verifica territorio, limiti, Presidio o Pressione già usata in questo giro.', en: 'Unavailable: check territory, limits, garrison or pressure already used this lap.' } });
    };
    for (const track of TRACKS) CORRELATIONS[actor][track].forEach((correlation, index) => {
      const text = `${t(correlation.faction)} · ${t(correlation.track)} ${correlation.delta > 0 ? '+' : '−'}${Math.abs(correlation.delta)}`;
      add({ type: 'develop', track, correlation: index }, { it: `Sviluppo · ${t(track)} +1`, en: `Development · ${t(track)} +1` }, { it: `Correlazione: ${text}`, en: `Correlation: ${text}` });
    });
    for (const track of ['Nucleare', 'Sanzioni', 'Crisi Bellica', 'Opinione'] as const) for (const delta of [-1, 1] as const) {
      const allowed = track === 'Nucleare' ? (delta > 0 ? actor === 'Iran' : actor === 'Coalizione' || actor === 'Europa')
        : track === 'Sanzioni' ? (delta > 0 ? actor === 'Coalizione' || actor === 'Europa' : actor === 'Iran' || actor === 'Russia' || actor === 'Cina') : true;
      if (allowed) add({ type: 'pressure', track, delta }, { it: `Pressione · ${t(track)} ${delta > 0 ? '+' : '−'}1`, en: `Pressure · ${t(track)} ${delta > 0 ? '+' : '−'}1` });
    }
    const territory = TERRITORIES.find(t => t.id === selected);
    if (territory) {
      add({ type: 'influence', territoryId: selected }, { it: `Influenza · ${displayName(territory)}`, en: `Influence · ${displayName(territory)}` });
      for (const unit of UNITS.filter(unit => unit.faction === actor)) {
        const intelligence = /intelligence|satelliti/i.test(unit.name);
        add({ type: 'deploy', unitId: unit.id, territoryId: selected, ...(intelligence ? { target } : {}) }, { it: `Schiera · ${displayName(unit)}`, en: `Deploy · ${displayName(unit)}` },
          { it: `${displayName(territory)}${intelligence ? ` · bersaglio: ${t(target)}` : ''}`, en: `${displayName(territory)}${intelligence ? ` · target: ${t(target)}` : ''}` });
      }
      for (const marker of (s.influence ?? []).filter(marker => marker.territory === selected && marker.faction !== actor)) {
        add({ type: 'destabilize', influenceId: marker.id }, { it: `Destabilizza · ${t(marker.faction)} · riquadro ${marker.slot + 1}`, en: `Destabilize · ${t(marker.faction)} · slot ${marker.slot + 1}` });
      }
      if (actor === 'Iran' || actor === 'Coalizione') add({ type: 'attack', territoryId: selected }, { it: `Attacca · ${displayName(territory)}`, en: `Attack · ${displayName(territory)}` },
        { it: 'Servono unità di Iran e Coalizione nello Stato. Crisi Bellica −1 immediato.', en: 'Requires Iranian and Coalition units in the territory. Immediate War Crisis −1.' });
    }
    for (const unit of s.units.filter(unit => unit.faction === actor && unit.rotated)) {
      const definition = UNITS.find(definition => definition.id === unit.type), territory = TERRITORIES.find(t => t.id === unit.territory);
      add({ type: 'maintain', unitId: unit.id }, { it: `Mantieni · ${definition ? displayName(definition) : unit.type}`, en: `Maintain · ${definition ? displayName(definition) : unit.type}` },
        { it: territory ? displayName(territory) : unit.territory, en: territory ? displayName(territory) : unit.territory });
    }
  }
  const model = cubePlayModel(s, own, canAct, busy, operations);
  if (!model) return null;
  return <div className="cube-play">
    {model.stage === 'operations' && <div className="cube-play__panel">
      <label>{en ? 'Operation territory · shared map selection' : 'Territorio delle Operazioni · selezione della mappa condivisa'}<select className="cube-play__button w-full" value={selected} onChange={event => onSelect(event.target.value)}>{TERRITORIES.map(territory => <option key={territory.id} value={territory.id}>{displayName(territory)}</option>)}</select></label>
      <label>{en ? 'Intelligence / satellites target' : 'Bersaglio Intelligence / Satelliti'}<select className="cube-play__button w-full" value={target} onChange={event => setTarget(event.target.value as Faction)}>{FACTIONS.map(faction => <option key={faction} value={faction}>{t(faction)}</option>)}</select></label>
    </div>}
    <CubePlay model={model} onCommit={cardId => onCommand({ type: 'commit-card', ...(cardId ? { cardId } : {}) })}
      onBid={(slot, option) => onCommand({ type: 'contest-bid', slot, option })}
      onSeal={(slot, option, count) => onCommand({ type: 'secret-bid', slot, option, count })}
      onPass={() => onCommand({ type: model.stage === 'operations' ? 'pass-operation' : 'contest-pass' })}
      onOperation={id => { const command = operationCommands.get(id); if (command) onCommand(command); }} />
  </div>;
}
