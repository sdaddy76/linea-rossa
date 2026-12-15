import { useLanguage } from '@/i18n';

/** A ruleset is independent from game duration and from presentation language. */
export type GameVariant = 'classic' | 'v14';
export const isGameVariant = (value: unknown): value is GameVariant => value === 'classic' || value === 'v14';
export function rulebookFor(variant: GameVariant, language: 'it' | 'en') {
  return variant === 'v14' ? `/assets/tabletop-v14/${language === 'en' ? 'rulebook_v14_en.pdf' : 'regolamento_v14_it.pdf'}`
    : `/assets/tabletop-v3/${language === 'en' ? 'en/' : ''}regolamento.pdf`;
}
export function VariantPicker({value,onChange,disabled=false,id='game-variant'}:{value:GameVariant;onChange:(value:GameVariant)=>void;disabled?:boolean;id?:string}) {
  const {language} = useLanguage();
  const en = language === 'en';
  return <fieldset disabled={disabled} className="space-y-3 mb-5" id={id}>
    <legend className="font-bold mb-2">{en ? 'Game mode' : 'Modalità di gioco'}</legend>
    <div className="grid sm:grid-cols-2 gap-3">{(['classic','v14'] as const).map(variant => <label key={variant}
      className={'block rounded-xl border p-4 cursor-pointer '+(value === variant ? 'border-emerald-400 bg-emerald-950/40' : 'border-slate-600 bg-slate-900')}>
      <span className="flex items-center gap-2"><input type="radio" name={id} value={variant} checked={value === variant} onChange={()=>onChange(variant)}/>
        <strong>{variant === 'v14' ? (en ? 'v14 · Cubes & simultaneous cards' : 'v14 · Cubi e carte simultanee') : (en ? 'Classic · Cards & OP' : 'Classica · Carte e OP')}</strong></span>
      <span className="block mt-2 text-sm text-slate-300">{variant === 'v14'
        ? (en ? 'Two passes: play face down, contest options, then spend coloured cubes on operations.' : 'Due giri: carte coperte, contesa delle opzioni e Operazioni pagate con cubi colorati.')
        : (en ? 'The existing rules: play an event or spend the card’s OP during your activation.' : 'Il regolamento esistente: gioca un evento oppure spendi gli OP della carta nella tua attivazione.')}</span>
    </label>)}</div>
    <p className="text-xs text-slate-400">{en ? 'The host chooses the rules before starting. Duration and language are separate settings. Existing games keep their original rules.' : 'L’host sceglie le regole prima dell’avvio. Durata e lingua sono impostazioni separate. Le partite già iniziate mantengono le proprie regole.'}</p>
    <a href={rulebookFor(value,language)} target="_blank" rel="noreferrer" className="inline-block underline text-emerald-300 text-sm">{en ? 'Read the selected rulebook (PDF)' : 'Leggi il regolamento selezionato (PDF)'}</a>
  </fieldset>;
}
