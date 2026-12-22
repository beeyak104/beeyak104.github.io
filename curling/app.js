/* ============================================================
   병뚜껑 컬링 (CAP CURLING) — app.js (v1.2.0)
   서버 없이 공개 MQTT-over-WSS 릴레이(mesh)로 방을 동기화한다.
   방장(방을 만든 사람)이 병뚜껑 물리(발사·탄성 충돌·마찰 감속·판 밖 낙하)를
   돌리고 16Hz 스냅샷을 publish하면, 참가자들은 보간해서 그리고 자기 턴에
   'flick'을 보낸다.

   규칙
   - 각자 자기 이름·색의 금속 병뚜껑을 아래 시작존에서 손가락으로 쓸어(플릭)
     보드 위(아래 → 위)로 날린다. 먼저 날린 병뚜껑은 그 자리에 그대로 남아
     다음 사람이 뒤에서 날려 쳐내거나 밀어낼 수 있다.
   - 가운데 원(하우스)에 더 가까이 멈출수록 높은 등수. 판 밖(가장자리·끝)으로
     떨어지면 탈락(최하위).
   - 3판 2선승. 1판은 '순서 뽑기' 무작위, 2판부터는 지난 판 꼴찌가 투척 순서를
     직접 정한다(▲▼ 편집 → 확정).
   - 방장 자동 레디, 링크로 이름만 넣고 입장, 혼자 테스트(봇 2개) 지원.
   - v1.0.1 (복불복 미니게임 통합): 카톡 직접 공유(앱) + 다크 글래스 하단 공유 팝업 시트(웹/카톡 인앱),
     방장 대기 안내, localStorage 방장 백업(2시간), ← 미니게임 홈 네비게이션
   - v1.1.0 (긴 맵 · 사방 낙하 · 움직이는 장애물 · 예측 제거): 보드 H=140→230,
     도착지점 예측(정지점 링·도착 안내·경고 문구) 완전 삭제(짧은 방향 화살표 + 세기%만),
     부드러운 카메라 추적(추적/전체 토글 + 미니맵), 4면(위·아래·좌·우) 테이블 낙 OUT,
     좌우 왕복 메탈 슬라이딩 바 2개(경과시간 tau의 순수 함수로 동기화, 벨트 접선 임펄스)
   - v1.2.0 (로비 봇 추가/제거 · 멀티 혼합): 방장이 로비에서 [+ 봇 추가]/[✕]로 봇을 넣고 뺀다
     (최대 8명, 봇은 항상 자동 레디 ✓, 방장·게스트 화면에 즉시 동기화). 사람 1명 + 봇 1명 이상이면
     바로 시작 가능. 봇 차례엔 0.9~1.5초 뒤 슬라이딩 바를 피해 발사(방장 시뮬레이션 → 게스트 동기화),
     2판부터 꼴찌가 봇이면 약 1.0초 뒤 봇이 자동으로 순서를 정해 게임이 멈추지 않는다.
   ============================================================ */
