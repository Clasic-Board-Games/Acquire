import { BOARDS, PRESETS, RULE_KEYS, ladderFor, money, rulesSummary, type BotLevel, type LadderId, type Rules, type TableSettings } from '@skyline/rules';
import { net } from './net.js';
import { app, setSetting } from './state.js';
import { enter, inTable } from './table.js';
import { $, $$, ask, esc, toast } from './ui.js';

let CUR: TableSettings & { _p?: string } = { ...structuredClone(PRESETS.classic.rules), name: 'My table', players: 4, ranked: true, _p: 'classic' };
let DIFF: BotLevel | 'mix' = 1;
/** What the host asked for. The table is ranked when this is on and the rules match a preset. */
let WANT_RANKED = true;

const NUM = (k: keyof Rules, lbl: string, suf: string, min: number, max: number, step: number) => ({ k, lbl, suf, min, max, step });
const ENDS = [NUM('endChain', 'A hotel reaches', ' tiles', 15, 80, 1), NUM('endSafe', 'Every hotel on the board is safe', '', 0, 0, 0), NUM('endMoney', "A player's net worth reaches $", '', 20000, 300000, 5000), NUM('endRounds', 'Round limit:', ' rounds', 4, 60, 1), NUM('endMinutes', 'Time limit:', ' minutes', 10, 180, 5), NUM('endTiles', 'The tile bag runs out', '', 0, 0, 0)];
const SEL = (k: string, lbl: string, opts: (string | number)[][]) => `<label class="field"><span>${lbl}</span><select data-s="${k}">${opts.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>`;
const saved = () => app.settings.game.savedPresets ?? [];

function buildForm() {
  $('#form').innerHTML = `
  <div class="card"><h3>Table</h3>
    <label class="field"><span>Table name</span><input data-s="name" maxlength="40"></label>
    ${SEL('players', 'Players', [2, 3, 4, 5, 6].map(n => [n, n + ' players']))}
    <label class="field"><span>Bots fill empty seats at</span><select data-s="diff"><option value="0">Easy</option><option value="1">Normal</option><option value="2">Hard</option><option value="3">Expert</option><option value="mix">Mixed levels</option></select></label>
    ${SEL('timer', 'Turn timer', [[0, 'Off'], [30, '30 seconds'], [45, '45 seconds'], [60, '60 seconds'], [90, '90 seconds'], [120, '2 minutes']])}
    <label class="chk"><input type="checkbox" data-c="showHold"> Show everyone's card holdings</label>
    <label class="chk"><input type="checkbox" data-c="ranked"> Ranked game <span class="note" id="rankNote"></span></label>
  </div>
  <div class="card"><h3>How the game ends</h3><p class="note" style="margin:0">Turn on any mix. The first one met ends the game.</p>
    ${ENDS.map(f => `<label class="cond" data-cond="${f.k}"><input type="checkbox" data-e="${f.k}"> ${f.lbl}${f.step ? ` <input class="v" type="number" data-n="${f.k}" min="${f.min}" max="${f.max}" step="${f.step}" aria-label="${f.lbl}">${f.suf}` : ''}</label>`).join('')}
    <div class="field" style="margin-top:6px"><span>Hotel, safe-hotel and net-worth goals</span><div class="seg" id="modeSeg"><button type="button" data-m="call">A player calls it</button><button type="button" data-m="auto">End automatically</button></div></div>
    <p class="note" style="margin:0">Round, time and tile limits always end the game automatically.</p>
  </div>
  <div class="card"><h3>Scoring</h3>
    ${SEL('bonusX', 'Majority and minority bonuses', [[1, 'Standard (10× and 5× card price)'], [2, 'Double (20× and 10×)']])}
    <label class="chk"><input type="checkbox" data-c="third"> Third-place bonus (half the minority bonus)</label>
    <p class="note" style="margin:0">At the end every hotel pays its bonuses, then all cards sell at market price. Most cash wins.</p>
  </div>
  <div class="card"><h3>Money, tiles and board</h3>
    ${SEL('cash', 'Starting cash', [3000, 4000, 5000, 6000, 8000, 10000, 12000].map(v => [v, money(v)]))}
    ${SEL('hand', 'Tiles in hand', [4, 5, 6, 7, 8].map(v => [v, v + ' tiles']))}
    ${SEL('buy', 'Cards you can buy each turn', [1, 2, 3, 4, 5].map(v => [v, 'Up to ' + v]))}
    ${SEL('bank', 'Cards per hotel in the bank', [15, 20, 25, 30, 35, 40].map(v => [v, v + ' cards']))}
    ${SEL('chains', 'Hotels in play', [[5, '5 hotels'], [6, '6 hotels'], [7, '7 hotels']])}
    ${SEL('board', 'Board size', Object.entries(BOARDS).map(([k, v]) => [k, v.label]))}
    ${SEL('safe', 'Hotels are safe from takeover at', [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20].map(v => [v, v + ' tiles']))}
  </div>`;
}

function fillForm() {
  const f = $('#form');
  $$<HTMLInputElement>('[data-s]', f).forEach(el => (el.value = String(el.dataset.s === 'diff' ? DIFF : (CUR as any)[el.dataset.s!])));
  $$<HTMLInputElement>('[data-c]', f).forEach(el => (el.checked = !!(CUR as any)[el.dataset.c!]));
  $$<HTMLInputElement>('[data-e]', f).forEach(el => { el.checked = (CUR as any)[el.dataset.e!].on; el.closest('.cond')!.classList.toggle('off', !el.checked); });
  $$<HTMLInputElement>('[data-n]', f).forEach(el => (el.value = String((CUR as any)[el.dataset.n!].v)));
  $$('[data-m]', f).forEach(b => b.classList.toggle('on', b.dataset.m === CUR.endMode));
  summarize();
}

