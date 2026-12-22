/* ============================================================
   실시간 팀 알까기 (REALTIME ALKKAGI) — app.js (v1.1.0)
   서버 없이 공개 MQTT-over-WSS 릴레이(mesh)로 방을 동기화한다.
   방장(방을 만든 사람)이 장기말 물리(발사·탄성 충돌·마찰 감속·판 밖 낙하·포로 집계)를
   돌리고 16Hz 스냅샷을 publish하면, 참가자들은 보간해서 그리고 자기 말을 잡아
   'flick'을 보낸다. **턴제 없음 — 양 팀 동시 실시간 알까기!**

   규칙
   - 로비에서 청팀(楚) / 적팀(漢) 선택(기본 자동 균형 배정). 팀당 7말:
     楚/漢(왕) 1 + 車 2 + 馬·象 2 + 兵/卒 2 — 팀원에게 공평하게 나눠 배정(내 말=금색 링).
   - 카운트다운 3·2·1·출발! 후 턴 없이 실시간으로 자기 말을 잡고 쓸어(플릭) 발사.
     말마다 짧은 개별 쿨타임(0.7초, 원형 게이지) · 도착 예측선 없음(방향 화살표+세기%만).
   - 장기판 100×112(9×10 교차선 + 궁성 X), 사방 모두 낙떠러지(OUT).
     왕·車는 크고 무겁고 兵·卒은 작고 가볍다(질량 비례).
   - 판 밖으로 떨어지면 낙하 + "뚝!" → 반대 팀 포로석(상단=漢 포로석, 하단=楚 포로석)에 착착.
   - 상대 팀 말이 0개가 되면 즉시 팀 승리! 결과: 승리 팀 + MVP 최다 포로 + 한 판 더/링크 공유.
   - 혼자 테스트: 나는 청팀(楚), AI 봇이 적팀(漢)으로 실시간 동시 공격!
   - v1.1.0: 로비에서 방장이 [+ 청팀 봇] / [+ 적팀 봇] 추가 · 봇 행 [✕] 제거 (사람+봇 혼합 멀티).
     봇은 항상 자동 레디 ✓, 팀당 최대 7명(7말), 플레이 중에는 방장이 봇 말을 0.6~1.1초 간격으로 발사 시뮬레이션.
   - 방장 자동 레디, 링크로 이름만 넣고 입장, 카톡 직접 공유(앱)/하단 공유 시트(웹).
   ============================================================ */
(() => {
'use strict';

/* ---------- constants ---------- */
const VERSION = '1.1.0';
const PUBLIC_URL = 'https://beeyak104.github.io/alkkagi/';
const TOPIC_BASE = 'alkkagi/v1/';

/* 보드(월드) 좌표: 9×10 교차선 장기판 (W × H) */
const W = 100, H = 112;
const GX0 = 7, GY0 = 7, GX1 = W - 7, GY1 = H - 7;
const colX = c => GX0 + c * (GX1 - GX0) / 8;
const rowY = r => GY0 + r * (GY1 - GY0) / 9;

/* 물리 상수 */
const DECEL = 78;                 // 마찰 감속 (유닛/초^2)
const MAX_V = 150, MIN_V = 40;    // 발사 속도 범위
const MIN_DRAG = 4, MAX_DRAG = 28; // 쓸기 길이(유닛) → 세기
const STOP_V = 2.0, REST = 0.94;  // 정지 판정 속도 / 말끼리 반발계수
const COOL_MS = 700;              // 말마다 개별 쿨타임
const TOUCH_PAD = 12;             // 잡기 터치 여유(유닛)
const MAX_PLAYERS = 14;           // 로스터 상한 = 팀당 7 × 2 (사람 + 봇)
const TEAM_MAX = 7;               // 팀당 최대 7명(7말)
const HUMAN_MAX = 8;              // 사람 참가자는 기존처럼 최대 8명
const CD_TOTAL = 3300;            // 3·2·1·출발! 전체 시간
const SNAP_MS = 62;               // ~16Hz
const BOT_GAP_MIN = 600, BOT_GAP_MAX = 1100; // 봇 발사 간격 0.6~1.1초

const BROKERS = [
  { name: 'shiftr',   url: 'wss://public.cloud.shiftr.io:443/mqtt', opts: { username: 'public', password: 'public' } },
  { name: 'tbmq',     url: 'wss://demo.tbmq.io:443/mqtt',          opts: { username: 'demo' } },
  { name: 'coreflux', url: 'wss://iot.coreflux.cloud:443/mqtt',    opts: {} },
  { name: 'emqx',     url: 'wss://broker.emqx.io:8084/mqtt',       opts: {} }
];

/* 장기말 종류 — 크기·질량 */
const KINDS = {
  king:  { r: 5.0, mass: 2.6 },
  car:   { r: 4.6, mass: 1.9 },
  horse: { r: 4.2, mass: 1.5 },
  ele:   { r: 4.3, mass: 1.55 },
  pawn:  { r: 3.6, mass: 1.15 }
};
const TEAM_CHAR = {
  blue: { king: '楚', car: '車', horse: '馬', ele: '象', pawn: '兵' },
  red:  { king: '漢', car: '車', horse: '馬', ele: '象', pawn: '卒' }
};
const TEAM_NAME = { blue: '청팀(楚)', red: '적팀(漢)' };
/* 팀당 7말 기본 배치 — [열 c, 행 r] (청팀=아래, 적팀=위, 서로 마주 보며 대치) */
const PIECE_TPL = [
  { idx: 0, kind: 'king',  pos: { blue: [4, 7], red: [4, 2] } },
  { idx: 1, kind: 'car',   pos: { blue: [2, 7], red: [2, 2] } },
  { idx: 2, kind: 'car',   pos: { blue: [6, 7], red: [6, 2] } },
  { idx: 3, kind: 'horse', pos: { blue: [3, 6], red: [3, 3] } },
  { idx: 4, kind: 'ele',   pos: { blue: [5, 6], red: [5, 3] } },
  { idx: 5, kind: 'pawn',  pos: { blue: [3, 5], red: [3, 4] } },
  { idx: 6, kind: 'pawn',  pos: { blue: [5, 5], red: [5, 4] } }
];
/* 팀원 수(1~7)별 공평 배분 — [플레이어 순번] → 나눠 받는 말 인덱스들 */
const DEALS = {
  1: [[0, 1, 2, 3, 4, 5, 6]],
  2: [[0, 1, 5], [2, 3, 4, 6]],
  3: [[0, 5], [1, 3, 6], [2, 4]],
  4: [[0], [1, 5], [2, 6], [3, 4]],
  5: [[0], [1], [2], [3, 5], [4, 6]],
  6: [[0], [1], [2], [3], [4], [5, 6]],
  7: [[0], [1], [2], [3], [4], [5], [6]]
};

const GAMES = [
  { id: 'alkkagi', title: '실시간 팀 알까기', desc: '청팀(楚) vs 적팀(漢) — 턴 없이 실시간으로 장기말을 쳐서 상대 말을 모두 장기판 밖으로! 로비에서 봇도 추가 가능', tag: '2~8명 + 봇 · 팀전 · 턴 없는 실시간', available: true }
];

/* ---------- tiny helpers ---------- */
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r1 = v => Math.round(v * 10) / 10;
const r2 = v => Math.round(v * 100) / 100;
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m])); }
function normalizeName(v) { return Array.from(String(v || '').replace(/\s+/g, ' ').trim()).slice(0, 10).join(''); }
function normKey(v) { return normalizeName(v).toLowerCase(); }
function roundRectPath(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath(); ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function teamChar(team, kind) { return (TEAM_CHAR[team] || TEAM_CHAR.blue)[kind] || '兵'; }
function normTeam(t) { return t === 'red' ? 'red' : 'blue'; }

/* ---------- profile (localStorage) ---------- */
function loadProfile() {
  try {
    const raw = localStorage.getItem('alkkagi.profile');
    if (raw) { const o = JSON.parse(raw); return { name: normalizeName(o.name) }; }
  } catch (e) {}
  return { name: '' };
}
function saveProfile(prof) {
  try { localStorage.setItem('alkkagi.profile', JSON.stringify({ name: prof.name })); } catch (e) {}
  S.profile = { name: prof.name };
}

/* ---------- state ---------- */
const S = {
  ver: VERSION,
  screen: 'home', sub: 'pick', pickedGame: null,
  room: null, creator: false, solo: false,
  myId: (() => {
    try { let v = sessionStorage.getItem('alkkagi.id'); if (!v) { v = 'k' + Math.random().toString(36).slice(2, 8); sessionStorage.setItem('alkkagi.id', v); } return v; }
    catch (e) { return 'k' + Math.random().toString(36).slice(2, 8); }
  })(),
  profile: loadProfile(),
  myName: '', joinedAt: 0,
  joined: false, joinPending: false, joinT0: 0, joinAttempt: 0,
  isHost: false, hostId: null, term: 0,
  /* 경기 상태 */
  phase: 'lobby',            // lobby | count | playing | over
  players: [], lastSeen: {},
  pieces: [],                // {id, kind, team, owner, ch, x, y, vx, vy, r, mass, alive, coolUntil, lastHitBy, deadSeq}
  winner: null, mvp: null,
  /* 카운트다운 */
  cdT0: 0, cdShown: '',
  /* 네트워크 */
  seen: new Set(), seenQ: [], midN: 0,
  /* 보기/연출 */
  fx: [], fxLog: [], snaps: [], disp: new Map(), trails: new Map(), hitCd: new Map(),
  localCool: new Map(), fastSnapUntil: 0, lastSnapAt: 0,
  lay: null, dpr: 1, shake: null, lastFlick: null,
  resultKey: '', resultSoundKey: '', lastStripHTML: '', lastHint: '', lastCapSig: '',
  lastTrayPopAt: 0
};
const HOST = { lastTick: 0, cdEnd: 0, fallN: 0, snapSeq: 0, botAt: 0, takeoverTimer: null, lastStateBeat: 0 };
const NET = { room: null, topic: null, clients: new Map(), token: 0 };
const JOIN = { helloTimer: null, rehello: null };

/* ---------- DOM refs ---------- */
const scrHome = $('scr-home'), scrJoin = $('scr-join'), scrLobby = $('scr-lobby'), scrGame = $('scr-game');
const homePick = $('homePick'), homeRoom = $('homeRoom');
const gameList = $('gameList'), pickedCard = $('pickedCard');
const nameInput = $('nameInput'), loginForm = $('loginForm');
const joinErr = $('joinErr'), joinBtn = $('joinBtn'), joinStatus = $('joinStatus'), joinStatusText = $('joinStatusText'), joinCancelBtn = $('joinCancelBtn');
const joinCodeTiles = $('joinCodeTiles'), joinLinkText = $('joinLinkText'), joinKicker = $('joinKicker'), joinCodeHint = $('joinCodeHint'), loginTitle = $('loginTitle');
const lobbyCodeTiles = $('lobbyCodeTiles'), lobbyLink = $('lobbyLink'), rosterCount = $('rosterCount');
const teamBlueList = $('teamBlueList'), teamRedList = $('teamRedList'), teamBlueN = $('teamBlueN'), teamRedN = $('teamRedN');
const lobbyActions = $('lobbyActions'), lobbyGameBanner = $('lobbyGameBanner');
const cv = $('board'), cctx = cv.getContext('2d'), boardWrap = $('boardWrap');
const hudBlue = $('hudBlue'), hudRed = $('hudRed'), hudPhase = $('hudPhase'), cntBlue = $('cntBlue'), cntRed = $('cntRed');
const trayRedList = $('trayRedList'), trayBlueList = $('trayBlueList'), trayRedN = $('trayRedN'), trayBlueN = $('trayBlueN');
const countdown = $('countdown'), cdNum = $('cdNum'), cdSub = $('cdSub'), spectateTag = $('spectateTag'), hintBar = $('hintBar');
const scoreStrip = $('scoreStrip');
const resultOverlay = $('resultOverlay'), resultKicker = $('resultKicker'), resultWinner = $('resultWinner'), resultSub = $('resultSub');
const mvpCard = $('mvpCard'), rankList = $('rankList'), rematchBtn = $('rematchBtn'), resultShareBtn = $('resultShareBtn'), resultHint = $('resultHint');
const netPill = $('netPill'), netPillTxt = $('netPillTxt'), roomPill = $('roomPill');
const toastEl = $('toast'), copyModal = $('copyModal'), copyModalText = $('copyModalText');

/* ---------- small utilities ---------- */
let toastTimer = null, miniToastAt = 0;
function toast(msg, ms) {
  toastEl.textContent = msg; toastEl.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { toastEl.hidden = true; }, ms || 2400);
}
function miniToast(msg, ms) {
  const now = performance.now(); if (now - miniToastAt < 700) return; miniToastAt = now;
  toast(msg, ms || 1100);
}
function vibrate(ms) {
  try {
    const BR = bridge();
    if (BR && typeof BR.vibrate === 'function') {
      BR.vibrate(typeof ms === 'number' ? String(ms) : JSON.stringify(ms));
      return;
    }
    if (navigator.vibrate) navigator.vibrate(ms);
  } catch (e) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e2) {} }
}
function shakeEl(el) { if (!el) return; el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); }
function findP(id) { for (const p of S.players) if (p.id === id) return p; return null; }
function meP() { return findP(S.myId); }
function activePlayers() { return S.players.filter(p => !p.left && p.inM !== false); }
function pieceById(id) { for (const pc of S.pieces) if (pc.id === id) return pc; return null; }
function teamAlive(team) { let n = 0; for (const pc of S.pieces) if (pc.alive && pc.team === team) n++; return n; }
function codeTilesHTML(code) { return Array.from(code || '').map(ch => `<span class="code-tile">${esc(ch)}</span>`).join(''); }
function isNativeApp() { return !!(window.LuckyBridge || window.AlkkagiBridge) || location.hostname === 'appassets.androidplatform.net'; }
function shareLink() {
  const base = isNativeApp() ? PUBLIC_URL : (location.origin + location.pathname);
  return base + '?room=' + (S.room || '');
}
function shareText() {
  return `⚔️ 실시간 팀 알까기 같이 하자!\n청팀(楚) vs 적팀(漢) — 턴 없이 실시간으로 장기말을 쳐서 상대 말을 모두 장기판 밖으로!\n방 코드: ${S.room}`;
}

/* ---------- bridge / host flag (localStorage 2시간 백업) ---------- */
function bridge() { return window.LuckyBridge || window.AlkkagiBridge || null; }
const HOST_FLAG_TTL = 2 * 60 * 60 * 1000;
function saveHostFlag(room) {
  try { sessionStorage.setItem('alkkagi.host.' + room, '1'); } catch (e) {}
  try { localStorage.setItem('alkkagi.host.' + room, JSON.stringify({ room, ts: Date.now() })); } catch (e) {}
}
function readHostFlag(room) {
  try { if (sessionStorage.getItem('alkkagi.host.' + room) === '1') return true; } catch (e) {}
  try {
    const raw = localStorage.getItem('alkkagi.host.' + room);
    if (raw) {
      let obj = null;
      try { obj = JSON.parse(raw); } catch (e) { obj = raw === '1' ? { room, ts: Date.now() } : null; }
      if (obj && obj.room === room && Date.now() - (+obj.ts || 0) < HOST_FLAG_TTL) return true;
      localStorage.removeItem('alkkagi.host.' + room);
    }
  } catch (e) {}
  return false;
}
function clearHostFlag(room) {
  if (!room) return;
  try { sessionStorage.removeItem('alkkagi.host.' + room); } catch (e) {}
  try { localStorage.removeItem('alkkagi.host.' + room); } catch (e) {}
}