(() => {
'use strict';

/* ---------- constants ---------- */
const VERSION = '1.2.0';
const PUBLIC_URL = 'https://beeyak104.github.io/curling/';
const TOPIC_BASE = 'capcurl/v1/';

/* 보드(월드) 좌표: W x H, 하우스 중심 C, 시작존 LAUNCH — v1.1.0 긴 테이블 (100 x 230) */
const W = 100, H = 230, R = 4.6;
const C = { x: 50, y: 42 };
const HOUSE_R = 22, MID_R = 14, IN_R = 7, BTN_R = 2.6;
const LAUNCH = { x: 50, y: 210 };
const DECEL = 70;        // 마찰 감속(유닛/초^2) — 정지 거리 = v^2 / (2*DECEL)
const MIN_V = 62, MAX_V = 196;       // 재캘리브레이션(H=230): 62~75% 플릭 → 하우스(중심 168유닛) 안착, 82%↑ → 넘어가거나 장애물·옆로 OUT
const MAX_DRAG = 56, MIN_DRAG = 5;   // 쓸기 길이 → 발사 세기(유닛)
const STOP_V = 2.2, REST = 0.92;     // 정지 판정 속도 / 병뚜껑 충돌 반발계수
const BAR_REST = 0.96;               // 슬라이딩 바 반발계수
const OUT_MARGIN = R * 0.2;          // 4면 낙하: 테이블 밖으로 이만큼 벗어나면 추락
/* 움직이는 장애물 — 좌우 왕복 메탈 슬라이딩 바 2개 (위치는 경과시간 tau의 순수 함수) */
const BARS = [
  { id: 0, y: 150, w: 26, h: 5.2, amp: 33, speed: 1.02, phase: 0.0, col: '#4CC9FF', col2: '#9FE8FF' },
  { id: 1, y: 105, w: 24, h: 5.2, amp: 35, speed: 1.46, phase: 1.9, col: '#FF7AC8', col2: '#FFC7EC' }
];
const CAM_HOLD_MS = 800;             // 정지 후 결과를 보여 주는 시간
const MIN_VIEW_H = 120;              // 추적 카메라 최소 세로 시야(월드 유닛)
const MAX_ROUNDS = 3, WINS_NEEDED = 2, MAX_PLAYERS = 8;
const SNAP_MS = 62;                  // ~16Hz
const AUTO_TURN_MS = 40000;          // 40초 동안 안 던지면 자동으로 한 번 던짐(방치 방지)

const BROKERS = [
  { name: 'shiftr',   url: 'wss://public.cloud.shiftr.io:443/mqtt', opts: { username: 'public', password: 'public' } },
  { name: 'tbmq',     url: 'wss://demo.tbmq.io:443/mqtt',          opts: { username: 'demo' } },
  { name: 'coreflux', url: 'wss://iot.coreflux.cloud:443/mqtt',    opts: {} },
  { name: 'emqx',     url: 'wss://broker.emqx.io:8084/mqtt',       opts: {} }
];

/* 병뚜껑 색 (네온 메탈) */
const COLORS = [
  { id: 0, name: '골드',    bg: '#FFD24C', hi: '#FFF6C9', dark: '#7A5200' },
  { id: 1, name: '코랄',    bg: '#FF5E6C', hi: '#FFC7CC', dark: '#7C1622' },
  { id: 2, name: '민트',    bg: '#3EE6B0', hi: '#C4FFEC', dark: '#0B6A4F' },
  { id: 3, name: '시안',    bg: '#4CC9FF', hi: '#CDF2FF', dark: '#0D587F' },
  { id: 4, name: '핑크',    bg: '#FF7AC8', hi: '#FFD2EE', dark: '#8A2460' },
  { id: 5, name: '바이올렛', bg: '#A78BFA', hi: '#E5DBFF', dark: '#432A99' },
  { id: 6, name: '오렌지',  bg: '#FFA24C', hi: '#FFDFBC', dark: '#8A4A10' },
  { id: 7, name: '라임',    bg: '#B6F35C', hi: '#E9FFC7', dark: '#4F820D' }
];

/* 로비 봇 로스터 — 방장이 추가/제거 (봇 알파·베타·감마…) */
const BOT_DEFS = [
  { id: 'bot-a', name: '봇 알파' },
  { id: 'bot-b', name: '봇 베타' },
  { id: 'bot-c', name: '봇 감마' },
  { id: 'bot-d', name: '봇 델타' },
  { id: 'bot-e', name: '봇 엡실론' },
  { id: 'bot-f', name: '봇 제타' },
  { id: 'bot-g', name: '봇 에타' },
  { id: 'bot-h', name: '봇 세타' }
];

const GAMES = [
  { id: 'curling', title: '병뚜껑 컬링', desc: '손가락으로 병뚜껑을 튕겨 하우스 한가운데로! 먼저 던진 병뚜껑은 그대로 남아 쳐낼 수 있어요', tag: '2~8명 · 3판 2선승 · 링크로 바로 참여', available: true }
];

/* ---------- tiny helpers ---------- */
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r1 = v => Math.round(v * 10) / 10;
const r2 = v => Math.round(v * 100) / 100;
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m])); }
function normalizeName(v) { return Array.from(String(v || '').replace(/\s+/g, ' ').trim()).slice(0, 10).join(''); }
function normKey(v) { return normalizeName(v).toLowerCase(); }
function hexA(hex, a) {
  const h = String(hex).replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
  return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
}
function roundRectPath(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath(); ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/* ---------- profile (localStorage) ---------- */
function loadProfile() {
  try {
    const raw = localStorage.getItem('capcurl.profile');
    if (raw) { const o = JSON.parse(raw); return { name: normalizeName(o.name), color: (o.color | 0) % COLORS.length }; }
  } catch (e) {}
  return { name: '', color: 0 };
}
function saveProfile(prof) {
  try { localStorage.setItem('capcurl.profile', JSON.stringify({ name: prof.name, color: prof.color })); } catch (e) {}
  S.profile = { name: prof.name, color: prof.color };
}

/* ---------- state ---------- */
const S = {
  ver: VERSION,
  screen: 'home', sub: 'pick', pickedGame: null,
  room: null, creator: false, solo: false,
  myId: (() => {
    try { let v = sessionStorage.getItem('capcurl.id'); if (!v) { v = 'c' + Math.random().toString(36).slice(2, 8); sessionStorage.setItem('capcurl.id', v); } return v; }
    catch (e) { return 'c' + Math.random().toString(36).slice(2, 8); }
  })(),
  profile: loadProfile(),
  myName: '', myColor: 0, colorSel: 0,
  joined: false, joinPending: false, joinT0: 0, joinAttempt: 0,
  isHost: false, hostId: null, term: 0,
  /* 경기 상태 */
  phase: 'lobby',            // lobby | order | playing | roundEnd
  round: 0,
  orderMode: 'shuffle',      // shuffle | pick
  order: [], orderReady: false, orderBy: '',
  turnIdx: 0, lastPlaceId: null,
  caps: [], moving: false,
  roundRank: [], roundWinner: null, roundLast: null, finalRank: [], matchOver: false,
  players: [], lastSeen: {},
  /* 네트워크 */
  seen: new Set(), seenQ: [], midN: 0,
  /* 보기/연출 */
  fx: [], snaps: [], disp: new Map(), trails: new Map(), prevCaps: new Map(), hitCd: new Map(),
  lay: null, dpr: 1, shake: null, lastFlick: null,
  viewFull: false, cam: { y: null, target: 0, lastY: null, holdUntil: 0 }, wasMoving: false, tauSync: null,
  shuffleAnim: null, shuffleTimer: null, shuffleEndTimer: null,
  editOrder: null, editFor: '',
  fxLog: [],
  ovOrderKey: '', ovRoundKey: '', turnFlashKey: '', resultKey: '',
  lastHint: '', lastScoreHTML: ''
};
S.colorSel = S.profile.color || 0;

const HOST = { lastTick: 0, moveStart: 0, outN: 0, snapSeq: 0, botTimer: null, autoTimer: null, botPickTimer: null, roundEndAt: 0, takeoverTimer: null, lastStateBeat: 0, tau0: 0 };
const NET = { room: null, topic: null, clients: new Map(), token: 0 };
const JOIN = { helloTimer: null, rehello: null };

/* ---------- DOM refs ---------- */
const scrHome = $('scr-home'), scrJoin = $('scr-join'), scrLobby = $('scr-lobby'), scrGame = $('scr-game');
const homePick = $('homePick'), homeRoom = $('homeRoom');
const gameList = $('gameList'), pickedCard = $('pickedCard');
const nameInput = $('nameInput'), colorRow = $('colorRow'), loginForm = $('loginForm');
const joinErr = $('joinErr'), joinBtn = $('joinBtn'), joinStatus = $('joinStatus'), joinStatusText = $('joinStatusText'), joinCancelBtn = $('joinCancelBtn');
const joinCodeTiles = $('joinCodeTiles'), joinLinkText = $('joinLinkText'), joinKicker = $('joinKicker'), joinCodeHint = $('joinCodeHint'), loginTitle = $('loginTitle');
const lobbyCodeTiles = $('lobbyCodeTiles'), lobbyLink = $('lobbyLink'), rosterCount = $('rosterCount'), rosterList = $('rosterList'), lobbyActions = $('lobbyActions'), lobbyGameBanner = $('lobbyGameBanner');
const cv = $('board'), cctx = cv.getContext('2d'), boardWrap = $('boardWrap');
const hudRound = $('hudRound'), hudTurn = $('hudTurn'), hudAlive = $('hudAlive');
const hintBar = $('hintBar'), turnFlash = $('turnFlash'), turnFlashTxt = $('turnFlashTxt'), spectateTag = $('spectateTag');
const scoreStrip = $('scoreStrip');
const orderOverlay = $('orderOverlay'), orderKicker = $('orderKicker'), orderTitle = $('orderTitle'), orderSub = $('orderSub'), orderBody = $('orderBody'), orderActions = $('orderActions');
const roundOverlay = $('roundOverlay'), roundKicker = $('roundKicker'), roundWinner = $('roundWinner'), roundSub = $('roundSub'), rankList = $('rankList'), roundActions = $('roundActions'), roundHint = $('roundHint');
const netPill = $('netPill'), netPillTxt = $('netPillTxt'), roomPill = $('roomPill');
const toastEl = $('toast'), copyModal = $('copyModal'), copyModalText = $('copyModalText');
const viewToggle = $('viewToggle'), viewToggleTxt = $('viewToggleTxt');

/* ---------- small utilities ---------- */
let toastTimer = null;
function toast(msg, ms) {
  toastEl.textContent = msg; toastEl.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { toastEl.hidden = true; }, ms || 2400);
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
function colorOf(p) { return COLORS[(((p && p.color) | 0) % COLORS.length + COLORS.length) % COLORS.length]; }
function codeTilesHTML(code) { return Array.from(code || '').map(ch => `<span class="code-tile">${esc(ch)}</span>`).join(''); }
function isNativeApp() { return !!(window.LuckyBridge || window.CapCurlingBridge) || location.hostname === 'appassets.androidplatform.net'; }
function shareLink() {
  const base = isNativeApp() ? PUBLIC_URL : (location.origin + location.pathname);
  return base + '?room=' + (S.room || '');
}
function shareText() {
  return `🥌 병뚜껑 컬링 같이 하자!\n손가락으로 병뚜껑을 튕겨 하우스 한가운데로 — 뒤에서 날려 쳐낼 수도 있어요\n방 코드: ${S.room}`;
}

/* ---------- bridge / host flag (localStorage 2시간 백업) ---------- */
function bridge() { return window.LuckyBridge || window.CapCurlingBridge || null; }
const HOST_FLAG_TTL = 2 * 60 * 60 * 1000;
function saveHostFlag(room) {
  try { sessionStorage.setItem('capcurl.host.' + room, '1'); } catch (e) {}
  try { localStorage.setItem('capcurl.host.' + room, JSON.stringify({ room, ts: Date.now() })); } catch (e) {}
}
function readHostFlag(room) {
  try { if (sessionStorage.getItem('capcurl.host.' + room) === '1') return true; } catch (e) {}
  try {
    const raw = localStorage.getItem('capcurl.host.' + room);
    if (raw) {
      let obj = null;
      try { obj = JSON.parse(raw); } catch (e) { obj = raw === '1' ? { room, ts: Date.now() } : null; }
      if (obj && obj.room === room && Date.now() - (+obj.ts || 0) < HOST_FLAG_TTL) return true;
      localStorage.removeItem('capcurl.host.' + room);
    }
  } catch (e) {}
  return false;
}
function clearHostFlag(room) {
  if (!room) return;
  try { sessionStorage.removeItem('capcurl.host.' + room); } catch (e) {}
  try { localStorage.removeItem('capcurl.host.' + room); } catch (e) {}
}
function activePlayers() { return S.players.filter(p => !p.left && p.inM !== false); }
function capOf(pid) { for (const c of S.caps) if (c.pid === pid) return c; return null; }
function activeTurnPid() {
  if (S.phase !== 'playing') return null;
  if (S.turnIdx >= S.order.length) return null;
  return S.order[S.turnIdx] || null;
}

/* ---------- 공유 경과시간 tau (장애물 동기화용) ---------- */
function tauMs(now) {
  if (S.isHost) return HOST.tau0 ? Math.max(0, now - HOST.tau0) : 0;
  if (S.tauSync) return Math.max(0, S.tauSync.ms + (now - S.tauSync.at));
  return 0;
}
function tauSec(now) { return tauMs(now) / 1000; }
/* 장애물 위치는 tau의 순수 함수 — 방장·게스트가 같은 tau면 정확히 같은 자리 */
function barPos(b, tau) {
  const ph = b.speed * tau + b.phase;
  return { x: W / 2 + b.amp * Math.sin(ph), vx: b.amp * b.speed * Math.cos(ph) };
}

/* ---------- sound (WebAudio, first gesture unlock) ---------- */
const Sound = (() => {
  let ctx = null;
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
  return {
    ensure, tone,
    /* 병뚜껑 "팅!" */
    ping(p) { p = p == null ? 0.6 : p; tone(1500 + Math.random() * 300, 880, 0.07, 'triangle', 0.06 + 0.05 * p); tone(2600, 1850, 0.05, 'square', 0.022 + 0.02 * p); tone(640, 460, 0.09, 'sine', 0.04 + 0.03 * p); },
    /* 충돌 "깡!" */
    clank(p) { p = p == null ? 0.5 : p; tone(250, 105, 0.12, 'square', 0.035 + 0.055 * p); tone(1150, 360, 0.09, 'sawtooth', 0.028 + 0.045 * p); tone(1900, 900, 0.05, 'triangle', 0.03 * p); },
    /* 낙하 "뚝!" */
    thud() { tone(150, 52, 0.32, 'sine', 0.13); tone(90, 38, 0.3, 'triangle', 0.07); tone(330, 110, 0.12, 'sawtooth', 0.03); },
    /* 하우스 안착 */
    chime(ring) {
      const seq = ring === 0 ? [880, 1320, 1760, 2200] : ring === 1 ? [784, 1175, 1568] : ring === 2 ? [698, 1047] : [587, 880];
      seq.forEach((f, i) => tone(f, f, 0.15, 'sine', 0.085, i * 0.075));
    },
    win() { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, f, 0.18, 'triangle', 0.1, i * 0.11)); },
    pop(p) { p = p || 1; tone(500 + Math.random() * 180, 230, 0.09, 'sine', 0.11 * p); tone(880, 480, 0.04, 'triangle', 0.05 * p); },
    tick() { tone(660, 660, 0.07, 'triangle', 0.09); },
    go() { tone(880, 1320, 0.22, 'triangle', 0.12); tone(660, 990, 0.16, 'square', 0.04, 0.05); },
    join() { tone(520, 780, 0.12, 'sine', 0.09); },
    ready(on) { if (on) { tone(700, 940, 0.1, 'sine', 0.09); tone(940, 1180, 0.1, 'sine', 0.08, 0.08); } else tone(520, 390, 0.09, 'sine', 0.07); },
    out(v) { tone(440, 130, 0.3, 'triangle', 0.1 * (v || 1)); },
    shuffle() { for (let i = 0; i < 12; i++) tone(620 + i * 45, 620 + i * 45, 0.04, 'triangle', 0.055, i * 0.12); }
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
  let ok = 0; const total = NET.clients.size;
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
      <div class="game-emoji"><i class="orb"></i></div>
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
    <div class="game-emoji"><i class="orb"></i></div>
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
   MATCH FLOW (host)
   ============================================================ */
function newPlayerObj(id, name, color, seat, opts) {
  opts = opts || {};
  return { id, name, color, wins: 0, ready: !!opts.ready, seat, left: false, bot: !!opts.bot, inM: opts.inM !== false, lastRank: 0, joinedAt: Date.now() };
}

/* 1인 테스트: 나 + 봇 2개 */
function startSolo() {
  Sound.ensure(); Sound.ready(true); vibrate(15);
  if (NET.room) netDisconnect();
  resetRoomState();
  try { history.replaceState(null, '', location.pathname); } catch (e) {}
  S.solo = true; S.creator = false;
  S.isHost = true; S.hostId = S.myId; S.term = 1;
  S.joined = true; S.joinPending = false;
  S.myName = normalizeName(S.profile && S.profile.name) || '나';
  S.myColor = ((((S.profile && S.profile.color) | 0) % COLORS.length) + COLORS.length) % COLORS.length;
  const bc = [1, 2, 3, 4, 5, 6, 7, 0].filter(c => c !== S.myColor).slice(0, 2);
  S.players = [
    newPlayerObj(S.myId, S.myName, S.myColor, 0, { ready: true, inM: true }),
    newPlayerObj(BOT_DEFS[0].id, BOT_DEFS[0].name, bc[0], 1, { ready: true, bot: true, inM: true }),
    newPlayerObj(BOT_DEFS[1].id, BOT_DEFS[1].name, bc[1], 2, { ready: true, bot: true, inM: true })
  ];
  S.lastSeen[S.myId] = performance.now();
  updateNetPill();
  hostBeginMatch();
}

function soloNewMatch() {
  if (!S.solo || !S.isHost) return;
  hostBeginMatch();
}

function hostBeginMatch() {
  if (!S.isHost) return;
  clearTimeout(HOST.botTimer); clearTimeout(HOST.botPickTimer); clearTimeout(HOST.autoTimer);
  for (const p of S.players) { if (!p.left) { p.wins = 0; p.lastRank = 0; p.inM = true; p.ready = (p.id === S.hostId) || p.bot; } }
  S.round = 1; S.phase = 'order'; S.orderMode = 'shuffle'; S.orderReady = false; S.orderBy = '';
  S.order = []; S.turnIdx = 0; S.caps = []; S.moving = false; S.snaps = [];
  S.roundRank = []; S.roundWinner = null; S.roundLast = null; S.matchOver = false; S.finalRank = [];
  S.lastPlaceId = null; S.editOrder = null; S.lastFlick = null;
  HOST.outN = 0; HOST.roundEndAt = 0; HOST.moveStart = 0; HOST.tau0 = 0; HOST.lastTick = 0;
  S.cam.holdUntil = 0; S.cam.lastY = null; S.wasMoving = false;
  clearViewFx(); S.ovOrderKey = ''; S.ovRoundKey = ''; S.turnFlashKey = ''; S.resultKey = '';
  bcastState(); syncScreenFromPhase(); onRosterChanged();
}

function hostShuffle() {
  if (!S.isHost || S.phase !== 'order' || S.orderMode !== 'shuffle' || S.orderReady) return;
  const ids = activePlayers().map(p => p.id);
  if (!ids.length) return;
  for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = ids[i]; ids[i] = ids[j]; ids[j] = t; }
  S.order = ids; S.orderReady = true; S.orderBy = 'shuffle';
  Sound.ensure(); vibrate(15);
  bcastState();
  startShuffleAnim();
  onRosterChanged();
}

function hostApplyOrderPick(order, byId) {
  if (!S.isHost || S.phase !== 'order') return;
  const valid = activePlayers().map(p => p.id);
  if (!Array.isArray(order) || order.length !== valid.length) return;
  const setO = new Set(order);
  if (setO.size !== valid.length || valid.some(id => !setO.has(id))) return;
  S.order = order.slice(); S.orderReady = true; S.orderBy = byId; S.orderMode = 'pick';
  S.editOrder = null;
  Sound.ensure(); Sound.ready(true); vibrate(15);
  bcastState(); onRosterChanged();
}

/* 봇이 꼴찌인 경우 자동으로 순서 정하기 — 약 1.0초 뒤 봇이 순서를 결정·확정한다(봇은 자기 차례를 마지막으로 둔다) */
function scheduleBotOrder() {
  clearTimeout(HOST.botPickTimer);
  if (!S.isHost || S.phase !== 'order' || S.orderMode !== 'pick' || S.orderReady) return;
  const lp = findP(S.lastPlaceId);
  if (!lp || !lp.bot) return;
  HOST.botPickTimer = setTimeout(() => {
    if (!S.isHost || S.phase !== 'order' || S.orderMode !== 'pick' || S.orderReady) return;
    const ids = activePlayers().map(p => p.id).filter(id => id !== S.lastPlaceId);
    ids.push(S.lastPlaceId);
    hostApplyOrderPick(ids, S.lastPlaceId);
  }, 1000);
}

function hostNextRound() {
  if (!S.isHost || S.phase !== 'roundEnd' || S.matchOver) return;
  clearTimeout(HOST.botTimer); clearTimeout(HOST.botPickTimer); clearTimeout(HOST.autoTimer);
  S.round++;
  S.phase = 'order'; S.orderMode = 'pick'; S.orderReady = false; S.orderBy = '';
  S.order = []; S.turnIdx = 0; S.caps = []; S.moving = false; S.snaps = [];
  S.roundRank = []; S.roundWinner = null; S.roundLast = null; S.matchOver = false; S.finalRank = [];
  S.editOrder = null; S.lastFlick = null;
  HOST.outN = 0; HOST.roundEndAt = 0; HOST.moveStart = 0; HOST.tau0 = 0;
  S.cam.holdUntil = 0; S.cam.lastY = null; S.wasMoving = false;
  clearViewFx(); S.ovOrderKey = ''; S.ovRoundKey = ''; S.turnFlashKey = ''; S.resultKey = '';
  Sound.pop(); vibrate(10);
  bcastState(); syncScreenFromPhase(); onRosterChanged();
  scheduleBotOrder();
}

function hostNewMatch() {
  if (!S.isHost || S.phase !== 'roundEnd') return;
  clearTimeout(HOST.botTimer); clearTimeout(HOST.botPickTimer); clearTimeout(HOST.autoTimer);
  S.phase = 'lobby'; S.round = 0; S.order = []; S.orderMode = 'shuffle'; S.orderReady = false; S.orderBy = '';
  S.turnIdx = 0; S.caps = []; S.moving = false; S.snaps = [];
  S.roundRank = []; S.roundWinner = null; S.roundLast = null; S.matchOver = false; S.finalRank = [];
  S.lastPlaceId = null; S.editOrder = null; S.lastFlick = null;
  HOST.outN = 0; HOST.roundEndAt = 0; HOST.moveStart = 0; HOST.tau0 = 0;
  S.cam.holdUntil = 0; S.cam.lastY = null; S.wasMoving = false;
  clearViewFx(); S.ovOrderKey = ''; S.ovRoundKey = ''; S.turnFlashKey = ''; S.resultKey = '';
  S.players = S.players.filter(p => !p.left);
  for (const p of S.players) { p.wins = 0; p.lastRank = 0; p.ready = (p.id === S.myId) || p.bot; }
  bcastState(); syncScreenFromPhase(); onRosterChanged();
  Sound.ready(true);
}

function hostStartPlay() {
  if (!S.isHost || S.phase !== 'order' || !S.orderReady || !S.order.length) return;
  clearTimeout(HOST.botTimer); clearTimeout(HOST.autoTimer);
  S.phase = 'playing'; S.turnIdx = 0; S.caps = []; S.moving = false; S.snaps = [];
  HOST.outN = 0; HOST.roundEndAt = 0; HOST.moveStart = 0; S.lastFlick = null;
  HOST.tau0 = performance.now();          // 판 시작 = 경과시간 tau 0 (장애물 동기화 기준)
  S.cam.holdUntil = 0; S.cam.lastY = null; S.wasMoving = false;
  clearViewFx(); S.ovOrderKey = ''; S.ovRoundKey = ''; S.turnFlashKey = ''; S.resultKey = '';
  spawnCap(S.order[0]);
  fxBroadcast({ k: 'go', round: S.round }, false);
  Sound.ensure(); vibrate(20);
  bcastState(); syncScreenFromPhase(); onRosterChanged();
  hostAfterSpawn();
}

/* ---------- caps: spawn / physics (host) ---------- */
function spawnCap(pid) {
  const xs = [LAUNCH.x, 43, 57, 36, 64, 29, 71, 22, 78];
  let x = LAUNCH.x;
  for (const cx of xs) {
    if (!S.caps.some(c => c.alive && Math.hypot(c.x - cx, c.y - LAUNCH.y) < R * 2 + 1.4)) { x = cx; break; }
  }
  S.caps.push({ pid, x, y: LAUNCH.y, vx: 0, vy: 0, alive: true, outOrder: 0, launched: false, moved: false });
}

function hostAfterSpawn() {
  clearTimeout(HOST.botTimer); clearTimeout(HOST.autoTimer);
  if (!S.isHost || S.phase !== 'playing' || S.moving) return;
  const pid = S.order[S.turnIdx];
  if (!pid) return;
  const p = findP(pid);
  if (p && p.bot) {
    HOST.botTimer = setTimeout(() => {
      if (!S.isHost || S.phase !== 'playing' || S.moving) return;
      if (S.order[S.turnIdx] !== pid) return;
      hostBotFlick(pid);
    }, 900 + Math.round(Math.random() * 100));   // 계획 시작 0.9~1.0초 + 타이밍 대기(최대 0.5초) = 0.9~1.5초
  } else {
    HOST.autoTimer = setTimeout(() => {
      if (!S.isHost || S.phase !== 'playing' || S.moving) return;
      if (S.order[S.turnIdx] !== pid) return;
      hostAutoFlick(pid);
    }, AUTO_TURN_MS);
  }
}

function hostApplyFlick(pid, vx, vy) {
  if (!S.isHost || S.phase !== 'playing' || S.moving) return false;
  if (S.order[S.turnIdx] !== pid) return false;
  const cap = capOf(pid);
  if (!cap || !cap.alive || cap.launched) return false;
  let sp = Math.hypot(vx, vy);
  if (!(sp > 8)) return false;
  if (sp > MAX_V) { vx *= MAX_V / sp; vy *= MAX_V / sp; sp = MAX_V; }
  clearTimeout(HOST.autoTimer); clearTimeout(HOST.botTimer);
  cap.vx = vx; cap.vy = vy; cap.launched = true; cap.moved = true;
  S.moving = true; HOST.lastTick = performance.now(); HOST.moveStart = HOST.lastTick;
  S.snaps = [];
  const p = clamp((sp - MIN_V) / (MAX_V - MIN_V), 0, 1);
  S.lastFlick = { pid, vx: r1(vx), vy: r1(vy), p: r2(p), t: performance.now() };
  fxBroadcast({ k: 'flick', pid, x: r1(cap.x), y: r1(cap.y), p: r2(p) }, false);
  bcastState();
  onRosterChanged();
  return true;
}

function hostOnFlick(msg) {
  if (!S.isHost || S.phase !== 'playing' || S.moving) return;
  if (!msg || msg.id !== S.order[S.turnIdx]) return;
  hostApplyFlick(msg.id, +msg.vx || 0, +msg.vy || 0);
}

/* 방치 방지: 40초 동안 안 던지면 하우스 중앙을 향해 한 번 던진다 */
function hostAutoFlick(pid) {
  const cap = capOf(pid); if (!cap || cap.launched) return;
  const dx = C.x - cap.x, dy = C.y - cap.y, d = Math.hypot(dx, dy) || 1;
  const v = Math.sqrt(2 * DECEL * Math.max(10, d));
  hostApplyFlick(pid, dx / d * v, dy / d * v);
}

/* 봇 타이밍 계산: 이 샷이 좌우 슬라이딩 바를 얼마나 여유롭게 지나가는지(유닛, >0이면 안 부딪힘) */
function botBarClearance(x0, y0, vx, vy, tau0) {
  let x = x0, y = y0, sp = Math.hypot(vx, vy), t = 0;
  const h = 0.008;
  let minD = 999;
  while (sp > STOP_V && t < 5) {
    const ns = sp - DECEL * h;
    if (ns <= STOP_V) break;
    const k = ns / sp; vx *= k; vy *= k; sp = ns;
    x += vx * h; y += vy * h; t += h;
    if (x < -OUT_MARGIN || x > W + OUT_MARGIN || y < -OUT_MARGIN || y > H + OUT_MARGIN) break;
    for (const b of BARS) {
      if (Math.abs(y - b.y) > b.h / 2 + R + 12) continue;
      const bp = barPos(b, tau0 + t);
      const qx = clamp(x, bp.x - b.w / 2, bp.x + b.w / 2);
      const qy = clamp(y, b.y - b.h / 2, b.y + b.h / 2);
      const d = Math.hypot(x - qx, y - qy) - R;
      if (d < minD) minD = d;
    }
  }
  return minD;
}

/* 봇: 하우스에 들어가 있는 상대가 있으면 쳐내기, 아니면 하우스로 드로우(약간의 실수 포함).
   움직이는 슬라이딩 바는 타이밍(최대 0.5초 대기)으로 피해 지나간다 — 방장이 계산해 발사·동기화한다. */
function hostBotFlick(pid) {
  const cap = capOf(pid); if (!cap || cap.launched) return;
  const foes = S.caps.filter(c => c.alive && c.pid !== pid);
  const distC = c => Math.hypot(c.x - C.x, c.y - C.y);
  const inHouseFoes = foes.filter(c => distC(c) <= HOUSE_R + R).sort((a, b) => distC(a) - distC(b));
  let vx, vy;
  if (inHouseFoes.length && Math.random() < 0.72) {
    const t = inHouseFoes[0];
    const dx = t.x - cap.x, dy = t.y - cap.y, L = Math.hypot(dx, dy) || 1;
    const ux = dx / L, uy = dy / L;
    // 목표 병뚜껑을 판 밖으로 보내려면 필요한 충격 속도
    let tt = 1e9;
    if (ux > 1e-6) tt = Math.min(tt, (W - t.x) / ux); else if (ux < -1e-6) tt = Math.min(tt, (0 - t.x) / ux);
    if (uy > 1e-6) tt = Math.min(tt, (H - t.y) / uy); else if (uy < -1e-6) tt = Math.min(tt, (0 - t.y) / uy);
    const need = Math.max(8, tt + R + 4);
    const vImp = Math.sqrt(2 * DECEL * need) / REST;
    let v0 = Math.sqrt(vImp * vImp + 2 * DECEL * L);
    v0 *= 0.95 + Math.random() * 0.12;
    v0 = Math.min(v0, MAX_V);
    const ang = Math.atan2(dy, dx) + (Math.random() - 0.5) * 0.07;
    vx = Math.cos(ang) * v0; vy = Math.sin(ang) * v0;
  } else {
    // 드로우: 중심까지 거리 +-15 유닛 오차 (긴 테이블 H=230 기준)
    const dC = Math.hypot(C.x - cap.x, C.y - cap.y) || 1;
    const want = clamp(dC + (Math.random() * 2 - 1) * 15, 60, 205);
    const ang = Math.atan2(C.y - cap.y, C.x - cap.x) + (Math.random() - 0.5) * 0.17;
    const v0 = Math.min(MAX_V * 0.95, Math.sqrt(2 * DECEL * want));
    vx = Math.cos(ang) * v0; vy = Math.sin(ang) * v0;
  }
  // 슬라이딩 바 타이밍 회피: 지금부터 최대 0.5초 안에서 가장 여유롭게 통과하는 발사 시각을 고른다
  const tauNow = tauMs(performance.now()) / 1000;
  let bestDelay = 0, bestScore = -1e9;
  for (let d = 0; d <= 500; d += 50) {
    const sc = botBarClearance(cap.x, cap.y, vx, vy, tauNow + d / 1000);
    if (sc > bestScore) { bestScore = sc; bestDelay = d; }
    if (sc >= 1.2) { bestDelay = d; break; }
  }
  if (bestDelay <= 0) { hostApplyFlick(pid, vx, vy); return; }
  HOST.botTimer = setTimeout(() => {
    if (!S.isHost || S.phase !== 'playing' || S.moving) return;
    if (S.order[S.turnIdx] !== pid) return;
    const c2 = capOf(pid); if (!c2 || !c2.alive || c2.launched) return;
    hostApplyFlick(pid, vx, vy);
  }, bestDelay);
}

function fallCap(c, now) {
  if (!c.alive) return;
  c.alive = false; c.outOrder = ++HOST.outN;
  c.vx = 0; c.vy = 0;
  // 4면 어디로 나갔는지에 따른 낙하 방향 (위·아래·좌·우)
  let dx = 0, dy = 0;
  if (c.x < 0) dx = -1; else if (c.x > W) dx = 1;
  if (c.y < 0) dy = -1; else if (c.y > H) dy = 1;
  if (!dx && !dy) dy = 1;
  fxBroadcast({ k: 'fall', pid: c.pid, x: r1(clamp(c.x, -4, W + 4)), y: r1(clamp(c.y, -4, H + 4)), dx, dy }, false);
}

/* 병뚜껑 vs 슬라이딩 바: 최소 밀어내기 + 반발 + 벨트 접선 임펄스 */
function collideCapBar(c, b, bx, bvx, now) {
  const x0 = bx - b.w / 2, x1 = bx + b.w / 2, y0 = b.y - b.h / 2, y1 = b.y + b.h / 2;
  const qx = clamp(c.x, x0, x1), qy = clamp(c.y, y0, y1);
  const dx = c.x - qx, dy = c.y - qy, d = Math.hypot(dx, dy);
  let nx, ny, pen;
  if (d > 1e-6) {
    if (d >= R) return false;
    nx = dx / d; ny = dy / d; pen = R - d;
  } else {
    // 중심이 바 안에 파고든 경우: 가장 얇은 축으로 밀어낸다
    const l = c.x - x0, rr = x1 - c.x, t = c.y - y0, bb = y1 - c.y;
    const m = Math.min(l, rr, t, bb);
    if (m === l) { nx = -1; ny = 0; pen = l + R; }
    else if (m === rr) { nx = 1; ny = 0; pen = rr + R; }
    else if (m === t) { nx = 0; ny = -1; pen = t + R; }
    else { nx = 0; ny = 1; pen = bb + R; }
  }
  // 정지한 병뚜껑이 끼지 않도록 최소 밀어내기
  c.x += nx * pen; c.y += ny * pen;
  const rvx = c.vx - bvx, rvy = c.vy;
  const vn = rvx * nx + rvy * ny;
  let imp = 0;
  if (vn < 0) {
    c.vx -= (1 + BAR_REST) * vn * nx; c.vy -= (1 + BAR_REST) * vn * ny;
    imp = -vn;
  }
  // 벨트 접선 임펄스 — 바가 미끄러지는 방향으로 병뚜껑을 실어 보낸다
  const tx = -ny, ty = nx;
  const vt = c.vx * tx + c.vy * ty;
  const bvt = bvx * tx;
  const rel = bvt - vt;
  if (Math.abs(rel) > 3) {
    const dv = clamp(0.45 * rel, -45, 45);
    c.vx += dv * tx; c.vy += dv * ty;
    imp = Math.max(imp, Math.min(60, Math.abs(dv) * 1.4));
  }
  if (imp > 4) {
    c.moved = true;
    const key = 'bar' + b.id + '|' + c.pid;
    const last = S.hitCd.get(key) || 0;
    if (now - last > 150) {
      S.hitCd.set(key, now);
      const p = clamp(imp / 130, 0.15, 1);
      fxBroadcast({ k: 'bar', x: r1(qx + nx * R * 0.2), y: r1(qy + ny * R * 0.2), pid: c.pid, p: r2(p), bi: b.id }, false);
    }
  }
  return true;
}

function stepCaps(dt, now) {
  const caps = S.caps;
  const sub = Math.max(1, Math.ceil(dt / 0.008)); const h = dt / sub;
  const tauStart = tauMs(now) / 1000 - dt;
  for (let s = 0; s < sub; s++) {
    const tau = Math.max(0, tauStart + (s + 1) * h);
    // 이 서브스텝의 바 위치/속도 (tau의 순수 함수)
    for (const b of BARS) { const bp = barPos(b, tau); b._x = bp.x; b._vx = bp.vx; }
    for (const c of caps) {
      if (!c.alive) continue;
      const sp = Math.hypot(c.vx, c.vy);
      if (sp > STOP_V) {
        const ns = sp - DECEL * h;
        if (ns <= STOP_V) { c.vx = 0; c.vy = 0; }
        else { const k = ns / sp; c.vx *= k; c.vy *= k; c.x += c.vx * h; c.y += c.vy * h; }
      }
      // 바는 멈춰 있는 병뚜껑도 칠 수 있다 (충돌은 속도와 무관하게 검사)
      for (const b of BARS) collideCapBar(c, b, b._x, b._vx, now);
      // 4면(위·아래·좌·우) 중 어디든 벗어나면 낙하 OUT
      if (c.alive && (c.x < -OUT_MARGIN || c.x > W + OUT_MARGIN || c.y < -OUT_MARGIN || c.y > H + OUT_MARGIN)) fallCap(c, now);
    }
    for (let i = 0; i < caps.length; i++) for (let j = i + 1; j < caps.length; j++) {
      const a = caps[i], b = caps[j];
      if (!a.alive || !b.alive) continue;
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), min = R * 2;
      if (d < min && d > 1e-6) {
        const nx = dx / d, ny = dy / d, ov = min - d;
        a.x -= nx * ov / 2; a.y -= ny * ov / 2; b.x += nx * ov / 2; b.y += ny * ov / 2;
        const rv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (rv < 0) {
          const jm = -(1 + REST) * rv / 2;
          a.vx -= jm * nx; a.vy -= jm * ny; b.vx += jm * nx; b.vy += jm * ny;
          if (Math.hypot(a.vx, a.vy) > STOP_V + 4 || Math.hypot(b.vx, b.vy) > STOP_V + 4) { a.moved = true; b.moved = true; }
          const key = a.pid + '|' + b.pid;
          const last = S.hitCd.get(key) || 0;
          if (now - last > 160) {
            S.hitCd.set(key, now);
            const p = clamp(-rv / 150, 0.15, 1);
            fxBroadcast({ k: 'hit', x: r1((a.x + b.x) / 2), y: r1((a.y + b.y) / 2), a: a.pid, b: b.pid, p: r2(p) }, false);
          }
        }
      }
    }
  }
}

