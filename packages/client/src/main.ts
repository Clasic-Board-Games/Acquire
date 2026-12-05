import './style.css';
import { devLogin, readLaunchToken, type Me } from './auth.js';
import { DEV_LOGIN } from './config.js';
import { DEV } from './device.js';
import { loadSettings } from './launcher.js';
import { connectLobby, initLobby, renderRatings } from './lobby.js';
import { enterProfile, initProfile, leaveProfile } from './profile.js';
import { initRanks, renderRanks } from './ranks.js';
import { initSetup, renderPresets } from './setup.js';
import { app, layout, tier } from './state.js';
import { getScene, initTable, tryResume } from './table.js';
import { $, $$ } from './ui.js';
import { voice } from './voice.js';

const VIEWS = ['play', 'lobby', 'setup', 'ranks', 'player'];

/** Phone menu: the game's tabs live behind one button. */
function setMenu(on: boolean) {
  document.body.classList.toggle('menu', on);
  $('#menuBtn').setAttribute('aria-expanded', String(on));
}

function route() {
  const h = location.hash.slice(1);
  const v = VIEWS.includes(h) ? h : 'lobby';
  $$('.view').forEach(s => s.classList.toggle('on', s.id === v));
  $$('nav a').forEach(a => a.classList.toggle('on', a.dataset.v === v));
  VIEWS.forEach(x => document.body.classList.toggle('v-' + x, x === v));
  setMenu(false);
  if (v !== 'player') leaveProfile();
  if (v === 'player') void enterProfile();
  if (v === 'ranks') void renderRanks();
  if (v === 'lobby' && app.me) void renderRatings();
  if (v !== 'play') document.body.classList.remove('panel');
}

/** Body classes pick the layout; the 3D scene picks pixel ratio, shadows and video card size. */
function applyDisplay() {
  const b = document.body;
  (['phone', 'tablet', 'desktop'] as const).forEach(k => b.classList.toggle('lay-' + k, layout() === k));
  b.classList.toggle('touch', DEV.input === 'touch');
  getScene()?.setQuality(tier());
  getScene()?.setVideo();
}

async function signIn(): Promise<Me> {
  const me = readLaunchToken();
  if (me) return me;
  const box = $('#login');
  box.hidden = false;
  if (!DEV_LOGIN) return new Promise(() => {});
  $('#devLogin').hidden = false;
  $('#loginMsg').textContent = 'No launcher sign-in found. This build allows a quick dev sign-in with just a name.';
  return new Promise(res => {
    $('#devLogin').addEventListener('submit', async e => {
      e.preventDefault();
      const n = $<HTMLInputElement>('#devName').value.trim();
      if (!n) return;
      try { const m = await devLogin(n); box.hidden = true; res(m); }
      catch (err: any) { $('#loginMsg').textContent = err.message; }
    });
  });
}

async function boot() {
  const orient = () => document.body.classList.toggle('portrait', matchMedia('(orientation: portrait)').matches);
  addEventListener('resize', orient);
  orient();
  applyDisplay();
  app.me = await signIn();
  try { app.settings = await loadSettings(); } catch { app.offline = true; }
  voice.prefs = { noiseSuppression: app.settings.shared.noiseSuppression, speakerVolume: app.settings.shared.speakerVolume, micVolume: app.settings.shared.micVolume };
  applyDisplay();
  initTable(); initLobby(); initSetup(); initRanks(); initProfile(applyDisplay);
  renderPresets();
  addEventListener('hashchange', route);
  $('#menuBtn').addEventListener('click', () => setMenu(!document.body.classList.contains('menu')));
  document.addEventListener('click', e => { if (document.body.classList.contains('menu') && !(e.target as HTMLElement).closest('#menuBtn,#mainNav')) setMenu(false); });
  addEventListener('auth-expired', () => { $('#login').hidden = false; $('#loginMsg').textContent = 'Your sign-in expired. Open the game from your launcher again.'; });
  route();
  void connectLobby();
  if (await tryResume()) location.hash = 'play';
  if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch(() => {});
}

void boot();