/* ---------- sound (WebAudio, first gesture unlock) ---------- */
const Sound = (() => {
  let ctx = null, noiseBuf = null;
  function ensure() {
    try {
      if (!ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; ctx = new AC(); }
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return ctx;
    } catch (e) { return null; }
  }
  function tone(f0, f1, dur, type, gain, delay) {
    const c = ensure(); if (!c) return;
    try {
      const t0 = c.currentTime + (delay || 0);
      const o = c.createOscillator(), g = c.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(f0, t0);
      if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain || 0.08), t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(c.destination);
      o.start(t0); o.stop(t0 + dur + 0.04);
    } catch (e) {}
  }
  function noise(dur, gain, freq, q, delay) {
    const c = ensure(); if (!c) return;
    try {
      if (!noiseBuf) {
        const len = Math.floor(c.sampleRate * 0.4);
        noiseBuf = c.createBuffer(1, len, c.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      }
      const t0 = c.currentTime + (delay || 0);
      const src = c.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
      const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.setValueAtTime(freq || 1200, t0); f.Q.value = q || 1;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain || 0.06), t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(f); f.connect(g); g.connect(c.destination);
      src.start(t0); src.stop(t0 + dur + 0.04);
    } catch (e) {}
  }
  return {
    ensure, tone, noise,
    /* 발사 "휙!" */
    flick(p) { p = p == null ? 0.5 : p; noise(0.14, 0.07 + 0.10 * p, 700 + 700 * p, 0.9); tone(480 + 240 * p, 130, 0.12, 'sawtooth', 0.022 + 0.028 * p); },
    /* 장기말 충돌 "딱!/깡!" */
    clack(p) {
      p = p == null ? 0.5 : p;
      tone(1050 + 520 * p, 420, 0.05, 'square', 0.038 + 0.055 * p);
      tone(215 + 95 * p, 105, 0.10, 'triangle', 0.055 + 0.075 * p);
      tone(1800, 1050, 0.035, 'sawtooth', 0.016 + 0.032 * p);
      noise(0.045, 0.04 + 0.065 * p, 1600 + 900 * p, 1.3);
    },
    /* 포로 낙하 "뚝!" */
    thud() { tone(150, 48, 0.3, 'sine', 0.13); tone(92, 32, 0.3, 'triangle', 0.08); tone(420, 115, 0.11, 'square', 0.038); noise(0.09, 0.065, 210, 0.7); },
    pop() { tone(620 + Math.random() * 140, 320, 0.07, 'sine', 0.085); },
    tray() { tone(240, 120, 0.06, 'triangle', 0.07); noise(0.035, 0.04, 800, 1); },
    tick() { tone(660, 660, 0.07, 'triangle', 0.095); },
    go() { tone(880, 1320, 0.22, 'triangle', 0.12); tone(660, 990, 0.16, 'square', 0.04, 0.05); },
    win() { [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => tone(f, f, 0.18, 'triangle', 0.1, i * 0.1)); },
    lose() { [440, 392, 330, 262].forEach((f, i) => tone(f, f, 0.2, 'triangle', 0.085, i * 0.13)); },
    join() { tone(520, 780, 0.12, 'sine', 0.09); },
    ready(on) { if (on) { tone(700, 940, 0.1, 'sine', 0.09); tone(940, 1180, 0.1, 'sine', 0.08, 0.08); } else tone(520, 390, 0.09, 'sine', 0.07); },
    team() { tone(540, 760, 0.1, 'sine', 0.08); }
  };
})();
document.addEventListener('pointerdown', () => Sound.ensure(), { passive: true });

/* ============================================================
   SCREENS / UI
   ============================================================ */
function showScreen(name) {
  S.screen = name;
  try { const BR = bridge(); if (BR && typeof BR.setScreen === 'function') BR.setScreen(name); } catch (e) {}
  scrHome.hidden = name !== 'home';
  scrJoin.hidden = name !== 'join';
  scrLobby.hidden = name !== 'lobby';
  scrGame.hidden = name !== 'game';
  if (name === 'game') requestAnimationFrame(() => { resizeGame(); });
  try { window.scrollTo(0, 0); } catch (e) {}
}
function updateNetPill() {
  let ok = 0;
  for (const rec of NET.clients.values()) if (rec.ok) ok++;
  netPill.classList.remove('on', 'mid', 'off');
  if (S.solo) { netPill.hidden = true; roomPill.hidden = false; roomPill.textContent = '혼자 테스트'; return; }
  if (!NET.room) { netPill.hidden = true; }
  else {
    netPill.hidden = false;
    if (ok > 0) { netPill.classList.add('on'); netPillTxt.textContent = '연결됨'; }
    else { netPill.classList.add('mid'); netPillTxt.textContent = '연결 중…'; }
  }
  roomPill.hidden = !S.room;
  roomPill.textContent = S.room ? '방 ' + S.room : '';
}

/* ---------- HOME ---------- */
function renderGameList() {
  gameList.innerHTML = GAMES.map(g => `
    <button class="game-card card ${g.available ? '' : 'soon'}" data-gid="${esc(g.id)}" type="button" ${g.available ? '' : 'disabled'}>
      <div class="game-emoji"><i>楚</i><b>漢</b></div>
      <div class="game-info">
        <div class="game-title">${esc(g.title)}</div>
        <div class="game-desc">${esc(g.desc)}</div>
        <div class="game-tag">${esc(g.tag)}</div>
      </div>
      <div class="game-arrow">›</div>
    </button>`).join('');
  gameList.onclick = (e) => {
    const btn = e.target.closest('.game-card'); if (!btn || btn.disabled) return;
    Sound.ensure(); Sound.pop(); pickGame(btn.dataset.gid);
  };
}
function pickGame(gid) {
  S.pickedGame = gid;
  const g = GAMES.find(x => x.id === gid); if (!g) return;
  pickedCard.innerHTML = `
    <div class="game-emoji"><i>楚</i><b>漢</b></div>
    <div class="game-info">
      <div class="game-title">${esc(g.title)}</div>
      <div class="game-desc">${esc(g.desc)}</div>
    </div>`;
  homePick.hidden = true; homeRoom.hidden = false; S.sub = 'room';
}
function goHomePick() {
  homePick.hidden = false; homeRoom.hidden = true; S.sub = 'pick';
}
function genCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let c = ''; for (let i = 0; i < 4; i++) c += A[Math.floor(Math.random() * A.length)];
  return c;
}
function readCodeInput(input, errEl) {
  const val = String(input.value || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  input.value = val;
  if (!/^[A-Z]{4}$/.test(val)) {
    errEl.textContent = '방 코드는 영문 4글자예요 (예: ABCD)';
    errEl.hidden = false; shakeEl(input); return null;
  }
  errEl.hidden = true; return val;
}
function makeRoom() {
  Sound.ensure(); Sound.ready(true); vibrate(15);
  enterRoom(genCode(), { asCreator: true });
}

/* ============================================================
   PLAYERS / MATCH FLOW
   ============================================================ */
function newPlayerObj(id, name, seat, team, opts) {
  opts = opts || {};
  return { id, name, team: normTeam(team), ready: !!opts.ready, seat, left: false, bot: !!opts.bot, inM: opts.inM !== false, captures: 0, joinedAt: Date.now(), botAt: 0 };
}

/* 1인 테스트: 나는 청팀(楚), AI 봇이 적팀(漢) */
function startSolo() {
  Sound.ensure(); Sound.ready(true); vibrate(15);
  if (NET.room) netDisconnect();
  resetRoomState();
  try { history.replaceState(null, '', location.pathname); } catch (e) {}
  S.solo = true; S.creator = false;
  S.isHost = true; S.hostId = S.myId; S.term = 1;
  S.joined = true; S.joinPending = false;
  S.myName = normalizeName(S.profile && S.profile.name) || '나';
  S.players = [
    newPlayerObj(S.myId, S.myName, 0, 'blue', { ready: true, inM: true }),
    newPlayerObj('bot-red', 'AI 봇', 1, 'red', { ready: true, bot: true, inM: true })
  ];
  S.lastSeen[S.myId] = performance.now();
  updateNetPill();
  hostBeginMatch();
}

/* 새 판 준비(로비/솔로 공용): 포로 초기화 → 카운트다운 시작 */
function hostBeginMatch() {
  if (!S.isHost) return;
  for (const p of S.players) { if (!p.left) { p.captures = 0; p.inM = true; } }
  S.winner = null; S.mvp = null;
  hostStartCountdown();
}

function hostBuildPieces() {
  const list = [];
  for (const team of ['blue', 'red']) {
    const ps = activePlayers().filter(p => p.team === team).sort((a, b) => a.seat - b.seat);
    if (!ps.length) continue;
    const deal = DEALS[Math.min(7, ps.length)];
    for (let j = 0; j < ps.length && j < deal.length; j++) {
      const owner = ps[j];
      for (const ti of deal[j]) {
        const tpl = PIECE_TPL[ti];
        const kd = KINDS[tpl.kind];
        const pos = tpl.pos[team];
        list.push({
          id: (team === 'blue' ? 'b' : 'r') + tpl.idx,
          kind: tpl.kind, team, owner: owner.id, ch: teamChar(team, tpl.kind),
          x: colX(pos[0]), y: rowY(pos[1]), vx: 0, vy: 0, r: kd.r, mass: kd.mass,
          alive: true, coolUntil: 0, coolMs: 0, coolAt: 0, lastHitBy: null, deadSeq: 0
        });
      }
    }
  }
  S.pieces = list;
}

function hostStartCountdown() {
  if (!S.isHost) return;
  const now = performance.now();
  hostBuildPieces();
  S.phase = 'count'; S.cdEnd = now + CD_TOTAL; S.cdT0 = now; S.cdShown = '';
  S.winner = null; S.mvp = null;
  HOST.cdEnd = S.cdEnd; HOST.lastTick = 0; HOST.fallN = 0; HOST.snapSeq = 0; HOST.botAt = 0;
  for (const p of S.players) if (p.bot) p.botAt = 0;
  S.snaps = []; S.fastSnapUntil = 0; S.lastSnapAt = 0; S.localCool = new Map();
  clearViewFx(); S.resultKey = ''; S.resultSoundKey = ''; S.lastStripHTML = ''; S.lastHint = '';
  gest = null;
  bcastState(); syncScreenFromPhase(); onRosterChanged();
  Sound.ensure();
}

function hostBeginPlay() {
  if (!S.isHost || S.phase !== 'count') return;
  const now = performance.now();
  S.phase = 'playing';
  HOST.lastTick = now; HOST.snapSeq = 0;
  HOST.botAt = 0;
  /* 모든 봇(혼자 테스트 AI 봇 + 로비에서 추가한 봇)의 첫 발사 예약: 0.6~1.1초 */
  for (const p of S.players) {
    if (p.bot && !p.left && p.inM !== false) p.botAt = now + BOT_GAP_MIN + Math.random() * (BOT_GAP_MAX - BOT_GAP_MIN);
  }
  S.snaps = [];
  bcastState(); syncScreenFromPhase(); onRosterChanged();
  fxBroadcast({ k: 'go' }, false);
  Sound.ensure(); vibrate(24);
}

/* 결과 → 한 판 더: 멀티는 로비로, 솔로는 바로 새 카운트다운 */
function doRematch() {
  if (S.phase !== 'over') return;
  Sound.ensure();
  if (S.solo) { if (S.isHost) hostBeginMatch(); return; }
  if (S.isHost) hostRematchToLobby();
  else netSend({ t: 'rematch', id: S.myId });
}
function hostRematchToLobby() {
  if (!S.isHost || S.phase !== 'over') return;
  S.phase = 'lobby'; S.winner = null; S.mvp = null;
  S.pieces = []; S.snaps = []; S.winner = null;
  clearViewFx();
  S.resultKey = ''; S.resultSoundKey = ''; S.lastStripHTML = ''; S.lastHint = ''; S.lastCapSig = '';
  S.players = S.players.filter(p => !p.left);
  for (const p of S.players) { p.captures = 0; p.inM = true; p.ready = (p.id === S.hostId) || !!p.bot; p.botAt = 0; }
  S.players.sort((a, b) => a.seat - b.seat);
  bcastState(); syncScreenFromPhase(); onRosterChanged();
  Sound.ready(true);
}

/* ============================================================
   HOST PHYSICS — 실시간 동시 알까기 (authoritative)
   ============================================================ */
function hostApplyFlick(pid, pieceId, vx, vy) {
  if (!S.isHost || S.phase !== 'playing') return false;
  const pc = pieceById(pieceId);
  if (!pc || !pc.alive) return false;
  if (pc.owner !== pid) return false;
  const now = performance.now();
  if (now < (pc.coolUntil || 0)) return false;
  let sp = Math.hypot(vx, vy);
  if (!(sp > 8)) return false;
  if (sp > MAX_V) { vx *= MAX_V / sp; vy *= MAX_V / sp; sp = MAX_V; }
  pc.vx = vx; pc.vy = vy; pc.coolUntil = now + COOL_MS; pc.lastHitBy = null;
  const p = clamp((sp - MIN_V) / (MAX_V - MIN_V), 0, 1);
  S.lastFlick = { pid, id: pieceId, vx: r1(vx), vy: r1(vy), p: r2(p), t: now };
  fxBroadcast({ k: 'flick', id: pieceId, pid, x: r1(pc.x), y: r1(pc.y), p: r2(p) }, false);
  return true;
}
function hostOnFlick(msg) {
  if (!S.isHost || S.phase !== 'playing') return;
  if (!msg || !msg.id || !msg.pc) return;
  const vx = clamp(+msg.vx || 0, -MAX_V * 1.3, MAX_V * 1.3);
  const vy = clamp(+msg.vy || 0, -MAX_V * 1.3, MAX_V * 1.3);
  /* 네트워크 지연으로 손님 쿨타임이 아주 살짝 남아 있으면 관용(120ms 이내) */
  const pc = pieceById(msg.pc);
  const now = performance.now();
  if (pc && now < (pc.coolUntil || 0)) {
    if ((pc.coolUntil || 0) - now > 140) return;
    pc.coolUntil = 0;
  }
  hostApplyFlick(msg.id, msg.pc, vx, vy);
}

function fallPiece(pc, now) {
  if (!pc.alive) return;
  pc.alive = false; pc.vx = 0; pc.vy = 0;
  pc.deadSeq = ++HOST.fallN;
  const rawX = pc.x, rawY = pc.y;
  let captor = null;
  if (pc.lastHitBy) {
    const cp = findP(pc.lastHitBy);
    if (cp && cp.team !== pc.team) {
      captor = cp; cp.captures = (cp.captures || 0) + 1;
    }
  }
  S.fastSnapUntil = now + 480;
  fxBroadcast({ k: 'fall', id: pc.id, x: r1(rawX), y: r1(rawY), team: pc.team, ch: pc.ch, kd: pc.kind, by: captor ? captor.id : '' }, false);
}

function stepPhysics(dt, now) {
  const arr = S.pieces;
  const sub = Math.max(1, Math.ceil(dt / 0.008)); const h = dt / sub;
  for (let s = 0; s < sub; s++) {
    for (const pc of arr) {
      if (!pc.alive) continue;
      const sp = Math.hypot(pc.vx, pc.vy);
      if (sp <= STOP_V) { pc.vx = 0; pc.vy = 0; continue; }
      const ns = sp - DECEL * h;
      if (ns <= STOP_V) { pc.vx = 0; pc.vy = 0; continue; }
      const k = ns / sp; pc.vx *= k; pc.vy *= k;
      pc.x += pc.vx * h; pc.y += pc.vy * h;
      if (pc.x < 0 || pc.x > W || pc.y < 0 || pc.y > H) fallPiece(pc, now);
    }
    for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) {
      const a = arr[i], b = arr[j];
      if (!a.alive || !b.alive) continue;
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), min = a.r + b.r;
      if (d < min && d > 1e-6) {
        const nx = dx / d, ny = dy / d, ov = min - d;
        const wa = b.mass / (a.mass + b.mass), wb = a.mass / (a.mass + b.mass);
        a.x -= nx * ov * wa; a.y -= ny * ov * wa; b.x += nx * ov * wb; b.y += ny * ov * wb;
        const rv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (rv < 0) {
          const jm = -(1 + REST) * rv / (1 / a.mass + 1 / b.mass);
          a.vx -= jm * nx / a.mass; a.vy -= jm * ny / a.mass;
          b.vx += jm * nx / b.mass; b.vy += jm * ny / b.mass;
          /* 포로 귀속: 적팀끼리의 충돌은 서로의 소유자에게, 같은 팀 연쇄는 마지막 적 공격자를 이어받는다 */
          if (a.team !== b.team) { a.lastHitBy = b.owner; b.lastHitBy = a.owner; }
          else {
            if (!a.lastHitBy && b.lastHitBy) a.lastHitBy = b.lastHitBy;
            if (!b.lastHitBy && a.lastHitBy) b.lastHitBy = a.lastHitBy;
          }
          const key = a.id < b.id ? a.id + '|' + b.id : b.id + '|' + a.id;
          const last = S.hitCd.get(key) || 0;
          if (now - last > 140 && Math.abs(rv) > 6) {
            S.hitCd.set(key, now);
            const p = clamp(Math.abs(rv) / 150, 0.14, 1);
            fxBroadcast({ k: 'hit', x: r1((a.x + b.x) / 2), y: r1((a.y + b.y) / 2), a: a.owner, b: b.owner, ta: a.team, tb: b.team, p: r2(p) }, false);
          }
        }
      }
    }
  }
}