function simTick(now) {
  if (!S.isHost) return;
  if (S.phase === 'playing' && HOST.roundEndAt) {
    if (now >= HOST.roundEndAt) { HOST.roundEndAt = 0; endRound(); }
    return;
  }
  if (S.phase !== 'playing' || !S.moving) return;
  let dt = (now - HOST.lastTick) / 1000;
  if (!(dt > 0)) { HOST.lastTick = now; return; }
  dt = Math.min(0.25, dt);   // 저프레임에서도 tau(장애물 시계)와 같은 속도로 진행되게 (서브스텝 8ms)
  HOST.lastTick = now;
  stepCaps(dt, now);
  let mv = false;
  for (const c of S.caps) if (c.alive && Math.hypot(c.vx, c.vy) > STOP_V) { mv = true; break; }
  if (!mv || now - HOST.moveStart > 14000) {
    for (const c of S.caps) { c.vx = 0; c.vy = 0; }
    finishMoving(now);
  }
}

function finishMoving(now) {
  S.moving = false;
  const activePid = S.order[S.turnIdx];
  for (const c of S.caps) {
    if (!c.alive) { c.moved = false; continue; }
    const d = Math.hypot(c.x - C.x, c.y - C.y);
    if (c.moved && d <= HOUSE_R + 0.01) {
      const ring = d <= BTN_R + 0.4 ? 0 : d <= IN_R ? 1 : d <= MID_R ? 2 : 3;
      fxBroadcast({ k: 'house', pid: c.pid, x: r1(c.x), y: r1(c.y), d: r1(d), ring, active: c.pid === activePid ? 1 : 0 }, false);
    }
    c.moved = false;
  }
  if (S.turnIdx + 1 >= S.order.length) {
    S.turnIdx = S.order.length;
    HOST.roundEndAt = now + 700;
    bcastState(); onRosterChanged();
    return;
  }
  S.turnIdx++;
  spawnCap(S.order[S.turnIdx]);
  bcastState(); onRosterChanged();
  hostAfterSpawn();
}

function computeFinalRank() {
  const ps = S.players.filter(p => !p.left && p.inM !== false);
  return ps.slice().sort((a, b) => (b.wins || 0) - (a.wins || 0) || ((a.lastRank || 99) - (b.lastRank || 99)) || (a.seat - b.seat)).map(p => p.id);
}

function endRound() {
  if (!S.isHost || S.phase !== 'playing') return;
  const ids = new Set(S.order);
  const caps = S.caps.filter(c => ids.has(c.pid));
  if (!caps.length) { S.phase = 'lobby'; HOST.roundEndAt = 0; bcastState(); syncScreenFromPhase(); return; }
  const ordIdx = new Map(S.order.map((id, i) => [id, i]));
  for (const c of caps) c.d = c.alive ? Math.hypot(c.x - C.x, c.y - C.y) : 1e9;
  const alive = caps.filter(c => c.alive).sort((a, b) => (a.d - b.d) || (ordIdx.get(a.pid) - ordIdx.get(b.pid)));
  const out = caps.filter(c => !c.alive).sort((a, b) => ((b.outOrder || 0) - (a.outOrder || 0)) || (ordIdx.get(a.pid) - ordIdx.get(b.pid)));
  S.roundRank = [...alive, ...out].map(c => c.pid);
  S.roundWinner = S.roundRank[0] || null;
  S.roundLast = S.roundRank[S.roundRank.length - 1] || null;
  for (const p of S.players) { const r = S.roundRank.indexOf(p.id); p.lastRank = r >= 0 ? r + 1 : 0; }
  const w = findP(S.roundWinner); if (w) w.wins = (w.wins || 0) + 1;
  const champ = S.players.find(p => !p.left && p.inM !== false && (p.wins || 0) >= WINS_NEEDED);
  S.matchOver = !!champ || S.round >= MAX_ROUNDS;
  S.finalRank = S.matchOver ? computeFinalRank() : [];
  S.lastPlaceId = S.roundLast;
  S.phase = 'roundEnd'; S.moving = false; S.snaps = []; HOST.roundEndAt = 0;
  S.ovOrderKey = ''; S.ovRoundKey = ''; S.resultKey = '';
  fxBroadcast({ k: 'win', pid: S.roundWinner }, false);
  bcastState(); syncScreenFromPhase(); onRosterChanged();
}

/* ============================================================
   JOIN
   ============================================================ */
function renderColorRow() {
  colorRow.innerHTML = COLORS.map(c =>
    `<button type="button" class="color-dot ${c.id === S.colorSel ? 'sel' : ''}" data-c="${c.id}" style="background:${c.bg}" aria-label="${c.name}" title="${c.name}"></button>`
  ).join('');
  colorRow.onclick = (e) => {
    const b = e.target.closest('.color-dot'); if (!b) return;
    S.colorSel = (+b.dataset.c) | 0; renderColorRow(); Sound.pop(0.7); vibrate(8);
  };
}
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
  S.colorSel = S.myColor || 0;
  renderColorRow();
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
  const sendHello = () => netSend({ t: 'hello', id: S.myId, name: S.myName, color: S.myColor, joinedAt: S.joinedAt, a: attempt });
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
  const me = meP(); if (me) { S.myName = me.name; S.myColor = me.color; }
  saveProfile({ name: S.myName, color: S.myColor });
  showJoinStatus(false); joinCancelBtn.hidden = true; joinBtn.disabled = false;
  Sound.join(); vibrate(15);
  netSend({ t: 'beat', id: S.myId, n: S.myName, c: S.myColor });
}
function creatorJoin() {
  clearInterval(JOIN.helloTimer); JOIN.helloTimer = null;
  S.isHost = true; S.hostId = S.myId; S.term = 1; S.phase = 'lobby'; S.round = 0; S.rank = [];
  S.players = [newPlayerObj(S.myId, S.myName, S.myColor, 0, { ready: true, inM: true })];
  S.joined = true; S.joinPending = false; S.joinT0 = 0;
  S.lastSeen[S.myId] = performance.now();
  saveProfile({ name: S.myName, color: S.myColor });
  showJoinStatus(false); joinCancelBtn.hidden = true; joinBtn.disabled = false;
  bcastState();
  netSend({ t: 'beat', id: S.myId, n: S.myName, c: S.myColor });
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
  S.myColor = ((((S.profile && S.profile.color) | 0) % COLORS.length) + COLORS.length) % COLORS.length;
  S.colorSel = S.myColor;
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
   LOBBY
   ============================================================ */
function renderLobby() {
  if (!S.room) return;
  lobbyCodeTiles.innerHTML = codeTilesHTML(S.room);
  lobbyLink.textContent = shareLink().replace(/^https?:\/\//, '');
  rosterCount.textContent = `${S.players.length}/${MAX_PLAYERS}`;
  const inGame = S.phase !== 'lobby';
  const canEditBots = S.isHost && S.phase === 'lobby';
  rosterList.innerHTML = S.players.map(p => {
    const c = colorOf(p);
    const isMe = p.id === S.myId;
    let badge;
    if (p.bot) badge = '<span class="badge bot">🤖 봇</span><span class="badge ready">자동 레디 ✓</span>';
    else if (inGame && p.inM === false) badge = '<span class="badge wait">다음 게임</span>';
    else if (p.id === S.hostId) badge = '<span class="badge host">👑 방장</span>';
    else badge = p.ready ? '<span class="badge ready">레디 ✓</span>' : '<span class="badge wait">대기 중</span>';
    return `<div class="p-row ${isMe ? 'me' : ''} ${p.bot ? 'bot-row' : ''}">
      <span class="p-dot" style="background:${c.bg}"></span>
      <span class="p-name">${esc(p.name)}${isMe ? '<em>나</em>' : ''}</span>
      ${badge}
      ${p.wins ? `<span class="p-score">🏆 ${p.wins}승</span>` : ''}
      ${(canEditBots && p.bot) ? `<button class="bot-x" type="button" data-botx="${esc(p.id)}" aria-label="${esc(p.name)} 제거" title="봇 제거">✕</button>` : ''}
    </div>`;
  }).join('') || '<div class="lobby-hint">참가자를 기다리는 중…</div>';
  const bb = $('rosterBotBar');
  if (bb) {
    if (canEditBots) {
      const fullP = S.players.length >= MAX_PLAYERS;
      bb.hidden = false;
      bb.innerHTML = `<button id="addBotBtn" class="btn-bot" type="button" ${fullP ? 'disabled' : ''}>${fullP ? '최대 8명 — 봇 추가 불가' : '+ 봇 추가'}</button>`;
      const ab = $('addBotBtn'); if (ab) ab.onclick = () => { Sound.ensure(); hostAddBot(); };
    } else { bb.hidden = true; bb.innerHTML = ''; }
  }
  lobbyGameBanner.hidden = S.phase === 'lobby';
  const lh = $('lobbyHostHint'); if (lh) lh.hidden = !S.isHost;
  renderLobbyActions();
}
function renderLobbyActions() {
  const me = meP();
  if (!me && S.phase === 'lobby') { lobbyActions.innerHTML = `<div class="lobby-hint">🔄 다시 입장하는 중…</div>`; return; }
  if (S.phase !== 'lobby' || !me) {
    lobbyActions.innerHTML = `<div class="lobby-hint">🎮 지금 경기가 진행 중이에요. 끝나면 참여할 수 있어요!</div>`;
    return;
  }
  if (S.isHost) {
    const n = S.players.length;
    const waiting = S.players.filter(p => p.id !== S.hostId && !p.left && !p.ready);
    const botN = S.players.filter(p => p.bot && !p.left).length;
    const humanGuests = S.players.filter(p => p.id !== S.hostId && !p.left && !p.bot).length;
    const canStart = n >= 2 && waiting.length === 0;
    let startLabel;
    if (n < 2) startLabel = '친구를 기다리는 중…';
    else if (waiting.length === 1) startLabel = `${waiting[0].name} 레디 대기`;
    else if (waiting.length > 1) startLabel = `${waiting[0].name} 등 ${waiting.length}명 레디 대기`;
    else startLabel = '경기 시작 ▶';
    let hint;
    if (n < 2) hint = '링크를 카톡으로 뿌려 친구를 부르거나, [+ 봇 추가]로 봇과 바로 시작하세요!';
    else if (waiting.length) hint = `${waiting.map(p => p.name).join(', ')}님이 레디하면 바로 시작할 수 있어요`;
    else if (humanGuests === 0 && botN > 0) hint = `사람 1명 + 봇 ${botN}명 — 봇과 바로 시작할 수 있어요!`;
    else hint = '전원 레디 완료! 경기를 시작해요';
    lobbyActions.innerHTML = `
      <div class="lobby-hint host-auto">👑 방장은 자동 레디 ✓</div>
      <button id="startBtn" class="btn btn-primary btn-xl" type="button" ${canStart ? '' : 'disabled'}>${esc(startLabel)}</button>
      <div class="lobby-hint" id="startHint">${esc(hint)}</div>`;
    $('startBtn').onclick = hostStartGame;
  } else {
    const hostP = findP(S.hostId);
    const othersWaiting = S.players.filter(p => p.id !== S.hostId && p.id !== S.myId && !p.left && !p.ready);
    const allReady = S.players.length >= 2 && othersWaiting.length === 0 && !!me.ready;
    let hint;
    if (allReady) hint = '전원 레디 완료! 방장이 시작하길 기다리는 중…';
    else if (S.players.length < 2) hint = '방장이 친구를 기다리는 중…';
    else if (!me.ready) hint = '레디! 를 누르면 방장이 바로 시작할 수 있어요';
    else if (othersWaiting.length) hint = `${othersWaiting[0].name} 등 ${othersWaiting.length}명 레디 대기`;
    else hint = hostP ? `${hostP.name} 방장이 시작하면 출발!` : '방장을 기다리는 중…';
    lobbyActions.innerHTML = `
      <button id="readyBtn" class="btn btn-xl ${me.ready ? 'btn-ready-on' : 'btn-ghost'}" type="button">${me.ready ? '레디 완료 ✓ (누르면 취소)' : '레디! 🙋'}</button>
      <div class="lobby-hint">${esc(hint)}</div>`;
    $('readyBtn').onclick = toggleReady;
  }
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
  const n = S.players.filter(p => !p.left).length;
  const waiting = S.players.filter(p => p.id !== S.hostId && !p.left && !p.ready);
  if (n < 2 || waiting.length > 0) {
    toast(n < 2 ? '친구가 들어오면 시작할 수 있어요!' : `${waiting[0].name} 등 ${waiting.length}명 레디 대기 중!`);
    return;
  }
  Sound.ensure(); vibrate(20);
  hostBeginMatch();
}

function onRosterChanged() {
  if (S.screen === 'lobby') renderLobby();
  else if (S.screen === 'game') { renderGameHud(); renderOverlays(false); }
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
        clientId: ('cc' + S.myId.slice(1, 7) + 'x' + i + Math.floor(Math.random() * 90 + 10)).slice(0, 22),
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
    if (S.joined) netSend({ t: 'beat', id: S.myId, n: S.myName, c: S.myColor });
    if (S.joinPending && !S.creator) netSend({ t: 'hello', id: S.myId, name: S.myName, color: S.myColor, joinedAt: S.joinedAt, a: S.joinAttempt });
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
        if (!p) hostOnHello({ id: msg.id, name: msg.n, color: msg.c, joinedAt: now }, false);
      }
      break;
    }
    case 'state': onStateMessage(msg); break;
    case 'snap':
      if (!S.isHost) {
        if (S.phase !== 'playing') break;
        if (typeof msg.tau === 'number') S.tauSync = { at: now, ms: msg.tau };
        S.snaps.push({ at: now, c: msg.c || [] });
        if (S.snaps.length > 14) S.snaps.shift();
        S.moving = true;
      }
      break;
    case 'ready': if (S.isHost && S.joined) { const p = findP(msg.id); if (p) { p.ready = !!msg.r; bcastState(); onRosterChanged(); } } break;
    case 'flick': hostOnFlick(msg); break;
    case 'orderpick': if (S.isHost && S.phase === 'order' && S.orderMode === 'pick' && !S.orderReady && msg.id === S.lastPlaceId) hostApplyOrderPick(msg.order, msg.id); break;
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
  return {
    t: 'state', id: S.myId, host: S.hostId, term: S.term, phase: S.phase, round: S.round,
    om: S.orderMode, ord: S.order.slice(), ordR: S.orderReady ? 1 : 0, ordBy: S.orderBy || '',
    ti: S.turnIdx, lp: S.lastPlaceId || '', mv: S.moving ? 1 : 0, tau: Math.round(tauMs(performance.now())),
    rr: S.roundRank.slice(), rw: S.roundWinner || '', rl: S.roundLast || '', mo: S.matchOver ? 1 : 0, fr: S.finalRank.slice(),
    caps: S.caps.map(c => ({ i: c.pid, x: r1(c.x), y: r1(c.y), a: c.alive ? 1 : 0, o: c.outOrder || 0 })),
    players: S.players.map(p => ({ id: p.id, n: p.name, c: p.color, w: p.wins || 0, r: p.ready ? 1 : 0, st: p.seat, l: p.left ? 1 : 0, b: p.bot ? 1 : 0, m: p.inM === false ? 0 : 1, rk: p.lastRank || 0 }))
  };
}
function hostOnHello(msg, explicit) {
  if (!S.isHost || !S.joined) return;
  if (!msg.id || msg.id === S.myId) return;
  const name = normalizeName(msg.name);
  if (!name) return;
  const color = (((msg.color | 0) % COLORS.length) + COLORS.length) % COLORS.length;
  const existing = findP(msg.id);
  if (existing) {
    existing.name = name; existing.color = color; existing.left = false;
    S.lastSeen[msg.id] = performance.now();
    if (S.phase === 'lobby') { bcastState(); onRosterChanged(); }
    return;
  }
  if (S.players.length >= MAX_PLAYERS) { if (explicit) netSend({ t: 'reject', id: S.myId, to: msg.id, reason: 'full', a: msg.a }); return; }
  const dup = S.players.some(p => p.id !== msg.id && normKey(p.name) === normKey(name));
  if (dup) { if (explicit) netSend({ t: 'reject', id: S.myId, to: msg.id, reason: 'name', a: msg.a }); return; }
  const seat = S.players.reduce((m, p) => Math.max(m, p.seat), -1) + 1;
  const inLobby = S.phase === 'lobby';
  S.players.push(newPlayerObj(msg.id, name, color, seat, { ready: false, inM: inLobby }));
  S.lastSeen[msg.id] = performance.now();
  bcastState(); onRosterChanged();
  if (inLobby) Sound.pop(0.6);
}
function hostRemovePlayer(id) {
  const i = S.players.findIndex(p => p.id === id); if (i < 0) return;
  const p = S.players[i];
  if (S.phase !== 'lobby') {
    if (!p.left) {
      p.left = true; p.ready = false;
      const ci = S.caps.findIndex(c => c.pid === id);
      if (ci >= 0) S.caps.splice(ci, 1);
      const oi = S.order.indexOf(id);
      if (oi >= 0) {
        S.order.splice(oi, 1);
        if (S.phase === 'playing') {
          if (oi < S.turnIdx) S.turnIdx--;
          else if (oi === S.turnIdx && !S.moving) {
            if (!S.order.length) { S.turnIdx = 0; HOST.roundEndAt = performance.now() + 400; }
            else if (S.turnIdx >= S.order.length) { S.turnIdx = S.order.length; HOST.roundEndAt = performance.now() + 500; }
            else { spawnCap(S.order[S.turnIdx]); hostAfterSpawn(); }
          }
        }
      }
      if (S.phase === 'order' && S.orderMode === 'pick' && !S.orderReady && S.lastPlaceId === id) {
        const ids = activePlayers().map(q => q.id);
        if (ids.length) hostApplyOrderPick(ids, S.hostId);
      }
      if (S.phase === 'playing' && !S.moving && !S.order.length && !HOST.roundEndAt) HOST.roundEndAt = performance.now() + 400;
      if (S.phase === 'playing' && !S.moving && S.order.length && S.turnIdx >= S.order.length && !HOST.roundEndAt) HOST.roundEndAt = performance.now() + 600;
      fxBroadcast({ k: 'left', pid: id }, false);
    }
  } else {
    S.players.splice(i, 1);
  }
  bcastState(); onRosterChanged();
}
/* 로비 봇 추가/제거 (방장 전용 · 최대 8명) — 봇은 항상 자동 레디 ✓ */
function hostAddBot() {
  if (!S.isHost || S.phase !== 'lobby' || S.solo) return;
  if (S.players.length >= MAX_PLAYERS) { toast('방이 가득 찼어요 (최대 8명)'); return; }
  const def = BOT_DEFS.find(d => !S.players.some(p => p.id === d.id || normKey(p.name) === normKey(d.name)));
  if (!def) return;
  const used = new Set(S.players.map(p => p.color));
  let col = 1;
  for (const c of [1, 2, 3, 4, 5, 6, 7, 0]) if (!used.has(c)) { col = c; break; }
  const seat = S.players.reduce((m, p) => Math.max(m, p.seat), -1) + 1;
  S.players.push(newPlayerObj(def.id, def.name, col, seat, { ready: true, bot: true, inM: true }));
  S.lastSeen[def.id] = performance.now();
  Sound.ensure(); Sound.pop(0.7); vibrate(10);
  bcastState(); onRosterChanged();
}
function hostRemoveBot(id) {
  if (!S.isHost || S.phase !== 'lobby') return;
  const i = S.players.findIndex(p => p.id === id && p.bot);
  if (i < 0) return;
  S.players.splice(i, 1);
  Sound.ensure(); Sound.pop(0.5); vibrate(8);
  bcastState(); onRosterChanged();
}
function onBye(id) {
  if (S.isHost) { if (id !== S.myId) hostRemovePlayer(id); return; }
  if (id === S.hostId) { S.lastSeen[id] = performance.now() - 100000; scheduleTakeover(120); }
}

