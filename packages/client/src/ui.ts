export const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
export const $$ = <T extends HTMLElement = HTMLElement>(s: string, root: ParentNode = document) => [...root.querySelectorAll(s)] as T[];
export const esc = (s: unknown) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const initials = (n: string) => n.split(/\s+/).filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase() || '?';

let toastT = 0;
export function toast(msg: string, ms = 3500) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastT);
  toastT = window.setTimeout(() => (t.hidden = true), ms);
}

const M = () => $('#M');
let closeCurrent: ((v: string) => void) | null = null;

/** Show a modal. Resolves with the data-v of the button pressed. `setup` can wire extra controls. */
export function ask(title: string, body: string, setup?: (box: HTMLElement) => void): Promise<string> {
  closeModal('replaced');
  return new Promise(res => {
    const m = M();
    m.innerHTML = `<div class="box" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h3>${title}</h3>${body}</div>`;
    m.hidden = false;
    const box = m.firstElementChild as HTMLElement;
    closeCurrent = v => { closeCurrent = null; m.hidden = true; m.innerHTML = ''; res(v); };
    box.addEventListener('click', e => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-v]');
      if (b && !(b as HTMLButtonElement).disabled) closeCurrent?.(b.dataset.v!);
    });
    setup?.(box);
    (box.querySelector('button.pri, button') as HTMLElement | null)?.focus();
  });
}
export function closeModal(v = 'closed') { closeCurrent?.(v); }
export const modalOpen = () => !M().hidden;

export function drawAvatar(x: CanvasRenderingContext2D, cx: number, cy: number, r: number, kind: string, col: string, name: string) {
  x.fillStyle = col; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill();
  x.fillStyle = '#fff'; x.strokeStyle = '#fff';
  const u = r / 44;
  if (kind === 'tower') { x.fillRect(cx - 16 * u, cy - 22 * u, 14 * u, 42 * u); x.fillRect(cx + 2 * u, cy - 8 * u, 14 * u, 28 * u); x.fillStyle = col; for (let k = 0; k < 4; k++) x.fillRect(cx - 12 * u, cy - 16 * u + k * 9 * u, 6 * u, 4 * u); }
  else if (kind === 'key') { x.lineWidth = 6 * u; x.beginPath(); x.arc(cx - 10 * u, cy, 11 * u, 0, 7); x.stroke(); x.fillRect(cx, cy - 3 * u, 26 * u, 6 * u); x.fillRect(cx + 16 * u, cy, 5 * u, 10 * u); x.fillRect(cx + 8 * u, cy, 5 * u, 8 * u); }
  else if (kind === 'star') { x.beginPath(); for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + (k * Math.PI) / 5, rr = k % 2 ? 11 * u : 26 * u; x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); } x.closePath(); x.fill(); }
  else { x.font = `800 ${34 * u}px Inter,sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(initials(name), cx, cy + 2 * u); x.textBaseline = 'alphabetic'; }
}