function checkVictory(now) {
  if (!S.isHost || S.phase !== 'playing') return false;
  const b = teamAlive('blue'), r = teamAlive('red');
  if (b > 0 && r > 0) return false;
  endMatch(b > 0 ? 'blue' : r > 0 ? 'red' : 'draw', now);
  return true;
}

function endMatch(winner, now) {
  if (S.phase === 'over') return;
  S.phase = 'over'; S.winner = winner;
  for (const pc of S.pieces) { pc.vx = 0; pc.vy = 0; }
  HOST.botAt = 0;
  for (const p of S.players) if (p.bot) p.botAt = 0;
  /* MVP: 최다 포로 획득자 (동률 → 승리 팀 우선 → 좌석 순) */
  let best = null;
  const ps = S.players.filter(p => !p.left);
  for (const p of ps) {
    if (!best) { best = p; continue; }
    const pa = p.captures || 0, pb = best.captures || 0;
    if (pa > pb) best = p;
    else if (pa === pb) {
      const paW = p.team === winner ? 0 : 1, pbW = best.team === winner ? 0 : 1;
      if (paW < pbW || (paW === pbW && p.seat < best.seat)) best = p;
    }
  }
  S.mvp = best ? best.id : null;
  S.fastSnapUntil = 0;
  bcastState(); syncScreenFromPhase(); onRosterChanged();
  Sound.ensure();
}

function simTick(now) {
  if (!S.isHost) return;
  if (S.phase === 'count') {
    if (now >= HOST.cdEnd) hostBeginPlay();
    return;
  }
  if (S.phase !== 'playing') return;
  hostBotsTick(now);
  let dt = HOST.lastTick ? (now - HOST.lastTick) / 1000 : 0;
  HOST.lastTick = now;
  if (!(dt > 0)) return;
  dt = Math.min(0.05, dt);
  stepPhysics(dt, now);
  checkVictory(now);
}

/* ---------- AI 봇 (혼자 테스트 AI 봇 + 로비에서 추가한 봇 — 방장이 시뮬레이션) ---------- */
function rayToEdge(x, y, ux, uy) {
  let t = 1e9;
  if (ux > 1e-6) t = Math.min(t, (W - x) / ux); else if (ux < -1e-6) t = Math.min(t, (0 - x) / ux);
  if (uy > 1e-6) t = Math.min(t, (H - y) / uy); else if (uy < -1e-6) t = Math.min(t, (0 - y) / uy);
  return Math.max(0, t);
}
/* 봇 하나가 자기 말만 골라 상대 말을 절벽 밖으로 보내는 방향·세기로 한 번 발사 */
function hostBotFire(bot, now) {
  const mine = S.pieces.filter(pc => pc.alive && pc.owner === bot.id && now >= (pc.coolUntil || 0));
  const foes = S.pieces.filter(pc => pc.alive && pc.team !== bot.team);
  if (!mine.length || !foes.length) return false;
  let pick = null, pickTx = 0, pickTy = 0, pickV = 0;
  for (const pc of mine) {
    for (const f of foes) {
      const dx = f.x - pc.x, dy = f.y - pc.y, L = Math.hypot(dx, dy);
      if (L < 0.5) continue;
      const ux = dx / L, uy = dy / L;
      const esc = rayToEdge(f.x, f.y, ux, uy) + 2.5;
      const vImp = Math.sqrt(2 * DECEL * esc) * (pc.mass + f.mass) / ((1 + REST) * pc.mass);
      const v0 = Math.sqrt(vImp * vImp + 2 * DECEL * L);
      const score = v0 + Math.random() * 30;
      if (!pick || score < pickV) { pick = pc; pickTx = f.x; pickTy = f.y; pickV = score; }
    }
  }
  if (!pick) return false;
  const dx = pickTx - pick.x, dy = pickTy - pick.y, L = Math.hypot(dx, dy) || 1;
  const ang = Math.atan2(dy, dx) + (Math.random() - 0.5) * 0.17; /* 조준 오차 ±0.085rad */
  let v = Math.min(MAX_V, pickV <= MAX_V ? pickV * (0.72 + Math.random() * 0.28) : MAX_V * (0.82 + Math.random() * 0.14));
  v = Math.max(42, v);
  return hostApplyFlick(bot.id, pick.id, Math.cos(ang) * v, Math.sin(ang) * v);
}
/* 모든 봇이 각자 0.6~1.1초 간격으로 발사 (개별 말 쿨타임 0.7초는 hostApplyFlick이 검증) */
function hostBotsTick(now) {
  if (!S.isHost || S.phase !== 'playing') return;
  if (HOST.botAt > 9e14) return; // 테스트용 봇 일시정지 훅 (구 solo_flow 호환)
  for (const bot of S.players) {
    if (!bot.bot || bot.left || bot.inM === false) continue;
    if (!bot.botAt) bot.botAt = now + BOT_GAP_MIN + Math.random() * (BOT_GAP_MAX - BOT_GAP_MIN);
    if (now < bot.botAt) continue;
    bot.botAt = now + BOT_GAP_MIN + Math.random() * (BOT_GAP_MAX - BOT_GAP_MIN);
    hostBotFire(bot, now);
  }
}

/* ============================================================
   JOIN
   ============================================================ */
