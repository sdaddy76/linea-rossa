import { UnitArtwork } from '../Boards';
import { t as tr, useLanguage, displayName, assetUrl } from '@/i18n';
import type { CSSProperties, ReactNode } from 'react';
import { FACTION_CARDS, UNITS, type Faction } from '../catalog';
import { BOARD_ART, unitFrontArt } from '../art';
import { getFactionCardFront } from '../../data/card-graphics';
import { Framed, IntroPlayer, type IntroScene, type PlayerProps } from './IntroPlayer';
import { emblemArt } from './ComponentsIntro';

/** Animazione di un combattimento: lo stesso scontro in Iraq che si gioca nella partita guidata. */
export const COMBAT_SEEN_KEY = 'linea-rossa.guided-combat.v1';

const unit = (id: string) => UNITS.find(u => u.id === id)!;
const IRGC = unit('IR-U02'), CONV = unit('CO-U01'), ADVISERS = unit('RU-U01');
const CARD = FACTION_CARDS.find(c => c.id === 'C009')!;
/** Valori dello scontro, verificati nei test contro il motore della partita guidata. */
export const BATTLE = {
  dice: [6, 2] as [number, number], military: { Coalizione: 7, Iran: 7 },
  crisis: [9, 8] as [number, number], consensus: [4, 3] as [number, number], attackCost: 2,
};
const mod = (m: number) => m <= 3 ? -1 : m >= 8 ? 1 : 0;
export const ATTACK = CONV.attack + mod(BATTLE.military.Coalizione) + BATTLE.dice[0];
export const DEFENSE = IRGC.defense + ADVISERS.defense + mod(BATTLE.military.Iran) + BATTLE.dice[1];
const IRAQ = { x: 50.5, y: 26, w: 18, h: 16 };

type Visual = 'field' | 'declare' | 'support' | 'totals' | 'outcome' | 'special';
interface Scene extends IntroScene { visual: Visual }

export const COMBAT_SCENES: Scene[] = [
  { id: 'field', kicker: 'Combattimento', title: 'Il campo di battaglia', visual: 'field', steps: [
    { get text() { return tr("In Iraq ci sono tre unità: l’{v0} dell’Iran, le Forze convenzionali della Coalizione e i {v1} russi.").replace("{v0}", () => String(displayName(IRGC))).replace("{v1}", () => String(displayName(ADVISERS))); } },
    { text: 'Solo Iran e Coalizione possono attaccare, e solo in uno Stato dove ci sono unità di tutte e due.' },
  ] },
  { id: 'declare', kicker: 'Combattimento · 1', title: 'La Coalizione dichiara l’attacco', visual: 'declare', steps: [
    { get text() { return tr("Nella sua attivazione la Coalizione gioca “{v0}” per i {v1} OP e ne spende {v2} per attaccare in Iraq.").replace("{v0}", () => String(displayName(CARD))).replace("{v1}", () => String(CARD.cost)).replace("{v2}", () => String(BATTLE.attackCost)); } },
    { get text() { return tr("Ogni attacco abbassa subito di 1 la Crisi Bellica: da {v0} a {v1}. Se arriva a 1 scoppia la guerra totale e chi l’ha provocata non può vincere.").replace("{v0}", () => String(BATTLE.crisis[0])).replace("{v1}", () => String(BATTLE.crisis[1])); } },
  ] },
  { id: 'support', kicker: 'Combattimento · 2', title: 'Il sostegno', visual: 'support', steps: [
    { text: 'Le altre potenze con unità nello Stato scelgono chi sostenere, oppure restano fuori. Qui decide la Russia.' },
    { get text() { return tr("La Russia sostiene l’Iran: i suoi {v0} passano dalla parte del difensore e aggiungono la loro Difesa.").replace("{v0}", () => String(displayName(ADVISERS))); } },
  ] },
  { id: 'totals', kicker: 'Combattimento · 3', title: 'Si fanno i conti', visual: 'totals', steps: [
    { get text() { return tr("Chi attacca somma l’Attacco delle sue unità, chi difende la Difesa. Coalizione: {v0}. Iran: {v1} dell’IRGC più {v2} dei Consiglieri.").replace("{v0}", () => String(CONV.attack)).replace("{v1}", () => String(IRGC.defense)).replace("{v2}", () => String(ADVISERS.defense)); } },
    { text: 'Poi il Militare: +1 se è Forte, −1 se è in Crisi. Qui sono entrambi Stabili, quindi 0. Nessuno controlla l’Iraq, quindi niente +1 al difensore.' },
    { get text() { return tr("Ognuno tira un dado: la Coalizione fa {v0}, l’Iran fa {v1}.").replace("{v0}", () => String(BATTLE.dice[0])).replace("{v1}", () => String(BATTLE.dice[1])); } },
    { get text() { return tr("Totale: Coalizione {v0}, Iran {v1}. Vince la Coalizione. In caso di parità avrebbe vinto il difensore.").replace("{v0}", () => String(ATTACK)).replace("{v1}", () => String(DEFENSE)); } },
  ] },
  { id: 'outcome', kicker: 'Combattimento · 4', title: 'Le perdite', visual: 'outcome', steps: [
    { text: 'Chi perde rimuove 1 unità, oppure 2 se la differenza è di 4 o più. L’Iran perde l’IRGC; le unità di chi ha dato sostegno non si toccano.' },
    { get text() { return tr("Lo sconfitto perde anche 1 Consenso (Iran da {v0} a {v1}) e il suo segnalino Influenza più a sinistra in quello Stato, se ne ha.").replace("{v0}", () => String(BATTLE.consensus[0])).replace("{v1}", () => String(BATTLE.consensus[1])); } },
  ] },
  { id: 'special', kicker: 'Combattimento · 5', title: 'Unità speciali', visual: 'special', steps: [
    { text: 'Alcune unità cambiano i conti. L’IRGC difende a 5 quando è in Iran. La Cyber Unit toglie 1 alla Difesa avversaria.' },
    { text: 'La Difesa aerea S-400 annulla l’Aviazione Tattica; lo Scudo Missilistico annulla i Missili balistici. Proxy e Droni, se vincono, tolgono 1 Consenso in più.' },
    { text: 'Nella partita guidata giocherai proprio questo scontro, nel secondo round.' },
  ] },
];