function readForm() {
  const f = $('#form');
  $$<HTMLInputElement>('[data-s]', f).forEach(el => {
    const k = el.dataset.s!;
    if (k === 'diff') { DIFF = (el.value === 'mix' ? 'mix' : +el.value) as BotLevel | 'mix'; return; }
    (CUR as any)[k] = k === 'name' || k === 'board' ? el.value : +el.value;
  });
  $$<HTMLInputElement>('[data-c]', f).forEach(el => { if (el.dataset.c === 'ranked') { if (!el.disabled) WANT_RANKED = el.checked; } else (CUR as any)[el.dataset.c!] = el.checked; });
  $$<HTMLInputElement>('[data-e]', f).forEach(el => { (CUR as any)[el.dataset.e!].on = el.checked; el.closest('.cond')!.classList.toggle('off', !el.checked); });
  $$<HTMLInputElement>('[data-n]', f).forEach(el => { const v = +el.value; if (!isNaN(v) && el.value !== '') (CUR as any)[el.dataset.n!].v = Math.min(+el.max, Math.max(+el.min, v)); });
  summarize();
}

const rulesOf = (r: Partial<Rules>) => JSON.stringify(RULE_KEYS.map(k => r[k]));

function summarize() {
  const lad = ladderFor(CUR), rk = $<HTMLInputElement>('#form [data-c=ranked]');
  CUR.ranked = WANT_RANKED && !!lad;
  rk.checked = CUR.ranked;
  rk.disabled = !lad;
  $('#rankNote').textContent = lad ? `counts on the ${PRESETS[lad].label} ladder when 2 or more people play` : 'these rules differ from Classic, Quick and Marathon, so the game is casual (timer and holdings view can change freely)';
  const st = $('#sumStatus');
  st.className = 'status ' + (CUR.ranked ? 'rk' : 'cs');
  st.textContent = CUR.ranked && lad ? `Ranked · ${PRESETS[lad].label} ladder` : lad ? `Casual · ${PRESETS[lad].label} rules` : 'Casual · custom rules';
  const warn: string[] = [];
  if (!(['endChain', 'endSafe', 'endMoney', 'endRounds', 'endMinutes', 'endTiles'] as const).some(k => CUR[k].on)) warn.push('No end condition is on. The game will run until nobody can place a tile.');
  if (CUR.endChain.on && CUR.endChain.v <= CUR.safe) warn.push('The hotel size goal is at or below the safe size, so hotels will rarely be safe before the end.');
  if (CUR.endChain.on && CUR.endChain.v > BOARDS[CUR.board].cols * BOARDS[CUR.board].rows * 0.6) warn.push('That hotel size goal is very large for this board.');
  $('#sumList').innerHTML = rulesSummary(CUR).map(x => `<li>${esc(x)}</li>`).join('') + warn.map(w => `<li class="neg">${esc(w)}</li>`).join('');
  $$('#presets button').forEach(b => {
    const k = b.dataset.p!;
    const src = k.startsWith('saved') ? (saved()[+k.slice(5)]?.rules as Rules) : PRESETS[k as LadderId]?.rules;
    b.classList.toggle('on', k === CUR._p && !!src && rulesOf(CUR) === rulesOf(src));
  });
}

export function renderPresets() {
  $('#presets').innerHTML = Object.entries(PRESETS).map(([k, p]) => `<button data-p="${k}"><b>${p.label}</b><small>${p.desc} · ranked</small></button>`).join('') +
    saved().map((p, i) => `<button data-p="saved${i}"><b>${esc(p.name)}</b><small>Your preset · casual</small></button>`).join('');
  summarize();
}

export function initSetup() {
  buildForm();
  renderPresets();
  fillForm();
  $('#presets').addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-p]'); if (!b) return;
    const k = b.dataset.p!;
    const src = (k.startsWith('saved') ? saved()[+k.slice(5)].rules : PRESETS[k as LadderId].rules) as any;
    RULE_KEYS.forEach(x => ((CUR as any)[x] = structuredClone(src[x])));
    WANT_RANKED = !k.startsWith('saved') || WANT_RANKED; CUR._p = k;
    fillForm();
  });
  $('#form').addEventListener('input', readForm);
  $('#form').addEventListener('change', readForm);
  $('#form').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-m]'); if (!b) return; CUR.endMode = b.dataset.m as 'call' | 'auto'; fillForm(); });
  $('#create').addEventListener('click', async () => {
    readForm();
    if (inTable()) {
      const ok = await ask('Leave your current table?', '<p>Creating a new table leaves the one you are at.</p><div class="row"><button class="pri" data-v="go">Leave and create</button><button data-v="x">Stay</button></div>');
      if (ok !== 'go') return;
    }
    const { _p, ...settings } = CUR;
    try { await enter(await net.createTable(settings, DIFF)); } catch (err: any) { toast(err.message ?? 'Could not create the table'); }
  });
  $('#saveForm').addEventListener('submit', e => {
    e.preventDefault();
    const n = $<HTMLInputElement>('#presetName').value.trim().slice(0, 24);
    if (!n) { $('#saveNote').textContent = 'Give the preset a name first.'; return; }
    const rules: any = {}; RULE_KEYS.forEach(k => (rules[k] = structuredClone((CUR as any)[k])));
    const list = saved().slice();
    const i = list.findIndex(p => p.name === n);
    if (i >= 0) list[i] = { name: n, rules }; else list.push({ name: n, rules });
    setSetting('game', 'savedPresets', list);
    CUR._p = 'saved' + (i >= 0 ? i : list.length - 1);
    $<HTMLInputElement>('#presetName').value = '';
    $('#saveNote').textContent = `Saved "${n}" to your launcher account. It plays as casual.`;
    renderPresets();
  });
}