function showJoinErr(msg) {
  if (msg) { joinErr.textContent = msg; joinErr.hidden = false; shakeEl(nameInput); } else { joinErr.hidden = true; }
}
function showJoinStatus(on, txt) {
  joinStatus.hidden = !on;
  if (txt) joinStatusText.textContent = txt;
}
function setJoinStatusText(txt) { joinStatusText.textContent = txt; }
function renderJoin() {
  if (!S.room) return;
  joinCodeTiles.innerHTML = codeTilesHTML(S.room);
  joinLinkText.textContent = shareLink().replace(/^https?:\/\//, '');
  if (S.creator) {
    joinKicker.textContent = '방이 만들어졌어요! 🎉';
    joinCodeHint.textContent = '위 링크를 카톡으로 뿌리고, 아래에 방장 이름을 넣어 주세요';
    loginTitle.textContent = '방장 이름 정하기';
    joinBtn.textContent = '방장으로 입장 👑';
  } else {
    joinKicker.textContent = '초대받은 방';
    joinCodeHint.textContent = '방 코드가 맞는지 확인해 주세요';
    loginTitle.textContent = '내 이름으로 입장하기';
    joinBtn.textContent = '입장하기';
  }
  nameInput.value = S.myName || '';
  joinErr.hidden = true; showJoinStatus(false);
  joinBtn.disabled = false; joinCancelBtn.hidden = true;
  const jh = $('joinHostHint'); if (jh) jh.hidden = !S.creator;
}
function startJoin() {
  S.joinPending = true; joinBtn.disabled = true; joinErr.hidden = true;
  showJoinStatus(true, '입장하는 중…'); joinCancelBtn.hidden = false;
  if (NET.room !== S.room) netConnect(S.room);
  if (S.creator) { creatorJoin(); return; }
  S.joinT0 = performance.now();
  S.joinAttempt = (S.joinAttempt || 0) + 1;
  const attempt = S.joinAttempt;
  clearInterval(JOIN.helloTimer);
  const sendHello = () => netSend({ t: 'hello', id: S.myId, name: S.myName, joinedAt: S.joinedAt, a: attempt });
  sendHello();
  JOIN.helloTimer = setInterval(() => {
    if (!S.joinPending) return;
    sendHello();
    const el = performance.now() - S.joinT0;
    if (el < 2500) setJoinStatusText('입장하는 중…');
    else if (el < 8000) setJoinStatusText('방장이 들어오기를 기다리는 중…');
    else setJoinStatusText('방장이 아직 없어요. 방장이 들어오면 자동 입장돼요!');
  }, 600);
}
function cancelJoin() {
  clearInterval(JOIN.helloTimer); JOIN.helloTimer = null;
  S.joinPending = false; joinBtn.disabled = false; showJoinStatus(false); joinCancelBtn.hidden = true;
}
function joinSuccess() {
  clearInterval(JOIN.helloTimer); JOIN.helloTimer = null;
  S.joinPending = false; S.joined = true;
  const me = meP(); if (me) { S.myName = me.name; }
  saveProfile({ name: S.myName });
  showJoinStatus(false); joinCancelBtn.hidden = true; joinBtn.disabled = false;
  Sound.join(); vibrate(15);
  netSend({ t: 'beat', id: S.myId, n: S.myName });
}
function creatorJoin() {
  clearInterval(JOIN.helloTimer); JOIN.helloTimer = null;
  S.isHost = true; S.hostId = S.myId; S.term = 1; S.phase = 'lobby';
  S.players = [newPlayerObj(S.myId, S.myName, 0, 'blue', { ready: true, inM: true })];
  S.joined = true; S.joinPending = false; S.joinT0 = 0;
  S.lastSeen[S.myId] = performance.now();
  saveProfile({ name: S.myName });
  showJoinStatus(false); joinCancelBtn.hidden = true; joinBtn.disabled = false;
  bcastState();
  netSend({ t: 'beat', id: S.myId, n: S.myName });
  Sound.join(); vibrate(15);
  syncScreenFromPhase();
}
function enterRoom(room, opts) {
  opts = opts || {};
  resetRoomState();
  room = String(room || '').toUpperCase();
  S.room = room;
  let creator = !!opts.asCreator;
  if (opts.asCreator) saveHostFlag(room);
  else creator = readHostFlag(room);
  S.creator = creator;
  S.myName = normalizeName((S.profile && S.profile.name) || '');
  if (!opts.fromLoad) { try { history.replaceState(null, '', location.pathname + '?room=' + room); } catch (e) {} }
  showScreen('join');
  renderJoin();
  netConnect(room);
  updateNetPill();
}
function leaveRoom() {
  const token = NET.token;
  clearHostFlag(S.room);
  try {
    if (S.joined || S.joinPending) {
      netSend({ t: 'bye', id: S.myId });
      if (S.isHost && S.joined) {
        const succ = pickSuccessor();
        if (succ) {
          const st = buildState();
          st.host = succ.id; st.term = S.term + 1;
          st.players.forEach(q => { if (q.id === S.myId) q.l = 1; });
          netSend(st);
        }
      }
    }
  } catch (e) {}
  resetRoomState();
  try { history.replaceState(null, '', location.pathname); } catch (e) {}
  showScreen('home'); goHomePick(); updateNetPill();
  setTimeout(() => { if (NET.token === token) netDisconnect(); }, 220);
}
function pickSuccessor() {
  const now = performance.now();
  return S.players.filter(p => p.id !== S.myId && !p.left && !p.bot && (now - (S.lastSeen[p.id] || 0)) < 6000).sort((a, b) => a.seat - b.seat)[0] || null;
}

/* ============================================================
   LOBBY (팀 나누기 + 레디)
   ============================================================ */
function renderLobby() {
  if (!S.room) return;
  lobbyCodeTiles.innerHTML = codeTilesHTML(S.room);
  lobbyLink.textContent = shareLink().replace(/^https?:\/\//, '');
  const list = S.players.filter(p => !p.left).sort((a, b) => a.seat - b.seat);
  const botN = list.filter(p => p.bot).length;
  rosterCount.textContent = botN ? `${list.length}/${MAX_PLAYERS} · 봇 ${botN}` : `${list.length}/${MAX_PLAYERS}`;
  const inLobby = S.phase === 'lobby';
  const blue = list.filter(p => p.team === 'blue'), red = list.filter(p => p.team === 'red');
  teamBlueN.textContent = blue.length; teamRedN.textContent = red.length;
  const rowHTML = p => {
    const isMe = p.id === S.myId;
    let badge = '', delBtn = '';
    if (p.bot) {
      badge = '<span class="tm-b bot">자동 레디 ✓</span>';
      if (S.isHost && inLobby) delBtn = `<button type="button" class="bot-del" data-del="${esc(p.id)}" aria-label="${esc(p.name)} 제거" title="봇 제거">✕</button>`;
    } else if (p.id === S.hostId) badge = '<span class="tm-b host">👑</span>';
    else if (inLobby) badge = p.ready ? '<span class="tm-b ready">레디 ✓</span>' : '<span class="tm-b wait">대기</span>';
    return `<div class="tm-row ${isMe ? 'me' : ''}${p.bot ? ' bot' : ''}" data-pid="${esc(p.id)}">
      <span class="tm-name">${esc(p.name)}${isMe && p.name !== '나' ? '<em>나</em>' : ''}</span>${badge}${delBtn}
    </div>`;
  };
  teamBlueList.innerHTML = blue.map(rowHTML).join('') || '<div class="team-empty">아직 청팀이 없어요</div>';
  teamRedList.innerHTML = red.map(rowHTML).join('') || '<div class="team-empty">아직 적팀이 없어요</div>';
  /* 방장 전용 봇 추가 버튼 (청팀/적팀 각 팀 카드 안) */
  const canBot = S.isHost && inLobby && !S.solo;
  const addB = $('addBotBlue'), addR = $('addBotRed');
  if (addB) {
    addB.hidden = !canBot; addB.disabled = blue.length >= TEAM_MAX;
    addB.textContent = blue.length >= TEAM_MAX ? `청팀 정원 ${TEAM_MAX}/${TEAM_MAX}` : '+ 청팀 봇';
  }
  if (addR) {
    addR.hidden = !canBot; addR.disabled = red.length >= TEAM_MAX;
    addR.textContent = red.length >= TEAM_MAX ? `적팀 정원 ${TEAM_MAX}/${TEAM_MAX}` : '+ 적팀 봇';
  }
  lobbyGameBanner.hidden = S.phase === 'lobby';
  const lh = $('lobbyHostHint'); if (lh) lh.hidden = !S.isHost;
  renderLobbyActions();
}
/* ---------- 로비 봇 추가/제거 (방장 전용 · 사람+봇 혼합 멀티) ---------- */
function hostAddBot(team) {
  if (!S.isHost || S.phase !== 'lobby' || S.solo) return false;
  team = normTeam(team);
  const list = S.players.filter(p => !p.left);
  const cnt = list.filter(p => p.team === team).length;
  if (cnt >= TEAM_MAX) { toast(`${team === 'blue' ? '청팀' : '적팀'}은 최대 ${TEAM_MAX}명(7말)까지예요`); return false; }
  let k = 1; while (list.some(p => p.id === `bot-${team[0]}-${k}`)) k++;
  const prefix = team === 'blue' ? '청봇' : '적봇';
  let nm = 1; while (list.some(p => normKey(p.name) === normKey(prefix + nm))) nm++;
  const seat = S.players.reduce((m, p) => Math.max(m, p.seat), -1) + 1;
  const bot = newPlayerObj(`bot-${team[0]}-${k}`, prefix + nm, seat, team, { ready: true, bot: true, inM: true });
  S.players.push(bot);
  Sound.pop(0.6); vibrate(10);
  bcastState(); onRosterChanged();
  toast(`${bot.name} 추가 · 자동 레디 ✓`, 1400);
  return true;
}
function hostRemoveBot(id) {
  if (!S.isHost || S.phase !== 'lobby' || S.solo) return false;
  const p = findP(id);
  if (!p || !p.bot) return false;
  Sound.pop(0.4); vibrate(8);
  hostRemovePlayer(id);
  toast(`${p.name} 제거`, 1200);
  return true;
}
function renderLobbyActions() {
  const me = meP();
  if (S.phase !== 'lobby' || !me) {
    lobbyActions.innerHTML = `<div class="lobby-hint">🎮 지금 경기가 진행 중이에요. 끝나고 새 판을 시작하면 함께 할 수 있어요!</div>`;
    return;
  }
  const list = S.players.filter(p => !p.left);
  const bN = list.filter(p => p.team === 'blue').length, rN = list.filter(p => p.team === 'red').length;
  const teamHTML = `<div class="team-pick" role="group" aria-label="팀 선택">
      <button type="button" class="tp-btn blue ${me.team === 'blue' ? 'sel' : ''}" id="pickBlue" aria-pressed="${me.team === 'blue'}"><span class="tp-ch">楚</span> 청팀</button>
      <button type="button" class="tp-btn red ${me.team === 'red' ? 'sel' : ''}" id="pickRed" aria-pressed="${me.team === 'red'}"><span class="tp-ch">漢</span> 적팀</button>
    </div>
    <div class="tp-note">눌러서 팀을 바꿔요 · 지금 <b class="t-blue">청 ${bN}</b> : <b class="t-red">적 ${rN}</b></div>`;
  let rest = '';
  if (S.isHost) {
    const waiting = list.filter(p => p.id !== S.hostId && !p.bot && !p.ready);
    const both = bN >= 1 && rN >= 1;
    const canStart = both && waiting.length === 0;
    let lbl, hint;
    if (!both) { lbl = '양 팀에 한 명씩 필요!'; hint = '청팀(楚)과 적팀(漢)에 각각 한 명 이상 있어야 시작할 수 있어요'; }
    else if (waiting.length === 1) { lbl = `${waiting[0].name} 레디 대기`; hint = `${waiting[0].name}님이 레디하면 바로 시작할 수 있어요`; }
    else if (waiting.length > 1) { lbl = `${waiting[0].name} 등 ${waiting.length}명 레디 대기`; hint = '친구들이 레디하면 바로 시작할 수 있어요'; }
    else { lbl = '게임 시작 ▶'; hint = '전원 레디 완료! 3·2·1 후 양 팀 동시 출발!'; }
    rest = `<div class="lobby-hint host-auto">👑 방장은 자동 레디 ✓</div>
      <button id="startBtn" class="btn btn-primary btn-xl" type="button" ${canStart ? '' : 'disabled'}>${esc(lbl)}</button>
      <div class="lobby-hint" id="startHint">${esc(hint)}</div>`;
  } else {
    const hostP = findP(S.hostId);
    const othersWaiting = list.filter(p => p.id !== S.hostId && p.id !== S.myId && !p.bot && !p.ready);
    let hint;
    if (!(bN >= 1 && rN >= 1)) hint = '청팀과 적팀에 각각 한 명 이상 있어야 시작할 수 있어요';
    else if (!me.ready) hint = '레디! 를 누르면 방장이 바로 시작할 수 있어요';
    else if (othersWaiting.length) hint = `${othersWaiting[0].name} 등 ${othersWaiting.length}명 레디 대기`;
    else hint = hostP ? `${hostP.name} 방장이 시작하면 3·2·1 출발!` : '방장을 기다리는 중…';
    rest = `<button id="readyBtn" class="btn btn-xl ${me.ready ? 'btn-ready-on' : 'btn-ghost'}" type="button">${me.ready ? '레디 완료 ✓ (누르면 취소)' : '레디! 🙋'}</button>
      <div class="lobby-hint">${esc(hint)}</div>`;
  }
  lobbyActions.innerHTML = teamHTML + rest;
  $('pickBlue').onclick = () => switchTeam('blue');
  $('pickRed').onclick = () => switchTeam('red');
  const sb = $('startBtn'); if (sb) sb.onclick = hostStartGame;
  const rb = $('readyBtn'); if (rb) rb.onclick = toggleReady;
}
function switchTeam(t) {
  if (!S.joined || S.phase !== 'lobby') return;
  const me = meP(); if (!me || me.team === t) return;
  Sound.ensure(); Sound.team(); vibrate(10);
  me.team = t;
  if (S.isHost) { bcastState(); }
  else { netSend({ t: 'team', id: S.myId, tm: t }); }
  renderLobby();
}
function toggleReady() {
  if (!S.joined || S.phase !== 'lobby') return;
  if (S.isHost) return; // 방장 자동 레디
  const me = meP(); if (!me) return;
  const want = !me.ready;
  Sound.ensure(); Sound.ready(want); vibrate(12);
  me.ready = want; renderLobby(); netSend({ t: 'ready', id: S.myId, r: want });
}
function hostStartGame() {
  if (!S.isHost || S.phase !== 'lobby' || S.solo) return;
  const list = S.players.filter(p => !p.left);
  const bN = list.filter(p => p.team === 'blue').length, rN = list.filter(p => p.team === 'red').length;
  const waiting = list.filter(p => p.id !== S.hostId && !p.bot && !p.ready);
  if (bN < 1 || rN < 1) { toast('청팀(楚)과 적팀(漢)에 각각 한 명 이상 있어야 시작할 수 있어요!'); return; }
  if (waiting.length > 0) { toast(`${waiting[0].name} 등 ${waiting.length}명 레디 대기 중!`); return; }
  Sound.ensure(); vibrate(20);
  hostBeginMatch();
}
function onRosterChanged() {
  if (S.screen === 'lobby') renderLobby();
  else if (S.screen === 'game') { renderGameHud(); renderTrays(); renderResult(false); }
}

/* ============================================================
   NET (MQTT over WSS mesh — 공개 브로커 여러 곳에 동시 접속)
   ============================================================ */
function nextMid() { S.midN++; return S.myId + '-' + S.midN; }
function netConnect(room) {
  if (NET.room === room && NET.clients.size) return;
  netDisconnect();
  NET.room = room; NET.topic = TOPIC_BASE + room + '/m'; NET.token++;
  if (typeof mqtt === 'undefined') { toast('연결 모듈을 불러오지 못했어요'); return; }
  BROKERS.forEach((b, i) => {
    let client;
    try {
      client = mqtt.connect(b.url, Object.assign({
        clientId: ('ak' + S.myId.slice(1, 7) + 'x' + i + Math.floor(Math.random() * 90 + 10)).slice(0, 22),
        clean: true, keepalive: 30, reconnectPeriod: 2500, connectTimeout: 6500,
        protocolVersion: 4, queueQoSZero: true
      }, b.opts));
    } catch (e) { return; }
    const rec = { name: b.name, client, ok: false, everOk: false, errs: 0 };
    NET.clients.set(b.name, rec);
    client.on('connect', () => {
      rec.ok = true; rec.everOk = true;
      try { client.subscribe(NET.topic, { qos: 0 }); } catch (e) {}
      updateNetPill();
      onBrokerUp();
    });
    client.on('close', () => { rec.ok = false; updateNetPill(); });
    client.on('offline', () => { rec.ok = false; updateNetPill(); });
    client.on('error', () => {
      rec.errs++;
      if (!rec.everOk && rec.errs >= 3) { try { client.end(true); } catch (e) {} }
    });
    client.on('message', (t, payload) => {
      if (t !== NET.topic) return;
      let msg; try { msg = JSON.parse(payload.toString()); } catch (e) { return; }
      onNetMessage(msg);
    });
  });
  updateNetPill();
}
let brokerUpTimer = null;
function onBrokerUp() {
  clearTimeout(brokerUpTimer);
  brokerUpTimer = setTimeout(() => {
    if (!S.room) return;
    if (S.isHost && S.joined) bcastState();
    if (S.joined) netSend({ t: 'beat', id: S.myId, n: S.myName });
    if (S.joinPending && !S.creator) netSend({ t: 'hello', id: S.myId, name: S.myName, joinedAt: S.joinedAt, a: S.joinAttempt });
  }, 260);
}
function netDisconnect() {
  NET.token++;
  for (const rec of NET.clients.values()) { try { rec.client.end(true); } catch (e) {} }
  NET.clients.clear(); NET.room = null; NET.topic = null;
  updateNetPill();
}
function netSend(obj) {
  if (!NET.room || !NET.topic) return;
  try { if (!obj.m) obj.m = nextMid(); } catch (e) {}
  const s = JSON.stringify(obj);
  for (const rec of NET.clients.values()) {
    if (!rec.ok) continue;
    try { rec.client.publish(NET.topic, s, { qos: 0 }); } catch (e) {}
  }
}

/* ---------- message dispatcher ---------- */
function onNetMessage(msg) {
  if (!msg || typeof msg !== 'object' || !msg.t) return;
  if (msg.id === S.myId) return; // own echo
  if (msg.m) {
    if (S.seen.has(msg.m)) return;
    S.seen.add(msg.m); S.seenQ.push(msg.m);
    if (S.seenQ.length > 3000) { const old = S.seenQ.shift(); S.seen.delete(old); }
  }
  const now = performance.now();
  if (msg.id) S.lastSeen[msg.id] = now;
  if (msg.t === 'state' && msg.host) S.lastSeen[msg.host] = now;
  switch (msg.t) {
    case 'hello': hostOnHello(msg, true); break;
    case 'beat': {
      if (S.isHost && S.joined) {
        const p = findP(msg.id);
        if (!p) hostOnHello({ id: msg.id, name: msg.n, joinedAt: now }, false);
        else if (p.left && S.phase === 'lobby') { p.left = false; bcastState(); onRosterChanged(); }
      }
      break;
    }
    case 'state': onStateMessage(msg); break;
    case 'snap': if (!S.isHost) onSnapMessage(msg); break;
    case 'ready': if (S.isHost && S.joined) { const p = findP(msg.id); if (p) { p.ready = !!msg.r; bcastState(); onRosterChanged(); } } break;
    case 'team': if (S.isHost && S.joined && S.phase === 'lobby') {
        const p = findP(msg.id);
        if (p) { p.team = normTeam(msg.tm); Sound.pop(0.5); bcastState(); onRosterChanged(); }
      } break;
    case 'flick': hostOnFlick(msg); break;
    case 'rematch': if (S.isHost && S.joined && S.phase === 'over') hostRematchToLobby(); break;
    case 'fx': if (!S.isHost) applyFx(msg, false); break;
    case 'reject': if (msg.to === S.myId && S.joinPending && (!msg.a || msg.a === S.joinAttempt)) onJoinReject(msg.reason); break;
    case 'bye': onBye(msg.id); break;
  }
}
function onJoinReject(reason) {
  clearInterval(JOIN.helloTimer); JOIN.helloTimer = null;
  S.joinPending = false; joinBtn.disabled = false; showJoinStatus(false); joinCancelBtn.hidden = true;
  if (reason === 'name') showJoinErr('이미 있는 이름이에요');
  else if (reason === 'full') { joinErr.textContent = '방이 가득 찼어요 (최대 8명)'; joinErr.hidden = false; }
  else showJoinErr('입장할 수 없어요');
  try { nameInput.focus(); nameInput.select(); } catch (e) {}
}

/* ---------- HOST: roster / state ---------- */
function bcastState() {
  if (!S.isHost || !S.joined) return;
  HOST.lastStateBeat = performance.now();
  netSend(buildState());
}
function buildState() {
  const now = performance.now();
  return {
    t: 'state', id: S.myId, host: S.hostId, term: S.term, phase: S.phase,
    win: S.winner || null, mvp: S.mvp || null,
    players: S.players.map(p => ({ id: p.id, n: p.name, tm: p.team, r: p.ready ? 1 : 0, st: p.seat, l: p.left ? 1 : 0, b: p.bot ? 1 : 0, m: p.inM === false ? 0 : 1, cap: p.captures || 0 })),
    pcs: S.pieces.map(pc => ({
      id: pc.id, k: pc.kind, t: pc.team, o: pc.owner, ch: pc.ch,
      x: r1(pc.x), y: r1(pc.y), a: pc.alive ? 1 : 0, by: pc.lastHitBy || '', ds: pc.deadSeq || 0,
      cl: (S.phase === 'playing' && pc.alive && (pc.coolUntil || 0) > now) ? Math.round(pc.coolUntil - now) : 0
    }))
  };
}
function hostOnHello(msg, explicit) {
  if (!S.isHost || !S.joined) return;
  if (!msg.id || msg.id === S.myId) return;
  const name = normalizeName(msg.name);
  if (!name) return;
  const existing = findP(msg.id);
  if (existing) {
    existing.name = name;
    if (existing.left && S.phase === 'lobby') existing.left = false;
    S.lastSeen[msg.id] = performance.now();
    if (S.phase === 'lobby') { bcastState(); onRosterChanged(); }
    return;
  }
  const humans = S.players.filter(p => !p.left && !p.bot).length;
  if (S.players.length >= MAX_PLAYERS || humans >= HUMAN_MAX) { if (explicit) netSend({ t: 'reject', id: S.myId, to: msg.id, reason: 'full', a: msg.a }); return; }
  const dup = S.players.some(p => p.id !== msg.id && !p.left && normKey(p.name) === normKey(name));
  if (dup) { if (explicit) netSend({ t: 'reject', id: S.myId, to: msg.id, reason: 'name', a: msg.a }); return; }
  const seat = S.players.reduce((m, p) => Math.max(m, p.seat), -1) + 1;
  const inLobby = S.phase === 'lobby';
  /* 기본 자동 균형 배정: 적팀이 적으면 적팀, 아니면 청팀 / 그 팀이 정원(7)이면 다른 팀 */
  const act = S.players.filter(p => !p.left);
  const bN = act.filter(p => p.team === 'blue').length, rN = act.filter(p => p.team === 'red').length;
  let team = rN < bN ? 'red' : 'blue';
  if ((team === 'red' ? rN : bN) >= TEAM_MAX) {
    team = team === 'red' ? 'blue' : 'red';
    if ((team === 'red' ? rN : bN) >= TEAM_MAX) { if (explicit) netSend({ t: 'reject', id: S.myId, to: msg.id, reason: 'full', a: msg.a }); return; }
  }
  S.players.push(newPlayerObj(msg.id, name, seat, team, { ready: false, inM: inLobby }));
  S.lastSeen[msg.id] = performance.now();
  bcastState(); onRosterChanged();
  if (inLobby) Sound.pop(0.6);
}
function hostRemovePlayer(id) {
  const i = S.players.findIndex(p => p.id === id); if (i < 0) return;
  const p = S.players[i];
  if (S.phase === 'lobby') {
    S.players.splice(i, 1);
  } else if (!p.left) {
    p.left = true; p.ready = false;
    /* 진행 중 나간 팀원의 말은 판에 남아 상대가 쳐낼 수 있다 */
    fxBroadcast({ k: 'left', pid: id }, false);
  }
  bcastState(); onRosterChanged();
}
function onBye(id) {
  if (S.isHost) { if (id !== S.myId) hostRemovePlayer(id); return; }
  if (id === S.hostId) { S.lastSeen[id] = performance.now() - 100000; scheduleTakeover(120); }
}

/* ---------- GUEST: snapshot apply (보간용) ---------- */
function onSnapMessage(msg) {
  if (S.isHost || S.phase !== 'playing') return;
  const now = performance.now();
  const arr = Array.isArray(msg.p) ? msg.p : [];
  S.snaps.push({ at: now, p: arr });
  if (S.snaps.length > 16) S.snaps.shift();
  for (const e of arr) {
    const pc = pieceById(e[0]); if (!pc) continue;
    pc.alive = !!e[3];
    pc.x = e[1]; pc.y = e[2];
    pc.coolMs = e[4] || 0; pc.coolAt = now;
    pc.lastHitBy = e[5] || null;
    pc.deadSeq = e[6] || 0;
  }
  renderGameHud(); renderTrays();
}

/* ---------- GUEST: state apply / takeover ---------- */
function onStateMessage(msg) {
  if (S.isHost) {
    if (msg.host === S.myId) return;
    if (msg.term > S.term || (msg.term === S.term && msg.host < S.myId)) {
      S.isHost = false; clearTimeout(HOST.takeoverTimer); HOST.takeoverTimer = null;
    } else return;
  } else {
    if (msg.term < S.term) return;
    if (msg.term === S.term && S.hostId && msg.host !== S.hostId) return;
  }
  const now = performance.now();
  const prev = { phase: S.phase, hostId: S.hostId };
  S.hostId = msg.host; S.term = msg.term;
  S.phase = msg.phase || 'lobby';
  S.winner = msg.win || null; S.mvp = msg.mvp || null;
  const oldPlayers = new Map(S.players.map(p => [p.id, p]));
  S.players = (msg.players || []).map(q => ({
    id: q.id, name: q.n, team: normTeam(q.tm), ready: !!q.r, seat: q.st, left: !!q.l, bot: !!q.b,
    inM: q.m !== 0, captures: q.cap || 0, joinedAt: oldPlayers.has(q.id) ? oldPlayers.get(q.id).joinedAt : Date.now()
  })).sort((a, b) => a.seat - b.seat);
  if (S.phase === 'lobby') S.players = S.players.filter(p => !p.left);
  for (const p of S.players) if (!S.lastSeen[p.id]) S.lastSeen[p.id] = now;

  /* 말 메타 + (보간 스냅샷이 없을 때만) 위치 적용 */
  const usePos = (S.phase !== 'playing') || !S.snaps.length;
  if (S.phase !== 'playing') S.snaps = [];
  const pcs = Array.isArray(msg.pcs) ? msg.pcs : [];
  const seenIds = new Set();
  for (const q of pcs) {
    seenIds.add(q.id);
    let pc = pieceById(q.id);
    if (!pc) {
      const kd = KINDS[q.k] || KINDS.pawn;
      pc = { id: q.id, kind: q.k, team: normTeam(q.t), owner: q.o, ch: q.ch, x: q.x, y: q.y, vx: 0, vy: 0, r: kd.r, mass: kd.mass,
        alive: !!q.a, coolUntil: 0, coolMs: q.cl || 0, coolAt: now, lastHitBy: q.by || null, deadSeq: q.ds || 0 };
      S.pieces.push(pc);
    } else {
      pc.kind = q.k; pc.team = normTeam(q.t); pc.owner = q.o; pc.ch = q.ch;
      const kd = KINDS[pc.kind] || KINDS.pawn; pc.r = kd.r; pc.mass = kd.mass;
      if (usePos) { pc.x = q.x; pc.y = q.y; pc.alive = !!q.a; }
      pc.lastHitBy = q.by || null; pc.deadSeq = q.ds || 0;
      if (usePos && q.cl) { pc.coolMs = q.cl; pc.coolAt = now; } else if (usePos) { pc.coolMs = 0; }
    }
  }
  if (pcs.length || S.phase === 'lobby' || S.phase === 'over') S.pieces = S.pieces.filter(pc => seenIds.has(pc.id));

  if (S.joinPending && !S.joined) { if (findP(S.myId)) joinSuccess(); else return; }
  if (!S.joined && S.screen === 'join' && findP(S.myId)) joinSuccess();
  if (!S.joined) return;
  if (msg.host === S.myId && !S.isHost) { becomeHost(); return; }
  if (S.joined && !meP()) {
    if (!JOIN.rehello) JOIN.rehello = setInterval(() => netSend({ t: 'hello', id: S.myId, name: S.myName, joinedAt: S.joinedAt }), 800);
  } else if (JOIN.rehello) { clearInterval(JOIN.rehello); JOIN.rehello = null; }

  if (S.isHost) { onRosterChanged(); return; }

  /* 단계 전환 처리 */
  if (S.phase === 'count' && prev.phase !== 'count') {
    S.cdT0 = now; S.cdShown = ''; S.localCool = new Map(); gest = null; clearViewFx();
    S.resultKey = ''; S.resultSoundKey = ''; S.lastStripHTML = '';
    Sound.ensure();
  }
  if (S.phase === 'playing' && prev.phase !== 'playing') { S.lastSnapAt = 0; }
  if (S.phase === 'over' && prev.phase !== 'over') { gest = null; }
  if (S.phase !== prev.phase) { S.lastHint = ''; }
  syncScreenFromPhase();
  onRosterChanged();
}
function scheduleTakeover(delay) {
  if (S.isHost || !S.joined || !S.hostId || HOST.takeoverTimer) return;
  HOST.takeoverTimer = setTimeout(() => { HOST.takeoverTimer = null; tryTakeover(); }, delay == null ? 250 : delay);
}
function tryTakeover() {
  if (S.isHost || !S.joined || !S.hostId) return;
  const now = performance.now();
  if (now - (S.lastSeen[S.hostId] || 0) < 5000) return;
  const cands = S.players.filter(p => p.id !== S.hostId && !p.left && !p.bot && (p.id === S.myId || (now - (S.lastSeen[p.id] || 0)) < 5500));
  cands.sort((a, b) => a.seat - b.seat);
  if (cands.length && cands[0].id === S.myId) becomeHost();
}
function becomeHost() {
  if (S.isHost) return;
  clearTimeout(HOST.takeoverTimer); HOST.takeoverTimer = null;
  S.isHost = true; S.hostId = S.myId; S.term = (S.term || 0) + 1;
  S.players = S.players.filter(p => !p.left);
  const mp = findP(S.myId);
  if (mp && S.phase === 'lobby') { mp.ready = true; mp.inM = true; }
  S.lastSeen[S.myId] = performance.now();
  if (S.phase === 'count') { S.phase = 'playing'; }
  if (S.phase === 'playing') {
    for (const pc of S.pieces) { pc.vx = 0; pc.vy = 0; pc.coolUntil = 0; }
    S.snaps = []; HOST.lastTick = performance.now(); HOST.cdEnd = 0;
    HOST.fallN = S.pieces.reduce((m, p) => Math.max(m, p.deadSeq || 0), 0);
    HOST.botAt = 0;
    const nowT = performance.now();
    for (const p of S.players) if (p.bot && !p.left && p.inM !== false) p.botAt = nowT + BOT_GAP_MIN + Math.random() * (BOT_GAP_MAX - BOT_GAP_MIN);
  }
  HOST.lastStateBeat = 0;
  toast('방장이 나가서 내가 방장이 됐어요! 👑');
  Sound.ready(true);
  bcastState(); syncScreenFromPhase(); onRosterChanged();
}

/* ---------- phase → screen sync ---------- */
function syncScreenFromPhase() {
  if (!S.joined) return;
  if (S.phase === 'lobby') {
    if (S.screen !== 'lobby') showScreen('lobby');
    resultOverlay.hidden = true; countdown.hidden = true;
    renderLobby();
    return;
  }
  if (S.screen !== 'game') showScreen('game');
  renderGameHud();
  renderTrays();
  renderResult(true);
}

/* ---------- countdown UI ---------- */
function updateCountdownUI(now) {
  if (S.phase !== 'count') {
    if (!countdown.hidden) countdown.hidden = true;
    return;
  }
  const el = now - S.cdT0;
  let txt, isGo = false;
  if (el < 1000) txt = '3';
  else if (el < 2000) txt = '2';
  else if (el < 3000) txt = '1';
  else { txt = '출발!'; isGo = true; }
  countdown.hidden = false;
  if (S.cdShown !== txt) {
    S.cdShown = txt;
    cdNum.textContent = txt;
    cdNum.classList.toggle('go', isGo);
    cdNum.style.animation = 'none'; void cdNum.offsetWidth; cdNum.style.animation = '';
    if (isGo) { Sound.go(); vibrate([12, 28, 36]); } else { Sound.tick(); vibrate(10); }
  }
}

/* ============================================================
   GAME HUD / TRAYS / RESULT
   ============================================================ */
function renderGameHud() {
  if (S.screen !== 'game') return;
  const bAlive = teamAlive('blue'), rAlive = teamAlive('red');
  const started = S.phase === 'count' || S.phase === 'playing' || S.phase === 'over';
  cntBlue.textContent = started ? bAlive : 7;
  cntRed.textContent = started ? rAlive : 7;
  hudBlue.classList.toggle('dim', started && bAlive === 0);
  hudRed.classList.toggle('dim', started && rAlive === 0);
  const phTxt = S.phase === 'count' ? '3·2·1 준비!' : S.phase === 'playing' ? '⚡ 턴 없음 · 실시간' : S.phase === 'over' ? '🏁 경기 종료' : '';
  if (hudPhase.textContent !== phTxt) hudPhase.textContent = phTxt;

  const capSig = S.players.map(p => p.id + ':' + (p.captures || 0) + ':' + p.team).join(',');
  if (capSig !== S.lastCapSig) {
    S.lastCapSig = capSig;
    scoreStrip.innerHTML = S.players.filter(p => !p.left).sort((a, b) => a.seat - b.seat).map(p => {
      const me = p.id === S.myId;
      return `<span class="chip ${p.team} ${me ? 'me' : ''}">
        <i></i>${esc(p.name)}${me && p.name !== '나' ? ' <em>나</em>' : ''}<b>⚔${p.captures || 0}</b>${p.bot ? '<em>봇</em>' : ''}
      </span>`;
    }).join('');
  }

  const me = meP();
  spectateTag.hidden = !((S.phase === 'count' || S.phase === 'playing') && me && me.inM === false);

  let hint = '';
  if (S.phase === 'count') hint = '곧 시작! 상대 진영을 노려서 준비하세요 ⚡';
  else if (S.phase === 'playing') hint = '⚡ 턴 없음 · 내 말(금색 링)을 계속 쳐내세요!';
  else if (S.phase === 'over') hint = '';
  hintBar.hidden = !hint;
  if (hint && hint !== S.lastHint) { S.lastHint = hint; hintBar.textContent = hint; }
}

function fillTray(listEl, nEl, arr, team) {
  const ids = arr.map(p => p.id).join(',');
  if (listEl.dataset.key === ids) return;
  const prev = listEl.dataset.key ? new Set(listEl.dataset.key.split(',')) : new Set();
  listEl.dataset.key = ids;
  nEl.textContent = arr.length;
  if (!arr.length) {
    listEl.innerHTML = '<span class="tray-empty">아직 없음 — 상대 말을 떨어뜨려 보세요!</span>';
    return;
  }
  listEl.innerHTML = arr.map(p => `<span class="pr-token ${team} k-${p.kind} ${prev.has(p.id) ? '' : 'pop'}" data-pc="${p.id}" title="${esc(p.ch)}">${esc(p.ch)}</span>`).join('');
  if (prev.size && arr.length > prev.size) { try { Sound.tray(); } catch (e) {} }
}
function renderTrays() {
  const blue = S.pieces.filter(p => !p.alive && p.team === 'blue').sort((a, b) => (a.deadSeq || 0) - (b.deadSeq || 0));
  const red = S.pieces.filter(p => !p.alive && p.team === 'red').sort((a, b) => (a.deadSeq || 0) - (b.deadSeq || 0));
  fillTray(trayBlueList, trayBlueN, blue, 'blue');
  fillTray(trayRedList, trayRedN, red, 'red');
}

function renderResult(force) {
  if (S.phase !== 'over') {
    if (!resultOverlay.hidden) resultOverlay.hidden = true;
    S.resultKey = '';
    return;
  }
  const key = [S.winner, S.mvp, S.players.map(p => p.id + ':' + (p.captures || 0)).join(','), teamAlive('blue') + '/' + teamAlive('red')].join('|');
  resultOverlay.hidden = false;
  if (!force && key === S.resultKey) return;
  S.resultKey = key;

  const myTeam = meP() ? meP().team : null;
  resultWinner.className = 'result-winner ' + (S.winner === 'blue' ? 'win-blue' : S.winner === 'red' ? 'win-red' : 'win-draw');
  resultWinner.textContent = S.winner === 'draw' ? '🤝 무승부!' : (S.winner === 'blue' ? '🏆 청팀(楚) 승리!' : '🏆 적팀(漢) 승리!');
  let sub;
  if (S.winner === 'draw') sub = '마지막에 양 팀 말이 모두 떨어졌어요!';
  else {
    const loseTxt = S.winner === 'blue' ? '적팀(漢)' : '청팀(楚)';
    sub = `${loseTxt} 말을 모두 떨어뜨렸어요!` + (myTeam ? (myTeam === S.winner ? ' 🎉 우리 팀 승리!' : ' 아쉽지만 다음 판에!') : '');
  }
  resultSub.textContent = sub;

  const mvp = S.mvp ? findP(S.mvp) : null;
  if (mvp) {
    mvpCard.hidden = false;
    const mvpT = mvp.team === 'blue' ? '청팀 楚' : '적팀 漢';
    mvpCard.innerHTML = `<div class="mvp-crown ${mvp.team}">${esc(teamChar(mvp.team, 'king'))}</div>
      <div class="mvp-info"><div class="mvp-k">MVP · 최다 포로</div>
      <div class="mvp-name">${esc(mvp.name)}${mvp.id === S.myId && mvp.name !== '나' ? ' <span style="font-size:11px;color:#FFD24C">(나)</span>' : ''}</div>
      <div class="mvp-sub">${mvpT} · ${mvp.bot ? '🤖 봇' : '플레이어'}</div></div>
      <div class="mvp-n"><b>${mvp.captures || 0}</b>포로</div>`;
  } else { mvpCard.hidden = true; mvpCard.innerHTML = ''; }

  const ranked = S.players.filter(p => !p.left).sort((a, b) =>
    (b.captures || 0) - (a.captures || 0) ||
    (a.team === S.winner ? -1 : b.team === S.winner ? 1 : 0) ||
    a.seat - b.seat);
  rankList.innerHTML = ranked.map((p, i) => `<div class="rank-row ${i === 0 && (p.captures || 0) > 0 ? 'first' : ''}">
      <span class="rk">${i + 1}</span><span class="tdot ${p.team}"></span>
      <span class="rn">${esc(p.name)}${p.id === S.myId && p.name !== '나' ? '<em>나</em>' : ''}${p.bot && !/봇/.test(p.name) ? '<em>봇</em>' : ''}</span>
      <span class="rs">${p.team === 'blue' ? '청팀 楚' : '적팀 漢'} · <b>${p.captures || 0}</b>포로</span>
    </div>`).join('');

  if (S.solo) {
    resultShareBtn.textContent = '🏠 홈으로';
    resultShareBtn.onclick = () => { Sound.ensure(); leaveRoom(); };
    resultHint.textContent = '「한 판 더」를 누르면 다시 3·2·1 카운트다운!';
  } else {
    resultShareBtn.textContent = '💬 링크 공유';
    resultShareBtn.onclick = () => { Sound.ensure(); doShare(); };
    resultHint.textContent = S.isHost ? '「한 판 더」를 누르면 로비로 돌아가 팀을 다시 나누고 레디!' : '「한 판 더」를 누르면 방장이 로비로 돌아가요!';
  }
  rematchBtn.onclick = () => { doRematch(); };

  const soundKey = key + '|' + S.myId;
  if (S.resultSoundKey !== soundKey) {
    S.resultSoundKey = soundKey;
    if (S.winner === 'draw') { Sound.lose(); vibrate(30); }
    else if (myTeam && S.winner === myTeam) { Sound.win(); vibrate([20, 40, 20, 40, 70]); }
    else { Sound.lose(); vibrate(40); }
  }
}

/* ============================================================
   FX (visual + sound + haptics)
   ============================================================ */
function shakeScreen(now, amp, dur) { S.shake = { until: now + dur, amp: amp || 0.5, dur: dur || 120 }; }
function fxBroadcast(fxo, localSkipVisual) {
  applyFx(fxo, !!localSkipVisual);
  netSend(Object.assign({ t: 'fx' }, fxo));
}
function spawnParts(x, y, col, n, p, now) {
  now = now || performance.now();
  const arr = [];
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    arr.push({ a, sp: 16 + Math.random() * 52 * (0.55 + (p || 0.3)), r: 0.32 + Math.random() * 0.62 });
  }
  S.fx.push({ k: 'parts', x, y, t0: now, dur: 460, col, arr });
  if (S.fx.length > 90) S.fx.splice(0, S.fx.length - 90);
}
function pushBanner(t1, t2, self, col) {
  S.fx = S.fx.filter(f => f.k !== 'banner');
  S.fx.push({ k: 'banner', t1, t2: t2 || '', t0: performance.now(), dur: 1400, self: !!self, col: col || '' });
}
function distinctVib(p) { return p > 0.75 ? [20, 22, 38] : p > 0.45 ? [14, 16, 22] : 11; }
function playFlickFx(fx) {
  const now = performance.now();
  const p = fx.p == null ? 0.5 : fx.p;
  S.fx.push({ k: 'ring', x: fx.x, y: fx.y, t0: now, dur: 300, col: '#FFE081', r0: 2.2, exp: 4.5 });
  S.fx.push({ k: 'text', text: '휙!', x: fx.x, y: fx.y - 4.5, t0: now, dur: 380, size: 3.8 + 1.4 * p, col: '#FFE8A3', rise: 2.6 });
  Sound.flick(p);
  if (fx.pid === S.myId) vibrate(14);
}
function applyFx(fx, skipVisual) {
  const now = performance.now();
  if (!fx || !fx.k) return;
  try { S.fxLog.push({ k: fx.k, pid: fx.pid || fx.a || null, id: fx.id || null, by: fx.by || null, t: Math.round(now) }); if (S.fxLog.length > 120) S.fxLog.shift(); } catch (e) {}
  if (fx.k === 'flick') {
    if (!S.isHost && fx.pid === S.myId) return; // 내 발사는 로컬에서 이미 연출
    if (!skipVisual) playFlickFx(fx);
  } else if (fx.k === 'hit') {
    const p = fx.p == null ? 0.4 : fx.p;
    if (!skipVisual) {
      S.fx.push({ k: 'ring', x: fx.x, y: fx.y, t0: now, dur: 320, col: '#FFFFFF', r0: 1.8, exp: 6.2 });
      S.fx.push({ k: 'text', text: p > 0.62 ? '깡!' : '딱!', x: fx.x, y: fx.y - 4, t0: now, dur: 480, size: 4.2 + 2.1 * p, col: '#FFF1C2', rise: 4.2 });
      spawnParts(fx.x, fx.y, '#FFE0A0', Math.round(5 + 8 * p), p, now);
      Sound.clack(p);
      shakeScreen(now, 0.35 + 1.15 * p, 95 + 70 * p);
    }
    if (fx.a === S.myId || fx.b === S.myId) vibrate(distinctVib(p)); else vibrate(8);
  } else if (fx.k === 'fall') {
    const pl = findP(fx.by);
    if (!skipVisual) {
      // 낙하 궤적 방향(보드 중심 → 바깥)
      let dx = fx.x - W / 2, dy = fx.y - H / 2; const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
      S.fx.push({ k: 'fall', x: fx.x, y: fx.y, dx, dy, t0: now, dur: 520, team: fx.team, ch: fx.ch, kd: fx.kind, spin: (Math.random() < 0.5 ? -1 : 1) * (1.8 + Math.random() * 1.8) });
      S.fx.push({ k: 'text', text: '뚝!', x: clamp(fx.x, 8, W - 8), y: clamp(fx.y, 12, H - 8), t0: now, dur: 700, size: 5.6, col: '#FFB3BA', rise: 3.2 });
      spawnParts(clamp(fx.x, 2, W - 2), clamp(fx.y, 2, H - 2), fx.team === 'blue' ? '#7FD9FF' : '#FF8E98', 9, 0.7, now);
      Sound.thud();
      if (fx.by) {
        const capP = findP(fx.by);
        pushBanner(`${capP ? capP.name : '?'} 포로 +1!`, `${fx.ch} ${fx.team === 'blue' ? '청팀' : '적팀'} 말 아웃!`, fx.by === S.myId, fx.team === 'blue' ? '#4CC9FF' : '#FF5E6C');
      } else {
        pushBanner(`${fx.ch} 자책 아웃!`, fx.team === 'blue' ? '청팀 말이 스스로 떨어졌어요' : '적팀 말이 스스로 떨어졌어요', false, '#A78BFA');
      }
    }
    const myP = meP();
    if (myP && fx.team === myP.team) vibrate([55, 35, 90]); else vibrate(20);
  } else if (fx.k === 'go') {
    if (!skipVisual) { pushBanner('출발!', '턴 없음 — 지금 바로 쳐내세요!', false, '#FFD24C'); }
  } else if (fx.k === 'left') {
    const pl = findP(fx.pid);
    if (!skipVisual) { pushBanner((pl ? pl.name : '?') + ' 나감', '', false, '#A78BFA'); Sound.pop(); }
  }
}

/* ============================================================
   BOARD LAYOUT + INPUT
   ============================================================ */
function resizeGame() {
  const rect = boardWrap.getBoundingClientRect();
  if (rect.width < 10 || rect.height < 10) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cw = Math.round(rect.width * dpr), ch = Math.round(rect.height * dpr);
  if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
  const scale = Math.min(rect.width / W, rect.height / H);
  const ox = (rect.width - W * scale) / 2;
  const oy = (rect.height - H * scale) / 2;
  S.lay = { scale, ox, oy, cssW: rect.width, cssH: rect.height };
  S.dpr = dpr;
}
if (typeof ResizeObserver !== 'undefined') {
  try { new ResizeObserver(() => { if (S.screen === 'game') resizeGame(); }).observe(boardWrap); } catch (e) {}
}
window.addEventListener('resize', () => { if (S.screen === 'game') resizeGame(); });
window.addEventListener('orientationchange', () => { setTimeout(() => { if (S.screen === 'game') resizeGame(); }, 220); });

function evBoardPos(e) {
  const rect = cv.getBoundingClientRect();
  const lay = S.lay || { scale: 1, ox: 0, oy: 0 };
  return { x: (e.clientX - rect.left - lay.ox) / lay.scale, y: (e.clientY - rect.top - lay.oy) / lay.scale };
}
function dispOf(pc) { return S.disp.get(pc.id) || { x: pc.x, y: pc.y }; }
function coolRemaining(pc, now) {
  if (!pc || !pc.alive) return 0;
  if (S.isHost) return Math.max(0, (pc.coolUntil || 0) - now);
  let rem = 0;
  if (pc.coolMs) rem = Math.max(0, pc.coolMs - (now - (pc.coolAt || 0)));
  const lc = S.localCool.get(pc.id) || 0;
  if (lc > now) rem = Math.max(rem, lc - now);
  return rem;
}
function findGrabbable(p, now) {
  let best = null, bd = 1e9;
  for (const pc of S.pieces) {
    if (!pc.alive || pc.owner !== S.myId) continue;
    const d = dispOf(pc);
    const dd = Math.hypot(p.x - d.x, p.y - d.y);
    if (dd <= pc.r + TOUCH_PAD && dd < bd) { bd = dd; best = pc; }
  }
  return best;
}
function fireFlick(pieceId, vx, vy, power) {
  const pc = pieceById(pieceId); if (!pc || !pc.alive) return;
  if (S.isHost) {
    hostApplyFlick(S.myId, pieceId, vx, vy);
  } else {
    const now = performance.now();
    S.localCool.set(pieceId, now + COOL_MS + 15);
    const d = dispOf(pc);
    playFlickFx({ id: pieceId, pid: S.myId, x: d.x, y: d.y, p: power });
    netSend({ t: 'flick', id: S.myId, pc: pieceId, vx: r1(vx), vy: r1(vy) });
  }
}

let gest = null;
cv.addEventListener('pointerdown', e => {
  Sound.ensure();
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  e.preventDefault();
  if (gest) return;
  if (!S.joined || S.phase !== 'playing') return;
  try { cv.setPointerCapture(e.pointerId); } catch (err) {}
  const p = evBoardPos(e);
  const now = performance.now();
  const pc = findGrabbable(p, now);
  if (!pc) {
    const me = meP();
    if (me && me.inM === false) miniToast('관전 중이에요 👀', 1200);
    else miniToast('내 말(금색 링)을 잡고 쓸어서 발사하세요 👆', 1200);
    return;
  }
  if (coolRemaining(pc, now) > 40) { miniToast('쿨타임 중… 잠깐! ⏳', 900); return; }
  gest = { id: e.pointerId, pcId: pc.id, x0: p.x, y0: p.y, px: p.x, py: p.y, t0: now };
  vibrate(6);
}, { passive: false });
cv.addEventListener('pointermove', e => {
  if (!gest || e.pointerId !== gest.id) return;
  e.preventDefault();
  const p = evBoardPos(e); gest.px = p.x; gest.py = p.y;
}, { passive: false });
function endGesture(e, cancelled) {
  if (!gest || e.pointerId !== gest.id) return;
  const g = gest; gest = null;
  if (cancelled) return;
  if (S.phase !== 'playing') return;
  const pc = pieceById(g.pcId); if (!pc || !pc.alive) return;
  const dx = g.px - g.x0, dy = g.py - g.y0, len = Math.hypot(dx, dy);
  if (len < MIN_DRAG) { miniToast('조금 더 길게 쓸어서 놓아 주세요! 👆', 1100); return; }
  const power = clamp((len - MIN_DRAG) / (MAX_DRAG - MIN_DRAG), 0, 1);
  const v = MIN_V + (MAX_V - MIN_V) * Math.pow(power, 1.1);
  fireFlick(pc.id, dx / len * v, dy / len * v, power);
}
cv.addEventListener('pointerup', e => { e.preventDefault(); endGesture(e, false); }, { passive: false });
cv.addEventListener('pointercancel', e => endGesture(e, true));

/* ---------- per-frame display positions ---------- */
function updateDisplay(now) {
  const m = new Map();
  if (S.isHost || S.phase !== 'playing' || !S.snaps.length) {
    for (const pc of S.pieces) m.set(pc.id, { x: pc.x, y: pc.y });
    S.disp = m; return;
  }
  const snaps = S.snaps;
  if (snaps.length === 1) {
    for (const e of snaps[0].p) m.set(e[0], { x: e[1], y: e[2] });
  } else {
    const b = snaps[snaps.length - 1], a = snaps[snaps.length - 2];
    const target = now - 70;
    let t = 0;
    if (target >= a.at && target <= b.at) t = (target - a.at) / Math.max(1, b.at - a.at);
    else if (target > b.at) t = 1;
    t = clamp(t, 0, 1);
    const am = new Map(); for (const e of a.p) am.set(e[0], e);
    for (const e of b.p) {
      const pa = am.get(e[0]);
      if (pa) m.set(e[0], { x: pa[1] + (e[1] - pa[1]) * t, y: pa[2] + (e[2] - pa[2]) * t });
      else m.set(e[0], { x: e[1], y: e[2] });
    }
  }
  S.disp = m;
}

/* ---------- motion trails ---------- */
function pushTrails(now) {
  const seen = new Set();
  for (const pc of S.pieces) {
    if (!pc.alive) continue;
    seen.add(pc.id);
    const d = dispOf(pc);
    let tr = S.trails.get(pc.id);
    if (!tr) { tr = []; S.trails.set(pc.id, tr); }
    const last = tr[tr.length - 1];
    const speed = S.isHost ? Math.hypot(pc.vx, pc.vy) : (last ? Math.hypot(d.x - last.x, d.y - last.y) * 60 : 0);
    if (speed > 24 && (!last || Math.hypot(d.x - last.x, d.y - last.y) > 0.8)) {
      tr.push({ x: d.x, y: d.y, t: now });
      if (tr.length > 7) tr.shift();
    }
    while (tr.length && now - tr[0].t > 260) tr.shift();
  }
  for (const id of Array.from(S.trails.keys())) if (!seen.has(id)) S.trails.delete(id);
}

/* ============================================================
   RENDERING (canvas 2D — world coords 100×112)
   ============================================================ */
const OCT = [];
for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + i * Math.PI / 4; OCT.push([Math.cos(a), Math.sin(a)]); }
function octPath(ctx, x, y, r) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const px = x + OCT[i][0] * r, py = y + OCT[i][1] * r;
    if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  }
  ctx.closePath();
}
const FONT_KR = '"Noto Sans CJK KR","Noto Sans KR","Malgun Gothic",sans-serif';