function Tile({ id, label, className = '', style }: { id: string; label: string; className?: string; style?: CSSProperties }) {
  useLanguage();
  return <figure className={`combat-tile ${className}`} style={style}><UnitArtwork id={id} alt={""} /><figcaption>{tr(label)}</figcaption></figure>;
}
function Side({ faction, role, children }: { faction: Faction; role: string; children: ReactNode }) {
  useLanguage();
  return <div className="combat-side"><header><img src={emblemArt(faction)} alt={""} /><div><strong>{tr(faction)}</strong><small>{tr(role)}</small></div></header>{children}</div>;
}
const PIPS: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
function Die({ value, rolled }: { value: number; rolled: boolean }) {
  useLanguage();
  return <span className={`combat-die ${rolled ? 'is-rolled' : ''}`} aria-label={(rolled ? tr("dado {v0}").replace("{v0}", () => String(value)) : tr("dado"))}>
    {Array.from({ length: 9 }, (_, i) => <i key={i} className={rolled && PIPS[value].includes(i) ? 'is-on' : ''} />)}
  </span>;
}
function Sum({ rows, total, show, win }: { rows: [string, number, boolean][]; total: number; show: boolean; win?: boolean }) {
  useLanguage();
  return <div className={`combat-sum ${win ? 'is-win' : ''}`}>
    {rows.map(([label, v, on]) => <div key={label} className={on ? 'is-on' : ''}><span>{tr(label)}</span><b>{v > 0 ? `+${v}` : v}</b></div>)}
    <div className={`combat-total ${show ? 'is-on' : ''}`}><span>{tr("Totale")}</span><b>{total}</b></div>
  </div>;
}