/* ---------- GUEST: state apply / takeover ---------- */
function onStateMessage(msg) {
  if (S.isHost) {
    if (msg.host === S.myId) return;
    if (msg.term > S.term || (msg.term === S.term && msg.host < S.myId)) {
      S.isHost = false; HOST.roundEndAt = 0; clearTimeout(HOST.takeoverTimer); HOST.takeoverTimer = null;
      clearTimeout(HOST.botTimer); clearTimeout(HOST.autoTimer); clearTimeout(HOST.botPickTimer);
    } else return;
  } else {
    if (msg.term < S.term) return;
    if (msg.term === S.term && S.hostId && msg.host !== S.hostId) return;
  }
  const prev = { phase: S.phase, orderReady: S.orderReady, orderBy: S.orderBy, round: S.round, turnIdx: S.turnIdx, moving: S.moving };
  S.hostId = msg.host; S.term = msg.term;
  S.phase = msg.phase || 'lobby'; S.round = msg.round || 0;
  if (typeof msg.tau === 'number') S.tauSync = { at: performance.now(), ms: msg.tau };
  S.orderMode = msg.om || 'shuffle'; S.order = Array.isArray(msg.ord) ? msg.ord.slice() : [];
  S.orderReady = !!msg.ordR; S.orderBy = msg.ordBy || '';
  S.turnIdx = msg.ti || 0; S.lastPlaceId = msg.lp || null;
  S.roundRank = Array.isArray(msg.rr) ? msg.rr.slice() : [];
  S.roundWinner = msg.rw || null; S.roundLast = msg.rl || null;
  S.matchOver = !!msg.mo; S.finalRank = Array.isArray(msg.fr) ? msg.fr.slice() : [];
  const olds = new Map(S.players.map(p => [p.id, p]));
  S.players = (msg.players || []).map(q => {
    const o = olds.get(q.id);
    return {
      id: q.id, name: q.n, color: q.c, wins: q.w || 0, ready: !!q.r, seat: q.st, left: !!q.l, bot: !!q.b,
      inM: q.m !== 0, lastRank: q.rk || 0, joinedAt: o ? o.joinedAt : Date.now()
    };
  }).sort((a, b) => a.seat - b.seat);
  if (S.phase === 'lobby') S.players = S.players.filter(p => !p.left);
  for (const p of S.players) if (!S.lastSeen[p.id]) S.lastSeen[p.id] = performance.now();

  if (msg.mv) { S.moving = true; }
  else {
    S.moving = false;
    S.caps = (msg.caps || []).map(c => ({ pid: c.i, x: c.x, y: c.y, vx: 0, vy: 0, alive: !!c.a, outOrder: c.o || 0, launched: true, moved: false }));
    S.snaps = [];
  }

  if (S.joinPending && !S.joined) { if (findP(S.myId)) joinSuccess(); else return; }
  if (!S.joined && S.screen === 'join' && findP(S.myId)) joinSuccess();
  if (!S.joined) return;
  if (msg.host === S.myId && !S.isHost) { becomeHost(); return; }
  if (S.joined && !meP()) {
    if (!JOIN.rehello) JOIN.rehello = setInterval(() => netSend({ t: 'hello', id: S.myId, name: S.myName, color: S.myColor, joinedAt: S.joinedAt }), 800);
  } else if (JOIN.rehello) { clearInterval(JOIN.rehello); JOIN.rehello = null; }

  if (S.isHost) { onRosterChanged(); return; }

  /* 단계 전환 처리 */
  if (S.phase === 'order' && prev.phase !== 'order') { S.editOrder = null; S.ovOrderKey = ''; }
  if (S.phase !== prev.phase) { S.ovOrderKey = ''; S.ovRoundKey = ''; S.turnFlashKey = ''; }
  if (S.phase === 'playing' && prev.phase !== 'playing') { clearViewFx(); }
  if (S.phase === 'lobby') { S.snaps = []; S.disp = new Map(); S.trails = new Map(); }
  if (S.phase === 'order' && S.orderReady && (!prev.orderReady || prev.phase !== 'order') && S.orderBy === 'shuffle') {
    startShuffleAnim();
  }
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
  const contTau = S.tauSync ? Math.max(0, S.tauSync.ms + (performance.now() - S.tauSync.at)) : 0;
  S.isHost = true; S.hostId = S.myId; S.term = (S.term || 0) + 1;
  S.players = S.players.filter(p => !p.left);
  const mp = findP(S.myId);
  if (mp && S.phase === 'lobby') { mp.ready = true; mp.inM = true; }
  S.lastSeen[S.myId] = performance.now();
  if (S.phase === 'playing') {
    HOST.tau0 = performance.now() - contTau;   // 장애물 위상 이어가기
    S.caps = S.caps.map(c => ({ pid: c.pid, x: c.x, y: c.y, vx: 0, vy: 0, alive: c.alive, outOrder: c.outOrder || 0, launched: true, moved: false }));
    S.moving = false;
    HOST.outN = S.caps.reduce((m, c) => Math.max(m, c.outOrder || 0), 0);
    if (S.order.length && S.turnIdx < S.order.length) {
      const pid = S.order[S.turnIdx];
      if (!S.caps.some(c => c.pid === pid)) spawnCap(pid);
      hostAfterSpawn();
    }
  } else if (S.phase === 'order' && S.orderMode === 'pick' && !S.orderReady) {
    scheduleBotOrder();
  }
  HOST.lastStateBeat = 0; HOST.roundEndAt = 0;
  toast('방장이 나가서 내가 방장이 됐어요! 👑');
  Sound.ready(true);
  bcastState(); syncScreenFromPhase(); onRosterChanged();
}

/* ---------- phase → screen sync ---------- */
function syncScreenFromPhase() {
  if (!S.joined) return;
  if (S.phase === 'lobby') {
    S.ovOrderKey = ''; S.ovRoundKey = '';
    if (S.screen !== 'lobby') showScreen('lobby');
    renderLobby();
    return;
  }
  if (S.screen !== 'game') showScreen('game');
  if (S.phase === 'order' && S.orderMode === 'pick' && !S.orderReady && S.lastPlaceId === S.myId && S.isHost) {
    // 방장이 꼴찌인 경우 편집 순서 초기화
    if (!S.editOrder) S.editOrder = activePlayers().map(p => p.id);
  }
  renderGameHud();
  renderOverlays(true);
}

/* ============================================================
   ORDER OVERLAY (1판 순서 뽑기 / 2판~ 꼴찌 순서 정하기)
   ============================================================ */
function startShuffleAnim() {
  clearInterval(S.shuffleTimer); clearTimeout(S.shuffleEndTimer);
  S.shuffleAnim = { t0: performance.now() };
  Sound.shuffle(); vibrate(10);
  renderOrderOverlay(true);
  const names = activePlayers().map(p => p.name);
  S.shuffleTimer = setInterval(() => {
    const reel = $('shuffleReel'); if (!reel) return;
    const slots = reel.querySelectorAll('.reel-slot .slot-name');
    slots.forEach(el => { el.textContent = names[Math.floor(Math.random() * names.length)] || '?'; });
  }, 80);
  S.shuffleEndTimer = setTimeout(() => {
    clearInterval(S.shuffleTimer); S.shuffleTimer = null;
    S.shuffleAnim = null;
    Sound.ready(true); vibrate(12);
    renderOrderOverlay(true);
  }, 1900);
}

function ensureEditOrder() {
  if (S.editOrder) return;
  S.editOrder = activePlayers().map(p => p.id);
}

function onEditorClick(e) {
  const btn = e.target.closest('.oe-btn'); if (!btn) return;
  e.preventDefault();
  if (!S.editOrder || !btn.dataset || !btn.dataset.id) return;
  const id = btn.dataset.id, act = btn.dataset.act;
  const i = S.editOrder.indexOf(id); if (i < 0) return;
  const j = act === 'up' ? i - 1 : i + 1;
  if (j < 0 || j >= S.editOrder.length) return;
  const tmp = S.editOrder[i]; S.editOrder[i] = S.editOrder[j]; S.editOrder[j] = tmp;
  Sound.ensure(); Sound.tick(); vibrate(8);
  renderOrderOverlay(true);
}

function confirmOrderPick() {
  if (S.phase !== 'order' || S.orderMode !== 'pick' || S.orderReady) return;
  if (S.lastPlaceId !== S.myId || !S.editOrder) return;
  Sound.ensure(); Sound.ready(true); vibrate(15);
  if (S.isHost) { hostApplyOrderPick(S.editOrder, S.myId); }
  else {
    netSend({ t: 'orderpick', id: S.myId, order: S.editOrder.slice() });
    toast('순서를 확정했어요! 방장이 시작하면 출발 ▶', 1800);
    const cb = $('orderConfirmBtn'); if (cb) { cb.disabled = true; cb.textContent = '확정 중…'; }
  }
}

function renderOrderOverlay(force) {
  if (S.phase !== 'order') { orderOverlay.hidden = true; S.ovOrderKey = ''; return; }
  orderOverlay.hidden = false;
  const me = meP();
  const lp = findP(S.lastPlaceId);
  const isPicker = S.lastPlaceId === S.myId;
  const animating = !!(S.shuffleAnim && S.orderReady);
  const key = [S.round, S.orderMode, S.orderReady ? 1 : 0, S.order.join(','), S.orderBy, animating ? 1 : 0, isPicker ? 1 : 0, (S.editOrder || []).join(','), S.players.map(p => p.id + p.name).join(','), S.isHost ? 1 : 0].join('|');
  if (!force && key === S.ovOrderKey) return;
  S.ovOrderKey = key;

  orderKicker.textContent = S.round === 1 ? '1판 투척 순서' : `${S.round}판 투척 순서`;
  let title = '', sub = '', body = '', actions = '';

  if (S.orderMode === 'shuffle' && !S.orderReady) {
    title = '🎲 순서 뽑기';
    sub = '입장 순서는 공평하지 않죠! 무작위로 1판 투척 순서를 정해요.';
    body = `<div class="wait-box"><div class="w-ico">🎲</div><div class="w-txt">${S.isHost ? '아래 버튼을 눌러 순서를 뽑으세요!' : '방장이 순서 뽑기를 누르면 무작위로 정해져요'}</div><div class="w-sub">뽑힌 1번부터 차례로 병뚜껑을 한 번씩 튕겨요</div></div>`;
    actions = S.isHost
      ? `<button id="shuffleBtn" class="btn btn-yellow btn-xl" type="button">🎲 순서 뽑기</button>`
      : `<div class="waiting-hint"><span class="spinner"></span>방장이 순서를 뽑는 중…</div>`;
  } else if (animating) {
    title = '🎲 순서 뽑는 중…';
    sub = '두구두구… 어떤 순서가 나올까요?';
    body = `<div class="shuffle-reel" id="shuffleReel">${S.order.map((id, i) => `<div class="reel-slot rolling"><span class="slot-n">${i + 1}</span><span class="slot-name">?</span></div>`).join('')}</div>`;
    actions = `<div class="waiting-hint"><span class="spinner"></span>순서를 섞는 중…</div>`;
  } else if (S.orderReady) {
    if (S.orderMode === 'shuffle') { title = '🎲 1판 순서 결정!'; sub = '1번부터 차례로 병뚜껑을 튕겨요!'; }
    else { title = `👑 ${esc(lp ? lp.name : '꼴찌')}가 정한 순서!`; sub = `${esc(lp ? lp.name : '꼴찌')}(꼴찌)가 다음 판 투척 순서를 정했어요!`; }
    body = `<div class="order-reveal" id="orderReveal">${S.order.map((id, i) => {
      const p = findP(id); const c = colorOf(p);
      return `<div class="reveal-row" style="animation-delay:${i * 70}ms"><span class="slot-n">${i + 1}</span><span class="p-dot" style="background:${c.bg}"></span><span class="rn">${esc(p ? p.name : '?')}</span>${id === S.myId ? '<span class="rt me">나</span>' : ''}${i === 0 ? '<span class="rt first">첫 번째</span>' : ''}${i === S.order.length - 1 && i > 0 ? '<span class="rt">마지막</span>' : ''}</div>`;
    }).join('')}</div>`;
    actions = S.isHost
      ? `<button id="orderStartBtn" class="btn btn-primary btn-xl" type="button">${S.round}판 시작 ▶</button>`
      : `<div class="waiting-hint"><span class="spinner"></span>방장이 시작하기를 기다리는 중…</div>`;
  } else if (S.orderMode === 'pick') {
    if (isPicker) {
      ensureEditOrder();
      title = `${esc(me ? me.name : '')}님의 특권! 👑`;
      sub = `${S.round - 1}판 꼴찌! 다음 판 투척 순서를 직접 정하세요 (▲▼로 순서 변경 · 자기 차례도 내 마음대로!)`;
      body = `<div class="order-editor" id="orderEditor">${(S.editOrder || []).map((id, i) => {
        const p = findP(id); const c = colorOf(p);
        return `<div class="oe-row ${id === S.myId ? 'me' : ''}" data-id="${id}"><span class="oe-pos">${i + 1}</span><span class="p-dot" style="background:${c.bg}"></span><span class="oe-name">${esc(p ? p.name : '?')}${id === S.myId ? '<em>나</em>' : ''}</span>${i === 0 ? '<span class="oe-tag">첫 번째</span>' : ''}${i === (S.editOrder || []).length - 1 ? '<span class="oe-tag">마지막</span>' : ''}<button class="oe-btn" type="button" data-act="up" data-id="${esc(id)}" ${i === 0 ? 'disabled' : ''} aria-label="위로">▲</button><button class="oe-btn" type="button" data-act="down" data-id="${esc(id)}" ${i === (S.editOrder || []).length - 1 ? 'disabled' : ''} aria-label="아래로">▼</button></div>`;
      }).join('')}</div>`;
      actions = `<button id="orderConfirmBtn" class="btn btn-yellow btn-xl" type="button">이 순서로 확정 ▶</button><div class="result-hint">확정하면 방장이 ${S.round}판을 시작해요</div>`;
    } else {
      title = '⏳ 순서 정하는 중…';
      sub = `😅 <b class="gold">${esc(lp ? lp.name : '꼴찌')}(꼴찌)</b>가 다음 판 순서를 정하는 중…`;
      body = `<div class="wait-box"><div class="w-ico">😅</div><div class="w-txt">${esc(lp ? lp.name : '꼴찌')}(꼴찌)가 다음 판 투척 순서를 정하는 중…</div><div class="w-sub">지난 판 꼴찌가 다음 판 순서를 정할 차례예요</div></div>`;
      actions = `<div class="waiting-hint"><span class="spinner"></span>${esc(lp ? lp.name : '꼴찌')}님이 순서를 정하면 알려드릴게요…</div>`;
    }
  }
  orderTitle.innerHTML = title;
  orderSub.innerHTML = sub;
  orderBody.innerHTML = body;
  orderActions.innerHTML = actions;
  const sb = $('shuffleBtn'); if (sb) sb.onclick = () => { Sound.ensure(); hostShuffle(); };
  const st = $('orderStartBtn'); if (st) st.onclick = () => { Sound.ensure(); hostStartPlay(); };
  const cb = $('orderConfirmBtn'); if (cb) cb.onclick = confirmOrderPick;
  const eb = $('orderEditor'); if (eb) eb.onclick = onEditorClick;
}