function drawBoardPlate(ctx, now) {
  ctx.save();
  roundRectPath(ctx, 0, 0, W, H, 3.4);
  ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = 22; ctx.shadowOffsetY = 4;
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#3B1F1B'); g.addColorStop(0.16, '#2B1A14'); g.addColorStop(0.46, '#1D1611');
  g.addColorStop(0.82, '#131A27'); g.addColorStop(1, '#10253E');
  ctx.fillStyle = g; ctx.fill();
  ctx.restore();

  /* 나무결 + 팀 톤 */
  ctx.save();
  roundRectPath(ctx, 0, 0, W, H, 3.4); ctx.clip();
  for (let i = 0; i < 8; i++) {
    ctx.beginPath();
    const yy = 5 + i * 14.6;
    for (let x = 0; x <= W; x += 5) {
      const y = yy + Math.sin(x * 0.10 + i * 1.9) * 1.15 + Math.sin(x * 0.04 + i) * 0.6;
      if (x) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.strokeStyle = 'rgba(0,0,0,' + (0.08 + (i % 3) * 0.035).toFixed(3) + ')';
    ctx.lineWidth = 0.55; ctx.stroke();
  }
  const wg = ctx.createLinearGradient(0, 0, 0, H);
  wg.addColorStop(0, 'rgba(255,94,108,.15)'); wg.addColorStop(0.34, 'rgba(255,94,108,0)');
  wg.addColorStop(0.66, 'rgba(76,201,255,0)'); wg.addColorStop(1, 'rgba(76,201,255,.17)');
  ctx.fillStyle = wg; ctx.fillRect(0, 0, W, H);
  /* 비네트 */
  const vg = ctx.createRadialGradient(W / 2, H / 2, 20, W / 2, H / 2, 72);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.30)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  ctx.restore();

  /* 네온 엣지 (위=크림슨 · 아래=시안) */
  const eg = ctx.createLinearGradient(0, 0, 0, H);
  eg.addColorStop(0, '#FF5E6C'); eg.addColorStop(0.26, 'rgba(255,150,120,.6)'); eg.addColorStop(0.5, 'rgba(255,226,170,.5)');
  eg.addColorStop(0.74, 'rgba(120,200,255,.6)'); eg.addColorStop(1, '#4CC9FF');
  ctx.save();
  roundRectPath(ctx, 0.5, 0.5, W - 1, H - 1, 3.1);
  ctx.strokeStyle = eg; ctx.lineWidth = 0.95; ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(255,170,120,.55)'; ctx.shadowBlur = 11;
  ctx.stroke();
  ctx.restore();
}

