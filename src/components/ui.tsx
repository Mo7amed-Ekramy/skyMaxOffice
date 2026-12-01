'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { X, Coffee, CheckCircle2 } from 'lucide-react';
import type { ReactNode } from 'react';
export function CompanyBrand({ caption }: { caption: string }) {
  return <span className="company-brand"><img src="/brand/skymax-logo.svg" width={289} height={100} alt="SkyMax Holidays" /><small>{caption}</small></span>;
}
export function Modal({ title, closeLabel, onClose, children, opener }: { title: string; closeLabel: string; onClose: () => void; children: ReactNode; opener?: HTMLElement }) {
  const ref = useRef<HTMLDialogElement>(null); const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    const previous = opener ?? document.activeElement;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, [opener]);
  return <dialog ref={ref} className="modal" aria-labelledby={id} onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => { if (event.target === event.currentTarget) onClose(); }}><div className="modal-content"><div className="modal-heading"><h2 id={id}>{title}</h2><button type="button" className="icon-button" aria-label={closeLabel} onClick={onClose}><X size={20} /></button></div>{children}</div></dialog>;
}
export function Empty({ title, text, done = false }: { title: string; text?: string; done?: boolean }) { return <div className="empty-state">{done ? <CheckCircle2 size={30} /> : <Coffee size={30} />}<h3>{title}</h3>{text && <p>{text}</p>}</div>; }
export function MenuPicture({ id, kind }: { id: string; kind: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <DrinkArt kind={kind} />;
  return <img className="drink-photo" src={`/menu/${id}.jpg`} alt="" loading="lazy" onError={() => setFailed(true)} />;
}
export function DrinkArt({ kind }: { kind: string }) {
  const cold = kind === 'water' || kind === 'juice';
  return <svg viewBox="0 0 200 136" className={`drink-art art-${kind}`} aria-hidden="true"><ellipse cx="100" cy="114" rx="51" ry="7" fill="currentColor" opacity=".08" />{cold ? <><path d="M76 34h48l-6 75H82z" fill={kind === 'juice' ? '#edb45e' : '#d8e9e7'} stroke="var(--drink-outline, #725846)" strokeWidth="2" /><path d="M80 51h40" stroke="#fff" strokeWidth="3" opacity=".7" /><path d="M93 61v37" stroke="#fff" strokeWidth="4" opacity=".55" />{kind === 'juice' && <><path d="M111 20l-6 65" stroke="var(--drink-outline, #725846)" strokeWidth="3" /><circle cx="129" cy="47" r="15" fill="#f4c86c" stroke="#bd833c" strokeWidth="2" /><path d="M129 34v26m-13-13h26m-22-9l18 18m-18 0l18-18" stroke="#fff4d8" strokeWidth="1.5" /></>}</> : <><path d="M65 65h70v24c0 18-15 25-35 25S65 107 65 89z" fill={kind === 'tea' ? '#dfd9ba' : kind === 'cappuccino' ? '#f1e3d1' : '#fffaf2'} stroke="var(--drink-outline, #725846)" strokeWidth="2" /><path d="M135 69h9c18 0 18 27 0 27h-10" fill="none" stroke="var(--drink-outline, #725846)" strokeWidth="3" /><ellipse cx="100" cy="65" rx="35" ry="8" fill={kind === 'tea' ? '#b98d44' : '#77513a'} stroke="var(--drink-outline, #725846)" strokeWidth="2" />{kind === 'cappuccino' && <path d="M85 64c10-12 18 9 29-3-1 12-20 12-29 3" fill="#faf0de" />}<path d="M82 43c-9-10 8-15 0-25m20 28c-10-11 8-16 0-27m20 23c-8-10 7-14 0-23" fill="none" stroke="var(--drink-steam, #a48971)" strokeWidth="2" strokeLinecap="round" /><path d="M58 117h85" stroke="var(--drink-outline, #725846)" strokeWidth="2" strokeLinecap="round" /></>}</svg>;
}