/* ============================================================
   ROUND OVERLAY (판 결과 / 최종 결과)
   ============================================================ */
function rankRowHTML(p, i) {
  const c = colorOf(p);
  const cap = capOf(p.id);
  const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : String(i + 1);
  let distTxt = '', statusHTML = '', outCls = '';
  if (cap) {
    if (!cap.alive) { statusHTML = '<span class="rt out">탈락</span>'; distTxt = '판 밖'; outCls = 'out'; }
    else {
      const d = Math.hypot(cap.x - C.x, cap.y - C.y);
      distTxt = `중심 ${d.toFixed(1)}`;
      statusHTML = d <= HOUSE_R ? '<span class="rt">🎯 IN</span>' : '';
    }
  }
  return `<div class="rank-row ${i === 0 ? 'first' : ''} ${outCls}">
    <span class="rk">${medal}</span>
    <span class="p-dot" style="background:${c.bg}"></span>
    <span class="rn">${esc(p.name)}${p.id === S.myId && p.name !== '나' ? ' (나)' : ''}</span>
    <span class="rs">${esc(distTxt)}</span>
    ${statusHTML}
    <span class="rt wins">🏆 ${p.wins || 0}승</span>
  </div>`;
}

function renderRoundOverlay(force) {
  if (S.phase !== 'roundEnd') { roundOverlay.hidden = true; S.ovRoundKey = ''; return; }
  roundOverlay.hidden = false;
  const key = [S.round, S.matchOver ? 1 : 0, S.roundRank.join(','), S.finalRank.join(','), S.players.map(p => p.id + ':' + (p.wins || 0)).join(',')].join('|');
  if (!force && key === S.ovRoundKey) return;
  S.ovRoundKey = key;

  const orderIds = S.matchOver ? (S.finalRank.length ? S.finalRank : S.roundRank) : S.roundRank;
  const rows = orderIds.map(id => findP(id)).filter(Boolean);
  if (S.matchOver) {
    const champ = rows[0];
    roundKicker.textContent = `최종 결과 · ${S.round}판 ${WINS_NEEDED}선승`;
    roundWinner.innerHTML = `🏆 ${esc(champ ? champ.name : '?')} 우승!`;
    roundSub.innerHTML = (champ && champ.id === S.myId) ? '축하해요! 최종 우승입니다! 🎉' : (`${esc(champ ? champ.name : '')}님이 ${champ ? (champ.wins || 0) : 0}승으로 최종 우승!` + ((champ && (champ.wins || 0) < WINS_NEEDED) ? ' (3판 승수 동률 → 최종 판 순위)' : ''));
    rankList.innerHTML = rows.map((p, i) => rankRowHTML(p, i)).join('');
    if (S.solo) {
      roundActions.innerHTML = `<button id="newGameBtn" class="btn btn-primary btn-xl" type="button">새 게임 🔁</button><button id="roundShareBtn" class="btn btn-ghost btn-xl" type="button">🏠 홈으로</button>`;
      roundHint.textContent = '새 게임을 누르면 바로 1판 순서 뽑기부터 다시!';
    } else if (S.isHost) {
      roundActions.innerHTML = `<button id="newGameBtn" class="btn btn-primary btn-xl" type="button">새 게임 🔁</button><button id="roundShareBtn" class="btn btn-yellow btn-xl" type="button">💬 링크 공유</button>`;
      roundHint.textContent = '새 게임을 누르면 모두 다시 레디부터!';
    } else {
      roundActions.innerHTML = `<button id="roundShareBtn" class="btn btn-yellow btn-xl" type="button">💬 링크 공유</button>`;
      roundHint.textContent = '방장이 새 게임을 시작하면 다시 할 수 있어요';
    }
    const nb = $('newGameBtn'); if (nb) nb.onclick = () => { Sound.ensure(); if (S.solo) soloNewMatch(); else hostNewMatch(); };
    const rb = $('roundShareBtn'); if (rb) rb.onclick = () => { Sound.ensure(); if (S.solo) leaveRoom(); else doShare(); };
  } else {
    const winner = findP(S.roundWinner), last = findP(S.roundLast);
    roundKicker.textContent = `${S.round}판 결과 · ${MAX_ROUNDS}판 ${WINS_NEEDED}선승`;
    roundWinner.innerHTML = `🥇 ${esc(winner ? winner.name : '?')} <span class="gold">1승!</span>`;
    roundSub.innerHTML = `가운데에 더 가까운 순서대로 등수! 꼴찌 <b class="gold">${esc(last ? last.name : '?')}</b>가 ${S.round + 1}판 투척 순서를 정해요`;
    rankList.innerHTML = rows.map((p, i) => rankRowHTML(p, i)).join('');
    if (S.isHost) {
      roundActions.innerHTML = `<button id="nextRoundBtn" class="btn btn-primary btn-xl" type="button">다음 판 ▶ (${S.round + 1}판)</button>`;
      roundHint.textContent = `누르면 꼴찌 ${last ? last.name : ''}가 투척 순서를 정해요`;
    } else {
      roundActions.innerHTML = `<div class="waiting-hint"><span class="spinner"></span>방장이 다음 판을 준비 중…</div>`;
      roundHint.textContent = `다음 판은 꼴찌 ${last ? last.name : ''}가 순서를 정해요`;
    }
    const nrb = $('nextRoundBtn'); if (nrb) nrb.onclick = () => { Sound.ensure(); hostNextRound(); };
  }

  /* 결과 사운드/진동 */
  if (S.resultKey !== key) {
    S.resultKey = key;
    if (S.matchOver) {
      const champ = findP(rows[0] ? rows[0].id : null);
      if (S.solo && champ && champ.id === S.myId) { Sound.win(); vibrate([20, 40, 20, 40, 70]); }
      else if (S.solo) { Sound.out(0.8); vibrate(40); }
      else { Sound.win(); vibrate(30); }
    } else {
      if (S.roundWinner === S.myId) { Sound.win(); vibrate([15, 30, 15, 30, 50]); }
      else { Sound.out(0.85); vibrate(30); }
    }
  }
}

function renderOverlays(force) {
  renderOrderOverlay(force);
  renderRoundOverlay(force);
}

/* ============================================================
   GAME HUD
   ============================================================ */
function showTurnFlash(txt) {
  turnFlashTxt.textContent = txt;
  turnFlash.hidden = false;
  turnFlash.style.animation = 'none'; void turnFlash.offsetWidth; turnFlash.style.animation = '';
  clearTimeout(S.turnFlashTimer);
  S.turnFlashTimer = setTimeout(() => { turnFlash.hidden = true; }, 1650);
}

function renderGameHud() {
  if (S.phase === 'lobby') return;
  /* 상단 필 */
  hudRound.textContent = `${S.round}판 · ${MAX_ROUNDS}판 ${WINS_NEEDED}선승`;
  const turnPid = activeTurnPid();
  const turnP = findP(turnPid);
  const turnKey = `${S.phase}|${S.round}|${S.turnIdx}|${S.order.join(',')}|${S.moving ? 1 : 0}`;
  let turnTxt = '순서 정하는 중', turnMine = false, hint = '순서를 정하면 1번부터 차례로 던져요!', hintMine = false;
  if (S.phase === 'playing') {
    if (S.moving) {
      turnTxt = '🧊 미끄러지는 중…';
      hint = '병뚜껑이 미끄러지는 중… 멈추면 다음 차례!';
    } else if (turnP) {
      if (turnP.id === S.myId) {
        turnTxt = '🎯 내 차례!'; turnMine = true;
        hint = '👆 병뚜껑을 잡고 원하는 방향으로 쓸어서 놓으면 그대로 튕겨요!';
        hintMine = true;
      } else {
        turnTxt = `${turnP.name} 차례`;
        hint = `👀 ${turnP.name} 차례 — 뒤에서 날려 앞사람 병뚜껑을 쳐낼 수 있어요!`;
      }
    } else {
      turnTxt = '결과 집계 중…';
      hint = '잠깐만요… 판 결과를 계산하는 중!';
    }
  } else if (S.phase === 'roundEnd') {
    turnTxt = S.matchOver ? '🏆 최종 결과' : `${S.round}판 결과`;
    hint = S.matchOver ? '최종 결과가 나왔어요!' : `다음 판은 ${S.round}판 꼴찌가 투척 순서를 정해요!`;
  } else if (S.phase === 'order') {
    hint = S.round === 1 ? '1판은 순서 뽑기로 정해요 — 무작위!' : '지난 판 꼴찌가 다음 판 순서를 정해요!';
  }
  hudTurn.textContent = turnTxt;
  hudTurn.classList.toggle('mine', turnMine);
  if (hint !== S.lastHint) { S.lastHint = hint; hintBar.textContent = hint; }
  hintBar.classList.toggle('mine', hintMine);

  const aliveN = S.caps.filter(c => c.alive).length;
  const curN = S.phase === 'playing' ? S.order.length : activePlayers().length;
  hudAlive.textContent = S.phase === 'playing' ? `🗿 ${aliveN}/${curN} 생존` : `🗿 ${curN}개`;

  /* 내 차례 플래시 */
  if (S.phase === 'playing' && !S.moving && turnPid === S.myId) {
    if (S.turnFlashKey !== turnKey) { S.turnFlashKey = turnKey; showTurnFlash('🎯 내 차례!'); Sound.tick(); vibrate(14); }
  } else if (S.phase === 'playing' && turnPid && S.turnFlashKey !== turnKey) {
    S.turnFlashKey = turnKey;
  }

  /* 하단 칩 스트립 */
  const list = (S.phase === 'playing' || S.phase === 'roundEnd') && S.order.length
    ? S.order.map(id => findP(id)).filter(Boolean)
    : activePlayers();
  const html = list.map(p => {
    const c = colorOf(p);
    const isMe = p.id === S.myId;
    const cap = capOf(p.id);
    const out = cap && !cap.alive;
    const inHouse = cap && cap.alive && Math.hypot(cap.x - C.x, cap.y - C.y) <= HOUSE_R;
    const isTurn = S.phase === 'playing' && !S.moving && turnPid === p.id;
    return `<span class="chip ${isMe ? 'me' : ''} ${out ? 'out' : ''} ${isTurn ? 'act' : ''}" data-pid="${esc(p.id)}">
      <i style="background:${c.bg}"></i>${esc(p.name)}
      ${(p.wins || 0) > 0 ? `<b>🏆${p.wins}승</b>` : ''}
      ${isTurn ? '<em class="turn">차례</em>' : ''}
      ${out && S.phase !== 'order' ? '<em>탈락</em>' : ''}
      ${inHouse ? '<em class="in">IN</em>' : ''}
      ${p.bot ? '<em class="win">봇</em>' : ''}
    </span>`;
  }).join('');
  if (html !== S.lastScoreHTML) { S.lastScoreHTML = html; scoreStrip.innerHTML = html; }

  /* 관전 표시 */
  const me = meP();
  spectateTag.hidden = !(S.phase === 'playing' && me && !S.order.includes(S.myId)); // 경기 중 새로 들어온 사람
}

/* ============================================================
   FX (visual + sound + haptics)
   ============================================================ */
function shakeScreen(now, amp, dur) { S.shake = { until: now + dur, amp, dur }; }
function fxBroadcast(fxo, localSkipVisual) {
  applyFx(fxo, !!localSkipVisual);
  netSend(Object.assign({ t: 'fx' }, fxo));
}
function spawnParts(x, y, col, n, p) {
  const now = performance.now();
  const arr = [];
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    arr.push({ a, sp: 20 + Math.random() * 46 * (0.6 + (p || 0.3)), r: 0.45 + Math.random() * 0.8 });
  }
  S.fx.push({ k: 'parts', x, y, t0: now, dur: 520, col, arr });
  if (S.fx.length > 80) S.fx.splice(0, S.fx.length - 80);
}
function pushBanner(t1, t2, self, col) {
  S.fx = S.fx.filter(f => f.k !== 'banner');
  S.fx.push({ k: 'banner', t1, t2: t2 || '', t0: performance.now(), dur: 1500, self: !!self, col: col || '' });
}
function applyFx(fx, skipVisual) {
  const now = performance.now();
  if (!fx || !fx.k) return;
  try { S.fxLog.push({ k: fx.k, pid: fx.pid || fx.a || null, ring: fx.ring == null ? null : fx.ring, t: Math.round(now) }); if (S.fxLog.length > 60) S.fxLog.shift(); } catch (e) {}
  if (fx.k === 'flick') {
    const p = fx.p || 0.4;
    if (!skipVisual) {
      S.fx.push({ k: 'ring', x: fx.x, y: fx.y, t0: now, dur: 340, col: '#FFE081' });
      S.fx.push({ k: 'text', text: '팅!', x: fx.x, y: fx.y - 5, t0: now, dur: 520, size: 4.4 + 1.8 * p, col: '#FFE8A3' });
      Sound.ping(p);
      if (p > 0.9) shakeScreen(now, 0.7, 100);
    }
    if (fx.pid === S.myId) vibrate(16);
  } else if (fx.k === 'hit') {
    const p = fx.p || 0.4;
    if (!skipVisual) {
      S.fx.push({ k: 'ring', x: fx.x, y: fx.y, t0: now, dur: 380, col: '#FFFFFF' });
      S.fx.push({ k: 'text', text: '깡!', x: fx.x, y: fx.y - 6, t0: now, dur: 560, size: 5.0 + 2.2 * p, col: '#FFE8A3' });
      spawnParts(fx.x, fx.y, '#FFD98A', Math.round(8 + 10 * p), p);
      Sound.clank(p);
      shakeScreen(now, 0.5 + 1.2 * p, 110 + 70 * p);
    }
    if (fx.a === S.myId || fx.b === S.myId) vibrate(distinctVib(p));
  } else if (fx.k === 'bar') {
    /* 슬라이딩 바 충돌 — "깡!" + 네온 스파크 + 진동 */
    const p = fx.p || 0.4;
    if (!skipVisual) {
      S.fx.push({ k: 'ring', x: fx.x, y: fx.y, t0: now, dur: 360, col: '#9FE8FF' });
      S.fx.push({ k: 'text', text: '깡!', x: fx.x, y: fx.y - 6, t0: now, dur: 540, size: 5.0 + 2.0 * p, col: '#CFF3FF' });
      spawnParts(fx.x, fx.y, '#7FE3FF', Math.round(9 + 10 * p), p);
      Sound.clank(p);
      shakeScreen(now, 0.5 + 1.1 * p, 100 + 60 * p);
    }
    if (fx.pid === S.myId) vibrate(distinctVib(p)); else if (p > 0.5) vibrate(10);
  } else if (fx.k === 'fall') {
    const pl = findP(fx.pid);
    if (!skipVisual) {
      const col = colorOf(pl);
      S.fx.push({ k: 'ring', x: fx.x, y: fx.y, t0: now, dur: 520, col: '#FF5E6C' });
      S.fx.push({ k: 'drop', x: fx.x, y: fx.y, dx: fx.dx || 0, dy: fx.dy || 1, col: pl ? col.bg : '#FF5E6C', hi: pl ? col.hi : '#FFC7CC', t0: now, dur: 640 });
      spawnParts(fx.x, fx.y, pl ? col.bg : '#FF5E6C', 14, 0.8);
      pushBanner((pl ? pl.name : '?') + ' 탈락!', '테이블 밖으로 💧', fx.pid === S.myId, '#FF5E6C');
      Sound.out(1);
      setTimeout(() => { try { Sound.thud(); } catch (e) {} }, 230);
    }
    if (fx.pid === S.myId) vibrate([60, 40, 100]); else vibrate(20);
  } else if (fx.k === 'house') {
    const pl = findP(fx.pid);
    const ring = fx.ring | 0;
    if (!skipVisual) {
      S.fx.push({ k: 'ring', x: fx.x, y: fx.y, t0: now, dur: 620, col: '#FFD24C' });
      S.fx.push({ k: 'flash', x: fx.x, y: fx.y, r: R * 1.4, t0: now, dur: 420 });
      const txt = ring === 0 ? 'BULLSEYE!!' : ring === 1 ? '정중앙권!' : ring === 2 ? '안쪽!' : '하우스 IN!';
      S.fx.push({ k: 'text', text: txt, x: clamp(fx.x, 20, W - 20), y: fx.y - 7.5, t0: now, dur: 900, size: ring === 0 ? 6.4 : 5.2, col: ring <= 1 ? '#FFE081' : '#9FE8FF' });
      spawnParts(fx.x, fx.y, '#FFD24C', ring === 0 ? 18 : 10, 0.7);
      Sound.chime(ring);
      if (ring <= 1) shakeScreen(now, 0.8, 130);
    }
    if (fx.pid === S.myId) vibrate(ring === 0 ? [15, 30, 15, 30, 60] : 24);
  } else if (fx.k === 'win') {
    if (!skipVisual) { Sound.win(); }
  } else if (fx.k === 'go') {
    if (!skipVisual) { pushBanner(`${fx.round}판 시작!`, '1번부터 차례로 튕기세요!', false, '#4CC9FF'); Sound.go(); }
  } else if (fx.k === 'left') {
    const pl = findP(fx.pid);
    if (!skipVisual) { pushBanner((pl ? pl.name : '?') + ' 나감', '', false, '#A78BFA'); Sound.out(0.55); }
  }
}
function distinctVib(p) { return p > 0.75 ? [22, 24, 40] : p > 0.45 ? [16, 18, 24] : 12; }

/* ============================================================
   BOARD LAYOUT + INPUT
   ============================================================ */