function drawGrid(ctx) {
  ctx.save();
  ctx.lineCap = 'round';
  const x0 = colX(0), x8 = colX(8), y0 = rowY(0), y9 = rowY(9);
  ctx.strokeStyle = 'rgba(243,222,180,.30)'; ctx.lineWidth = 0.28;
  for (let c = 0; c <= 8; c++) { ctx.beginPath(); ctx.moveTo(colX(c), y0); ctx.lineTo(colX(c), y9); ctx.stroke(); }
  for (let r = 0; r <= 9; r++) { ctx.beginPath(); ctx.moveTo(x0, rowY(r)); ctx.lineTo(x8, rowY(r)); ctx.stroke(); }
  /* 바깥 테두리 */
  ctx.strokeStyle = 'rgba(243,222,180,.58)'; ctx.lineWidth = 0.5;
  ctx.strokeRect(x0, y0, x8 - x0, y9 - y0);
  /* 궁성 X자 (위·아래) */
  ctx.strokeStyle = 'rgba(243,222,180,.38)'; ctx.lineWidth = 0.32;
  for (const pair of [[0, 2], [7, 9]]) {
    const r0 = pair[0], r1 = pair[1];
    ctx.beginPath();
    ctx.moveTo(colX(3), rowY(r0)); ctx.lineTo(colX(5), rowY(r1));
    ctx.moveTo(colX(5), rowY(r0)); ctx.lineTo(colX(3), rowY(r1));
    ctx.stroke();
  }
  /* 교차점 도트 */
  ctx.fillStyle = 'rgba(243,222,180,.42)';
  for (let c = 0; c <= 8; c++) for (let r = 0; r <= 9; r++) {
    ctx.beginPath(); ctx.arc(colX(c), rowY(r), 0.42, 0, 6.2832); ctx.fill();
  }
  /* 중앙 엠블럼 (교차점 사이 여백) */
  ctx.font = '900 7.6px ' + FONT_KR;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(243,222,180,.13)';
  ctx.fillText('楚  漢', W / 2, (rowY(4) + rowY(5)) / 2 + 0.2);
  ctx.restore();
}

