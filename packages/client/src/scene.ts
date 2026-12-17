import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CHAINS, ROW_LETTERS, type GameView } from '@skyline/rules';

const SEATMAP: Record<number, number[]> = { 2: [0, 2], 3: [0, 1, 3], 4: [0, 1, 2, 3], 5: [0, 1, 4, 5, 3], 6: [0, 1, 4, 2, 5, 3] };
const IVORY = 0xf0e8d6, SIDE = 0xd8ccb2, TOP = -0.5;

export interface SceneHooks {
  /** Tile the local player may place right now. */
  canPick(t: number): boolean;
  pick(t: number): void;
  /** Paint seat i's video card (camera frame or avatar). Return true when that seat is talking. */
  drawCard(x: CanvasRenderingContext2D, seat: number, w: number, h: number): boolean;
  /** Seat colors, by seat index. */
  colors(): string[];
  /** Show floating video cards (off on the phone layout and for spectators). */
  showVideo(): boolean;
  /** Phone layout: start looking straight down, zoomed to the board. */
  phone(): boolean;
  videoScale(): number;
}

export function createScene(stage: HTMLElement, hooks: SceneHooks) {
  const T = THREE;
  const R = new T.WebGLRenderer({ antialias: true, alpha: true });
  R.setPixelRatio(Math.min(devicePixelRatio, 2));
  R.shadowMap.enabled = true;
  R.shadowMap.type = T.PCFSoftShadowMap;
  R.outputColorSpace = T.SRGBColorSpace;
  stage.prepend(R.domElement);
  const S = new T.Scene(), cam = new T.PerspectiveCamera(38, 1, 0.1, 200);
  const ctl = new OrbitControls(cam, R.domElement);
  Object.assign(ctl, { enableDamping: true, maxPolarAngle: 1.3, minDistance: 6, maxDistance: 40, enablePan: false });
  S.add(new T.HemisphereLight(0xfff4e6, 0x3a2c22, 1.9));
  const sun = new T.DirectionalLight(0xffe4c8, 2.8);
  sun.position.set(-9, 18, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 15, bottom: -15, far: 60 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0005;
  S.add(sun);
  const fill = new T.DirectionalLight(0xbcd2ff, 0.8);
  fill.position.set(10, 8, -8);
  S.add(fill);

  const canvasTex = (w: number, h: number, fn: (x: CanvasRenderingContext2D, w: number, h: number) => void) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    fn(c.getContext('2d')!, w, h);
    const t = new T.CanvasTexture(c);
    t.anisotropy = 8;
    t.colorSpace = T.SRGBColorSpace;
    return t;
  };
  const std = (o: THREE.MeshStandardMaterialParameters) => new T.MeshStandardMaterial(o);

  // walnut table
  const wood = canvasTex(512, 512, (x, w, h) => {
    x.fillStyle = '#6a4632'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 8; i++) { x.fillStyle = i % 2 ? '#714b36' : '#64422f'; x.fillRect(0, i * 64, w, 62); x.fillStyle = '#4c3123'; x.fillRect(0, i * 64 + 62, w, 2); }
    for (let i = 0; i < 220; i++) {
      x.strokeStyle = `rgba(40,24,16,${Math.random() * 0.18})`; x.beginPath();
      const y = Math.random() * h; x.moveTo(0, y);
      x.bezierCurveTo(w * 0.3, y + Math.random() * 8 - 4, w * 0.6, y + Math.random() * 8 - 4, w, y + Math.random() * 6 - 3); x.stroke();
    }
  });
  wood.wrapS = wood.wrapT = T.RepeatWrapping;
  wood.repeat.set(3, 3);
  const table = new T.Mesh(new T.BoxGeometry(30, 0.6, 24), std({ map: wood, roughness: 0.7 }));
  table.position.y = -0.8;
  table.receiveShadow = true;
  S.add(table);

  let COLS = 12, ROWS = 9, HAND = 6;
  const tn = (t: number) => `${(t % COLS) + 1}${ROW_LETTERS[Math.floor(t / COLS)]}`;
  let slab: THREE.Mesh | null = null, frame: THREE.Mesh | null = null, builtFor = '';
  function buildBoard() {
    const key = COLS + 'x' + ROWS;
    if (key === builtFor) return;
    builtFor = key;
    if (slab) { S.remove(slab); S.remove(frame!); }
    // The slab is COLS + 0.5 wide (a 0.25 border all round), and the texture covers the whole top face,
    // so draw that border into the texture too. Otherwise the cells stretch and drift away from the tiles.
    const M = 25;
    const boardTex = canvasTex(COLS * 100 + 2 * M, ROWS * 100 + 2 * M, x => {
      x.fillStyle = '#2f3a40'; x.fillRect(0, 0, COLS * 100 + 2 * M, ROWS * 100 + 2 * M);
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
        x.fillStyle = '#3b4950'; x.fillRect(M + c * 100 + 5, M + r * 100 + 5, 90, 90);
        x.fillStyle = '#7d8f97'; x.font = '600 26px Inter,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
        x.fillText(tn(r * COLS + c), M + c * 100 + 50, M + r * 100 + 50);
      }
    });
    slab = new T.Mesh(new T.BoxGeometry(COLS + 0.5, 0.3, ROWS + 0.5), [0, 1, 2, 3, 4, 5].map(i => std(i === 2 ? { map: boardTex, roughness: 0.85 } : { color: 0x232b30, roughness: 0.8 })));
    slab.position.y = -0.15;
    slab.receiveShadow = slab.castShadow = true;
    S.add(slab);
    frame = new T.Mesh(new T.BoxGeometry(COLS + 1.1, 0.2, ROWS + 1.1), std({ color: 0xd9d2c4, roughness: 0.6 }));
    frame.position.y = TOP + 0.1;
    paintLooks();
    frame.receiveShadow = true;
    S.add(frame);
  }
  const pos = (t: number) => [(t % COLS) - COLS / 2 + 0.5, Math.floor(t / COLS) - ROWS / 2 + 0.5];

  const texCache: Record<string, THREE.Texture> = {};
  const tileTex = (label: string) => texCache[label] ??= canvasTex(128, 128, x => {
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, 128, 128);
    x.strokeStyle = 'rgba(0,0,0,.18)'; x.lineWidth = 6; x.strokeRect(8, 8, 112, 112);
    x.fillStyle = '#22252b'; x.font = '800 50px "Big Shoulders Display",Impact,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(label, 64, 68);
  });
  const tileGeo = new T.BoxGeometry(0.9, 0.12, 0.9);
  tileGeo.translate(0, 0.06, 0);
  function tileMesh(label: string) {
    const top = std({ map: tileTex(label), color: IVORY, roughness: 0.5 }), side = std({ color: SIDE, roughness: 0.6 });
    const m = new T.Mesh(tileGeo, [side, side, top, side, side, side]);
    m.castShadow = m.receiveShadow = true;
    m.userData.top = top;
    return m;
  }

  // ---- Locker looks: the host's Skyline tower set (Art Deco, Neon Nights, Glass Towers) and table theme.
  // Hotel bodies keep their chain colour so the chains stay easy to tell apart; the set changes the trim,
  // the roof, the window light and the finish.
  const towerParts: { body: THREE.MeshStandardMaterial; wing: THREE.MeshStandardMaterial; band: THREE.MeshStandardMaterial; roof: THREE.MeshStandardMaterial; win: THREE.MeshBasicMaterial }[] = [];
  let looks: { towers: string[] | null; table: { table: string; rim: string } | null } = { towers: null, table: null };
  function paintLooks() {
    const tw = looks.towers;
    for (const p of towerParts) {
      p.band.color.set(tw ? tw[1] : 0xf7f3ea);
      p.roof.color.set(tw ? tw[0] : 0x2b2d33);
      p.win.color.set(tw ? tw[2] : 0xffffff);
      const glass = !!tw && new T.Color(tw[0]).getHSL({ h: 0, s: 0, l: 0 }).l > 0.55;
      for (const m of [p.body, p.wing]) { m.metalness = glass ? 0.55 : tw && tw[3] ? 0.25 : 0; m.roughness = glass ? 0.12 : 0.45; }
    }
    const tb = looks.table;
    (table.material as THREE.MeshStandardMaterial).color.set(tb ? tb.table : 0xffffff);
    if (tb) (table.material as THREE.MeshStandardMaterial).color.multiplyScalar(1.6);
    if (frame) (frame.material as THREE.MeshStandardMaterial).color.set(tb ? tb.rim : 0xd9d2c4);
  }
  function setLooks(l: typeof looks) { looks = l; paintLooks(); }

  // hotel pieces
  const markers = CHAINS.map(c => {
    const g = new T.Group(), col = new T.Color(c.color);
    const body = new T.Mesh(new T.BoxGeometry(0.56, 0.5, 0.5), std({ color: col, roughness: 0.45 })); body.position.y = 0.25;
    const wing = new T.Mesh(new T.BoxGeometry(0.3, 0.78, 0.36), std({ color: col.clone().offsetHSL(0, 0, -0.08), roughness: 0.45 })); wing.position.set(-0.1, 0.39, 0);
    const band = new T.Mesh(new T.BoxGeometry(0.58, 0.08, 0.52), std({ color: 0xf7f3ea, roughness: 0.4 })); band.position.y = 0.42;
    const roof = new T.Mesh(new T.BoxGeometry(0.34, 0.06, 0.4), std({ color: 0x2b2d33 })); roof.position.set(-0.1, 0.81, 0);
    const win = canvasTex(64, 64, x => { x.fillStyle = '#000'; x.fillRect(0, 0, 64, 64); x.fillStyle = '#ffe9b0'; for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) x.fillRect(8 + k * 18, 6 + r * 18, 10, 10); });
    const wins = new T.Mesh(new T.PlaneGeometry(0.26, 0.3), new T.MeshBasicMaterial({ map: win, transparent: true, opacity: 0.85, blending: T.AdditiveBlending }));
    wins.position.set(0.12, 0.2, 0.251);
    [body, wing, band, roof].forEach(m => { m.castShadow = true; g.add(m); });
    g.add(wins);
    towerParts.push({ body: body.material as THREE.MeshStandardMaterial, wing: wing.material as THREE.MeshStandardMaterial, band: band.material as THREE.MeshStandardMaterial, roof: roof.material as THREE.MeshStandardMaterial, win: wins.material as THREE.MeshBasicMaterial });
    g.userData = { home: new T.Vector3(), to: new T.Vector3() };
    S.add(g);
    return g;
  });
  const tray = new T.Mesh(new T.BoxGeometry(5.4, 0.08, 0.9), std({ color: 0x3b2a20, roughness: 0.8 }));
  tray.position.set(5.26, TOP + 0.04, 6.3);
  tray.receiveShadow = true;
  S.add(tray);

  const cardTex = CHAINS.map(c => canvasTex(128, 180, x => {
    x.fillStyle = '#fbf8f1'; x.fillRect(0, 0, 128, 180); x.fillStyle = c.color; x.fillRect(8, 8, 112, 110);
    x.fillStyle = 'rgba(255,255,255,.9)'; x.fillRect(46, 40, 36, 62); x.fillRect(30, 62, 26, 40); x.fillStyle = c.color;
    for (let r = 0; r < 4; r++) { x.fillRect(54, 48 + r * 13, 8, 7); x.fillRect(66, 48 + r * 13, 8, 7); }
    x.fillStyle = '#22252b'; x.font = '700 19px Inter,sans-serif'; x.textAlign = 'center'; x.fillText(c.short, 64, 145);
    x.font = '600 13px Inter,sans-serif'; x.fillStyle = '#666'; x.fillText('STOCK', 64, 166);
  }));
  const cardGeo = new T.BoxGeometry(0.44, 1, 0.62);
  cardGeo.translate(0, 0.5, 0);
  const lblCache: Record<string, THREE.Texture> = {};
  const labelTex = (txt: string, bg = '#ffffff', fg = '#1b1d22', w = 128, h = 64, fs = 40) => lblCache[txt + bg + fg + w] ??= canvasTex(w, h, x => {
    x.fillStyle = bg; const r = h / 2; x.beginPath(); x.moveTo(r, 0); x.arcTo(w, 0, w, h, r); x.arcTo(w, h, 0, h, r); x.arcTo(0, h, 0, 0, r); x.arcTo(0, 0, w, 0, r); x.fill();
    x.fillStyle = fg; x.font = `700 ${fs}px Inter,sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(txt, w / 2, h / 2 + 2);
  });
  const sprite = (sx: number, sy: number) => { const s = new T.Sprite(new T.SpriteMaterial({ depthTest: false, transparent: true })); s.scale.set(sx, sy, 1); s.renderOrder = 5; return s; };
  interface Stack { m: THREE.Mesh; s: THREE.Sprite; n: number; maj?: boolean }
  function stack(parent: THREE.Object3D, c: number, x: number, z: number): Stack {
    const side = std({ color: new T.Color(CHAINS[c].color).offsetHSL(0, -0.1, 0.15), roughness: 0.7 }), top = std({ map: cardTex[c], roughness: 0.6 });
    const m = new T.Mesh(cardGeo, [side, side, top, side, side, side]);
    m.position.set(x, 0, z);
    m.castShadow = m.receiveShadow = true;
    const s = sprite(0.42, 0.21);
    m.add(s);
    parent.add(m);
    return { m, s, n: -1 };
  }
  function setStack(o: Stack, n: number, maj: boolean) {
    if (o.n === n && o.maj === maj) return;
    o.n = n; o.maj = maj; o.m.visible = n > 0;
    const h = Math.max(n, 1) * 0.016;
    o.m.scale.y = h;
    o.s.position.y = (h + 0.22) / h;
    o.s.scale.set(0.42, 0.21 / h, 1);
    o.s.material.map = labelTex(String(n), maj ? '#ff5a36' : '#ffffff', maj ? '#ffffff' : '#1b1d22');
    o.s.material.needsUpdate = true;
  }
  const bank = new T.Group();
  bank.position.set(-5.3, TOP, 6.3);
  S.add(bank);
  const bankStacks = CHAINS.map((_, c) => stack(bank, c, (c - 3) * 0.56, 0));
  const bankLbl = sprite(1.6, 0.4); bankLbl.position.set(0, 0.05, 0.75); bankLbl.material.map = labelTex('Bank', '#22252b', '#ffffff', 256, 64, 30); bank.add(bankLbl);
  const trayLbl = sprite(2.2, 0.4); trayLbl.position.set(5.26, TOP + 0.05, 7.05); trayLbl.material.map = labelTex('Unfounded hotels', '#22252b', '#ffffff', 384, 64, 30); S.add(trayLbl);

  const backTex = canvasTex(128, 180, x => {
    x.fillStyle = '#22252b'; x.fillRect(0, 0, 128, 180); x.strokeStyle = '#ff5a36'; x.lineWidth = 6; x.strokeRect(12, 12, 104, 156);
    x.fillStyle = '#ff5a36'; x.font = '800 40px "Big Shoulders Display",Impact,sans-serif'; x.textAlign = 'center'; x.fillText('SS', 64, 104);
  });
  const rTileGeo = new T.BoxGeometry(0.56, 0.56, 0.09);
  rTileGeo.translate(0, 0.28, 0);
  const seatsFor = () => { const fz = ROWS / 2 + 1.5, sx = COLS / 2 + 2.1, bx = Math.max(4.6, COLS / 2 - 1.6); return [[0, fz, 0], [-sx, 0, -Math.PI / 2], [0, -fz, Math.PI], [sx, 0, Math.PI / 2], [-bx, -fz, Math.PI], [bx, -fz, Math.PI]]; };

  interface SeatObj { g: THREE.Group; stacks: Stack[]; back: Stack; rt: { m: THREE.Mesh; face: THREE.MeshStandardMaterial }[]; plate: THREE.Sprite; txt: string; vc: HTMLCanvasElement; vt: THREE.CanvasTexture; vid: THREE.Sprite; mine: boolean }
  // Video cards sit at each seat on the table, like Low Tide (see the placement in reset()). They are painted onto
  // the 3D canvas, so the <video> elements are never visible: that is why voice.ts keeps LiveKit's adaptiveStream off.
  let seats: SeatObj[] = [], tiles: Record<number, THREE.Mesh> = {}, drop: Record<number, number> = {};
  let V: GameView | null = null, mineSeat: number | null = null, builtKey = '';
  const anchors: Record<number, number> = {};

  function reset(v: GameView) {
    COLS = v.cols; ROWS = v.rows; HAND = v.rules.hand;
    buildBoard();
    seats.forEach(s => { S.remove(s.g); S.remove(s.vid); s.vt.dispose(); }); seats = [];
    for (const k in tiles) S.remove(tiles[k]);
    tiles = {}; drop = {};
    for (const k in anchors) delete anchors[k];
    const SEATS = seatsFor(), FZ = ROWS / 2 + 1.8, n = v.seats.length, you = v.you ?? 0;
    markers.forEach((m, i) => { m.userData.home.set(3.1 + i * 0.72, TOP + 0.08, FZ); m.position.copy(m.userData.home); m.userData.to.copy(m.userData.home); m.visible = v.chains.some(c => c.id === i); });
    tray.position.z = FZ; bank.position.z = FZ; trayLbl.position.z = FZ + 0.75;
    const rackGeo = new T.BoxGeometry(0.62 * HAND + 0.2, 0.18, 0.32);
    v.seats.forEach((_, i) => {
      const at = SEATMAP[n][(i - you + n) % n], [x, z, ry] = SEATS[at], g = new T.Group();
      g.position.set(x, TOP, z); g.rotation.y = ry; S.add(g);
      const stacks = CHAINS.map((_, c) => stack(g, c, (c - 3) * 0.54, 0));
      const back = stack(g, 0, 0, 0);
      const bmats = back.m.material as THREE.Material[];
      bmats[2] = std({ map: backTex, roughness: 0.6 });
      bmats[0] = bmats[1] = bmats[4] = bmats[5] = std({ color: 0x3a3d45 });
      const rack = new T.Mesh(rackGeo, std({ color: 0x2b2d33, roughness: 0.6 })); rack.position.set(0, 0.09, 0.9); rack.castShadow = true; g.add(rack);
      const mine = v.you === i;
      const rt = [...Array(HAND)].map((_, k) => {
        const face = std({ color: IVORY, roughness: 0.5 }), side = std({ color: SIDE });
        const m = new T.Mesh(rTileGeo, [side, side, side, side, mine ? face : side, face]);
        m.position.set((k - (HAND - 1) / 2) * 0.62, 0.18, 0.86);
        m.rotation.x = mine ? -0.5 : -0.25;
        if (!mine) m.rotation.y = Math.PI;
        m.castShadow = true; g.add(m);
        return { m, face };
      });
      const plate = sprite(2.2, 0.5); plate.position.set(0, 0.9, 1.5); g.add(plate);
      const vc = document.createElement('canvas'); vc.width = 384; vc.height = 300;
      const vt = new T.CanvasTexture(vc); vt.colorSpace = T.SRGBColorSpace;
      const vid = new T.Sprite(new T.SpriteMaterial({ map: vt, transparent: true, depthTest: false })); vid.renderOrder = 6;
      // across the table: just behind the name plate. Left and right: at the far end of that seat's side, beside
      // the board's corner. Your own (front) seat: beside the board's near-left corner, above the bank.
      const cx = COLS / 2 + 2.4, cz = ROWS / 2 - 0.4;
      if (at === 0) vid.position.set(-(cx - 0.5), 1.3, cz);
      else if (at === 1 || at === 3) vid.position.set(at === 1 ? -cx : cx, 1.3, -cz);
      else vid.position.set(x, 1.4, z - 2.8);
      S.add(vid);
      seats.push({ g, stacks, back, rt, plate, txt: '', vc, vt, vid, mine });
    });
    setVideo();
    view(hooks.phone() ? 'board' : n > 4 || COLS > 12 ? 'table' : 'seat', true);
  }

  function setVideo() {
    const f = hooks.videoScale(), on = hooks.showVideo();
    seats.forEach(s => { s.vid.visible = on; s.vid.scale.set(3 * f, 2.34 * f, 1); });
  }

  function holders(v: GameView, c: number) {
    const hs = v.seats.map((s, i) => ({ i, n: s.shares?.[c] ?? 0 })).filter(x => x.n > 0).sort((a, b) => b.n - a.n);
    return new Set(hs.filter(x => x.n === hs[0]?.n).map(x => x.i));
  }

  /** Update the scene to match a new view from the server. */
  function sync(v: GameView, settle = false) {
    const key = `${v.cols}x${v.rows}:${v.seats.map(s => s.id).join(',')}:${v.you}:${v.startedAt}`;
    if (key !== builtKey) { builtKey = key; reset(v); settle = true; }
    V = v; mineSeat = v.you;
    const colors = hooks.colors();
    v.board.forEach((b, t) => {
      if (b === -1) { if (tiles[t]) { S.remove(tiles[t]); delete tiles[t]; } return; }
      if (!tiles[t]) {
        const m = tileMesh(tn(t)); const [a, z] = pos(t); const fly = reduce || settle ? 0 : 2.2;
        m.position.set(a, fly, z); S.add(m); tiles[t] = m; drop[t] = fly;
      }
      const top = tiles[t].userData.top as THREE.MeshStandardMaterial;
      top.color.set(b === -2 ? IVORY : CHAINS[b].color);
      top.emissive.set(t === v.last ? 0x331200 : 0x000000);
      // the hotel piece sits on the first tile seen for each chain
      if (b >= 0 && anchors[b] === undefined) anchors[b] = t;
    });
    for (const k in anchors) if (v.board[anchors[k]] !== Number(k)) { const t = v.board.indexOf(Number(k)); if (t >= 0) anchors[k] = t; else delete anchors[k]; }
    CHAINS.forEach((_, c) => {
      const m = markers[c], a = anchors[c];
      if (a !== undefined) { const [x, z] = pos(a); m.userData.to.set(x, 0.12, z); } else m.userData.to.copy(m.userData.home);
    });
    const live = new Map(v.chains.map(c => [c.id, c]));
    CHAINS.forEach((_, c) => setStack(bankStacks[c], live.get(c)?.left ?? 0, false));
    const hideAll = !v.rules.showHold && v.phase.k !== 'over';
    const maj = CHAINS.map((_, c) => holders(v, c));
    seats.forEach((s, i) => {
      const p = v.seats[i], hid = !p.shares;
      CHAINS.forEach((_, c) => setStack(s.stacks[c], hid ? 0 : p.shares![c], !hideAll && maj[c].has(i)));
      setStack(s.back, hid ? Math.max(1, p.handCount ? 3 : 0) : 0, false);
      const hand = s.mine ? v.hand.slice().sort((a, b) => a - b) : Array(p.handCount).fill(-1);
      s.rt.forEach((r, k) => {
        const t = hand[k];
        r.m.visible = t !== undefined;
        r.m.userData.t = t;
        if (s.mine && t !== undefined) {
          r.face.map = tileTex(tn(t)); r.face.needsUpdate = true;
          const ok = hooks.canPick(t);
          r.face.emissive.set(ok ? 0x7a2410 : 0); r.face.color.set(ok ? 0xffffff : 0xcfc7b6);
        }
      });
      const cur = v.actor === i && v.phase.k !== 'over';
      const txt = `${p.name} · $${p.cash.toLocaleString('en-US')}`;
      if (txt + cur + colors[i] !== s.txt) {
        s.txt = txt + cur + colors[i];
        s.plate.material.map = labelTex(txt, cur ? '#ff5a36' : '#ffffff', cur ? '#ffffff' : '#1b1d22', 448, 96, 40);
        s.plate.material.needsUpdate = true;
      }
    });
  }

  const ghostM = new T.Mesh(tileGeo, std({ color: 0xff5a36, transparent: true, opacity: 0.55 }));
  ghostM.visible = false; S.add(ghostM);
  function ghost(t: number) { if (t < 0) { ghostM.visible = false; return; } const [a, b] = pos(t); ghostM.position.set(a, 0.02, b); ghostM.visible = true; }

  const VIEWS: Record<string, number[]> = { seat: [0, 15, 18, 0, -0.3, 1.4], top: [0, 24, 0.01, 0, 0, 0], table: [0, 20, 19, 0, -0.3, 0.5] };
  type CamGoal = { p: THREE.Vector3; t: THREE.Vector3 };
  let camTo = null as CamGoal | null;
  function view(k: string, now = false) {
    if (k === 'top' && hooks.phone()) k = 'board';
    if (k === 'board') {
      // Straight down, just high enough that the whole board fits the space the phone overlays leave free:
      // the status line across the top, and the tile rack and buttons down each side.
      const W = Math.max(1, R.domElement.clientWidth), H = Math.max(1, R.domElement.clientHeight), t = Math.tan(T.MathUtils.degToRad(cam.fov / 2));
      const top = hooks.phone() ? 52 : 0, side = hooks.phone() ? Math.min(150, W * 0.2) : 0;
      const fH = (H - top) / H, fW = (W - 2 * side) / W;
      const h = Math.max((ROWS / 2 + 0.6) / (t * fH), (COLS / 2 + 0.6) / (t * (W / H) * fW));
      const dz = -(top / 4 / H) * 2 * h * t; // nudge the board a little below the status line
      camTo = { p: new T.Vector3(0, h, dz + 0.01), t: new T.Vector3(0, 0, dz) };
      if (now || reduce) { cam.position.copy(camTo.p); ctl.target.copy(camTo.t); camTo = null; }
      return;
    }
    const v = VIEWS[k] ?? VIEWS.seat;
    // pull back a little when the seat cameras are on the table, so the cards beside the board stay in view
    const narrow = (R.domElement.clientWidth < 600 ? 1.35 : 1) * Math.max(1, COLS / 12, ROWS / 9) * (hooks.showVideo() && seats.length ? 1.12 : 1);
    camTo = { p: new T.Vector3(v[0], v[1] * narrow, v[2] * narrow), t: new T.Vector3(v[3], v[4], v[5]) };
    if (now || reduce) { cam.position.copy(camTo.p); ctl.target.copy(camTo.t); camTo = null; }
  }

  const ray = new T.Raycaster(), mv = new T.Vector2();
  function hit(e: PointerEvent): number {
    if (!slab) return -1;
    const r = R.domElement.getBoundingClientRect();
    mv.set(((e.clientX - r.left) / r.width) * 2 - 1, (-(e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mv, cam);
    const mine = seats.find(s => s.mine);
    const rack = mine ? mine.rt.map(x => x.m).filter(m => m.visible) : [];
    const h = ray.intersectObjects([slab, ...rack])[0];
    if (!h) return -1;
    if (h.object !== slab) return h.object.userData.t;
    const c = Math.floor(h.point.x + COLS / 2), rr = Math.floor(h.point.z + ROWS / 2);
    return c >= 0 && c < COLS && rr >= 0 && rr < ROWS ? rr * COLS + c : -1;
  }
  let down: number[] | null = null;
  R.domElement.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; camTo = null; });
  R.domElement.addEventListener('pointerup', e => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    const t = hit(e);
    if (t >= 0 && hooks.canPick(t)) hooks.pick(t);
  });
  R.domElement.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    const t = hit(e), ok = t >= 0 && hooks.canPick(t);
    ghost(ok ? t : -1);
    R.domElement.style.cursor = ok ? 'pointer' : 'grab';
  });
  R.domElement.addEventListener('wheel', () => (camTo = null), { passive: true });

  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function resize() { const w = R.domElement.clientWidth, h = R.domElement.clientHeight; if (!w || !h) return; R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
  new ResizeObserver(resize).observe(stage);

  let lastCard = 0;
  const cardListeners: ((seat: number, canvas: HTMLCanvasElement, talk: boolean) => void)[] = [];
  (function loop() {
    requestAnimationFrame(loop);
    if (!stage.clientWidth) return;
    for (const k in drop) { const m = tiles[k]; if (!m) { delete drop[k]; continue; } drop[k] = Math.max(0, drop[k] - Math.max(0.04, drop[k] * 0.18)); m.position.y = drop[k]; if (!drop[k]) delete drop[k]; }
    markers.forEach(m => { const to = m.userData.to, d = m.position.distanceTo(to); if (d > 0.001) { m.position.lerp(to, reduce ? 1 : 0.1); m.position.y = to.y + (reduce ? 0 : Math.min(d, 1.2) * 0.8); } });
    const goal = camTo as CamGoal | null;
    if (goal) { cam.position.lerp(goal.p, 0.08); ctl.target.lerp(goal.t, 0.08); if (cam.position.distanceTo(goal.p) < 0.02) camTo = null; }
    if (V && performance.now() - lastCard > 66) {
      lastCard = performance.now();
      seats.forEach((s, i) => {
        const x = s.vc.getContext('2d')!;
        x.setTransform(1.5, 0, 0, 1.5, 0, 0);
        const talk = hooks.drawCard(x, i, 256, 200);
        x.setTransform(1, 0, 0, 1, 0, 0);
        s.vt.needsUpdate = true;
        cardListeners.forEach(f => f(i, s.vc, talk));
      });
    }
    ctl.update();
    R.render(S, cam);
  })();

  function setQuality(t: string) {
    R.setPixelRatio(Math.min(devicePixelRatio, ({ low: 1, medium: 1.5, high: 2 } as Record<string, number>)[t] ?? 1.5));
    const sh = t !== 'low';
    if (R.shadowMap.enabled !== sh) {
      R.shadowMap.enabled = sh;
      S.traverse(o => { const m = (o as THREE.Mesh).material; if (m) (Array.isArray(m) ? m : [m]).forEach(x => (x.needsUpdate = true)); });
    }
    const ms = t === 'high' ? 2048 : 1024;
    if (sun.shadow.mapSize.x !== ms) { sun.shadow.mapSize.set(ms, ms); sun.shadow.map?.dispose(); (sun.shadow as any).map = null; }
    resize();
  }

  paintLooks();
  return { sync, setLooks, ghost, view, setQuality, setVideo, onCard: (f: (seat: number, canvas: HTMLCanvasElement, talk: boolean) => void) => cardListeners.push(f), mine: () => mineSeat };
}

export type Scene = ReturnType<typeof createScene>;