function resizeGame() {
  const rect = boardWrap.getBoundingClientRect();
  if (rect.width < 10 || rect.height < 10) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cw = Math.round(rect.width * dpr), ch = Math.round(rect.height * dpr);
  if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
  const full = !!S.viewFull;
  let scale, ox, oy, viewW, viewH;
  if (full) {
    // 전체 보기: 긴 테이블(H=230)을 한눈에 (예전처럼 통짜로 맞춤)
    scale = Math.min(rect.width / W, rect.height / H);
    viewW = rect.width / scale; viewH = rect.height / scale;
    ox = (rect.width - W * scale) / 2; oy = (rect.height - H * scale) / 2;
  } else {
    // 추적 보기: 가로는 꽉 차게, 세로는 최소 MIN_VIEW_H 유닛 이상 보이도록
    scale = Math.min(rect.width / W, rect.height / MIN_VIEW_H);
    if (rect.height / scale >= H) {
      // 화면이 아주 길면 테이블 전체가 들어옴 → 전체 보기와 동일
      scale = Math.min(rect.width / W, rect.height / H);
      viewW = rect.width / scale; viewH = rect.height / scale;
      ox = (rect.width - W * scale) / 2; oy = (rect.height - H * scale) / 2;
    } else {
      viewW = rect.width / scale; viewH = rect.height / scale;
      ox = (rect.width - W * scale) / 2; oy = 0;
    }
  }
  const isFull = full || viewH >= H - 0.01;
  S.lay = { scale, ox, oy, viewW, viewH, cssW: rect.width, cssH: rect.height, full: isFull };
  S.dpr = dpr;
  if (isFull) S.cam.y = 0;
  else if (S.cam.y == null) S.cam.y = Math.max(0, H - viewH);
}
if (typeof ResizeObserver !== 'undefined') {
  try { new ResizeObserver(() => { if (S.screen === 'game') resizeGame(); }).observe(boardWrap); } catch (e) {}
}
window.addEventListener('resize', () => { if (S.screen === 'game') resizeGame(); });
window.addEventListener('orientationchange', () => { setTimeout(() => { if (S.screen === 'game') resizeGame(); }, 220); });

function evBoardPos(e) {
  const rect = cv.getBoundingClientRect();
  const lay = S.lay || { scale: 1, ox: 0, oy: 0, full: true };
  return {
    x: (e.clientX - rect.left - lay.ox) / lay.scale,
    y: (e.clientY - rect.top - lay.oy) / lay.scale + (lay.full ? 0 : (S.cam.y || 0))
  };
}
function canIFlick() {
  if (S.phase !== 'playing' || !S.joined || S.moving) return false;
  if (S.order[S.turnIdx] !== S.myId) return false;
  const c = capOf(S.myId);
  if (!c || !c.alive) return false;
  return S.isHost ? !c.launched : true;
}
function computeAim(dx, dy) {
  const len = Math.hypot(dx, dy);
  const power = clamp(len / MAX_DRAG, 0, 1);
  const v = len >= MIN_DRAG ? MIN_V + (MAX_V - MIN_V) * power : 0;
  const dist = v > 0 ? (v * v) / (2 * DECEL) : 0;
  const ux = len > 1e-4 ? dx / len : 0, uy = len > 1e-4 ? dy / len : -1;
  return { len, power, v, dist, ux, uy };
}
function fireFlick(aim) {
  if (!canIFlick()) return;
  const vx = aim.ux * aim.v, vy = aim.uy * aim.v;
  if (S.isHost) {
    hostApplyFlick(S.myId, vx, vy);
  } else {
    const disp = S.disp.get(S.myId) || capOf(S.myId);
    S.moving = true;
    if (disp) S.fx.push({ k: 'ring', x: disp.x, y: disp.y, t0: performance.now(), dur: 340, col: '#FFE081' });
    Sound.ping(aim.power); vibrate(16);
    netSend({ t: 'flick', id: S.myId, vx: r1(vx), vy: r1(vy) });
    if (disp) S.fx.push({ k: 'text', text: '팅!', x: disp.x, y: disp.y - 5, t0: performance.now(), dur: 520, size: 4.4 + 1.8 * aim.power, col: '#FFE8A3' });
    onRosterChanged();
  }
}