function drawTrails(ctx, now) {
  ctx.save();
  for (const pc of S.pieces) {
    if (!pc.alive) continue;
    const tr = S.trails.get(pc.id); if (!tr || tr.length < 2) continue;
    const col = pc.team === 'blue' ? '120,205,255' : '255,120,132';
    for (let i = 0; i < tr.length - 1; i++) {
      const a = (i + 1) / tr.length, age = (now - tr[i].t) / 260;
      const al = Math.max(0, 0.34 * a * (1 - age));
      if (al <= 0.01) continue;
      ctx.beginPath(); ctx.arc(tr[i].x, tr[i].y, pc.r * (0.38 + 0.42 * a), 0, 6.2832);
      ctx.fillStyle = 'rgba(' + col + ',' + al.toFixed(3) + ')'; ctx.fill();
    }
  }
  ctx.restore();
}

function drawPiece(ctx, pc, x, y, now, opts) {
  opts = opts || {};
  const r = pc.r;
  const isBlue = pc.team === 'blue';
  const rim = isBlue ? '#3FA9FF' : '#FF5E6C';
  const rimDark = isBlue ? '#0B3A67' : '#6E1320';
  const ink = isBlue ? '#123F7A' : '#7E1626';
  ctx.save();
  /* 그림자 */
  ctx.fillStyle = 'rgba(0,0,0,.44)';
  ctx.beginPath(); ctx.ellipse(x + 0.35, y + r * 0.5, r * 0.86, r * 0.36, 0, 0, 6.2832); ctx.fill();
  /* 3D 밑면 */
  octPath(ctx, x, y + r * 0.16, r); ctx.fillStyle = rimDark; ctx.fill();
  /* 윗면 */
  const g = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
  g.addColorStop(0, '#FFF8E6'); g.addColorStop(0.5, '#EBD6AC'); g.addColorStop(1, '#B28F5C');
  octPath(ctx, x, y, r); ctx.fillStyle = g; ctx.fill();
  /* 팀 컬러 테두리 */
  ctx.lineJoin = 'round';
  octPath(ctx, x, y, r - r * 0.075); ctx.strokeStyle = rim; ctx.lineWidth = r * 0.15; ctx.stroke();
  /* 안쪽 베벨 */
  octPath(ctx, x, y, r * 0.8); ctx.strokeStyle = isBlue ? 'rgba(18,63,122,.42)' : 'rgba(126,22,38,.42)'; ctx.lineWidth = r * 0.06; ctx.stroke();
  /* 광택 */
  ctx.beginPath(); ctx.ellipse(x - r * 0.26, y - r * 0.36, r * 0.42, r * 0.2, -0.5, 0, 6.2832);
  ctx.fillStyle = 'rgba(255,255,255,.32)'; ctx.fill();
  /* 문자 */
  ctx.fillStyle = ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const fs = pc.kind === 'king' ? r * 1.02 : r * 1.08;
  ctx.font = '900 ' + fs.toFixed(2) + 'px ' + FONT_KR;
  ctx.fillText(pc.ch, x, y + r * 0.07);
  /* 내 말 — 은은한 골드 포커스 링 */
  if (pc.owner === S.myId) {
    const pulse = 0.42 + 0.22 * Math.sin(now / 250 + (pc.id.charCodeAt(1) || 0));
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, r + 1.5, 0, 6.2832);
    ctx.strokeStyle = 'rgba(255,210,76,' + pulse.toFixed(3) + ')';
    ctx.lineWidth = 0.5; ctx.shadowColor = 'rgba(255,210,76,.85)'; ctx.shadowBlur = 9;
    ctx.stroke(); ctx.restore();
  }
  ctx.restore();
}

function drawCooldownOverlay(ctx, pc, x, y, rem, now) {
  const frac = clamp(rem / COOL_MS, 0, 1);
  if (frac <= 0.001) return;
  ctx.save();
  octPath(ctx, x, y, pc.r - 0.05); ctx.fillStyle = 'rgba(4,7,14,' + (0.5 * frac).toFixed(3) + ')'; ctx.fill();
  const rr = pc.r + 1.05;
  ctx.beginPath(); ctx.arc(x, y, rr, 0, 6.2832);
  ctx.strokeStyle = 'rgba(255,255,255,.10)'; ctx.lineWidth = 0.6; ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, rr, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * (1 - frac));
  ctx.strokeStyle = pc.owner === S.myId ? '#FFD24C' : (pc.team === 'blue' ? '#8FD9FF' : '#FF9AA4');
  ctx.lineWidth = 0.72; ctx.lineCap = 'round'; ctx.stroke();
  ctx.restore();
}

function drawPieces(ctx, now) {
  /* 쿨타임 걸린 말은 먼저(아래), 활성 말은 나중에 */
  const list = S.pieces.filter(pc => pc.alive);
  for (const pc of list) {
    const d = dispOf(pc);
    drawPiece(ctx, pc, d.x, d.y, now);
    const rem = coolRemaining(pc, now);
    if (rem > 0) drawCooldownOverlay(ctx, pc, d.x, d.y, rem, now);
  }
}

function drawDragAim(ctx, now) {
  if (!gest) return;
  const pc = pieceById(gest.pcId); if (!pc || !pc.alive) return;
  const d = dispOf(pc);
  ctx.save();
  ctx.beginPath(); ctx.arc(d.x, d.y, pc.r + 2.0, 0, 6.2832);
  ctx.strokeStyle = 'rgba(255,226,140,.9)'; ctx.lineWidth = 0.6; ctx.stroke();
  const dx = gest.px - gest.x0, dy = gest.py - gest.y0, len = Math.hypot(dx, dy);
  if (len >= MIN_DRAG) {
    const ux = dx / len, uy = dy / len;
    const power = clamp((len - MIN_DRAG) / (MAX_DRAG - MIN_DRAG), 0, 1);
    const L = 8 + 19 * power;
    const x1 = d.x + ux * (pc.r + 1.1), y1 = d.y + uy * (pc.r + 1.1);
    const x2 = d.x + ux * (pc.r + 1.1 + L), y2 = d.y + uy * (pc.r + 1.1 + L);
    const col = power > 0.8 ? '#FF8E98' : power > 0.45 ? '#FFD24C' : '#E8F4FF';
    ctx.strokeStyle = col; ctx.lineWidth = 1.15; ctx.lineCap = 'round';
    ctx.shadowColor = col; ctx.shadowBlur = 10;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x2 + ux * 2.7, y2 + uy * 2.7);
    ctx.lineTo(x2 - ux * 1.0 - uy * 1.9, y2 - uy * 1.0 + ux * 1.9);
    ctx.lineTo(x2 - ux * 1.0 + uy * 1.9, y2 - uy * 1.0 - ux * 1.9);
    ctx.closePath(); ctx.fillStyle = col; ctx.fill();
    ctx.shadowBlur = 0;
    /* 세기(%)만 표시 — 도착 예측선 없음 */
    const tx = clamp(x2 + ux * 5.2, 11, W - 11), ty = clamp(y2 + uy * 5.2 - 0.8, 8, H - 6);
    const txt = Math.round(power * 100) + '%';
    ctx.font = '900 3.7px ' + FONT_KR; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 1.15; ctx.strokeStyle = 'rgba(6,9,18,.92)'; ctx.strokeText(txt, tx, ty);
    ctx.fillStyle = col; ctx.fillText(txt, tx, ty);
  }
  ctx.restore();
}

function drawFxList(ctx, now) {
  if (!S.fx.length) return;
  for (let i = S.fx.length - 1; i >= 0; i--) {
    const f = S.fx[i];
    const life = (now - f.t0) / f.dur;
    if (life >= 1 || life < 0) { if (life >= 1) S.fx.splice(i, 1); continue; }
    const e = 1 - Math.pow(1 - life, 2);
    if (f.k === 'ring') {
      const rr = (f.r0 || 2) + (f.exp || 6) * e;
      ctx.save(); ctx.globalAlpha = Math.max(0, (1 - life)) * 0.9;
      ctx.strokeStyle = f.col || '#FFF'; ctx.lineWidth = 0.8 * (1 - life) + 0.22;
      ctx.beginPath(); ctx.arc(f.x, f.y, rr, 0, 6.2832); ctx.stroke(); ctx.restore();
    } else if (f.k === 'text') {
      const y = f.y - (f.rise || 4) * e;
      ctx.save(); ctx.globalAlpha = Math.max(0, 1 - life * life);
      ctx.font = '900 ' + ((f.size || 4) * (1 + 0.25 * Math.min(1, life * 5))).toFixed(2) + 'px ' + FONT_KR;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 1.0; ctx.strokeStyle = 'rgba(6,9,18,.92)'; ctx.strokeText(f.text, f.x, y);
      ctx.fillStyle = f.col || '#FFF'; ctx.fillText(f.text, f.x, y);
      ctx.restore();
    } else if (f.k === 'parts') {
      ctx.save();
      for (const p of f.arr) {
        const travel = p.sp * e * 0.42;
        const px = f.x + Math.cos(p.a) * travel, py = f.y + Math.sin(p.a) * travel + 10 * life * life;
        ctx.globalAlpha = Math.max(0, 1 - life);
        ctx.fillStyle = f.col || '#FFE0A0';
        ctx.beginPath(); ctx.arc(px, py, p.r * (1 - 0.55 * life), 0, 6.2832); ctx.fill();
      }
      ctx.restore();
    } else if (f.k === 'fall') {
      /* 낙하하는 말: 바깥으로 날아가며 회전·축소·소멸 */
      const px = f.x + f.dx * 26 * e + 0, py = f.y + f.dy * 20 * e + 15 * life * life;
      const sc = 1 - 0.55 * e, ang = (f.spin || 2) * e;
      const r = (KINDS[f.kd] || KINDS.pawn).r;
      const isBlue = f.team === 'blue';
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - life * life * 0.95);
      ctx.translate(px, py); ctx.rotate(ang);
      octPath(ctx, 0, 0, r * sc); ctx.fillStyle = isBlue ? '#3FA9FF' : '#FF5E6C'; ctx.fill();
      octPath(ctx, 0, 0, r * sc * 0.82); ctx.fillStyle = '#F2DFBC'; ctx.fill();
      ctx.fillStyle = isBlue ? '#123F7A' : '#7E1626'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = '900 ' + (r * sc * 1.0).toFixed(2) + 'px ' + FONT_KR;
      ctx.fillText(f.ch, 0, r * sc * 0.06);
      ctx.restore();
    } else if (f.k === 'flash') {
      ctx.save(); ctx.globalAlpha = Math.max(0, 1 - life) * 0.7; ctx.fillStyle = f.col || '#FFE081';
      ctx.beginPath(); ctx.arc(f.x, f.y, (f.r || 4) * (0.4 + e), 0, 6.2832); ctx.fill(); ctx.restore();
    } else if (f.k === 'banner') {
      ctx.save();
      const pop = life < 0.14 ? 0.72 + 0.28 * (life / 0.14) : 1;
      const al = life > 0.78 ? Math.max(0, (1 - life) / 0.22) : Math.min(1, life / 0.08);
      ctx.globalAlpha = al;
      ctx.translate(W / 2, 15.5); ctx.scale(pop, pop);
      ctx.font = '900 5.6px ' + FONT_KR; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const w1 = ctx.measureText(f.t1).width;
      ctx.font = '800 3.1px ' + FONT_KR; const w2 = f.t2 ? ctx.measureText(f.t2).width : 0;
      const bw = Math.max(w1, w2) + 11, bh = f.t2 ? 15.4 : 10.4;
      roundRectPath(ctx, -bw / 2, -bh / 2, bw, bh, bh / 2);
      ctx.fillStyle = 'rgba(7,11,22,.88)'; ctx.fill();
      ctx.strokeStyle = f.col || '#FFD24C'; ctx.lineWidth = 0.5; ctx.stroke();
      ctx.fillStyle = '#FFF6DC'; ctx.font = '900 5.6px ' + FONT_KR;
      ctx.fillText(f.t1, 0, f.t2 ? -2.3 : 0.1);
      if (f.t2) { ctx.fillStyle = f.col || '#FFD24C'; ctx.font = '800 3.1px ' + FONT_KR; ctx.fillText(f.t2, 0, 4.1); }
      ctx.restore();
    }
  }
}

function draw(now) {
  const lay = S.lay; if (!lay) return;
  const dpr = S.dpr || 1;
  cctx.setTransform(1, 0, 0, 1, 0, 0);
  cctx.clearRect(0, 0, cv.width, cv.height);
  let sx = 0, sy = 0;
  if (S.shake) {
    const left = S.shake.until - now;
    if (left > 0) {
      const k = left / (S.shake.dur || 1);
      sx = (Math.random() * 2 - 1) * S.shake.amp * k;
      sy = (Math.random() * 2 - 1) * S.shake.amp * k * 0.8;
    } else S.shake = null;
  }
  const s = lay.scale * dpr;
  cctx.setTransform(s, 0, 0, s, (lay.ox + sx * lay.scale) * dpr, (lay.oy + sy * lay.scale) * dpr);
  drawBoardPlate(cctx, now);
  drawGrid(cctx);
  drawTrails(cctx, now);
  drawPieces(cctx, now);
  drawDragAim(cctx, now);
  drawFxList(cctx, now);
}

/* ---------- rAF loop ---------- */
let lastFrame = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (S.screen !== 'game') { lastFrame = now; return; }
  lastFrame = now;
  if (S.isHost) simTick(now);
  updateCountdownUI(now);
  updateDisplay(now);
  pushTrails(now);
  draw(now);
}
requestAnimationFrame(frame);