function CombatVisual({ scene, step }: { scene: Scene; step: number }) {
  useLanguage();
  const v = scene.visual;
  const supported = v !== 'field' && v !== 'declare' && !(v === 'support' && step === 0);
  const removed = v === 'outcome' || v === 'special';
  const advisers = <Tile id={ADVISERS.id} label={tr("{v0} · D{v1}").replace("{v0}", () => String(displayName(ADVISERS))).replace("{v1}", () => String(ADVISERS.defense))} className={v === "support" ? "is-russia is-joining" : "is-russia"} />;
  if (v === 'special') return <div className="combat-specials">{['IR-U02', 'IR-U06', 'RU-U02', 'CO-U03', 'CO-U06', 'IR-U04', 'IR-U03', 'IR-U07'].map((id, i) =>
    <Tile key={id} id={id} label={displayName(unit(id))} style={{ '--i': i } as CSSProperties} className={(step === 0 ? [0, 1] : step === 1 ? [2, 3, 4, 5, 6, 7] : []).includes(i) ? 'is-picked' : step === 2 ? '' : 'is-dim'} />)}</div>;
  return <div className="combat-arena">
    <div className="combat-bg"><Framed src={assetUrl(BOARD_ART)} alt={""} focus={IRAQ} ratio={3072 / 2048} /></div>
    {v === 'declare' && <div className="combat-declare">
      <img src={getFactionCardFront(CARD.id, CARD.origin) ?? ''} alt={displayName(CARD)} />
      <div className="combat-ops">{Array.from({ length: CARD.cost }, (_, i) => <i key={i} className={i < BATTLE.attackCost ? 'is-spent' : ''} />)}<span>{BATTLE.attackCost}{tr(" OP · Attacco")}</span></div>
      <div className={`combat-crisis ${step >= 1 ? 'is-on' : ''}`}><span>{tr("Crisi Bellica")}</span><b>{step >= 1 ? BATTLE.crisis[1] : BATTLE.crisis[0]}</b>{step >= 1 && <em>−1</em>}</div>
    </div>}
    <Side faction="Coalizione" role={tr("Attacca")}>
      <div className="combat-units"><Tile id={CONV.id} label={tr("{v0} · A{v1}").replace("{v0}", () => String(displayName(CONV))).replace("{v1}", () => String(CONV.attack))} className={v === 'outcome' ? 'is-winner' : ''} /></div>
      {v === 'totals' && <div className="combat-calc"><Die value={BATTLE.dice[0]} rolled={step >= 2} />
        <Sum rows={[['Unità', CONV.attack, true], ['Militare', mod(BATTLE.military.Coalizione), step >= 1], ['Dado', BATTLE.dice[0], step >= 2]]} total={ATTACK} show={step >= 3} win={step >= 3} /></div>}
    </Side>
    <div className="combat-vs">
      <span>{tr("VS")}</span>
      {!supported && advisers}
      {v === 'support' && step === 0 && <div className="combat-choice"><b>{tr("Iran")}</b><b>{tr("Coalizione")}</b><b>{tr("Nessuno")}</b></div>}
    </div>
    <Side faction="Iran" role={tr("Difende")}>
      <div className="combat-units"><Tile id={IRGC.id} label={tr("{v0} · D{v1}").replace("{v0}", () => String(displayName(IRGC))).replace("{v1}", () => String(IRGC.defense))} className={removed ? 'is-removed' : ''} />
        {supported && advisers}</div>
      {v === 'totals' && <div className="combat-calc"><Die value={BATTLE.dice[1]} rolled={step >= 2} />
        <Sum rows={[['Unità', IRGC.defense + ADVISERS.defense, true], ['Militare', mod(BATTLE.military.Iran), step >= 1], ['Dado', BATTLE.dice[1], step >= 2]]} total={DEFENSE} show={step >= 3} /></div>}
      {v === 'outcome' && <div className={`combat-loss ${step >= 1 ? 'is-on' : ''}`}><span>{tr("Consenso Iran")}</span><b>{step >= 1 ? BATTLE.consensus[1] : BATTLE.consensus[0]}</b>{step >= 1 && <em>−1</em>}</div>}
    </Side>
  </div>;
}

export default function CombatIntro(props: PlayerProps & { onFinish?: () => void; finalLabel?: string }) {
  useLanguage();
  return <IntroPlayer {...props} scenes={COMBAT_SCENES} label={tr("Fasi del combattimento")} render={(scene, step) => <CombatVisual scene={scene} step={step} />} />;
}
