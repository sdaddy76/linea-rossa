import { t as tr, useLanguage, assetUrl } from '@/i18n';
import { useEffect, useRef, useState } from 'react';
import { PLAYER_AID_URL, PLAYER_AID_WHITE_URL } from './art';

export function PlayerAid({ onClose }: { onClose: () => void }) {
  const { language } = useLanguage();
  const [white, setWhite] = useState(false);
  const closeButton = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeButton.current?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.stopImmediatePropagation(); onClose(); }
      if (event.key === 'Tab') {
        const controls = dialog.current?.querySelectorAll<HTMLElement>('button, a[href], iframe');
        if (!controls?.length) return;
        const first = controls[0], last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener('keydown', keydown, true);
    return () => { window.removeEventListener('keydown', keydown, true); previous?.focus(); };
  }, [onClose]);
  const url = white ? assetUrl(PLAYER_AID_WHITE_URL) : assetUrl(PLAYER_AID_URL);
  return <div ref={dialog} role="dialog" aria-modal="true" aria-label={tr("Aiuto giocatore")}
    className="fixed inset-0 z-[70] bg-slate-950 text-slate-100 flex flex-col p-3 md:p-6 gap-3">
    <header className="flex flex-wrap justify-between items-center gap-3">
      <div><h1 className="text-xl font-bold">{tr("Aiuto giocatore · fronte e retro")}</h1><p className="text-sm text-slate-300">{tr("Regole rapide e tutte le unità · la partita resta aperta")}</p></div>
      <button ref={closeButton} onClick={onClose} className="rounded-lg border border-slate-500 px-4 py-2">{tr("Torna al gioco")}</button>
    </header>
    <nav aria-label={tr("Versione aiuto giocatore")} className="flex flex-wrap gap-3 items-center text-sm">
      <button aria-pressed={!white} onClick={() => setWhite(false)} className="border rounded-lg px-3 py-2">{tr("Versione a colori")}</button>
      <button aria-pressed={white} onClick={() => setWhite(true)} className="border rounded-lg px-3 py-2">{tr("Fondo bianco · stampa")}</button>
      <a href={url} target="_blank" rel="noreferrer" className="underline text-emerald-300">{tr("Apri PDF in una scheda")}</a>
      <a href={url} download={language === 'en' ? (white ? 'RedLine_Player_Aid_White.pdf' : 'RedLine_Player_Aid.pdf') : (white ? 'LineaRossa_Aiuto_Giocatore_fondo_bianco.pdf' : 'LineaRossa_Aiuto_Giocatore_fronte_retro.pdf')} className="underline text-emerald-300">{tr("Scarica aiuto giocatore")}</a>
    </nav>
    <p className="text-xs text-slate-400">{tr("Se il dispositivo non mostra l’anteprima, usa “Apri PDF” o “Scarica”.")}</p>
    <iframe key={url} title={(white ? tr("Aiuto giocatore su fondo bianco") : tr("Aiuto giocatore fronte e retro"))} src={url}
      className="min-h-0 flex-1 w-full rounded-lg border border-slate-700 bg-white" />
  </div>;
}