/* ---------- periodic timers ---------- */
function sendSnap(now) {
  const arr = S.pieces.map(pc => [pc.id, r1(pc.x), r1(pc.y), pc.alive ? 1 : 0,
    pc.alive ? Math.max(0, Math.round((pc.coolUntil || 0) - now)) : 0, pc.lastHitBy || '', pc.deadSeq || 0]);
  netSend({ t: 'snap', sq: ++HOST.snapSeq, p: arr });
  S.lastSnapAt = now;
}
setInterval(() => { // HUD · 포로석 갱신 (키 비교로 변할 때만 DOM 갱신)
  if (S.screen !== 'game') return;
  renderGameHud(); renderTrays();
}, 140);
setInterval(() => {
  if (!S.isHost || !S.joined || S.phase !== 'playing') return;
  const now = performance.now();
  const moving = S.pieces.some(pc => pc.alive && (pc.vx || pc.vy));
  if (moving || now < S.fastSnapUntil || now - S.lastSnapAt >= 240) {
    if (NET.room) sendSnap(now);
  }
}, SNAP_MS);
setInterval(() => { // beat
  if (NET.room && S.joined) netSend({ t: 'beat', id: S.myId, n: S.myName });
}, 1500);
setInterval(() => { // housekeeping 400ms
  const now = performance.now();
  if (!NET.room || !S.joined) return;
  if (S.isHost) {
    for (const p of S.players.slice()) {
      if (p.id === S.myId || p.bot) continue;
      if (p.left) { if (S.phase === 'lobby') hostRemovePlayer(p.id); continue; }
      if (now - (S.lastSeen[p.id] || 0) > 6000) hostRemovePlayer(p.id);
    }
    if (now - HOST.lastStateBeat > 1000) bcastState();
  } else if (S.hostId) {
    if (now - (S.lastSeen[S.hostId] || 0) > 5500) scheduleTakeover(250);
  }
}, 400);
let lastWatch = 0;
setInterval(() => { // host watchdog when rAF throttled in background
  if (!S.isHost) return;
  if (S.phase === 'count' || S.phase === 'playing') {
    const now = performance.now();
    if (now - lastWatch > 110) { lastWatch = now; simTick(now); }
  }
}, 110);

/* ---------- reset ---------- */
function clearViewFx() {
  S.fx = []; S.snaps = []; S.disp = new Map(); S.trails = new Map(); S.hitCd = new Map();
  S.shake = null; S.lastFlick = null;
}
function resetRoomState() {
  clearInterval(JOIN.helloTimer); JOIN.helloTimer = null;
  clearInterval(JOIN.rehello); JOIN.rehello = null;
  clearTimeout(HOST.takeoverTimer); HOST.takeoverTimer = null;
  clearTimeout(brokerUpTimer); brokerUpTimer = null;
  S.room = null; S.creator = false; S.solo = false;
  S.joined = false; S.joinPending = false; S.joinT0 = 0;
  S.isHost = false; S.hostId = null; S.term = 0;
  S.phase = 'lobby'; S.winner = null; S.mvp = null;
  S.players = []; S.lastSeen = {}; S.pieces = [];
  S.cdT0 = 0; S.cdShown = '';
  S.resultKey = ''; S.resultSoundKey = ''; S.lastStripHTML = ''; S.lastHint = ''; S.lastCapSig = '';
  S.localCool = new Map(); S.fastSnapUntil = 0; S.lastSnapAt = 0;
  HOST.lastTick = 0; HOST.cdEnd = 0; HOST.fallN = 0; HOST.snapSeq = 0; HOST.botAt = 0; HOST.lastStateBeat = 0;
  clearViewFx();
  gest = null;
  countdown.hidden = true; resultOverlay.hidden = true; countdown.hidden = true;
  trayBlueList.dataset.key = ''; trayRedList.dataset.key = '';
  trayBlueN.textContent = '0'; trayRedN.textContent = '0';
  trayBlueList.innerHTML = ''; trayRedList.innerHTML = '';
}

/* ============================================================
   SHARE / COPY
   ============================================================ */
async function doShare() {
  if (!S.room || S.solo) return;
  Sound.ensure();
  const link = shareLink(), text = shareText();
  try {
    const BR = bridge();
    if (BR && typeof BR.share === 'function') {
      BR.share('복불복 미니게임 · 실시간 알까기', text, link);
      return;
    }
  } catch (e) {}
  const ok = await copyPayload(text + '\n' + link);
  openShareSheet(link, text, ok);
}
async function doCopy() {
  if (!S.room) return;
  Sound.ensure();
  const ok = await copyPayload(shareText() + '\n' + shareLink());
  if (ok) { toast('링크가 복사됐어요! 카톡에 붙여넣기 하세요 💬'); Sound.pop(); vibrate(12); }
  else showCopyModal(shareText() + '\n' + shareLink());
}
async function copyPayload(payload) {
  try {
    const BR = bridge();
    if (BR && typeof BR.copy === 'function') { BR.copy(payload); return true; }
  } catch (e) {}
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(payload); return true; }
  } catch (e) {}
  try {
    const ta = document.createElement('textarea');
    ta.value = payload; ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none;';
    document.body.appendChild(ta); ta.focus(); ta.select(); try { ta.setSelectionRange(0, payload.length); } catch (e) {}
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    if (ok) return true;
  } catch (e) {}
  return false;
}
function showCopyModal(payload) {
  copyModalText.value = payload; copyModal.hidden = false;
  try { copyModalText.focus(); copyModalText.select(); } catch (e) {}
}
/* ---------- 하단 공유 팝업 시트 ---------- */
const shareSheet = $('shareSheet'), shareSheetBadge = $('shareSheetBadge'), shareSheetCode = $('shareSheetCode');
const shareSheetLink = $('shareSheetLink'), shareSheetOther = $('shareSheetOther');
let shareSheetData = null, shareSheetTimer = null;
function openShareSheet(link, text, copied) {
  shareSheetData = { link, text };
  if (shareSheetBadge) {
    shareSheetBadge.textContent = copied ? '링크 복사 완료! ✓' : '복사가 안 됐어요 — 길게 눌러 복사하세요';
    shareSheetBadge.classList.toggle('warn', !copied);
  }
  if (shareSheetCode) { shareSheetCode.textContent = S.room || ''; shareSheetCode.hidden = !S.room; }
  if (shareSheetLink) shareSheetLink.textContent = link;
  if (shareSheetOther) shareSheetOther.hidden = !(navigator.share && typeof navigator.share === 'function');
  if (!shareSheet) return;
  shareSheet.hidden = false;
  clearTimeout(shareSheetTimer);
  requestAnimationFrame(() => shareSheet.classList.add('open'));
  vibrate(12);
}
function closeShareSheet() {
  if (!shareSheet || shareSheet.hidden) return;
  shareSheet.classList.remove('open');
  shareSheetTimer = setTimeout(() => { shareSheet.hidden = true; }, 180);
}
if (shareSheet) {
  $('shareSheetBackdrop').onclick = () => closeShareSheet();
  $('shareSheetClose').onclick = () => closeShareSheet();
  $('shareSheetRecopy').onclick = async () => {
    if (!shareSheetData) return;
    const ok = await copyPayload(shareSheetData.text + '\n' + shareSheetData.link);
    shareSheetBadge.textContent = ok ? '링크 복사 완료! ✓' : '복사가 안 됐어요 — 길게 눌러 복사하세요';
    shareSheetBadge.classList.toggle('warn', !ok);
    if (ok) { Sound.pop(); vibrate(12); }
  };
  shareSheetOther.onclick = async () => {
    if (!shareSheetData) return;
    try {
      await navigator.share({ title: '복불복 미니게임 · 실시간 알까기', text: shareSheetData.text, url: shareSheetData.link });
      closeShareSheet();
    } catch (e) {}
  };
}
$('copyModalClose').onclick = () => { copyModal.hidden = true; };

/* ============================================================
   EVENT WIRING
   ============================================================ */
$('hubBtn').onclick = (e) => { e.preventDefault(); Sound.pop(); location.href = '../index.html'; };
$('brandBtn').onclick = () => {
  if (S.screen === 'home') { if (S.sub === 'room') goHomePick(); return; }
  if (S.solo) { if (confirm('혼자 테스트를 끝내고 홈으로 나갈까요?')) leaveRoom(); return; }
  if (S.room) { if (confirm('방에서 나갈까요?')) leaveRoom(); }
  else { showScreen('home'); }
};
$('homeCodeBtn').onclick = () => { const v = readCodeInput($('homeCodeInput'), $('homeCodeErr')); if (v) { Sound.ensure(); Sound.ready(true); enterRoom(v, { asCreator: false }); } };
$('homeCodeBtn2').onclick = () => { const v = readCodeInput($('homeCodeInput2'), $('homeCodeErr2')); if (v) { Sound.ensure(); Sound.ready(true); enterRoom(v, { asCreator: false }); } };
$('homeCodeInput').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); });
$('homeCodeInput2').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); });
$('homeCodeInput').addEventListener('keydown', e => { if (e.key === 'Enter') $('homeCodeBtn').click(); });
$('homeCodeInput2').addEventListener('keydown', e => { if (e.key === 'Enter') $('homeCodeBtn2').click(); });
$('homeBack').onclick = () => { Sound.pop(); goHomePick(); };
$('makeRoomBtn').onclick = makeRoom;
$('soloBtn').onclick = startSolo;
$('joinShareBtn').onclick = doShare;
$('joinCopyBtn').onclick = doCopy;
$('lobbyShareBtn').onclick = doShare;
$('lobbyCopyBtn').onclick = doCopy;
/* 로비 봇 추가/제거 (방장 전용 버튼, 손님에게는 숨김) */
$('addBotBlue').onclick = () => { Sound.ensure(); hostAddBot('blue'); };
$('addBotRed').onclick = () => { Sound.ensure(); hostAddBot('red'); };
for (const el of [teamBlueList, teamRedList]) {
  el.addEventListener('click', e => {
    const b = e.target && e.target.closest ? e.target.closest('[data-del]') : null;
    if (b) { Sound.ensure(); hostRemoveBot(b.getAttribute('data-del')); }
  });
}
$('joinCancelBtn').onclick = () => { Sound.pop(); cancelJoin(); };
loginForm.addEventListener('submit', e => {
  e.preventDefault();
  Sound.ensure();
  if (S.joinPending) return;
  const raw = normalizeName(nameInput.value);
  if (!raw) { joinErr.textContent = '이름을 입력해 주세요'; joinErr.hidden = false; shakeEl(nameInput); try { nameInput.focus(); } catch (err) {} return; }
  S.myName = raw;
  saveProfile({ name: S.myName });
  joinErr.hidden = true;
  startJoin();
});
nameInput.addEventListener('input', () => { if (!joinErr.hidden) joinErr.hidden = true; });
window.addEventListener('popstate', () => { routeFromURL(); });
window.addEventListener('pagehide', () => {
  if (NET.room && S.joined && !S.isHost) { try { netSend({ t: 'bye', id: S.myId }); } catch (e) {} }
});

/* ---------- routing ---------- */
function routeFromURL() {
  const params = new URLSearchParams(location.search);
  const raw = params.get('room');
  const r = String(raw || '').trim().toUpperCase();
  if (/^[A-Z]{4}$/.test(r)) { enterRoom(r, { asCreator: false, fromLoad: S.screen === 'home' && !S.room }); return; }
  if (raw) toast('방 코드가 올바르지 않아요 (영문 4글자)', 2800);
  if (S.room || S.solo) { leaveRoom(); return; }
  showScreen('home'); updateNetPill();
}
/* 안드로이드 뒤로 가기 → 홈으로 (네이티브에서 호출) */
window.__alkkagiGoHome = function () {
  try {
    if (S.screen === 'home') { if (S.sub === 'room') goHomePick(); return; }
    if (S.solo || S.room) leaveRoom();
    else { showScreen('home'); goHomePick(); }
  } catch (e) {}
};

/* ---------- init ---------- */
renderGameList();
updateNetPill();
routeFromURL();
if (S.screen === 'home' && !S.room) showScreen('home');

/* ---------- debug hooks (테스트용) ---------- */
window.__ak = {
  VERSION, S, HOST, NET, W, H, DECEL, MAX_V, MIN_V, MAX_DRAG, MIN_DRAG, COOL_MS, KINDS, PIECE_TPL, DEALS, TOPIC_BASE, PUBLIC_URL,
  colX, rowY,
  debug: {
    state() {
      return {
        screen: S.screen, room: S.room, solo: !!S.solo, myId: S.myId, name: S.myName,
        isHost: S.isHost, hostId: S.hostId, term: S.term, phase: S.phase,
        winner: S.winner, mvp: S.mvp, cdShown: S.cdShown, joining: S.joinPending,
        alive: { blue: teamAlive('blue'), red: teamAlive('red') },
        players: S.players.map(p => ({ id: p.id, name: p.name, team: p.team, seat: p.seat, ready: !!p.ready, left: !!p.left, bot: !!p.bot, inM: p.inM !== false, captures: p.captures || 0, host: p.id === S.hostId, botAt: p.bot ? Math.round(p.botAt || 0) : 0 })),
        pieces: S.pieces.map(pc => ({ id: pc.id, kind: pc.kind, team: pc.team, owner: pc.owner, ch: pc.ch, x: +pc.x.toFixed(1), y: +pc.y.toFixed(1), vx: +(pc.vx || 0).toFixed(1), vy: +(pc.vy || 0).toFixed(1), alive: !!pc.alive, deadSeq: pc.deadSeq || 0, lastHitBy: pc.lastHitBy || null, coolRemaining: Math.round(coolRemaining(pc, performance.now())) })),
        disp: Array.from(S.disp.entries()).map(([id, p]) => ({ id, x: +p.x.toFixed(1), y: +p.y.toFixed(1) })),
        trays: {
          red: S.pieces.filter(p => !p.alive && p.team === 'red').map(p => p.id),
          blue: S.pieces.filter(p => !p.alive && p.team === 'blue').map(p => p.id)
        },
        brokers: Array.from(NET.clients.values()).filter(r => r.ok).map(r => r.name),
        snapsN: S.snaps.length, fxLog: S.fxLog.slice(-16),
        lastFlick: S.lastFlick ? { pid: S.lastFlick.pid, id: S.lastFlick.id, vx: S.lastFlick.vx, vy: S.lastFlick.vy, p: S.lastFlick.p, t: S.lastFlick.t } : null,
        scale: S.lay ? +(S.lay.scale || 0).toFixed(3) : 0,
        resultHidden: resultOverlay.hidden, countdownHidden: countdown.hidden,
        trayRedKey: trayRedList.dataset.key || '', trayBlueKey: trayBlueList.dataset.key || ''
      };
    },
    boardToClient(x, y) {
      const rect = cv.getBoundingClientRect(); const lay = S.lay || { scale: 1, ox: 0, oy: 0 };
      return { x: rect.left + lay.ox + x * lay.scale, y: rect.top + lay.oy + y * lay.scale };
    },
    hostApplyFlick(pid, pieceId, vx, vy) { return hostApplyFlick(pid, pieceId, vx, vy); },
    flickToward(pid, pieceId, tx, ty, speed) {
      if (!S.isHost) return false;
      const pc = pieceById(pieceId); if (!pc) return false;
      const dx = tx - pc.x, dy = ty - pc.y, L = Math.hypot(dx, dy) || 1;
      const v = Math.min(MAX_V, speed || 120);
      return hostApplyFlick(pid, pieceId, dx / L * v, dy / L * v);
    },
    setPiece(pieceId, x, y) {
      if (!S.isHost) return false;
      const pc = pieceById(pieceId); if (!pc) return false;
      pc.x = x; pc.y = y; pc.vx = 0; pc.vy = 0; bcastState(); return true;
    },
    resetCooldowns() { if (!S.isHost) return; for (const pc of S.pieces) pc.coolUntil = 0; },
    pieceById, teamAlive, coolRemaining, fireFlick, switchTeam, hostBeginMatch, hostStartCountdown, hostBeginPlay, hostRematchToLobby, endMatch,
    leaveRoom, netSend, hostStartGame, toggleReady, doRematch, doShare,
    hostAddBot, hostRemoveBot, hostBotsTick, hostBotFire,
    logs() { return S.fxLog.slice(); }
  }
};
})();