let gest = null;
cv.addEventListener('pointerdown', e => {
  Sound.ensure();
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  e.preventDefault();
  if (gest) return;
  if (!S.joined) return;
  try { cv.setPointerCapture(e.pointerId); } catch (err) {}
  const p = evBoardPos(e);
  if (canIFlick()) {
    const disp = S.disp.get(S.myId) || capOf(S.myId);
    if (disp && disp.alive) {
      const d = Math.hypot(p.x - disp.x, p.y - disp.y);
      if (d <= R + 16) {
        gest = { id: e.pointerId, mine: true, x0: p.x, y0: p.y, px: p.x, py: p.y, t0: performance.now() };
        vibrate(6);
        return;
      }
      toast('내 병뚜껑을 잡고 쓸어서 튕기세요 👆', 1400);
    }
  }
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
  if (!canIFlick()) return;
  const dx = g.px - g.x0, dy = g.py - g.y0;
  const aim = computeAim(dx, dy);
  if (aim.len < MIN_DRAG) { toast('조금 더 길게 쓸어서 놓아 주세요! 👆', 1200); return; }
  fireFlick(aim);
}
cv.addEventListener('pointerup', e => { e.preventDefault(); endGesture(e, false); }, { passive: false });
cv.addEventListener('pointercancel', e => endGesture(e, true));

/* ---------- per-frame display positions ---------- */
function updateDisplayCaps(now) {
  const m = new Map();
  if (S.isHost) {
    for (const c of S.caps) m.set(c.pid, { x: c.x, y: c.y, alive: c.alive });
    S.disp = m; return;
  }
  if (S.phase !== 'playing') {
    for (const c of S.caps) m.set(c.pid, { x: c.x, y: c.y, alive: c.alive });
    S.disp = m; return;
  }
  if (S.moving && S.snaps.length) {
    const b = S.snaps[S.snaps.length - 1];
    if (S.snaps.length === 1) {
      for (const e of b.c) m.set(e[0], { x: e[1], y: e[2], alive: !!e[3] });
    } else {
      const a = S.snaps[S.snaps.length - 2];
      const target = now - 70;
      let t = 0;
      if (target >= a.at && target <= b.at) t = (target - a.at) / Math.max(1, (b.at - a.at));
      else if (target > b.at) t = 1;
      const am = new Map(); for (const e of a.c) am.set(e[0], e);
      for (const e of b.c) {
        const pa = am.get(e[0]);
        if (!pa) { m.set(e[0], { x: e[1], y: e[2], alive: !!e[3] }); continue; }
        m.set(e[0], { x: pa[1] + (e[1] - pa[1]) * t, y: pa[2] + (e[2] - pa[2]) * t, alive: !!(t > 0.5 ? e[3] : pa[3]) });
      }
    }
    S.disp = m; return;
  }
  for (const c of S.caps) m.set(c.pid, { x: c.x, y: c.y, alive: c.alive });
  S.disp = m;
}

/* ---------- motion trails ---------- */
function pushTrails(now) {
  for (const [pid, pos] of S.disp) {
    if (!pos.alive) { S.trails.delete(pid); continue; }
    let tr = S.trails.get(pid);
    if (!tr) { tr = []; S.trails.set(pid, tr); }
    const last = tr[tr.length - 1];
    if (!last || now - last.t > 10) {
      tr.push({ x: pos.x, y: pos.y, t: now });
      if (tr.length > 16) tr.shift();
    }
    while (tr.length && now - tr[0].t > 260) tr.shift();
  }
  for (const pid of Array.from(S.trails.keys())) if (!S.disp.has(pid) || !S.disp.get(pid).alive) S.trails.delete(pid);
}

/* ============================================================
   DRAWING — 다크 아케이드 / 네온 메탈 아이스 레인
   ============================================================ */
function drawBoard(ctx, tau) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#0B1226'); g.addColorStop(0.32, '#0E1830'); g.addColorStop(0.72, '#13203E'); g.addColorStop(1, '#0A1326');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // 브러시드 아이스 스트라이프
  ctx.save();
  for (let i = 0; i < 96; i++) {
    const fx = ((i * 37.7) % W);
    const fn = Math.sin(i * 12.9898) * 43758.5453; const rnd = fn - Math.floor(fn);
    ctx.strokeStyle = 'rgba(170,205,255,' + (0.012 + rnd * 0.034).toFixed(3) + ')';
    ctx.lineWidth = 0.3 + rnd * 0.9;
    ctx.beginPath(); ctx.moveTo(fx, 0); ctx.lineTo(fx + (rnd - 0.5) * 4, H); ctx.stroke();
  }
  ctx.restore();
  // 미세 그리드
  ctx.save(); ctx.strokeStyle = 'rgba(150,185,255,.05)'; ctx.lineWidth = 0.22; ctx.beginPath();
  for (let y = 10; y < H; y += 10) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
  for (let x = 10; x < W; x += 10) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
  ctx.stroke(); ctx.restore();
  // 티 라인 / 센터 라인
  ctx.save();
  ctx.strokeStyle = 'rgba(76,201,255,.14)'; ctx.lineWidth = 0.4; ctx.setLineDash([1.6, 1.8]);
  ctx.beginPath(); ctx.moveTo(C.x, C.y + HOUSE_R + 4); ctx.lineTo(C.x, H - 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(4, C.y); ctx.lineTo(W - 4, C.y); ctx.stroke();
  ctx.setLineDash([]); ctx.restore();
  // 호그 라인 (긴 테이블 H=230 기준: y=128)
  ctx.save();
  ctx.strokeStyle = hexA('#FFD24C', 0.30); ctx.lineWidth = 0.5; ctx.shadowColor = '#FFD24C'; ctx.shadowBlur = 3;
  ctx.beginPath(); ctx.moveTo(6, 128); ctx.lineTo(W - 6, 128); ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.font = '900 2.3px "Noto Sans KR","Apple SD Gothic Neo",sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillStyle = hexA('#FFD24C', 0.45); ctx.fillText('H O G   L I N E', 7, 125.2);
  ctx.restore();
  // 시작존
  ctx.save();
  ctx.strokeStyle = hexA('#4CC9FF', 0.38); ctx.lineWidth = 0.45; ctx.setLineDash([2.0, 1.8]);
  roundRectPath(ctx, 20, LAUNCH.y - 8, 60, 16, 7); ctx.stroke(); ctx.setLineDash([]);
  ctx.font = '900 2.2px "Noto Sans KR","Apple SD Gothic Neo",sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillStyle = hexA('#9FDFFF', 0.55); ctx.fillText('S T A R T', 21, LAUNCH.y - 10.6);
  ctx.restore();
  // 4면(위·아래·좌·우) 판 밖 위험 글로우 — 테이블이 공중에 떠 있는 느낌
  ctx.save();
  const pulO = 0.5 + 0.2 * Math.sin(tau * 3.2);
  const eg = ctx.createLinearGradient(0, 0, 0, 12); eg.addColorStop(0, 'rgba(255,77,94,.30)'); eg.addColorStop(1, 'rgba(255,77,94,0)');
  ctx.fillStyle = eg; ctx.fillRect(0, 0, W, 12);
  const eg2 = ctx.createLinearGradient(0, H, 0, H - 9); eg2.addColorStop(0, 'rgba(255,77,94,.26)'); eg2.addColorStop(1, 'rgba(255,77,94,0)');
  ctx.fillStyle = eg2; ctx.fillRect(0, H - 9, W, 9);
  const eg3 = ctx.createLinearGradient(0, 0, 8, 0); eg3.addColorStop(0, 'rgba(255,77,94,.26)'); eg3.addColorStop(1, 'rgba(255,77,94,0)');
  ctx.fillStyle = eg3; ctx.fillRect(0, 0, 8, H);
  const eg4 = ctx.createLinearGradient(W, 0, W - 8, 0); eg4.addColorStop(0, 'rgba(255,77,94,.26)'); eg4.addColorStop(1, 'rgba(255,77,94,0)');
  ctx.fillStyle = eg4; ctx.fillRect(W - 8, 0, 8, H);
  // 네 가장자리 붉은 네온 드롭존 라인
  ctx.strokeStyle = hexA('#FF4D5E', pulO); ctx.lineWidth = 0.55; ctx.shadowColor = '#FF4D5E'; ctx.shadowBlur = 4;
  ctx.beginPath();
  ctx.moveTo(1.2, 1.2); ctx.lineTo(W - 1.2, 1.2); ctx.lineTo(W - 1.2, H - 1.2); ctx.lineTo(1.2, H - 1.2); ctx.closePath(); ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.font = '900 2.6px "Noto Sans KR","Apple SD Gothic Neo",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = hexA('#FF9AA4', 0.55); ctx.fillText('O U T', W / 2, 4.4);
  ctx.save(); ctx.translate(4.2, 120); ctx.rotate(-Math.PI / 2); ctx.fillText('O U T', 0, 0); ctx.restore();
  ctx.save(); ctx.translate(W - 4.2, 120); ctx.rotate(Math.PI / 2); ctx.fillText('O U T', 0, 0); ctx.restore();
  ctx.restore();
}

/* 움직이는 장애물 — 좌우 왕복 메탈 슬라이딩 바 2개 (위치는 tau의 순수 함수) */
function drawBars(ctx, tau) {
  for (let i = 0; i < BARS.length; i++) {
    const b = BARS[i];
    const bp = barPos(b, tau);
    const x0 = bp.x - b.w / 2, y0 = b.y - b.h / 2;
    ctx.save();
    // 레일 흠집
    ctx.strokeStyle = hexA(b.col, 0.13); ctx.lineWidth = 0.4; ctx.setLineDash([1.4, 2.2]);
    ctx.beginPath(); ctx.moveTo(2, b.y); ctx.lineTo(W - 2, b.y); ctx.stroke(); ctx.setLineDash([]);
    // 바 본체 (메탈)
    ctx.save();
    ctx.shadowColor = b.col; ctx.shadowBlur = 7;
    const g = ctx.createLinearGradient(0, y0, 0, y0 + b.h);
    g.addColorStop(0, '#F2F8FF'); g.addColorStop(0.30, b.col2); g.addColorStop(0.58, '#5D7096'); g.addColorStop(0.82, '#27324C'); g.addColorStop(1, '#0E1626');
    roundRectPath(ctx, x0, y0, b.w, b.h, b.h / 2); ctx.fillStyle = g; ctx.fill();
    ctx.restore();
    roundRectPath(ctx, x0, y0, b.w, b.h, b.h / 2);
    ctx.lineWidth = 0.45; ctx.strokeStyle = hexA(b.col, 0.92); ctx.stroke();
    // 하이라이트 스트링크
    const sh = 0.5 + 0.5 * Math.sin(tau * 3 + i * 2.1);
    const sx0 = x0 + 2 + (b.w - 4) * 0.25 * (0.5 + 0.5 * Math.cos(tau * b.speed + b.phase));
    ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 0.55; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(clamp(sx0, x0 + 2.2, x0 + b.w - 8), y0 + b.h * 0.30); ctx.lineTo(clamp(sx0 + 6, x0 + 2.2, x0 + b.w - 2.2), y0 + b.h * 0.30); ctx.stroke();
    // 양 끝 볼트
    ctx.fillStyle = 'rgba(8,12,22,.75)';
    ctx.beginPath(); ctx.arc(x0 + 2.6, b.y, 0.9, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(x0 + b.w - 2.6, b.y, 0.9, 0, 7); ctx.fill();
    // 진행 방향 화살표 힌트
    const dir = bp.vx >= 0 ? 1 : -1;
    const chx = clamp(bp.x + dir * 4, 6, W - 6);
    ctx.globalAlpha = 0.42 + 0.25 * sh;
    ctx.strokeStyle = b.col2; ctx.lineWidth = 0.55; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(chx - dir * 2.6, y0 - 1.5); ctx.lineTo(chx + dir * 1.4, y0 - 1.5); ctx.stroke();
    ctx.restore();
  }
}

function drawHouse(ctx, tau) {
  const x = C.x, y = C.y;
  const pul = 0.5 + 0.5 * Math.sin(tau * 2.2);
  ctx.save();
  const og = ctx.createRadialGradient(x, y, HOUSE_R * 0.3, x, y, HOUSE_R * 1.6);
  og.addColorStop(0, hexA('#4CC9FF', 0.16 + 0.05 * pul)); og.addColorStop(1, hexA('#4CC9FF', 0));
  ctx.fillStyle = og; ctx.beginPath(); ctx.arc(x, y, HOUSE_R * 1.6, 0, 7); ctx.fill();
  // outer disk
  ctx.beginPath(); ctx.arc(x, y, HOUSE_R, 0, 7); ctx.fillStyle = 'rgba(18,44,86,.55)'; ctx.fill();
  ctx.save(); ctx.shadowColor = '#4CC9FF'; ctx.shadowBlur = 6;
  ctx.strokeStyle = hexA('#4CC9FF', 0.9); ctx.lineWidth = 0.75;
  ctx.beginPath(); ctx.arc(x, y, HOUSE_R, 0, 7); ctx.stroke(); ctx.restore();
  // sweep arc
  const a0 = tau * 0.9;
  ctx.save();
  ctx.strokeStyle = hexA('#BFF0FF', 0.55); ctx.lineWidth = 1.5; ctx.lineCap = 'round';
  ctx.shadowColor = '#4CC9FF'; ctx.shadowBlur = 6;
  ctx.beginPath(); ctx.arc(x, y, HOUSE_R - 0.25, a0, a0 + 0.7); ctx.stroke();
  ctx.restore();
  // tick marks
  ctx.save(); ctx.strokeStyle = hexA('#4CC9FF', 0.5); ctx.lineWidth = 0.4;
  for (let i = 0; i < 24; i++) {
    const a = i * Math.PI / 12;
    ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * (HOUSE_R + 1.0), y + Math.sin(a) * (HOUSE_R + 1.0));
    ctx.lineTo(x + Math.cos(a) * (HOUSE_R + 2.2), y + Math.sin(a) * (HOUSE_R + 2.2)); ctx.stroke();
  }
  ctx.restore();
  // mid ring
  ctx.beginPath(); ctx.arc(x, y, MID_R, 0, 7); ctx.fillStyle = 'rgba(28,58,108,.5)'; ctx.fill();
  ctx.save(); ctx.strokeStyle = 'rgba(232,241,255,.85)'; ctx.lineWidth = 0.55; ctx.shadowColor = '#CFE8FF'; ctx.shadowBlur = 4;
  ctx.beginPath(); ctx.arc(x, y, MID_R, 0, 7); ctx.stroke(); ctx.restore();
  // inner ring
  ctx.beginPath(); ctx.arc(x, y, IN_R, 0, 7); ctx.fillStyle = 'rgba(120,22,40,.55)'; ctx.fill();
  ctx.save(); ctx.shadowColor = '#FF5E6C'; ctx.shadowBlur = 5; ctx.strokeStyle = hexA('#FF5E6C', 0.95); ctx.lineWidth = 0.65;
  ctx.beginPath(); ctx.arc(x, y, IN_R, 0, 7); ctx.stroke(); ctx.restore();
  // button
  const bg = ctx.createRadialGradient(x - 0.8, y - 0.9, 0.2, x, y, BTN_R);
  bg.addColorStop(0, '#FFFBE6'); bg.addColorStop(0.45, '#FFD24C'); bg.addColorStop(1, '#B3730A');
  ctx.save(); ctx.shadowColor = '#FFD24C'; ctx.shadowBlur = 5 + 3 * pul;
  ctx.beginPath(); ctx.arc(x, y, BTN_R, 0, 7); ctx.fillStyle = bg; ctx.fill(); ctx.restore();
  // label
  ctx.save();
  ctx.font = '900 2.2px "Noto Sans KR","Apple SD Gothic Neo",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = hexA('#9FDFFF', 0.6); ctx.fillText('H O U S E', x, y + HOUSE_R + 5.4);
  ctx.restore();
  ctx.restore();
}

function drawTrails(ctx, now) {
  for (const [pid, tr] of S.trails) {
    if (tr.length < 2) continue;
    const pl = findP(pid); if (!pl) continue;
    const c = colorOf(pl);
    ctx.save(); ctx.lineCap = 'round';
    for (let i = 1; i < tr.length; i++) {
      const a = tr[i - 1], b = tr[i];
      const age = now - b.t;
      if (age > 260) continue;
      const dtt = Math.max(0.008, (b.t - a.t) / 1000);
      const speed = Math.hypot(b.x - a.x, b.y - a.y) / dtt;
      const f = clamp(speed / 175, 0, 1);
      if (f < 0.05) continue;
      const al = (1 - age / 260) * (0.10 + 0.5 * f);
      ctx.strokeStyle = hexA(c.bg, al * 0.85);
      ctx.lineWidth = R * (0.28 + 0.6 * (1 - age / 260));
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    ctx.restore();
  }
}

/* 금속 크라운 병뚜껑 */
function drawCap(ctx, x, y, pl, isMe, isActive, now, tau) {
  const c = colorOf(pl);
  const N = 22;
  ctx.save();
  // shadow
  ctx.beginPath(); ctx.ellipse(x + 0.4, y + R * 0.72 + 1.0, R * 0.95, R * 0.42, 0, 0, 7); ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.fill();
  // glow
  const glow = ctx.createRadialGradient(x, y, R * 0.55, x, y, R * 1.95);
  glow.addColorStop(0, hexA(c.bg, 0.30)); glow.addColorStop(1, hexA(c.bg, 0));
  ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(x, y, R * 1.95, 0, 7); ctx.fill();
  // active halo
  if (isActive) {
    const pul = 0.5 + 0.5 * Math.sin(tau * 5);
    ctx.save(); ctx.shadowColor = '#FFD24C'; ctx.shadowBlur = 6;
    ctx.strokeStyle = hexA('#FFD24C', 0.55 + 0.35 * pul); ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.arc(x, y, R + 2.4 + pul * 0.8, 0, 7); ctx.stroke(); ctx.restore();
  }
  // crown rim (serrated)
  ctx.beginPath();
  for (let i = 0; i <= N * 2; i++) {
    const a = (i * Math.PI) / N + 0.07;
    const rr = (i % 2 === 0) ? R : R * 0.86;
    const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
  const rimG = ctx.createLinearGradient(x - R, y - R, x + R, y + R);
  rimG.addColorStop(0, c.hi); rimG.addColorStop(0.32, c.bg); rimG.addColorStop(0.74, c.dark); rimG.addColorStop(1, '#0A0F1C');
  ctx.fillStyle = rimG; ctx.fill();
  ctx.lineWidth = 0.32; ctx.strokeStyle = 'rgba(4,7,13,.65)'; ctx.stroke();
  // top face
  const fr = R * 0.76;
  const fg = ctx.createRadialGradient(x - fr * 0.38, y - fr * 0.42, fr * 0.08, x, y, fr * 1.08);
  fg.addColorStop(0, c.hi); fg.addColorStop(0.34, c.bg); fg.addColorStop(0.82, c.dark); fg.addColorStop(1, '#070A12');
  ctx.beginPath(); ctx.arc(x, y, fr, 0, 7); ctx.fillStyle = fg; ctx.fill();
  if (isMe) { ctx.save(); ctx.shadowColor = c.bg; ctx.shadowBlur = 5; ctx.strokeStyle = hexA(c.hi, 0.85); ctx.lineWidth = 0.5; ctx.beginPath(); ctx.arc(x, y, fr, 0, 7); ctx.stroke(); ctx.restore(); }
  else { ctx.strokeStyle = hexA(c.hi, 0.6); ctx.lineWidth = 0.42; ctx.beginPath(); ctx.arc(x, y, fr, 0, 7); ctx.stroke(); }
  // emboss
  ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.lineWidth = 0.35;
  ctx.beginPath(); ctx.arc(x, y, fr * 0.58, 0, 7); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,.4)';
  for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; ctx.beginPath(); ctx.arc(x + Math.cos(a) * fr * 0.72, y + Math.sin(a) * fr * 0.72, 0.3, 0, 7); ctx.fill(); }
  // center boss
  const cg = ctx.createRadialGradient(x - 0.7, y - 0.8, 0.1, x, y, fr * 0.34);
  cg.addColorStop(0, '#FFFFFF'); cg.addColorStop(0.5, c.hi); cg.addColorStop(1, c.dark);
  ctx.beginPath(); ctx.arc(x, y, fr * 0.32, 0, 7); ctx.fillStyle = cg; ctx.fill();
  // specular
  ctx.beginPath(); ctx.ellipse(x - R * 0.34, y - R * 0.42, R * 0.3, R * 0.14, -0.6, 0, 7); ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fill();
  // me focus ring
  if (isMe) {
    ctx.save(); ctx.beginPath(); ctx.arc(x, y, R + 1.9, 0, 7); ctx.setLineDash([2.4, 1.6]); ctx.lineDashOffset = -(now / 70) % 4;
    ctx.lineWidth = 0.9; ctx.strokeStyle = '#FFF0B8'; ctx.shadowColor = '#FFD24C'; ctx.shadowBlur = 4; ctx.stroke(); ctx.restore();
  }
  // nameplate
  const name = pl.name || '?';
  const fs = 3.1;
  ctx.font = `800 ${fs}px "Apple SD Gothic Neo","Noto Sans KR","Noto Sans CJK KR",sans-serif`;
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  let tw = 0; try { tw = ctx.measureText(name).width; } catch (e) { tw = name.length * fs; }
  const dot = 1.5, pw = 2.8 + dot * 2 + 1.4 + tw + 2.8, ph = 5.4;
  let py = y - R - ph - 1.6; if (py < 0.9) py = 0.9;
  const px = clamp(x - pw / 2, 0.8, W - pw - 0.8);
  roundRectPath(ctx, px, py, pw, ph, 2.7);
  ctx.fillStyle = isMe ? 'rgba(24,20,6,.84)' : 'rgba(8,12,22,.78)'; ctx.fill();
  ctx.lineWidth = 0.5; ctx.strokeStyle = isMe ? '#FFD24C' : (isActive ? '#FFE081' : 'rgba(255,255,255,.28)'); ctx.stroke();
  ctx.beginPath(); ctx.arc(px + 2.8 + dot - 0.4, py + ph / 2, dot, 0, 7); ctx.fillStyle = c.bg; ctx.fill();
  ctx.fillStyle = isMe ? '#FFE9A8' : '#E6EDFF';
  ctx.fillText(name, px + 2.8 + dot * 2 + 1.4, py + ph / 2 + 0.15);
  ctx.restore();
}

function drawFxList(ctx, now) {
  if (!S.fx.length) return;
  const keep = [];
  for (const f of S.fx) {
    let t = (now - f.t0) / f.dur;
    if (t < 0) t = 0;
    if (t >= 1) continue;
    keep.push(f);
    ctx.save();
    if (f.k === 'ring') {
      const rr = 2 + 15 * t;
      ctx.beginPath(); ctx.arc(f.x, f.y, rr, 0, 7);
      ctx.globalAlpha = Math.max(0, 1 - t); ctx.lineWidth = 1.5 * (1 - t) + 0.4; ctx.strokeStyle = f.col || '#fff';
      ctx.shadowColor = f.col || '#fff'; ctx.shadowBlur = 4; ctx.stroke();
    } else if (f.k === 'flash') {
      ctx.globalAlpha = Math.max(0, 1 - t);
      const rr = f.r * (1 + 0.6 * t);
      const g = ctx.createRadialGradient(f.x, f.y, f.r * 0.25, f.x, f.y, rr * 1.7);
      g.addColorStop(0, 'rgba(255,246,214,.9)'); g.addColorStop(0.45, 'rgba(255,210,76,.55)'); g.addColorStop(1, 'rgba(255,210,76,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(f.x, f.y, rr * 1.7, 0, 7); ctx.fill();
    } else if (f.k === 'text') {
      const rise = 9 * t;
      ctx.globalAlpha = Math.max(0, 1 - t * t);
      const sc = t < 0.22 ? 0.55 + (t / 0.22) * 0.6 : 1.15 - Math.min(0.15, (t - 0.22) * 0.25);
      ctx.translate(f.x, f.y - rise); ctx.scale(sc, sc); ctx.rotate(-0.06);
      ctx.font = `900 ${f.size || 5}px "Apple SD Gothic Neo","Noto Sans KR","Noto Sans CJK KR",sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 1.5; ctx.strokeStyle = '#070B14'; ctx.lineJoin = 'round'; ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = f.col || '#FFE8A3'; ctx.shadowColor = f.col || '#FFD24C'; ctx.shadowBlur = 4; ctx.fillText(f.text, 0, 0);
    } else if (f.k === 'parts') {
      ctx.fillStyle = f.col || '#FFD24C';
      ctx.shadowColor = f.col || '#FFD24C'; ctx.shadowBlur = 3;
      for (const q of f.arr) {
        const dist = q.sp * (t - 0.35 * t * t) * 1.05;
        const px = f.x + Math.cos(q.a) * dist;
        const py = f.y + Math.sin(q.a) * dist + 22 * t * t;
        ctx.globalAlpha = Math.max(0, 1 - t);
        ctx.beginPath(); ctx.arc(px, py, q.r * (1 - t * 0.45), 0, 7); ctx.fill();
      }
    } else if (f.k === 'drop') {
      /* 테이블 밖으로 떨어지는 병뚜껑 (네 가장자리 밖으로 굴러 떨어짐) */
      const e = t;
      const px = f.x + f.dx * (3 + 12 * e);
      const py = f.y + f.dy * (3 + 12 * e) + 34 * e * e;
      const sc = 1 - 0.72 * e;
      ctx.globalAlpha = Math.max(0, 1 - e * e * 0.96);
      ctx.translate(px, py); ctx.rotate(e * 3.6 * (f.dx >= 0 ? 1 : -1) + e * 2.2); ctx.scale(sc, sc);
      ctx.beginPath(); ctx.arc(0, 0, R, 0, 7);
      const dg = ctx.createRadialGradient(-R * 0.32, -R * 0.38, 0.3, 0, 0, R);
      dg.addColorStop(0, f.hi || '#FFC7CC'); dg.addColorStop(0.55, f.col || '#FF5E6C'); dg.addColorStop(1, 'rgba(4,7,13,.85)');
      ctx.fillStyle = dg; ctx.fill();
      ctx.lineWidth = 0.5; ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.stroke();
    } else if (f.k === 'banner') {
      const e = t < 0.12 ? t / 0.12 : 1;
      const a = t < 0.82 ? 1 : Math.max(0, 1 - (t - 0.82) / 0.18);
      ctx.globalAlpha = a;
      const vy0 = (S.lay && !S.lay.full) ? (S.cam.y || 0) : 0;
      const vh = S.lay ? Math.min(H, S.lay.viewH || H) : H;
      const by = clamp(vy0 + vh * 0.42, 14, H - 14);
      ctx.translate(W / 2, by); ctx.scale(0.78 + 0.22 * e, 0.78 + 0.22 * e);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = '900 6.4px "Apple SD Gothic Neo","Noto Sans KR","Noto Sans CJK KR",sans-serif';
      const tw1 = Math.min(W - 8, ctx.measureText(f.t1).width);
      ctx.font = '800 3.8px "Apple SD Gothic Neo","Noto Sans KR","Noto Sans CJK KR",sans-serif';
      const tw2 = f.t2 ? Math.min(W - 8, ctx.measureText(f.t2).width) : 0;
      const bw = Math.max(tw1, tw2) + 12, bh = f.t2 ? 18 : 12.5;
      ctx.beginPath(); roundRectPath(ctx, -bw / 2, -bh / 2, bw, bh, 4.6);
      ctx.fillStyle = 'rgba(10,14,26,.92)'; ctx.fill();
      const bc = f.col || (f.self ? '#FF5E6C' : '#4CC9FF');
      ctx.lineWidth = 1.1; ctx.strokeStyle = bc; ctx.shadowColor = bc; ctx.shadowBlur = 6; ctx.stroke(); ctx.shadowBlur = 0;
      ctx.font = '900 6.4px "Apple SD Gothic Neo","Noto Sans KR","Noto Sans CJK KR",sans-serif';
      ctx.fillStyle = '#F2F6FF'; ctx.fillText(f.t1, 0, f.t2 ? -3.0 : 0.3);
      if (f.t2) { ctx.font = '800 3.8px "Apple SD Gothic Neo","Noto Sans KR","Noto Sans CJK KR",sans-serif'; ctx.fillStyle = '#FFC4CC'; ctx.fillText(f.t2, 0, 4.2); }
    }
    ctx.restore();
  }
  S.fx = keep;
}

/* 조준 — 내 차례에 병뚜껑을 잡고 쓸면 "병뚜껑 바로 앞 짧은 방향 화살표 + 세기(%)"만 보여 준다.
   v1.1.0: 도착지점 예측(긴 점선·정지점 링·도착 안내 텍스트·눈금)은 전부 제거 — 순수 감으로! */
function drawAim(ctx, now) {
  const turnPid = activeTurnPid();
  if (!turnPid || S.moving) return;
  const disp = S.disp.get(turnPid);
  if (!disp || !disp.alive) return;
  const myTurn = turnPid === S.myId;
  if (myTurn && !gest) {
    // 잡으라는 안내 (예측 아님): 병뚜껑 둘레 펄스 링 + 위쪽 작은 화살표
    const pul = 0.5 + 0.5 * Math.sin(now / 240);
    ctx.save();
    ctx.beginPath(); ctx.arc(disp.x, disp.y, R + 2.8 + pul * 1.0, 0, 7);
    ctx.strokeStyle = hexA('#FFD24C', 0.5 + 0.35 * pul); ctx.lineWidth = 0.8; ctx.shadowColor = '#FFD24C'; ctx.shadowBlur = 5; ctx.stroke();
    const ay = disp.y - R - 10.2 - pul * 1.4;
    ctx.beginPath(); ctx.moveTo(disp.x, ay); ctx.lineTo(disp.x - 2.8, ay + 3.8); ctx.lineTo(disp.x + 2.8, ay + 3.8); ctx.closePath();
    ctx.fillStyle = '#FFE081'; ctx.shadowColor = '#FFD24C'; ctx.shadowBlur = 5; ctx.fill();
    ctx.restore();
  }
  if (!myTurn || !gest || !gest.mine) return;
  const dx = gest.px - gest.x0, dy = gest.py - gest.y0;
  const len = Math.hypot(dx, dy);
  const ux = len > 0.01 ? dx / len : 0, uy = len > 0.01 ? dy / len : -1;
  const power = clamp(len / MAX_DRAG, 0, 1);
  const sx = disp.x, sy = disp.y;
  ctx.save();
  if (len < MIN_DRAG) {
    // 아직 너무 짧음: 짧은 안내 스텁 + 문구
    ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 0.7; ctx.setLineDash([1.6, 1.6]);
    ctx.beginPath(); ctx.moveTo(sx + ux * (R + 1.6), sy + uy * (R + 1.6)); ctx.lineTo(sx + ux * (R + 9), sy + uy * (R + 9)); ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = '900 3.4px "Noto Sans KR","Apple SD Gothic Neo",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FFE081'; ctx.fillText('더 길게 쓸어 주세요!', clamp(sx, 22, W - 22), sy - R - 12.5);
    ctx.restore(); return;
  }
  // 1) 짧은 방향 화살표 (병뚜껑 바로 앞, 길이 12~24 유닛 — 최대 26 이하)
  const alen = 12 + 12 * power;
  const bx = sx + ux * (R + 1.6), by = sy + uy * (R + 1.6);
  const ex = sx + ux * (R + 1.6 + alen), ey = sy + uy * (R + 1.6 + alen);
  const pcol = power > 0.92 ? '#FF5E6C' : power > 0.45 ? '#FFD24C' : '#4CC9FF';
  const ang = Math.atan2(uy, ux);
  ctx.lineCap = 'round';
  ctx.strokeStyle = pcol; ctx.lineWidth = 1.8; ctx.shadowColor = pcol; ctx.shadowBlur = 5;
  ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(ex, ey); ctx.stroke();
  ctx.fillStyle = pcol;
  ctx.beginPath();
  ctx.moveTo(ex + Math.cos(ang) * 3.6, ey + Math.sin(ang) * 3.6);
  ctx.lineTo(ex + Math.cos(ang + 2.5) * 3.0, ey + Math.sin(ang + 2.5) * 3.0);
  ctx.lineTo(ex + Math.cos(ang - 2.5) * 3.0, ey + Math.sin(ang - 2.5) * 3.0);
  ctx.closePath(); ctx.fill();
  ctx.shadowBlur = 0;
  // 2) 세기(%)만 — 병뚜껑 아래에 숫자 하나
  ctx.font = '900 3.6px "Noto Sans KR","Apple SD Gothic Neo",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = 1.1; ctx.strokeStyle = '#070B14'; ctx.lineJoin = 'round';
  ctx.strokeText(Math.round(power * 100) + '%', sx, sy + R + 5.8);
  ctx.fillStyle = '#FFF1C2'; ctx.fillText(Math.round(power * 100) + '%', sx, sy + R + 5.8);
  ctx.restore();
}

/* 오른쪽 얇은 미니맵 — 앞에 놓인 병뚜껑·장애물 위치만 (예측 표시 없음) */
function drawMinimap(ctx, lay, tau) {
  if (!lay || lay.full) return;
  const mw = 16;
  const mh = clamp((lay.cssH || 400) - 130, 70, 240);
  const x = lay.cssW - mw - 8, y = 52;
  ctx.save();
  roundRectPath(ctx, x, y, mw, mh, 6);
  ctx.fillStyle = 'rgba(8,12,24,.74)'; ctx.fill();
  ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(120,170,235,.45)'; ctx.stroke();
  const mapY = wy => y + 3 + clamp(wy / H, 0, 1) * (mh - 6);
  const mapX = wx => x + 2 + clamp(wx / W, 0, 1) * (mw - 4);
  // 하우스
  const hy = mapY(C.y), hr = Math.max(2.0, (HOUSE_R / W) * (mw - 4) * 0.92);
  ctx.beginPath(); ctx.arc(x + mw / 2, hy, hr, 0, 7);
  ctx.strokeStyle = 'rgba(255,210,76,.85)'; ctx.lineWidth = 1; ctx.stroke();
  // 장애물 바
  for (const b of BARS) {
    const bp = barPos(b, tau);
    const bw2 = Math.max(2.4, (b.w / W) * (mw - 4));
    const bx2 = clamp(mapX(bp.x) - bw2 / 2, x + 1.5, x + mw - 1.5 - bw2);
    ctx.fillStyle = b.col; ctx.globalAlpha = 0.85;
    ctx.fillRect(bx2, mapY(b.y) - 1.1, bw2, 2.2);
    ctx.globalAlpha = 1;
  }
  // 병뚜껑 점
  for (const [pid, pos] of S.disp) {
    if (!pos.alive) continue;
    const pl = findP(pid); if (!pl) continue;
    const px = mapX(pos.x), py = mapY(pos.y);
    ctx.beginPath(); ctx.arc(px, py, pid === S.myId ? 2.6 : 2.1, 0, 7);
    ctx.fillStyle = colorOf(pl).bg; ctx.fill();
    if (pid === S.myId) { ctx.lineWidth = 0.8; ctx.strokeStyle = '#FFF6D8'; ctx.stroke(); }
  }
  // 현재 보이는 창(viewport) 표시
  const vy0 = mapY(S.cam.y || 0), vy1 = mapY((S.cam.y || 0) + lay.viewH);
  ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(255,255,255,.38)';
  ctx.strokeRect(x + 1.5, vy0, mw - 3, Math.max(6, vy1 - vy0));
  ctx.restore();
}

function draw(now) {
  const ctx = cctx, lay = S.lay, dpr = S.dpr;
  if (!lay) return;
  const cssW = lay.cssW, cssH = lay.cssH;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);
  // 공중 보이드 배경
  const vg = ctx.createLinearGradient(0, 0, 0, cssH);
  vg.addColorStop(0, '#050912'); vg.addColorStop(0.5, '#0A1324'); vg.addColorStop(1, '#050912');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, cssW, cssH);
  let shx = 0, shy = 0;
  if (S.shake && now < S.shake.until) {
    const k = (S.shake.until - now) / (S.shake.dur || 1);
    shx = (Math.random() - 0.5) * S.shake.amp * k * lay.scale;
    shy = (Math.random() - 0.5) * S.shake.amp * k * lay.scale;
  }
  const scale = lay.scale;
  const camY = lay.full ? 0 : (S.cam.y || 0);
  const tableW = W * scale, tableH = H * scale;
  const tx = lay.ox + shx;
  const ty = lay.oy - camY * scale + shy;
  const tau = tauSec(now);

  ctx.save();
  ctx.beginPath(); roundRectPath(ctx, 0.5, 0.5, cssW - 1, cssH - 1, 12); ctx.clip();
  // 공중에 떠 있는 테이블 그림자 (좌우 여백이 보일 때)
  if (lay.viewW > W + 0.5) {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.85)'; ctx.shadowBlur = 26; ctx.shadowOffsetY = 8;
    ctx.fillStyle = '#0B1226'; ctx.fillRect(tx, ty, tableW, tableH);
    ctx.restore();
  }
  ctx.translate(tx, ty); ctx.scale(scale, scale);

  drawBoard(ctx, tau);
  drawBars(ctx, tau);
  drawHouse(ctx, tau);
  drawTrails(ctx, now);
  const turnPid = activeTurnPid();
  for (const [pid, pos] of S.disp) {
    const pl = findP(pid); if (!pl || !pos.alive) continue;
    drawCap(ctx, pos.x, pos.y, pl, pid === S.myId, pid === turnPid && !S.moving, now, tau);
  }
  drawFxList(ctx, now);
  if (S.phase === 'playing') drawAim(ctx, now);
  ctx.restore();

  // metallic frame + neon rim (보이는 창 둘레)
  ctx.save();
  roundRectPath(ctx, 1.7, 1.7, cssW - 3.4, cssH - 3.4, 11.5);
  ctx.lineWidth = 3.4; ctx.strokeStyle = '#04070D'; ctx.stroke();
  const bg = ctx.createLinearGradient(0, 0, 0, cssH);
  bg.addColorStop(0, '#C8D6F0'); bg.addColorStop(0.5, '#5E6E90'); bg.addColorStop(1, '#2A3654');
  roundRectPath(ctx, 1.7, 1.7, cssW - 3.4, cssH - 3.4, 11.5);
  ctx.lineWidth = 1.5; ctx.strokeStyle = bg; ctx.stroke();
  roundRectPath(ctx, 3.2, 3.2, cssW - 6.4, cssH - 6.4, 10.5);
  ctx.lineWidth = 0.8; ctx.strokeStyle = 'rgba(76,201,255,.5)'; ctx.shadowColor = '#4CC9FF'; ctx.shadowBlur = 6; ctx.stroke();
  ctx.restore();

  // 미니맵 (추적 보기에서만)
  drawMinimap(ctx, lay, tau);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

/* ---------- 부드러운 카메라 추적 ---------- */
function updateCamera(now, dt) {
  const lay = S.lay; if (!lay) return;
  const cm = S.cam;
  if (lay.full) { cm.y = 0; cm.target = 0; cm.lastY = null; return; }
  const maxY = Math.max(0, H - lay.viewH);
  let ty = maxY;   // 기본: 하단 포커스(시작존이 시원하게 보이고 위쪽 레인도 조금 보임)
  if (S.phase === 'playing' && S.moving) {
    // 날아가는 병뚜껑을 따라 위로 스크롤 (이번 차례 주인공 우선, 없으면 가장 위로 가는 병뚜껑)
    const tp = activeTurnPid();
    let f = tp ? S.disp.get(tp) : null;
    if (!f || !f.alive) {
      let best = null;
      for (const [, p] of S.disp) { if (p.alive && (!best || p.y < best.y)) best = p; }
      f = best;
    }
    if (f) ty = f.y - lay.viewH * 0.60;
  } else if (now < cm.holdUntil && cm.lastY != null && !(gest && gest.mine)) {
    // 멈춘 직후 잠시 결과를 보여 준다 (0.8초)
    ty = cm.lastY;
  }
  ty = clamp(ty, 0, maxY);
  cm.target = ty;
  if (cm.y == null) cm.y = ty;
  const k = 1 - Math.exp(-Math.max(0.001, dt) * 8);
  cm.y += (ty - cm.y) * k;
  if (Math.abs(ty - cm.y) < 0.03) cm.y = ty;
}

/* ---------- rAF loop ---------- */
let lastFrame = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (S.screen !== 'game') { lastFrame = now; return; }
  const dt = lastFrame ? Math.min(0.05, Math.max(0.001, (now - lastFrame) / 1000)) : 0.016;
  lastFrame = now;
  if (S.isHost) simTick(now);
  updateDisplayCaps(now);
  pushTrails(now);
  // 이동이 막 멈췄을 때: 결과를 0.8초 보여 주도록 카메라 위치 고정
  if (S.wasMoving && !S.moving && S.phase === 'playing') {
    S.cam.holdUntil = now + CAM_HOLD_MS;
    S.cam.lastY = S.cam.y;
  }
  S.wasMoving = !!S.moving;
  updateCamera(now, dt);
  draw(now);
}
requestAnimationFrame(frame);

/* ---------- periodic timers ---------- */
setInterval(() => { // beat
  if (NET.room && S.joined) netSend({ t: 'beat', id: S.myId, n: S.myName, c: S.myColor });
}, 1500);
setInterval(() => { // snapshots (host, ~16Hz while moving)
  if (S.isHost && S.phase === 'playing' && S.moving) {
    const c = S.caps.map(bb => [bb.pid, Math.round(bb.x * 10) / 10, Math.round(bb.y * 10) / 10, bb.alive ? 1 : 0]);
    netSend({ t: 'snap', seq: ++HOST.snapSeq, tau: Math.round(tauMs(performance.now())), c });
  }
}, SNAP_MS);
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
  if (!S.isHost || S.phase !== 'playing') return;
  if (S.moving || HOST.roundEndAt) {
    const now = performance.now();
    if (now - lastWatch > 120) { lastWatch = now; simTick(now); }
  }
}, 120);

/* ---------- reset ---------- */
function clearViewFx() {
  S.fx = []; S.snaps = []; S.disp = new Map(); S.trails = new Map(); S.prevCaps = new Map(); S.hitCd = new Map();
  S.shake = null; S.lastFlick = null;
}
function resetRoomState() {
  clearInterval(JOIN.helloTimer); JOIN.helloTimer = null;
  clearInterval(JOIN.rehello); JOIN.rehello = null;
  clearTimeout(HOST.botTimer); HOST.botTimer = null;
  clearTimeout(HOST.autoTimer); HOST.autoTimer = null;
  clearTimeout(HOST.botPickTimer); HOST.botPickTimer = null;
  clearTimeout(HOST.takeoverTimer); HOST.takeoverTimer = null;
  clearInterval(S.shuffleTimer); S.shuffleTimer = null;
  clearTimeout(S.shuffleEndTimer); S.shuffleEndTimer = null;
  clearTimeout(S.turnFlashTimer);
  S.room = null; S.creator = false; S.solo = false;
  S.joined = false; S.joinPending = false; S.joinT0 = 0;
  S.isHost = false; S.hostId = null; S.term = 0;
  S.phase = 'lobby'; S.round = 0;
  S.orderMode = 'shuffle'; S.order = []; S.orderReady = false; S.orderBy = ''; S.turnIdx = 0; S.lastPlaceId = null;
  S.caps = []; S.moving = false;
  S.roundRank = []; S.roundWinner = null; S.roundLast = null; S.finalRank = []; S.matchOver = false;
  S.players = []; S.lastSeen = {};
  S.shuffleAnim = null; S.editOrder = null; S.editFor = '';
  S.ovOrderKey = ''; S.ovRoundKey = ''; S.turnFlashKey = ''; S.resultKey = ''; S.lastHint = ''; S.lastScoreHTML = '';
  clearViewFx();
  S.lastSeen = {};
  HOST.lastTick = 0; HOST.moveStart = 0; HOST.outN = 0; HOST.snapSeq = 0; HOST.roundEndAt = 0; HOST.lastStateBeat = 0; HOST.tau0 = 0;
  S.cam = { y: null, target: 0, lastY: null, holdUntil: 0 }; S.wasMoving = false; S.tauSync = null;
  gest = null;
  turnFlash.hidden = true; orderOverlay.hidden = true; roundOverlay.hidden = true;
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
      BR.share('복불복 미니게임 · 병뚜껑 컬링', text, link);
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
  $('shareSheetBackdrop').onclick = closeShareSheet;
  $('shareSheetClose').onclick = closeShareSheet;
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
      await navigator.share({ title: '복불복 미니게임 · 병뚜껑 컬링', text: shareSheetData.text, url: shareSheetData.link });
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
/* 보기 토글 — 추적(카메라 따라가기) ↔ 전체(긴 테이블 한눈에) */
function updateViewToggle() {
  if (!viewToggle) return;
  viewToggleTxt.textContent = S.viewFull ? '🎯 추적' : '⛶ 전체';
  viewToggle.setAttribute('aria-pressed', S.viewFull ? 'true' : 'false');
  viewToggle.setAttribute('aria-label', S.viewFull ? '카메라 추적 보기로 전환' : '긴 테이블 전체 보기로 전환');
  viewToggle.title = S.viewFull ? '카메라 추적 보기로' : '긴 테이블 전체 보기';
}
if (viewToggle) viewToggle.onclick = (e) => {
  e.preventDefault(); e.stopPropagation();
  Sound.ensure(); Sound.tick(); vibrate(8);
  S.viewFull = !S.viewFull;
  updateViewToggle();
  resizeGame();
  if (S.viewFull) { S.cam.y = 0; S.cam.lastY = null; }
  else if (S.lay) S.cam.y = Math.max(0, H - S.lay.viewH);
};
$('makeRoomBtn').onclick = makeRoom;
$('soloBtn').onclick = startSolo;
rosterList.addEventListener('click', (e) => {
  const x = e.target.closest('.bot-x'); if (!x) return;
  e.preventDefault();
  if (x.dataset.botx) hostRemoveBot(x.dataset.botx);
});
$('joinShareBtn').onclick = doShare;
$('joinCopyBtn').onclick = doCopy;
$('lobbyShareBtn').onclick = doShare;
$('lobbyCopyBtn').onclick = doCopy;
$('joinCancelBtn').onclick = () => { Sound.pop(); cancelJoin(); };
loginForm.addEventListener('submit', e => {
  e.preventDefault();
  Sound.ensure();
  if (S.joinPending) return;
  const raw = normalizeName(nameInput.value);
  if (!raw) { joinErr.textContent = '이름을 입력해 주세요'; joinErr.hidden = false; shakeEl(nameInput); try { nameInput.focus(); } catch (err) {} return; }
  S.myName = raw; S.myColor = S.colorSel | 0;
  saveProfile({ name: S.myName, color: S.myColor });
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
window.__capcurlGoHome = function () {
  try {
    if (S.screen === 'home') { if (S.sub === 'room') goHomePick(); return; }
    if (S.solo || S.room) leaveRoom();
    else { showScreen('home'); goHomePick(); }
  } catch (e) {}
};

/* ---------- init ---------- */
renderGameList();
updateNetPill();
updateViewToggle();
routeFromURL();
if (S.screen === 'home' && !S.room) showScreen('home');

/* ---------- debug hooks (테스트용) ---------- */
window.__cc = {
  VERSION, S, HOST, NET, COLORS, W, H, R, C, HOUSE_R, MID_R, IN_R, BTN_R, LAUNCH, DECEL, MIN_V, MAX_V, MAX_DRAG, MIN_DRAG, MAX_ROUNDS, WINS_NEEDED, TOPIC_BASE, PUBLIC_URL, PUBLIC_URL_FULL: PUBLIC_URL,
  BARS, BAR_REST, OUT_MARGIN, CAM_HOLD_MS, MIN_VIEW_H, COLS: COLORS, BOT_DEFS,
  barPos, tauSec,
  debug: {
    state() {
      const nowMs = performance.now();
      const tms = tauMs(nowMs), ts = tms / 1000;
      return {
        screen: S.screen, room: S.room, solo: !!S.solo, myId: S.myId, name: S.myName, color: S.myColor,
        isHost: S.isHost, hostId: S.hostId, term: S.term, phase: S.phase, round: S.round,
        orderMode: S.orderMode, order: S.order.slice(), orderReady: !!S.orderReady, orderBy: S.orderBy,
        turnIdx: S.turnIdx, turnPid: activeTurnPid(), lastPlaceId: S.lastPlaceId,
        moving: !!S.moving, joining: S.joinPending,
        roundRank: S.roundRank.slice(), roundWinner: S.roundWinner, roundLast: S.roundLast,
        matchOver: !!S.matchOver, finalRank: S.finalRank.slice(),
        players: S.players.map(p => ({ id: p.id, name: p.name, seat: p.seat, wins: p.wins || 0, ready: !!p.ready, left: !!p.left, bot: !!p.bot, inM: p.inM !== false, lastRank: p.lastRank || 0, host: p.id === S.hostId })),
        caps: S.caps.map(c => ({ pid: c.pid, x: +c.x.toFixed(1), y: +c.y.toFixed(1), alive: !!c.alive, outOrder: c.outOrder || 0, launched: !!c.launched, vx: +(c.vx || 0).toFixed(1), vy: +(c.vy || 0).toFixed(1) })),
        disp: Array.from(S.disp.entries()).map(([id, p]) => ({ id, x: +p.x.toFixed(1), y: +p.y.toFixed(1), alive: !!p.alive })),
        editOrder: S.editOrder ? S.editOrder.slice() : null,
        shuffleAnim: !!S.shuffleAnim,
        brokers: Array.from(NET.clients.values()).filter(r => r.ok).map(r => r.name),
        snapsN: S.snaps.length, fxN: S.fx.length, fxLog: S.fxLog.slice(-18), lastFlick: S.lastFlick ? { pid: S.lastFlick.pid, vx: S.lastFlick.vx, vy: S.lastFlick.vy, p: S.lastFlick.p } : null, scale: S.lay ? +(S.lay.scale || 0).toFixed(3) : 0,
        tau: Math.round(tms), viewFull: !!S.viewFull,
        cam: S.lay ? { y: +(S.cam.y == null ? 0 : S.cam.y).toFixed(2), target: +(S.cam.target || 0).toFixed(2), viewH: +(S.lay.viewH || 0).toFixed(1), viewW: +(S.lay.viewW || 0).toFixed(1), maxY: +Math.max(0, H - (S.lay.viewH || H)).toFixed(1), full: !!S.lay.full, cssW: Math.round(S.lay.cssW), cssH: Math.round(S.lay.cssH) } : null,
        bars: BARS.map(b => { const bp = barPos(b, ts); return { x: +bp.x.toFixed(2), vx: +bp.vx.toFixed(1), y: b.y, w: b.w, h: b.h }; })
      };
    },
    boardToClient(x, y) {
      const rect = cv.getBoundingClientRect(); const lay = S.lay || { scale: 1, ox: 0, oy: 0, full: true };
      return { x: rect.left + lay.ox + x * lay.scale, y: rect.top + lay.oy + (y - (lay.full ? 0 : (S.cam.y || 0))) * lay.scale };
    },
    hostShuffle() { hostShuffle(); },
    hostStartPlay() { hostStartPlay(); },
    hostNextRound() { hostNextRound(); },
    hostNewMatch() { hostNewMatch(); },
    hostAddBot() { hostAddBot(); },
    hostRemoveBot(id) { hostRemoveBot(id); },
    hostBotFlick(pid) { hostBotFlick(pid); },
    botBarClearance,
    hostApplyFlick(pid, vx, vy) { return hostApplyFlick(pid, vx, vy); },
    hostApplyOrderPick(order, byId) { hostApplyOrderPick(order, byId); },
    flickToward(pid, tx, ty, stopDist) {
      if (!S.isHost) return false;
      const c = capOf(pid); if (!c) return false;
      const dx = tx - c.x, dy = ty - c.y, L = Math.hypot(dx, dy) || 1;
      const v = Math.sqrt(2 * DECEL * Math.max(4, stopDist));
      return hostApplyFlick(pid, dx / L * v, dy / L * v);
    },
    flickHits(pid, tx, ty, extraImp) { // 목표 지점까지 간 뒤 impactImp 속도로 충돌하도록 발사
      if (!S.isHost) return false;
      const c = capOf(pid); if (!c) return false;
      const dx = tx - c.x, dy = ty - c.y, L = Math.hypot(dx, dy) || 1;
      const vi = extraImp || 60;
      const v = Math.sqrt(vi * vi + 2 * DECEL * L);
      return hostApplyFlick(pid, dx / L * v, dy / L * v);
    },
    setCap(pid, x, y) {
      if (!S.isHost) return false;
      const c = capOf(pid); if (!c) return false;
      c.x = x; c.y = y; c.vx = 0; c.vy = 0; bcastState(); return true;
    },
    computeAim, normalizeName, capOf,
    logs() { return [] }
  }
};
})();
