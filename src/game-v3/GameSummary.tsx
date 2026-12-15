import { t as tr, useLanguage, displayName } from '@/i18n';
import { FACTIONS, type Faction } from './catalog-types';
import type { EngineState } from './engine';
import { keyMoments, pointSeries, trackDelta } from './summary';
import messages from '@/i18n/game-en.json';
import { BOT_CARDS, EVENTS, FACTION_CARDS, OBJECTIVES, TERRITORIES, UNITS } from './catalog';

const messagePatterns = Object.entries(messages)
  .filter(([key]) => /\{v\d+\}/.test(key))
  .map(([key, english]) => {
    const fields: string[] = [];
    const pattern = key.split(/(\{v\d+\})/).map(part => {
      if (/^\{v\d+\}$/.test(part)) { fields.push(part); return '(.*?)'; }
      return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }).join('');
    return { key, english, fields, pattern: new RegExp('^' + pattern + '$', 's') };
  }).sort((a, b) => b.key.replace(/\{v\d+\}/g, '').length - a.key.replace(/\{v\d+\}/g, '').length);
const namedMaterials = [...FACTION_CARDS, ...UNITS, ...EVENTS, ...BOT_CARDS, ...OBJECTIVES, ...TERRITORIES];

/** Translate generated engine/tutorial messages at the display boundary only.
 * Saved logs, model keys and player-authored text are never rewritten. */
export function translateGameText(text: string | null | undefined, depth = 0): string {
  if (!text) return '';
  if (tr('Coalizione') === 'Coalizione') return text;
  if (Object.prototype.hasOwnProperty.call(messages, text)) return tr(text);
  const material = namedMaterials.find(item => item.name === text);
  if (material) return displayName(material);
  if (depth > 4) return text;
  for (const entry of messagePatterns) {
    const match = text.match(entry.pattern);
    if (!match) continue;
    return entry.english.replace(/\{v\d+\}/g, field => {
      const index = entry.fields.indexOf(field);
      return index < 0 ? field : translateGameText(match[index + 1], depth + 1);
    });
  }
  const parts = text.split(/(\s*[·→,;]\s*)/);
  return parts.length > 1 ? parts.map((part, index) => index % 2 ? part : translateGameText(part, depth + 1)).join('') : tr(text);
}

const ICON: Record<string, string> = { combat: '⚔️', blockade: '⚓', war: '💥', victory: '🏁', seat: '⏱️', veto: '✋' };

/** Riepilogo di fine partita: andamento dei PV, tracciati finali e momenti decisivi. */
export function GameSummary({ s, tone }: { s: EngineState; tone: Record<Faction, string> }) {
  useLanguage();
  const data = pointSeries(s);
  const first = s.history?.[0];
  const moments = keyMoments(s.log);
  const W = 640, H = 220, P = 34;
  const max = data ? Math.max(5, ...FACTIONS.flatMap(f => data.series[f])) : 0;
  const x = (i: number) => P + (data ? i * (W - P * 2) / Math.max(1, data.rounds.length - 1) : 0);
  const y = (v: number) => H - P - v * (H - P * 2) / max;
  return <div className="space-y-4 mt-4" data-testid="game-summary">
    <h3 className="font-bold">{tr("Riepilogo della partita")}</h3>
    {data ? <figure className="rounded-lg border border-slate-700 bg-slate-950/60 p-2 overflow-x-auto">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[480px] h-auto" role="img" aria-label={tr("Punti vittoria round per round")}>
        {[0, 0.25, 0.5, 0.75, 1].map(k => <g key={k}><line x1={P} x2={W - P} y1={y(max * k)} y2={y(max * k)} stroke="#334155" strokeWidth="1" />
          <text x={P - 6} y={y(max * k) + 4} fontSize="10" textAnchor="end" fill="#94a3b8">{Math.round(max * k)}</text></g>)}
        {data.rounds.map((r, i) => <text key={r + i} x={x(i)} y={H - P + 16} fontSize="10" textAnchor="middle" fill="#94a3b8">{tr(r)}</text>)}
        {FACTIONS.filter(f => !s.players[f].neutral).map(f => <g key={f}>
          <polyline fill="none" stroke={tone[f]} strokeWidth="2.5" points={data.series[f].map((v, i) => `${x(i)},${y(v)}`).join(' ')} />
          {data.series[f].map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r="3" fill={tone[f]} />)}
        </g>)}
      </svg>
      <figcaption className="flex flex-wrap gap-3 text-xs mt-1">{FACTIONS.filter(f => !s.players[f].neutral).map(f =>
        <span key={f} className="inline-flex items-center gap-1"><span className="inline-block w-3 h-1 rounded" style={{ background: tone[f] }} />{tr(f)}</span>)}
        <span className="text-slate-400">{tr("PV round per round; l’ultimo punto comprende Influenza, obiettivi e tracciati a 10.")}</span></figcaption>
    </figure> : <p className="text-sm text-slate-400">{tr("Andamento round per round non disponibile per le partite iniziate prima del 28 novembre 2026.")}</p>}
    <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">{FACTIONS.filter(f => !s.players[f].neutral).map(f =>
      <div key={f} className="rounded-lg border border-slate-700 p-3 text-xs"><strong style={{ color: tone[f] }}>{tr(f)}</strong>
        <ul className="mt-1 space-y-0.5">{trackDelta(first, s, f).map(t => <li key={t.track} className="flex justify-between gap-2"><span>{tr(t.track)}</span>
          <span>{t.now}{first ? <span className={t.delta > 0 ? 'text-emerald-300' : t.delta < 0 ? 'text-red-300' : 'text-slate-500'}> ({(t.delta > 0 ? "+" : "")}{t.delta})</span> : null}</span></li>)}</ul>
      </div>)}</div>
    {moments.length > 0 && <div><h4 className="font-semibold text-sm">{tr("Momenti decisivi")}</h4>
      <ol className="mt-1 space-y-1 text-sm">{moments.map((m, i) => <li key={i} className="flex gap-2"><span aria-hidden="true">{tr(ICON[m.kind])}</span>
        <span><span className="text-slate-400">{tr("Round ")}{m.round} · </span>{translateGameText(m.text)}</span></li>)}</ol></div>}
  </div>;
}
