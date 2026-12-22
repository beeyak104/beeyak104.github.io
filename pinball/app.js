/* ============================================================
   햅틱볼 — app.js (v1.3.1)
   서버 없이 공개 MQTT-over-WSS 릴레이(mesh)로 방을 동기화한다.
   방장(방을 만든 사람)이 물리 시뮬레이션을 돌리고 16Hz 스냅샷을
   publish하면, 참가자들은 보간해서 그리고 자기 터치를 'hit'로 보낸다.

   v1.1.0 긴 맵(100 x 440) 확장:
   - 5개 구간 + OUT 존: 회전 풍차 2개, 좌우 왕복 슬라이딩 바 2개,
     V자 깔때기·지그재그 경사 램프, 코랄 범퍼 클러스터, 부스트 패드 2개
   - 움직이는 장애물은 라운드 경과 시간(roundTau)의 순수 함수 → 스냅샷 동기화 불필요
   - 카메라 스크롤 추적(내 공 / 선두 / 전체 보기 3종) + 우측 미니맵
   - 다크 아케이드 / 네온 메탈 비주얼

   v1.1.1:
   - 혼자 테스트(1인 연습): 홈 「혼자 테스트 ▶」 → 바로 3·2·1 카운트다운 →
     긴 맵·장애물·카메라 3종·쳐내기/진동 연습, 아웃되면 바로 결과·다시 하기
   - 방장 시작 UX: 방장 입장 시 자동 레디, 2명 이상이면 방장 제외 친구 전원 레디로 시작 ▶ 활성화,
     레디 안 한 친구가 있으면 「OO 등 n명 레디 대기」 표시
   - 안드로이드 앱 브리지 window.PinballBridge: vibrate / share / copy / setScreen
   - v1.1.2 (복불복 미니게임 통합): 쳐내기 힘 상향(톡 95·스와이프 2배·좌우/위 허용, 타격 상한 275·터치 반경 R+13),
     카톡 직접 공유(앱) + 다크 글래스 하단 공유 팝업 시트(웹/카톡 인앱), 방장 대기 안내,
     localStorage 방장 백업(2시간), ← 미니게임 홈 네비게이션
   - v1.1.3: 쳐내기 힘 중간값 조정(톡 65·스와이프 ix ×1.38 / iy 40+×1.65·clamp ix ±135 / iy -45..205,
     타격 상한 240·터치 반경 R+13 유지) — v1.1.1 약함과 v1.1.2 강함의 중간
   - 초장거리 맵 확장(100 x 720, 10개 플레이 구간 + OUT): 회전 풍차 1 → V 깔때기 +
     슬라이딩 바 → 중앙 분할 다이아몬드 웨지(좌우 갈림길) + 소형 풍차 2 → 지그재그 램프 3단 +
     부스트 패드 → 십자(4날) 회전 풍차 → 역회전 대형 풍차 2개 + 슬라이딩 바 2·3 →
     중간 범퍼 클러스터 → 하단 대형 범퍼 트라이앵글 + 촘촘한 핀 밭 + 최종 슬라이딩 바 → OUT
   - ROUND_MS 150000 (2분 30초)
   - v1.1.4~v1.1.7: 공 크기 4.86 → 3.89, 쳐내기 힘 단계적 하향(톡 30→24, ix ×0.72, iy 19+×0.84, clamp ±76 / -24..116)
   - v1.2.0: 쳐내기 힘 50% 더 하향(톡 12·0.12, ix ×0.36, iy 10+×0.42, clamp ±38 / -12..58, HIT_MAXSP 205 유지),
     매 판 랜덤 장애물 맵 — buildMap(mapSeed) 가 mulberry32 PRNG 로 중간 8개 구간(68유닛 × 8)을
     모듈 풀 10종에서 셔플·좌우 반전·속도·위상 변형해 배치. 방장이 판 시작마다 새 mapSeed 를 뽑아
     state 메시지로 전파하고, 게스트는 mapSeed 가 바뀌면 즉시 같은 buildMap 으로 동일 맵을 그린다.
   - v1.3.0: 명칭을 「햅틱볼 (HAPTIC BALL)」로 전면 변경(URL /pinball/ 유지, og.png?v=3)
     · AI 봇 추가/제거: 방장 전용 「+ 봇 추가」, 봇 행 ✕ 제거, 이름 「봇 알파/베타/감마/델타/…」,
       항상 자동 레디 ✓, 사람+봇 합쳐 최대 8명, 로비 변경은 state 로 게스트에 즉시 동기화
     · 혼자 테스트 ▶ = 나 + 봇 2명 3인 테스트
     · 봇 AI(방장 시뮬레이션 전용): 약 1.1~2.2초 간격으로 살아 있는 다른 공 하나를 골라
       v1.2.0 쳐내기 힘 범위(ix ±38 / iy -12..58) 안의 자연스러운 오차로 applyHitToBall 호출
     · 내 공 피격 알림: 테두리 붉은 네온 번쩍(0.32초) + 상단 토스트 「⚡ OO님이 내 공을 건드렸어요!」
       (1.5초 뒤 자동 페이드) + 진동 + 공격자 색 링이 맞은 공 주위에 약 1.8초 잔류
   - v1.3.1: 개인별 카메라 추적
     · 하단 참가자 칩(이름·색·점수·아웃·🤖 봇 표시)을 탭하면 그 사람/봇의 공을 카메라가 따라간다
       (cameraMode 'player' + followPid). 상단 「내 공 / 선두 / 전체」를 누르면 followPid 해제
     · 보드 상단 좌측 추적 배지 「🎯 OO 추적 중 ✕」 — 탭하면 추적 해제(선두로)
     · 추적 중인 공이 아웃되거나 아웃된 칩을 누르면 OUT 안내 후 선두 추적으로 안전 전환
   ============================================================ */
(() => {
'use strict';

/* ---------- constants ---------- */
const VERSION = '1.3.1';
const PUBLIC_URL = 'https://beeyak104.github.io/pinball/';
const W = 100, H = 720, R = 3.89, G = 90, MAXSP = 205, HIT_MAXSP = 205;
const ROUND_MS = 150000, CD_GO = 3000, CD_TOTAL = 3600, SNAP_MS = 62;
const MAX_PLAYERS = 8;
const BOT_NAMES = ['봇 알파', '봇 베타', '봇 감마', '봇 델타', '봇 엡실론', '봇 제타', '봇 에타'];
const BOT_MIN_MS = 1100, BOT_MAX_MS = 2200; // 봇 공격 간격 1.1~2.2초
const MIN_VIEW_H = 150;      // 추적 카메라에서 데스크톱·가로 화면이 과도하게 확대되지 않도록 하는 최소 보이는 세로(월드 단위)
const TOPIC_BASE = 'chickpin/v1/';
const CAM_MODES = ['me', 'lead', 'full'];

const BROKERS = [
  { name: 'shiftr',   url: 'wss://public.cloud.shiftr.io:443/mqtt', opts: { username: 'public', password: 'public' } },
  { name: 'tbmq',     url: 'wss://demo.tbmq.io:443/mqtt',          opts: { username: 'demo' } },
  { name: 'coreflux', url: 'wss://iot.coreflux.cloud:443/mqtt',    opts: {} },
  { name: 'emqx',     url: 'wss://broker.emqx.io:8084/mqtt',       opts: {} }
];

/* 플레이어 구슬 색 (네온 메탈) */
const COLORS = [
  { id: 0, name: '골드',   bg: '#FFD24C', hi: '#FFF6C9', dark: '#7A5200' },
  { id: 1, name: '코랄',   bg: '#FF5E6C', hi: '#FFC7CC', dark: '#7C1622' },
  { id: 2, name: '민트',   bg: '#3EE6B0', hi: '#C4FFEC', dark: '#0B6A4F' },
  { id: 3, name: '시안',   bg: '#4CC9FF', hi: '#CDF2FF', dark: '#0D587F' },
  { id: 4, name: '핑크',   bg: '#FF7AC8', hi: '#FFD2EE', dark: '#8A2460' },
  { id: 5, name: '바이올렛', bg: '#A78BFA', hi: '#E5DBFF', dark: '#432A99' },
  { id: 6, name: '오렌지', bg: '#FFA24C', hi: '#FFDFBC', dark: '#8A4A10' },
  { id: 7, name: '라임',   bg: '#B6F35C', hi: '#E9FFC7', dark: '#4F820D' }
];

const HUE = {
  cyan:   { main: '#4CC9FF', hi: '#D4F4FF', dark: '#0D587F' },
  gold:   { main: '#FFD24C', hi: '#FFF3B8', dark: '#8A5E00' },
  coral:  { main: '#FF5E6C', hi: '#FFC7CC', dark: '#7C1622' },
  mint:   { main: '#3EE6B0', hi: '#C4FFEC', dark: '#0B6A4F' },
  violet: { main: '#A78BFA', hi: '#E5DBFF', dark: '#432A99' },
  amber:  { main: '#FFA24C', hi: '#FFDFBC', dark: '#8A4A10' },
  rose:   { main: '#FF4D8D', hi: '#FFC4DA', dark: '#8A1245' },
  steel:  { main: '#9FB0D0', hi: '#F2F6FF', dark: '#3A4664' }
};

/* ---------- MAP (100 x 720) — 10개 플레이 구간 + OUT ----------
   v1.2.0: 매 판 랜덤 장애물 맵 (결정론적 PRNG → 방장·게스트가 같은 mapSeed 로 100% 동일 맵)
   ① y   0~ 82  상단 스타트 핀 밭 (고정)
   ②~⑨ y 82~626 8개 랜덤 구간 (68유닛 × 8) — 모듈 풀 10종을 매 판 셔플해서 8종 배치,
                  각 구간마다 좌우 반전(flip)·회전/왕복 속도(0.82~1.24×)·위상 랜덤
   ⑩ y 626~706  하단 대형 범퍼 트라이앵글 + 촘촘한 핀 밭 + 최종 슬라이딩 바 (고정)
   ⑪ y 706~720  OUT 거터 4구멍
   각 모듈의 모든 지오메트리는 자기 구간의 세로 [y0+4, y0+64] 안에 들어가도록 설계 → 어떤 순서로 섞여도 겹치지 않는다.
*/
const MAP_TOP = 82, MAP_SLOT_H = 68, MAP_SLOTS = 8;
const MAP_MID_Y0 = MAP_TOP, MAP_BOT_Y0 = MAP_TOP + MAP_SLOT_H * MAP_SLOTS; // 626
const PINS = [], WALLS = [], MOVERS = [], PADS = [];

/* 결정론적 PRNG (mulberry32) — 같은 seed → 언제나 같은 맵 */
function mulberry32(a) {
  a = a >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function nextMapSeed() {
  try {
    if (window.crypto && crypto.getRandomValues) {
      const a = new Uint32Array(1); crypto.getRandomValues(a);
      return ((a[0] % 0x7FFFFFFE) + 1) >>> 0;
    }
  } catch (e) {}
  return ((Math.random() * 0x7FFFFFFE) | 0) + 1;
}

/* 중간 8개 구간에 들어가는 모듈 풀 10종 — c.X(x)=좌우 반전, c.spin/slide 는 속도·위상 자동 적용 */
const MODULE_NAMES = ['windmill', 'funnel', 'diamond', 'zigzag', 'cross', 'dual', 'cluster', 'maze', 'doublebar', 'gate'];
const MODULES = [
  // 0. 대형 회전 풍차 + 좌우 코랄 범퍼
  function windmill(c) {
    const dir = c.rng() < 0.5 ? 1 : -1;
    c.pin(17, 13, 5.6, true); c.pin(83, 13, 5.6, true);
    c.spin(50, 36, { len: 19.5, r: 2.2, omega: dir * 2.0, e: 0.8, mu: 0.42, hue: c.rng() < 0.5 ? 'coral' : 'violet' });
    return dir > 0 ? 'cw' : 'ccw';
  },
  // 1. V자 깔때기 경사벽 + 슬라이딩 바
  function funnel(c) {
    c.wall(2, 7, 38, 41, { r: 2.3, e: 0.42, mu: 0.25, hue: 'amber' });
    c.wall(98, 7, 62, 41, { r: 2.3, e: 0.42, mu: 0.25, hue: 'amber' });
    const dir = c.rng() < 0.5 ? 1 : -1;
    c.slide(50, 56, { half: 12, amp: 20, r: 2.2, omega: dir * 1.6, hue: 'gold' });
    return dir > 0 ? 'cw' : 'ccw';
  },
  // 2. 중앙 다이아몬드 갈림길 웨지 + 양옆 소형 역회전 풍차
  function diamond(c) {
    c.wall(50, 7, 14, 34, { r: 2.2, e: 0.62, mu: 0.2, hue: 'violet' });
    c.wall(14, 34, 50, 60, { r: 2.2, e: 0.62, mu: 0.2, hue: 'rose' });
    c.wall(50, 60, 86, 34, { r: 2.2, e: 0.62, mu: 0.2, hue: 'violet' });
    c.wall(86, 34, 50, 7, { r: 2.2, e: 0.62, mu: 0.2, hue: 'rose' });
    const dir = c.rng() < 0.5 ? 1 : -1;
    c.spin(14, 51, { len: 7.5, r: 1.8, omega: dir * 3.0, e: 0.8, mu: 0.4, hue: 'rose' });
    c.spin(86, 51, { len: 7.5, r: 1.8, omega: -dir * 3.0, phase: 1.1, e: 0.8, mu: 0.4, hue: 'rose' });
    return dir > 0 ? 'cw' : 'ccw';
  },
  // 3. 지그재그 경사 램프(좌→우 / 우→좌 랜덤 반전) + 부스트 패드
  function zigzag(c) {
    c.wall(4, 12, 66, 28, { r: 2.4, e: 0.72, mu: 0.18, hue: 'cyan' });
    c.wall(96, 40, 34, 56, { r: 2.4, e: 0.72, mu: 0.18, hue: 'cyan' });
    c.pad('a', 84, 12, -118, -24, 4.6);
    return c.flip ? 'flip' : 'norm';
  },
  // 4. 십자(4날) 회전 풍차 + 좌우 가드 핀
  function cross(c) {
    const dir = c.rng() < 0.5 ? 1 : -1;
    c.spin(50, 33, { len: 12, r: 2.0, omega: dir * 2.6, e: 0.8, mu: 0.42, hue: 'cyan' });
    c.spin(50, 33, { len: 12, r: 2.0, omega: dir * 2.6, phase: Math.PI / 2, e: 0.8, mu: 0.42, hue: 'cyan' });
    c.pin(10, 14, 2.3); c.pin(10, 50, 2.3); c.pin(90, 14, 2.3); c.pin(90, 50, 2.3);
    return dir > 0 ? 'cw' : 'ccw';
  },
  // 5. 듀얼 역회전 풍차 + 중앙 슬라이딩 바
  function dual(c) {
    const dir = c.rng() < 0.5 ? 1 : -1;
    c.spin(23, 26, { len: 12, r: 2.2, omega: dir * 2.2, e: 0.8, mu: 0.42, hue: 'violet' });
    c.spin(77, 26, { len: 12, r: 2.2, omega: -dir * 2.2, e: 0.8, mu: 0.42, hue: 'violet' });
    const sdir = c.rng() < 0.5 ? 1 : -1;
    c.slide(50, 54, { half: 12, amp: 18, r: 2.1, omega: sdir * 1.9, hue: 'gold' });
    return (dir > 0 ? 'cw' : 'ccw') + '/' + (sdir > 0 ? 'cw' : 'ccw');
  },
  // 6. 코랄 범퍼 클러스터 (삼각 / 다이아 / 아치형)
  function cluster(c) {
    const v = Math.floor(c.rng() * 3);
    c.pin(12, 16, 2.2); c.pin(88, 16, 2.2);
    if (v === 0) {
      c.pin(50, 22, 6.2, true); c.pin(28, 42, 5.8, true); c.pin(72, 42, 5.8, true);
    } else if (v === 1) {
      c.pin(50, 19, 6.0, true); c.pin(26, 36, 5.8, true); c.pin(74, 36, 5.8, true); c.pin(50, 53, 6.0, true);
    } else {
      c.pin(22, 43, 5.6, true); c.pin(35, 26, 5.6, true); c.pin(50, 19, 6.0, true); c.pin(65, 26, 5.6, true); c.pin(78, 43, 5.6, true);
    }
    return ['triangle', 'diamond', 'arch'][v];
  },
  // 7. 촘촘한 핀 미로 (5-4-5-4 / 스태거드 지그재그)
  function maze(c) {
    if (c.rng() < 0.5) {
      [12, 40].forEach(sy => [16, 33, 50, 67, 84].forEach(x => c.pin(x, sy, 2.0)));
      [26, 54].forEach(sy => [24.5, 41.5, 58.5, 75.5].forEach(x => c.pin(x, sy, 2.0)));
      return '5454';
    }
    [13, 41].forEach(sy => [8, 31, 54, 77].forEach(x => c.pin(x, sy, 2.0)));
    [27, 55].forEach(sy => [20, 43, 66, 89].forEach(x => c.pin(x, sy, 2.0)));
    return 'stagger';
  },
  // 8. 더블 왕복 슬라이딩 바 (반대 위상)
  function doublebar(c) {
    const dir = c.rng() < 0.5 ? 1 : -1;
    c.slide(50, 24, { half: 12, amp: 20, r: 2.2, omega: dir * 2.0, hue: 'gold' });
    c.slide(50, 46, { half: 12, amp: 20, r: 2.2, omega: dir * 2.0, phase: Math.PI, hue: 'cyan' });
    return dir > 0 ? 'cw' : 'ccw';
  },
  // 9. 좌우 사이드 범퍼 게이트 + 중앙 부스트 패드
  function gate(c) {
    c.pin(15, 16, 5.8, true); c.pin(15, 46, 5.8, true);
    c.pin(85, 16, 5.8, true); c.pin(85, 46, 5.8, true);
    c.pin(50, 12, 2.2);
    const dir = c.rng() < 0.5 ? 1 : -1;
    c.pad('c', 50, 32, dir * 108, -22, 4.6);
    return dir > 0 ? 'padR' : 'padL';
  }
];

/* buildMap(seed) — 시드 하나로 맵 전체(핀·벽·풍차·슬라이딩 바·부스트 패드)를 결정론적으로 다시 만든다 */
function buildMap(seed) {
  seed = (seed >>> 0) || 1;
  const rng = mulberry32(seed);
  PINS.length = 0; WALLS.length = 0; MOVERS.length = 0; PADS.length = 0;
  const plan = { seed, order: [], flips: [], speeds: [], variants: [] };

  // ① 상단 스타트 핀 밭 (고정 — 스타트 분산용)
  [16, 33, 50, 67, 84].forEach(x => PINS.push({ x, y: 34, r: 2.3, big: false }));
  [24.5, 41.5, 58.5, 75.5].forEach(x => PINS.push({ x, y: 50, r: 2.3, big: false }));
  [16, 33, 50, 67, 84].forEach(x => PINS.push({ x, y: 66, r: 2.3, big: false }));

  // ②~⑨ 중간 8개 구간 — 모듈 풀 10종을 셔플해 앞 8종을 랜덤 순서로, 구간마다 좌우 반전·속도·위상 랜덤
  const pool = MODULES.map((_, i) => i);
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
  for (let k = 0; k < MAP_SLOTS; k++) {
    const mi = pool[k];
    const y0 = MAP_MID_Y0 + k * MAP_SLOT_H;
    const flip = rng() < 0.5;
    const speed = 0.82 + rng() * 0.42;
    const phase = rng() * Math.PI * 2;
    const tag = 's' + (k + 2);
    const X = flip ? (x => W - x) : (x => x);
    const c = {
      rng, flip, speed, phase, tag, X,
      pin(x, sy, r, big) { PINS.push({ x: X(x), y: y0 + sy, r: r == null ? 2.3 : r, big: !!big }); },
      wall(ax, sy1, bx, sy2, o) {
        WALLS.push({ ax: X(ax), ay: y0 + sy1, bx: X(bx), by: y0 + sy2, r: o.r == null ? 2.3 : o.r, e: o.e == null ? 0.5 : o.e, mu: o.mu == null ? 0.2 : o.mu, hue: o.hue || 'amber' });
      },
      spin(cx, sy, o) {
        MOVERS.push({ kind: 'spin', cx: X(cx), cy: y0 + sy, len: o.len, r: o.r == null ? 2.1 : o.r, omega: o.omega * speed, phase: phase + (o.phase || 0), e: o.e == null ? 0.8 : o.e, mu: o.mu == null ? 0.42 : o.mu, hue: o.hue || 'coral' });
      },
      slide(cx, sy, o) {
        MOVERS.push({ kind: 'slide', cx: X(cx), y: y0 + sy, half: o.half, amp: o.amp, r: o.r == null ? 2.1 : o.r, omega: o.omega * speed, phase: phase + (o.phase || 0), e: o.e == null ? 0.78 : o.e, mu: o.mu == null ? 0.5 : o.mu, hue: o.hue || 'gold' });
      },
      pad(name, x, sy, kickX, kickY, r) {
        PADS.push({ id: tag + name, x: X(x), y: y0 + sy, r: r || 4.6, kickX: flip ? -kickX : kickX, kickY });
      }
    };
    plan.order.push(MODULE_NAMES[mi]);
    plan.flips.push(flip);
    plan.speeds.push(Math.round(speed * 100) / 100);
    plan.variants.push(MODULES[mi](c) || '');
  }

  // ⑩ 하단 대형 범퍼 트라이앵글 + 촘촘한 핀 밭 + 최종 슬라이딩 바 (고정 — OUT 직전 안정 구간)
  PINS.push({ x: 50, y: MAP_BOT_Y0 + 16, r: 6.8, big: true });
  PINS.push({ x: 28, y: MAP_BOT_Y0 + 32, r: 5.8, big: true });
  PINS.push({ x: 72, y: MAP_BOT_Y0 + 32, r: 5.8, big: true });
  [16, 33, 50, 67, 84].forEach(x => PINS.push({ x, y: MAP_BOT_Y0 + 45, r: 2.0, big: false }));
  [24.5, 41.5, 58.5, 75.5].forEach(x => PINS.push({ x, y: MAP_BOT_Y0 + 59, r: 2.0, big: false }));
  // 최종 슬라이딩 바: 핀 밑면과 바 윗면 사이를 공(지름 7.78)이 충분히 통과하도록 간격 11.2 확보 (끼임 방지)
  MOVERS.push({ kind: 'slide', cx: 50, y: MAP_BOT_Y0 + 74, half: 11, amp: 18, r: 1.8, omega: 2.4, phase: 0, e: 0.78, mu: 0.5, hue: 'coral' });

  S.mapSeed = seed;
  S.mapPlan = plan;
  return plan;
}

/* 구간별 조명 색 (렌더링용) — 10개 플레이 구간 + OUT */
const ZONES = [
  { y0: 0,   y1: 82,  top: '#0C1526', bot: '#0F1B30', accent: '#4CC9FF' },
  { y0: 82,  y1: 150, top: '#14122B', bot: '#1B1638', accent: '#A78BFA' },
  { y0: 150, y1: 218, top: '#1B140E', bot: '#241A10', accent: '#FFA24C' },
  { y0: 218, y1: 286, top: '#1A1026', bot: '#261334', accent: '#FF4D8D' },
  { y0: 286, y1: 354, top: '#0C1B1E', bot: '#0F2529', accent: '#3EE6B0' },
  { y0: 354, y1: 422, top: '#0E1A2A', bot: '#122138', accent: '#4CC9FF' },
  { y0: 422, y1: 490, top: '#14122B', bot: '#1D183C', accent: '#A78BFA' },
  { y0: 490, y1: 558, top: '#1A1126', bot: '#241432', accent: '#FF7AC8' },
  { y0: 558, y1: 626, top: '#1B140E', bot: '#241A10', accent: '#FFA24C' },
  { y0: 626, y1: 706, top: '#1A1610', bot: '#242017', accent: '#FFD24C' },
  { y0: 706, y1: 720, top: '#260B12', bot: '#3A0E18', accent: '#FF4D5E' }
];

/* 게임 목록 구조 — 나중에 다른 복불복 게임을 여기에 추가 */
const GAMES = [
  {
    id: 'pinball',
    title: '햅틱볼',
    desc: '매 판 랜덤으로 바뀌는 회전 풍차·십자 풍차·왕복 바·깔때기 장애물을 뚫고 내려가는 초장거리 멀티 햅틱볼 · 2~8명 · AI 봇',
    tag: '지금 플레이 가능 · 봇 추가 가능',
    available: true
  }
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
    const raw = localStorage.getItem('chickpin.profile');
    if (raw) { const o = JSON.parse(raw); return { name: normalizeName(o.name), color: (o.color | 0) % COLORS.length }; }
  } catch (e) {}
  return { name: '', color: 0 };
}
function saveProfile(prof) {
  try { localStorage.setItem('chickpin.profile', JSON.stringify({ name: prof.name, color: prof.color })); } catch (e) {}
  S.profile = { name: prof.name, color: prof.color };
}
function loadCamMode() {
  try { const v = localStorage.getItem('chickpin.cam'); if (CAM_MODES.includes(v)) return v; } catch (e) {}
  return 'me';
}

/* ---------- state ---------- */
const S = {
  ver: VERSION,
  screen: 'home', sub: 'pick', pickedGame: null,
  room: null, creator: false, solo: false, soloResult: null,
  myId: (() => {
    try { let v = sessionStorage.getItem('chickpin.id'); if (!v) { v = 'p' + Math.random().toString(36).slice(2, 8); sessionStorage.setItem('chickpin.id', v); } return v; }
    catch (e) { return 'p' + Math.random().toString(36).slice(2, 8); }
  })(),
  profile: loadProfile(),
  myName: '', myColor: 0, colorSel: 0,
  joined: false, joinPending: false, joinT0: 0, joinAttempt: 0,
  isHost: false, hostId: null, term: 0,
  phase: 'lobby', round: 0,
  mapSeed: 0, mapPlan: null,
  players: [], rank: [],
  timeLeft: ROUND_MS,
  calledAt: Date.now(),
  lastSeen: {},
  // net
  seen: new Set(), seenQ: [], midN: 0,
  // game view
  fx: [], snaps: [], dispBalls: new Map(),
  trails: new Map(), prevBalls: new Map(), bumperFlash: new Map(),
  lay: null, dpr: 1, viewH: 170,
  cam: { y: 0, mode: loadCamMode(), followPid: null, init: false, frozen: false }, camPhase: '',
  lastTau: 0,
  cdActive: false, cdStart: 0, cdShown: -1,
  shake: null, resultKey: '',
  lastHit: null, lastHitFx: null, attackAlert: null,
  mc: null
};
S.colorSel = S.profile.color || 0;

const HOST = { sim: null, startedAt: 0, lastSimTick: 0, finishAt: 0, outN: 0, snapSeq: 0, cdTimer: null, takeoverTimer: null, lastStateBeat: 0, botSeq: 0, botHits: 0 };
const NET = { room: null, topic: null, clients: new Map(), token: 0 };
const JOIN = { helloTimer: null, rehello: null };
const DBG = { logs: [] };
function dlog() { try { DBG.logs.push(Math.round(performance.now()) + ' ' + Array.prototype.slice.call(arguments).join(' ')); if (DBG.logs.length > 300) DBG.logs.shift(); } catch (e) {} }

/* ---------- DOM refs ---------- */
const scrHome = $('scr-home'), scrJoin = $('scr-join'), scrLobby = $('scr-lobby'), scrGame = $('scr-game');
const homePick = $('homePick'), homeRoom = $('homeRoom');
const gameList = $('gameList'), pickedCard = $('pickedCard');
const nameInput = $('nameInput'), colorRow = $('colorRow'), loginForm = $('loginForm');
const joinErr = $('joinErr'), joinBtn = $('joinBtn'), joinStatus = $('joinStatus'), joinStatusText = $('joinStatusText'), joinCancelBtn = $('joinCancelBtn');
const joinCodeTiles = $('joinCodeTiles'), joinLinkText = $('joinLinkText'), joinKicker = $('joinKicker'), joinCodeHint = $('joinCodeHint'), loginTitle = $('loginTitle');
const lobbyCodeTiles = $('lobbyCodeTiles'), lobbyLink = $('lobbyLink'), rosterCount = $('rosterCount'), rosterList = $('rosterList'), lobbyActions = $('lobbyActions'), lobbyGameBanner = $('lobbyGameBanner');
const cv = $('board'), cctx = cv.getContext('2d'), boardWrap = $('boardWrap');
const hudTimer = $('hudTimer'), hudAlive = $('hudAlive'), countdown = $('countdown'), cdNum = $('cdNum'), spectateTag = $('spectateTag');
const camToggle = $('camToggle');
const camTargetTag = $('camTargetTag'), camTargetTxt = $('camTargetTxt');
const scoreStrip = $('scoreStrip'), resultOverlay = $('resultOverlay'), resultWinner = $('resultWinner'), resultSub = $('resultSub'), rankList = $('rankList');
const rematchBtn = $('rematchBtn'), resultHint = $('resultHint');
const netPill = $('netPill'), netPillTxt = $('netPillTxt'), roomPill = $('roomPill');
const toastEl = $('toast'), copyModal = $('copyModal'), copyModalText = $('copyModalText');
const attackFlashEl = $('attackFlash'), attackBannerEl = $('attackBanner'), attackBannerTxt = $('attackBannerTxt');

/* ---------- small utilities ---------- */
let toastTimer = null;
function toast(msg, ms) {
  toastEl.textContent = msg; toastEl.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { toastEl.hidden = true; }, ms || 2400);
}
function vibrate(ms) {
  try {
    // 안드로이드 앱: 네이티브 Vibrator/VibrationEffect 로 묵직하게
    const BR = bridge();
    if (BR && typeof BR.vibrate === 'function') {
      BR.vibrate(typeof ms === 'number' ? String(ms) : JSON.stringify(ms));
      return;
    }
    if (navigator.vibrate) navigator.vibrate(ms);
  } catch (e) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e2) {} }
}
function shakeEl(el) { if (!el) return; el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); }
/* ---------- 내 공 피격 알림 (v1.3.0) ---------- */
let attackBannerTimer = null, attackBannerHideTimer = null, attackFlashTimer = null;
function showAttackAlert(byId) {
  const p = findP(byId);
  const name = p ? p.name : '상대';
  const msg = `⚡ ${name}님이 내 공을 건드렸어요!`;
  S.attackAlert = { by: byId, name, text: msg, t: Math.round(performance.now()) };
  if (attackBannerEl && attackBannerTxt) {
    attackBannerTxt.textContent = msg;
    attackBannerEl.hidden = false;
    attackBannerEl.classList.remove('fade');
    attackBannerEl.classList.add('show');
    clearTimeout(attackBannerTimer); clearTimeout(attackBannerHideTimer);
    // 1.5초 뒤 자동 페이드 → 0.34초 후 숨김
    attackBannerTimer = setTimeout(() => {
      attackBannerEl.classList.remove('show');
      attackBannerEl.classList.add('fade');
      attackBannerHideTimer = setTimeout(() => { attackBannerEl.hidden = true; attackBannerEl.classList.remove('fade'); }, 360);
    }, 1500);
  }
  // 화면을 가리지 않는 테두리 붉은 네온 번쩍 (0.32초)
  if (attackFlashEl) {
    attackFlashEl.classList.remove('on'); void attackFlashEl.offsetWidth;
    attackFlashEl.classList.add('on');
    clearTimeout(attackFlashTimer);
    attackFlashTimer = setTimeout(() => attackFlashEl.classList.remove('on'), 330);
  }
  vibrate([70, 40, 90]);
}
function clearAttackAlert() {
  clearTimeout(attackBannerTimer); clearTimeout(attackBannerHideTimer); clearTimeout(attackFlashTimer);
  S.attackAlert = null;
  if (attackBannerEl) { attackBannerEl.hidden = true; attackBannerEl.classList.remove('show', 'fade'); }
  if (attackFlashEl) attackFlashEl.classList.remove('on');
}
function findP(id) { for (const p of S.players) if (p.id === id) return p; return null; }
function meP() { return findP(S.myId); }
function colorOf(p) { return COLORS[((p && p.color) | 0) % COLORS.length]; }
function codeTilesHTML(code) { return Array.from(code || '').map(ch => `<span class="code-tile">${esc(ch)}</span>`).join(''); }
function isNativeApp() { return !!(window.LuckyBridge || window.PinballBridge) || location.hostname === 'appassets.androidplatform.net'; }
function shareLink() {
  // 앱에서는 로컬 번들이라 주소가 appassets.androidplatform.net → 공개 웹 링크로 공유한다
  const base = isNativeApp() ? PUBLIC_URL : (location.origin + location.pathname);
  return base + '?room=' + (S.room || '');
}
function shareText() {
  return `🔮 햅틱볼 같이 하자!\n손가락으로 공을 아래로 쳐내는 멀티 햅틱볼\n방 코드: ${S.room}`;
}

/* ---------- bridge / host flag (localStorage 2시간 백업) ---------- */
function bridge() { return window.LuckyBridge || window.PinballBridge || null; }
const HOST_FLAG_TTL = 2 * 60 * 60 * 1000;
function saveHostFlag(room) {
  try { sessionStorage.setItem('chickpin.host.' + room, '1'); } catch (e) {}
  try { localStorage.setItem('chickpin.host.' + room, JSON.stringify({ room, ts: Date.now() })); } catch (e) {}
}
function readHostFlag(room) {
  try { if (sessionStorage.getItem('chickpin.host.' + room) === '1') return true; } catch (e) {}
  try {
    const raw = localStorage.getItem('chickpin.host.' + room);
    if (raw) {
      let obj = null;
      try { obj = JSON.parse(raw); } catch (e) { obj = raw === '1' ? { room, ts: Date.now() } : null; }
      if (obj && obj.room === room && Date.now() - (+obj.ts || 0) < HOST_FLAG_TTL) return true;
      localStorage.removeItem('chickpin.host.' + room);
    }
  } catch (e) {}
  return false;
}
function clearHostFlag(room) {
  if (!room) return;
  try { sessionStorage.removeItem('chickpin.host.' + room); } catch (e) {}
  try { localStorage.removeItem('chickpin.host.' + room); } catch (e) {}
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
    ensure,
    pop(p) { p = p || 1; tone(500 + Math.random() * 180, 230, 0.09, 'sine', 0.11 * p); tone(880, 480, 0.04, 'triangle', 0.05 * p); },
    tick() { tone(660, 660, 0.09, 'triangle', 0.1); },
    go() { tone(880, 1320, 0.24, 'triangle', 0.12); },
    join() { tone(520, 780, 0.12, 'sine', 0.09); },
    ready(on) { if (on) { tone(700, 940, 0.1, 'sine', 0.09); tone(940, 1180, 0.1, 'sine', 0.08, 0.08); } else tone(520, 390, 0.09, 'sine', 0.07); },
    out(v) { tone(440, 130, 0.32, 'triangle', 0.1 * (v || 1)); },
    selfOut() { tone(220, 70, 0.45, 'sawtooth', 0.07); tone(180, 60, 0.4, 'sine', 0.1); },
    ko() { tone(660, 990, 0.1, 'square', 0.05); tone(990, 1320, 0.12, 'square', 0.05, 0.09); },
    boost() { tone(320, 980, 0.16, 'sawtooth', 0.06); tone(640, 1400, 0.14, 'triangle', 0.05, 0.03); },
    win() { [523, 659, 784, 1047].forEach((f, i) => tone(f, f, 0.18, 'triangle', 0.1, i * 0.12)); }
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
  if (name === 'game') requestAnimationFrame(() => { resizeGame(); renderCamToggle(); });
  try { window.scrollTo(0, 0); } catch (e) {}
}
function updateNetPill() {
  let ok = 0, total = NET.clients.size;
  for (const rec of NET.clients.values()) if (rec.ok) ok++;
  netPill.classList.remove('on', 'mid', 'off');
  if (S.solo) { netPill.hidden = true; roomPill.hidden = false; roomPill.textContent = '1인 테스트'; return; }
  if (!NET.room) { netPill.hidden = true; }
  else {
    netPill.hidden = false;
    if (ok > 0) { netPill.classList.add('on'); netPillTxt.textContent = '연결됨'; }
    else if (total === 0 || ok === 0) { netPill.classList.add('mid'); netPillTxt.textContent = '연결 중…'; }
  }
  roomPill.hidden = !S.room;
  roomPill.textContent = S.room ? '방 ' + S.room : '';
}

/* ---------- CAMERA VIEW TOGGLE (v1.3.1: 개인별 추적 추가) ---------- */
function followedPlayer() {
  if (S.cam.mode !== 'player' || !S.cam.followPid) return null;
  return findP(S.cam.followPid);
}
function renderCamTarget() {
  if (!camTargetTag) return;
  const p = followedPlayer();
  if (S.cam.mode === 'player' && p) {
    if (camTargetTxt) camTargetTxt.textContent = `🎯 ${p.name} 추적 중`;
    camTargetTag.hidden = false;
    document.body.classList.add('cam-following');
  } else {
    camTargetTag.hidden = true;
    document.body.classList.remove('cam-following');
  }
}
function renderCamToggle() {
  if (camToggle) {
    const btns = camToggle.querySelectorAll('.cam-btn');
    for (const b of btns) {
      const on = S.cam.mode === b.dataset.cam;
      b.classList.toggle('sel', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }
  renderCamTarget();
}
function setCamMode(mode, silent) {
  if (!CAM_MODES.includes(mode)) mode = 'me';
  if (S.cam.mode === mode && !S.cam.followPid) return;
  const wasFull = S.cam.mode === 'full';
  S.cam.mode = mode; S.cam.followPid = null; S.cam.frozen = false;
  try { localStorage.setItem('chickpin.cam', mode); } catch (e) {}
  renderCamToggle();
  if (S.screen === 'game') { resizeGame(); renderGameHud(); }
  if (!silent) { Sound.ensure(); Sound.tick(); vibrate(8); }
}
/* 특정 참가자(사람·봇) 공 추적 — 아웃된 칩이면 OUT 안내와 함께 선두로 안전 전환 */
function followPlayer(pid, silent) {
  const p = findP(pid);
  if (!p) return false;
  if (!silent) Sound.ensure();
  const alive = !!(p.inRound && p.alive && !p.left);
  if (pid === S.myId) {
    // 내 칩 = 상단 「내 공」과 같은 동작
    if (alive) { setCamMode('me', silent); return true; }
    if (!silent) {
      toast('내 공은 아웃! 카메라를 선두로 바꿨어요', 1800);
      Sound.tick(); vibrate(8);
    }
    setCamMode('lead', silent);
    return false;
  }
  if (!alive) {
    if (!silent) {
      const now = performance.now();
      if (!S.lastFollowOutToast || now - S.lastFollowOutToast > 900) {
        S.lastFollowOutToast = now;
        toast(`${p.name} 아웃! 카메라를 선두로 바꿨어요`, 1800);
      }
      Sound.tick(); vibrate(8);
    }
    setCamMode('lead', silent);
    return false;
  }
  if (S.cam.mode === 'player' && S.cam.followPid === pid) return true;
  const wasFull = S.cam.mode === 'full';
  S.cam.mode = 'player'; S.cam.followPid = pid; S.cam.frozen = false;
  renderCamToggle();
  if (S.screen === 'game') { if (wasFull) resizeGame(); renderGameHud(); }
  if (!silent) { Sound.tick(); vibrate(8); }
  return true;
}
if (camToggle) {
  camToggle.addEventListener('click', e => {
    const b = e.target.closest('.cam-btn'); if (!b) return;
    e.preventDefault();
    setCamMode(b.dataset.cam);
  });
}
if (camTargetTag) {
  camTargetTag.addEventListener('click', e => {
    e.preventDefault();
    Sound.ensure(); Sound.tick(); vibrate(8);
    setCamMode('lead');
  });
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
/* ---------- 1인 테스트 (혼자 연습) ---------- */
function startSolo() {
  Sound.ensure(); Sound.ready(true); vibrate(15);
  if (NET.room) netDisconnect();
  resetRoomState();
  try { history.replaceState(null, '', location.pathname); } catch (e) {}
  S.solo = true; S.creator = false;
  S.isHost = true; S.hostId = S.myId; S.term = 1;
  S.joined = true; S.joinPending = false;
  S.myName = normalizeName(S.profile && S.profile.name) || '나';
  S.myColor = (((S.profile && S.profile.color) | 0) % COLORS.length + COLORS.length) % COLORS.length;
  S.players = [{ id: S.myId, name: S.myName, color: S.myColor, score: 0, ready: true, alive: false, outOrder: 0, seat: 0, inRound: false, left: false, joinedAt: Date.now() }];
  // v1.3.0: 혼자 테스트 = 나 + AI 봇 2명 (3인 테스트)
  S.players.push(makeBotPlayer('봇 알파'));
  S.players.push(makeBotPlayer('봇 베타'));
  S.phase = 'lobby'; S.round = 0; S.rank = [];
  S.lastSeen[S.myId] = performance.now();
  updateNetPill();
  soloStartRound();
}
function soloStartRound() {
  if (!S.solo) return;
  Sound.ensure(); vibrate(20);
  clearTimeout(HOST.cdTimer); HOST.cdTimer = null;
  S.round++; S.phase = 'countdown'; S.rank = []; S.resultKey = '';
  buildMap(nextMapSeed()); // 매 판 새 랜덤 장애물 맵
  HOST.outN = 0; HOST.finishAt = 0; HOST.sim = null; HOST.botHits = 0; S.soloResult = null;
  for (const p of S.players) { p.score = 0; p.alive = true; p.inRound = true; p.outOrder = 0; p.ready = true; p.left = false; }
  clearViewFx(); S.cdActive = false; countdown.hidden = true; resultOverlay.hidden = true;
  syncScreenFromPhase();
  startCountdownUI();
  HOST.cdTimer = setTimeout(() => hostBeginPlay(), CD_GO);
}

/* ---------- JOIN ---------- */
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
  S.players = [{ id: S.myId, name: S.myName, color: S.myColor, score: 0, ready: true, alive: false, outOrder: 0, seat: 0, inRound: false, left: false, joinedAt: Date.now() }];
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
  S.myColor = ((S.profile && S.profile.color) | 0) % COLORS.length;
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
        if (succ) { const st = buildState(); st.host = succ.id; st.term = S.term + 1; st.players.forEach(q => { if (q.id === S.myId) q.l = 1; }); netSend(st); }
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

/* ---------- LOBBY ---------- */
function renderLobby() {
  if (!S.room) return;
  lobbyCodeTiles.innerHTML = codeTilesHTML(S.room);
  lobbyLink.textContent = shareLink().replace(/^https?:\/\//, '');
  rosterCount.textContent = `${S.players.length}/${MAX_PLAYERS}`;
  const inGame = S.phase !== 'lobby';
  rosterList.innerHTML = S.players.map(p => {
    const c = colorOf(p);
    const isHostP = p.id === S.hostId, isMe = p.id === S.myId;
    let badge;
    if (inGame && !p.inRound) badge = '<span class="badge wait">다음 판</span>';
    else if (p.bot) badge = '<span class="badge ready">자동 레디 ✓</span>';
    else badge = p.ready ? '<span class="badge ready">레디 ✓</span>' : '<span class="badge wait">대기 중</span>';
    return `<div class="p-row ${isMe ? 'me' : ''} ${p.bot ? 'bot' : ''}" data-pid="${esc(p.id)}">
      <span class="p-dot" style="background:${c.bg}"></span>
      <span class="p-name">${p.bot ? '🤖 ' : ''}${esc(p.name)}${isMe ? '<em>나</em>' : ''}</span>
      ${isHostP ? '<span class="badge host">👑 방장</span>' : ''}
      ${p.bot ? '<span class="badge bot">봇</span>' : ''}
      ${badge}
      ${p.score ? `<span class="p-score">${p.score > 0 ? '+' : ''}${p.score}점</span>` : ''}
      ${(S.isHost && p.bot) ? `<button type="button" class="p-x" data-remove="${esc(p.id)}" aria-label="${esc(p.name)} 빼기" title="봇 빼기">✕</button>` : ''}
    </div>`;
  }).join('') || '<div class="lobby-hint">참가자를 기다리는 중…</div>';
  lobbyGameBanner.hidden = S.phase === 'lobby';
  const lh = $('lobbyHostHint'); if (lh) lh.hidden = !S.isHost;
  renderLobbyActions();
}
function renderLobbyActions() {
  const me = meP();
  if (!me && S.phase === 'lobby') {
    lobbyActions.innerHTML = `<div class="lobby-hint">🔄 다시 입장하는 중…</div>`;
    return;
  }
  if (S.phase !== 'lobby' || !me) {
    lobbyActions.innerHTML = `<div class="lobby-hint">🎮 지금 게임이 진행 중이에요. 끝나면 참여할 수 있어요!</div>`;
    return;
  }
  if (S.isHost) {
    const n = S.players.length;
    // 방장은 자동 레디 → 레디 대기는 방장을 제외한 친구만 센다
    const waiting = S.players.filter(p => p.id !== S.hostId && !p.left && !p.ready);
    const canStart = n >= 2 && waiting.length === 0;
    let startLabel;
    if (n < 2) startLabel = '친구를 기다리는 중…';
    else if (waiting.length === 1) startLabel = `${waiting[0].name} 레디 대기`;
    else if (waiting.length > 1) startLabel = `${waiting[0].name} 등 ${waiting.length}명 레디 대기`;
    else startLabel = '시작 ▶';
    const hint = n < 2
      ? '링크를 카톡으로 뿌려 친구를 부르세요! 혼자면 「혼자 테스트 ▶」'
      : (waiting.length
          ? `${waiting.map(p => p.name).join(', ')}님이 레디하면 바로 시작할 수 있어요`
          : '전원 레디 완료! 시작을 눌러요');
    const botN = S.players.filter(p => p.bot && !p.left).length;
    lobbyActions.innerHTML = `
      <div class="lobby-hint host-auto">👑 방장은 자동 레디 ✓${botN ? ` · 🤖 봇 ${botN}명` : ''}</div>
      <button id="startBtn" class="btn btn-primary btn-xl" type="button" ${canStart ? '' : 'disabled'}>${esc(startLabel)}</button>
      <div class="lobby-hint" id="startHint">${esc(hint)}</div>
      <button id="addBotBtn" class="btn btn-ghost btn-sm add-bot-btn" type="button" ${n >= MAX_PLAYERS ? 'disabled' : ''}>+ 봇 추가 🤖</button>`;
    $('startBtn').onclick = hostStartGame;
    const ab = $('addBotBtn'); if (ab) ab.onclick = hostAddBot;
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
  if (S.isHost) return; // 방장은 자동 레디
  const me = meP(); if (!me) return;
  const want = !me.ready;
  Sound.ensure(); Sound.ready(want); vibrate(12);
  me.ready = want; renderLobby(); netSend({ t: 'ready', id: S.myId, r: want });
}
function onRosterChanged() {
  if (S.screen === 'lobby') renderLobby();
  else if (S.screen === 'game') { renderGameHud(); if (S.phase === 'result') renderResultOverlay(); }
}

/* ---------- GAME HUD / RESULT ---------- */
let lastScoreHtml = '';
function renderGameHud() {
  const roster = S.players.filter(p => p.inRound || p.left);
  const alive = S.players.filter(p => p.inRound && p.alive && !p.left).length;
  const total = S.players.filter(p => p.inRound).length;
  hudAlive.textContent = `◉ ${alive}/${total} 생존`;
  const html = (roster.length ? roster : S.players).map(p => {
    const c = colorOf(p);
    const isMe = p.id === S.myId;
    const out = !p.alive;
    const followed = S.cam.mode === 'player' && S.cam.followPid === p.id;
    return `<button type="button" class="chip ${isMe ? 'me' : ''} ${out ? 'out' : ''} ${followed ? 'sel' : ''}" data-follow="${esc(p.id)}" aria-pressed="${followed ? 'true' : 'false'}" aria-label="${esc(p.name)} 공 추적">${followed ? '<span class="chip-cam">🎯</span>' : ''}<i style="background:${c.bg}"></i>${p.bot ? '🤖 ' : ''}${esc(p.name)} <b>${p.score}</b>${out ? ' <em>아웃</em>' : ''}</button>`;
  }).join('');
  if (html !== lastScoreHtml) { lastScoreHtml = html; scoreStrip.innerHTML = html; }
  const me = meP();
  spectateTag.hidden = !(S.phase === 'playing' && me && me.inRound && !me.alive && !me.left);
  hudTimer.classList.toggle('warn', timeLeftNow() <= 10000 && S.phase === 'playing');
  renderCamTarget();
}
if (scoreStrip) {
  // v1.3.1: 하단 참가자 칩을 탭하면 그 사람/봇의 공을 카메라가 추적
  scoreStrip.addEventListener('click', e => {
    const b = e.target.closest('.chip[data-follow]');
    if (!b) return;
    e.preventDefault();
    followPlayer(b.getAttribute('data-follow'));
  });
}
function timeLeftNow() {
  if (S.isHost && HOST.startedAt) return Math.max(0, ROUND_MS - (performance.now() - HOST.startedAt));
  const last = S.snaps[S.snaps.length - 1];
  if (last) return Math.max(0, last.tl - (performance.now() - last.at));
  return S.timeLeft;
}
function fmtTime(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
function renderResultOverlay() {
  if (S.phase !== 'result') { resultOverlay.hidden = true; return; }
  resultOverlay.hidden = false;
  const rankP = S.rank.map(id => findP(id)).filter(Boolean);
  const winner = rankP[0];
  if (S.solo) {
    const sr = S.soloResult || { survivedMs: 0, out: true };
    const sec = Math.max(0, Math.min(ROUND_MS, sr.survivedMs)) / 1000;
    resultWinner.textContent = sr.out ? '🤖 봇 2명과 3인 테스트 · 아웃!' : `🤖 봇 2명과 3인 테스트 · ${fmtTime(ROUND_MS)} 완주! 🎉`;
    resultSub.textContent = sr.out ? `${sec.toFixed(1)}초 버텼어요 · 긴 맵 · 장애물 · 카메라 3종 확인` : '끝까지 살아남았어요!';
  } else if (winner) {
    resultWinner.textContent = `🏆 ${winner.name} 우승!`;
    resultSub.textContent = `${S.round}번째 판 · ${winner.score}점`;
  } else {
    resultWinner.textContent = '결과 없음';
    resultSub.textContent = '';
  }
  rankList.innerHTML = rankP.map((p, i) => {
    const c = colorOf(p);
    const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : String(i + 1);
    return `<div class="rank-row ${i === 0 ? 'first' : ''} ${p.alive ? '' : 'out'}">
      <span class="rk">${medal}</span>
      <span class="p-dot" style="background:${c.bg}"></span>
      <span class="rn">${esc(p.name)}${p.id === S.myId ? ' (나)' : ''}</span>
      <span class="rs">${p.score > 0 ? '+' : ''}${p.score}점</span>
      <span class="rt">${S.solo ? (p.alive ? '생존 🏆' : '아웃') : (p.left ? '나감' : (p.alive ? '생존 🏆' : (i === 0 ? '최후의 1인 🏆' : '아웃')))}</span>
    </div>`;
  }).join('');
  if (S.solo) {
    rematchBtn.textContent = '다시 하기 🔁';
    $('resultShareBtn').textContent = '🏠 홈으로';
    resultHint.textContent = '누르면 바로 3·2·1 카운트다운!';
  } else if (S.isHost) {
    rematchBtn.textContent = '한 판 더 🔁';
    $('resultShareBtn').textContent = '💬 링크 공유';
    resultHint.textContent = '누르면 모두 다시 레디부터!';
  } else {
    rematchBtn.textContent = '한 판 더 요청 🔁';
    $('resultShareBtn').textContent = '💬 링크 공유';
    resultHint.textContent = '누르면 방장에게 한 판 더 요청을 보내요';
  }
  const key = `${S.round}|${S.rank.join(',')}|${rankP.map(p => p.score).join(',')}`;
  if (S.resultKey !== key) {
    S.resultKey = key;
    if (winner || S.solo) {
      const meWin = S.solo ? !(S.soloResult && S.soloResult.out) : (winner.id === S.myId);
      if (meWin) { Sound.win(); vibrate([20, 40, 20, 40, 70]); }
      else { Sound.out(0.8); vibrate(40); }
    }
  }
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
        clientId: ('cp' + S.myId.slice(1, 7) + 'x' + i + Math.floor(Math.random() * 90 + 10)).slice(0, 22),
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
        S.snaps.push({ at: now, tl: msg.tl, b: msg.b || [] });
        if (S.snaps.length > 12) S.snaps.shift();
        S.timeLeft = msg.tl;
      }
      break;
    case 'ready': if (S.isHost && S.joined) { const p = findP(msg.id); if (p) { p.ready = !!msg.r; bcastState(); onRosterChanged(); } } break;
    case 'hit': hostOnHit(msg); break;
    case 'fx': if (!S.isHost) applyFx(msg, msg.k === 'hit' && msg.by === S.myId); break;
    case 'reject': if (msg.to === S.myId && S.joinPending && (!msg.a || msg.a === S.joinAttempt)) onJoinReject(msg.reason); break;
    case 'rematch': if (S.isHost && S.phase === 'result') { hostRematch(); toast('한 판 더! 다시 레디해 주세요 🔁'); } else if (!S.isHost && S.phase === 'result') { const p = findP(msg.id); if (p) toast(`${p.name}님이 한 판 더를 원해요!`); } break;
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

/* ---------- HOST: roster ---------- */
function bcastState() {
  if (!S.isHost || !S.joined) return;
  HOST.lastStateBeat = performance.now();
  netSend(buildState());
}
function buildState() {
  return {
    t: 'state', id: S.myId, host: S.hostId, term: S.term, phase: S.phase, round: S.round,
    mapSeed: S.mapSeed >>> 0,
    rank: S.rank.slice(),
    players: S.players.map(p => ({ id: p.id, n: p.name, c: p.color, s: p.score, r: p.ready ? 1 : 0, a: p.alive ? 1 : 0, o: p.outOrder || 0, i: p.inRound ? 1 : 0, st: p.seat, l: p.left ? 1 : 0, b: p.bot ? 1 : 0 }))
  };
}
function hostOnHello(msg, explicit) {
  if (!S.isHost || !S.joined) return;
  if (!msg.id || msg.id === S.myId) return;
  const name = normalizeName(msg.name);
  if (!name) return;
  const color = ((msg.color | 0) + COLORS.length) % COLORS.length;
  const existing = findP(msg.id);
  if (existing) {
    dlog('hello-existing', msg.id, name);
    existing.name = name; existing.color = color; existing.left = false;
    S.lastSeen[msg.id] = performance.now();
    if (S.phase === 'lobby') { bcastState(); onRosterChanged(); }
    return;
  }
  if (S.players.length >= MAX_PLAYERS) { if (explicit) netSend({ t: 'reject', id: S.myId, to: msg.id, reason: 'full', a: msg.a }); return; }
  const dup = S.players.some(p => p.id !== msg.id && normKey(p.name) === normKey(name));
  if (dup) { dlog('hello-dup', msg.id, name); if (explicit) netSend({ t: 'reject', id: S.myId, to: msg.id, reason: 'name', a: msg.a }); return; }
  const seat = S.players.reduce((m, p) => Math.max(m, p.seat), -1) + 1;
  const inGame = S.phase === 'playing' || S.phase === 'countdown';
  S.players.push({ id: msg.id, name, color, score: 0, ready: false, alive: false, outOrder: 0, seat, inRound: false, left: false, joinedAt: Date.now() });
  S.lastSeen[msg.id] = performance.now();
  dlog('hello-added', msg.id, name, 'total', S.players.length);
  bcastState(); onRosterChanged();
  if (!inGame) Sound.pop(0.6);
}
function hostRemovePlayer(id) {
  const i = S.players.findIndex(p => p.id === id); if (i < 0) return;
  const p = S.players[i];
  dlog('remove', id, p.name, 'phase', S.phase, 'left', p.left, 'age', Math.round(performance.now() - (S.lastSeen[id] || 0)));
  if (S.phase === 'playing' || S.phase === 'countdown') {
    if (!p.left) {
      p.left = true; p.ready = false;
      if (p.inRound && p.alive) {
        p.alive = false; p.outOrder = 0;
        if (HOST.sim) { const bi = HOST.sim.balls.findIndex(b => b.pid === id); if (bi >= 0) HOST.sim.balls.splice(bi, 1); }
        fxBroadcast({ k: 'left', pid: id }, false);
        const alive = S.players.filter(q => q.inRound && q.alive && !q.left).length;
        if (S.phase === 'playing' && HOST.sim && alive <= 1 && !HOST.finishAt) HOST.finishAt = performance.now() + 900;
      }
    }
  } else {
    S.players.splice(i, 1);
    if (S.phase === 'result') S.rank = S.rank.filter(x => x !== id);
  }
  bcastState();
  onRosterChanged();
}

/* ---------- HOST: state transitions ---------- */
function clearViewFx() {
  S.fx = []; S.snaps = []; S.dispBalls = new Map(); S.trails = new Map(); S.prevBalls = new Map(); S.bumperFlash = new Map();
  S.cam.y = 0; S.cam.init = false; S.lastTau = 0;
}
function hostStartGame() {
  if (!S.isHost || S.phase !== 'lobby' || S.solo) return;
  const n = S.players.filter(p => !p.left).length;
  // 방장은 자동 레디 — 방장 제외 친구 전원이 레디하면 시작
  const waiting = S.players.filter(p => p.id !== S.hostId && !p.left && !p.ready);
  if (n < 2 || waiting.length > 0) {
    toast(n < 2 ? '친구가 들어오면 시작할 수 있어요!' : `${waiting[0].name} 등 ${waiting.length}명 레디 대기 중!`);
    return;
  }
  Sound.ensure(); vibrate(20);
  S.round++; S.phase = 'countdown'; S.rank = []; S.resultKey = '';
  buildMap(nextMapSeed()); // 매 판 새 랜덤 장애물 맵 (state 메시지로 게스트에 전파)
  HOST.outN = 0; HOST.finishAt = 0; HOST.sim = null;
  for (const p of S.players) {
    if (p.left) p.inRound = false;
    p.score = 0; p.alive = true; p.inRound = !p.left; p.outOrder = 0; p.ready = !!p.bot;
  }
  clearViewFx(); S.cdActive = false;
  bcastState();
  syncScreenFromPhase();
  startCountdownUI();
  clearTimeout(HOST.cdTimer);
  HOST.cdTimer = setTimeout(() => hostBeginPlay(), CD_GO);
}
function hostBeginPlay() {
  if (!S.isHost || S.phase !== 'countdown') return;
  S.phase = 'playing';
  const now = performance.now();
  if (S.solo) S.soloResult = null;
  HOST.startedAt = now; HOST.lastSimTick = now; HOST.finishAt = 0; HOST.outN = 0; HOST.snapSeq = 0;
  const roster = S.players.filter(p => p.inRound && !p.left);
  const n = roster.length;
  const balls = roster.map((p, i) => ({
    pid: p.id, x: W * (i + 1) / (n + 1), y: -R - i * 9, vx: (Math.random() * 2 - 1) * 10, vy: 8, lastTouchBy: null, padT: {},
    botNextAt: p.bot ? now + BOT_MIN_MS + Math.random() * (BOT_MAX_MS - BOT_MIN_MS) : null
  }));
  HOST.sim = { balls };
  HOST.botHits = 0;
  S.snaps = [];
  bcastState();
  onRosterChanged();
}
function hostRematch() {
  if (!S.isHost || S.phase !== 'result') return;
  clearTimeout(HOST.cdTimer);
  S.phase = 'lobby'; S.rank = []; S.resultKey = '';
  HOST.sim = null; HOST.finishAt = 0; HOST.outN = 0;
  clearViewFx(); S.cdActive = false; countdown.hidden = true;
  S.players = S.players.filter(p => !p.left);
  for (const p of S.players) { p.score = 0; p.ready = (p.id === S.myId) || !!p.bot; p.alive = false; p.outOrder = 0; p.inRound = false; }
  bcastState();
  syncScreenFromPhase();
  Sound.ready(true);
}
function hostFinish() {
  if (S.phase !== 'playing') return;
  if (S.solo && !S.soloResult) S.soloResult = { survivedMs: ROUND_MS, out: false };
  S.phase = 'result';
  const inRound = S.players.filter(p => p.inRound);
  const alive = inRound.filter(p => p.alive && !p.left).sort((a, b) => b.score - a.score || a.seat - b.seat);
  const dead = inRound.filter(p => !(p.alive && !p.left)).sort((a, b) => (b.outOrder || 0) - (a.outOrder || 0) || b.score - a.score);
  S.rank = [...alive, ...dead].map(p => p.id);
  HOST.sim = null; HOST.finishAt = 0;
  bcastState();
  if (!S.isHost) return;
  syncScreenFromPhase();
  onRosterChanged();
}

/* ============================================================
   OBSTACLES — 결정론적 지오메트리 (roundTau 초 기준)
   ============================================================ */
function moverState(m, tau) {
  if (m.kind === 'spin') {
    const ang = m.phase + m.omega * tau;
    const c = Math.cos(ang), s = Math.sin(ang);
    return {
      kind: 'spin', ax: m.cx - c * m.len, ay: m.cy - s * m.len, bx: m.cx + c * m.len, by: m.cy + s * m.len,
      r: m.r, e: m.e, mu: m.mu, cx: m.cx, cy: m.cy, omega: m.omega, ang
    };
  }
  const th = m.phase + m.omega * tau;
  const x = m.cx + m.amp * Math.sin(th);
  const vx = m.amp * m.omega * Math.cos(th);
  return { kind: 'slide', ax: x - m.half, ay: m.y, bx: x + m.half, by: m.y, r: m.r, e: m.e, mu: m.mu, vx, x };
}

/* 라운드 경과 시간(초). 방장=시작 후 경과, 게스트=스냅샷 tl 기준(보간 지연 70ms 반영) */
function roundTau(now) {
  if (S.phase === 'countdown') return 0;
  if (S.isHost && HOST.startedAt && S.phase === 'playing') return Math.max(0, (now - HOST.startedAt) / 1000);
  if (S.phase === 'playing') {
    const last = S.snaps[S.snaps.length - 1];
    if (last) return Math.max(0, (ROUND_MS - last.tl + (now - 70 - last.at)) / 1000);
    return S.lastTau || 0;
  }
  return S.lastTau || 0;
}

/* ============================================================
   HOST: physics
   ============================================================ */
function outBall(ball, now) {
  const balls = HOST.sim && HOST.sim.balls; if (!balls) return;
  const idx = balls.indexOf(ball); if (idx < 0) return;
  balls.splice(idx, 1);
  const p = findP(ball.pid);
  if (p) { p.alive = false; p.outOrder = ++HOST.outN; }
  let by = null, self = false;
  if (!S.solo && ball.lastTouchBy) {
    if (ball.lastTouchBy === ball.pid) { self = true; by = ball.pid; if (p) p.score -= 1; }
    else { const a = findP(ball.lastTouchBy); if (a && a.inRound && !a.left) { by = a.id; a.score += 1; } }
  }
  fxBroadcast({ k: 'out', pid: ball.pid, by, self, x: r1(clamp(ball.x, 8, W - 8)), y: H - 7 }, false);
  bcastState();
  const alive = S.players.filter(q => q.inRound && q.alive && !q.left).length;
  if (S.solo) {
    // v1.3.0 3인 테스트(나 + 봇 2명): 내 공이 빠지면 결과, 봇이 모두 빠지면 완주 결과
    if (ball.pid === S.myId) {
      S.soloResult = { survivedMs: Math.max(0, now - HOST.startedAt), out: true };
      if (!HOST.finishAt) HOST.finishAt = now + 420;
    } else {
      const botsLeft = S.players.filter(q => q.bot && q.inRound && q.alive && !q.left).length;
      if (botsLeft === 0 && !S.soloResult) {
        S.soloResult = { survivedMs: Math.max(0, now - HOST.startedAt), out: false };
        if (!HOST.finishAt) HOST.finishAt = now + 420;
      }
    }
  } else if (alive <= 1 && !HOST.finishAt) HOST.finishAt = now + 900;
  onRosterChanged();
}
function applyHitToBall(byId, ball, ix, iy) {
  ix = clamp(+ix || 0, -38, 38);
  iy = clamp(+iy || 0, -12, 58);
  S.lastHit = { by: byId, pid: ball.pid, ix: r1(ix), iy: r1(iy), t: performance.now() };
  ball.vx += ix; ball.vy += iy;
  ball.hitBoostUntil = 0;
  const sp = Math.hypot(ball.vx, ball.vy);
  if (sp > HIT_MAXSP) { ball.vx *= HIT_MAXSP / sp; ball.vy *= HIT_MAXSP / sp; }
  ball.lastTouchBy = byId;
  const power = Math.min(1, Math.hypot(ix, iy) / 190);
  fxBroadcast({ k: 'hit', x: r1(ball.x), y: r1(ball.y), by: byId, target: ball.pid, p: r1(power) }, false);
  if (power > 0.85) shakeScreen(performance.now(), 1.3, 130);
}
function hostOnHit(msg) {
  if (!S.isHost || S.phase !== 'playing' || !HOST.sim) return;
  const p = findP(msg.id); if (!p || !p.alive || !p.inRound || p.left) return;
  const ball = HOST.sim.balls.find(b => b.pid === msg.ball); if (!ball) return;
  applyHitToBall(msg.id, ball, msg.ix, msg.iy);
}

/* ============================================================
   AI 봇 (v1.3.0 — 방장 로비에서 추가/제거, 방장 시뮬레이션에서만 동작)
   ============================================================ */
function nextBotName() {
  const used = new Set(S.players.map(p => normKey(p.name)));
  for (const n of BOT_NAMES) if (!used.has(normKey(n))) return n;
  let i = BOT_NAMES.length + 1;
  while (used.has(normKey('봇 ' + i))) i++;
  return '봇 ' + i;
}
function pickBotColor() {
  const cnt = new Array(COLORS.length).fill(0);
  for (const p of S.players) cnt[(((p.color | 0) % COLORS.length) + COLORS.length) % COLORS.length]++;
  let best = 0;
  for (let i = 1; i < COLORS.length; i++) if (cnt[i] < cnt[best]) best = i;
  return best;
}
function makeBotPlayer(name) {
  const seat = S.players.reduce((m, p) => Math.max(m, p.seat), -1) + 1;
  const id = 'bot' + (++HOST.botSeq) + '-' + Math.random().toString(36).slice(2, 6);
  return { id, name: normalizeName(name), color: pickBotColor(), score: 0, ready: true, alive: false, outOrder: 0, seat, inRound: false, left: false, joinedAt: Date.now(), bot: true };
}
function hostAddBot() {
  if (!S.isHost || S.phase !== 'lobby' || S.solo) return false;
  if (S.players.filter(p => !p.left).length >= MAX_PLAYERS) { toast(`방이 가득 찼어요 (최대 ${MAX_PLAYERS}명)`); return false; }
  const p = makeBotPlayer(nextBotName());
  S.players.push(p);
  dlog('bot-add', p.id, p.name, 'total', S.players.length);
  Sound.ensure(); Sound.pop(0.6); vibrate(10);
  bcastState(); onRosterChanged();
  return true;
}
function hostRemoveBot(id) {
  if (!S.isHost) return false;
  const p = findP(id);
  if (!p || !p.bot) return false;
  hostRemovePlayer(id);
  return true;
}
/* v1.2.0 쳐내기 힘 범위(ix ±38 / iy -12..58) 안에서 자연스러운 오차 */
function botPickImpulse() {
  const ix = clamp((Math.random() * 2 - 1) * 38 * (0.45 + Math.random() * 0.55), -38, 38);
  const iy = clamp(-12 + Math.random() * 70, -12, 58);
  return { ix: r1(ix), iy: r1(iy) };
}
function botStep(now) {
  if (!S.isHost || S.phase !== 'playing' || !HOST.sim) return;
  const balls = HOST.sim.balls;
  if (balls.length < 2) return;
  for (const b of balls.slice()) {
    const p = findP(b.pid);
    if (!p || !p.bot) continue;
    if (b.botNextAt == null) b.botNextAt = now + BOT_MIN_MS + Math.random() * (BOT_MAX_MS - BOT_MIN_MS);
    if (now < b.botNextAt) continue;
    b.botNextAt = now + BOT_MIN_MS + Math.random() * (BOT_MAX_MS - BOT_MIN_MS);
    const targets = HOST.sim.balls.filter(t => t.pid !== b.pid);
    if (!targets.length) continue;
    const tgt = targets[Math.floor(Math.random() * targets.length)];
    const imp = botPickImpulse();
    HOST.botHits = (HOST.botHits || 0) + 1;
    applyHitToBall(p.id, tgt, imp.ix, imp.iy);
  }
}

/* 캡슐(선분 + 반지름)과 공의 충돌. vpOf(px,py)가 있으면 움직이는 장애물(표면 속도 + 마찰 이송) */
function collideCapsule(b, ax, ay, bx, by, cr, e, mu, vpOf) {
  const abx = bx - ax, aby = by - ay;
  const ab2 = abx * abx + aby * aby || 1e-6;
  let u = ((b.x - ax) * abx + (b.y - ay) * aby) / ab2;
  u = u < 0 ? 0 : u > 1 ? 1 : u;
  const px = ax + abx * u, py = ay + aby * u;
  const dx = b.x - px, dy = b.y - py;
  const d2 = dx * dx + dy * dy;
  const min = R + cr;
  if (d2 >= min * min) return false;
  const d = Math.sqrt(d2);
  let nx, ny;
  if (d < 1e-4) {
    const L = Math.sqrt(ab2) || 1;
    nx = -aby / L; ny = abx / L;
  } else { nx = dx / d; ny = dy / d; }
  b.x = px + nx * min; b.y = py + ny * min;
  let vpx = 0, vpy = 0;
  if (vpOf) { const v = vpOf(px, py); vpx = v.x; vpy = v.y; }
  const rvx = b.vx - vpx, rvy = b.vy - vpy;
  const vn = rvx * nx + rvy * ny;
  let hit = false;
  if (vn < 0) {
    hit = true;
    const j = -(1 + e) * vn;
    b.vx += j * nx; b.vy += j * ny;
  }
  if (vpOf) {
    // 최소 밀어내기: 표면에서 확실히 떨어지도록 최소한의 바깥 방향 속도를 보장
    const after = (b.vx - vpx) * nx + (b.vy - vpy) * ny;
    if (after < 8) { b.vx += nx * (8 - after); b.vy += ny * (8 - after); }
  }
  // 접선 방향 마찰: 움직이는 장애물은 매 프레임 표면 속도를 실어 보내고,
  // 정적 벽은 충돌 순간에만 에너지를 흡수한다 (매 프레임 적용 시 경사면에서 공이 기어가듯 느려짐)
  if (mu && (vpOf || vn < -6)) {
    const tx = -ny, ty = nx;
    const vt = (b.vx - vpx) * tx + (b.vy - vpy) * ty;
    b.vx -= tx * vt * mu; b.vy -= ty * vt * mu;
  }
  return true;
}

function stepPhysics(dt, now, tau) {
  const sub = Math.max(1, Math.ceil(dt / 0.008));
  const h = dt / sub;
  let padHits = null;
  for (let s = 0; s < sub; s++) {
    const t = tau + h * s;
    const movers = MOVERS.map(m => moverState(m, t));
    const balls = HOST.sim.balls;
    for (const b of balls) {
      b.vy += G * h;
      b.vx *= (1 - 0.045 * h);
      b.x += b.vx * h; b.y += b.vy * h;
      // 좌우 벽 / 상단 벽
      if (b.x < R) { b.x = R; b.vx = Math.abs(b.vx) * 0.78; }
      else if (b.x > W - R) { b.x = W - R; b.vx = -Math.abs(b.vx) * 0.78; }
      if (b.y < R && b.vy < 0) { b.y = R; b.vy = -b.vy * 0.5; }
      // 고정 핀 / 범퍼
      for (const p of PINS) {
        const dx = b.x - p.x, dy = b.y - p.y, min = R + p.r;
        const d2 = dx * dx + dy * dy;
        if (d2 < min * min) {
          const d = Math.sqrt(d2) || 0.0001, nx = dx / d, ny = dy / d;
          b.x = p.x + nx * min; b.y = p.y + ny * min;
          const vn = b.vx * nx + b.vy * ny;
          if (vn < 0) {
            const e = p.big ? 0.95 : 0.8;
            b.vx -= (1 + e) * vn * nx; b.vy -= (1 + e) * vn * ny;
            if (p.big) {
              b.vx += (Math.random() - 0.5) * 5; b.vy += (Math.random() - 0.5) * 3;
            } else {
              b.vx += (Math.random() - 0.5) * 2.5;
            }
          }
        }
      }
      // 정적 경사 벽 / 램프
      for (const w of WALLS) collideCapsule(b, w.ax, w.ay, w.bx, w.by, w.r, w.e, w.mu || 0, null);
      // 움직이는 장애물 (풍차 / 왕복 바)
      for (const mv of movers) {
        if (mv.kind === 'spin') {
          const cx = mv.cx, cy = mv.cy, om = mv.omega;
          collideCapsule(b, mv.ax, mv.ay, mv.bx, mv.by, mv.r, mv.e, mv.mu, (px, py) => ({ x: -om * (py - cy), y: om * (px - cx) }));
        } else {
          // 왕복 바는 컨베이어 벨트처럼 표면 접선 속도를 더해, 공이 바 위에 얹혀 영원히 타지 않게 한다
          const belt = mv.vx * 2.2;
          collideCapsule(b, mv.ax, mv.ay, mv.bx, mv.by, mv.r, mv.e, mv.mu, () => ({ x: belt, y: 0 }));
        }
      }
      // 부스트 패드
      for (const pad of PADS) {
        const dx = b.x - pad.x, dy = b.y - pad.y, rr = pad.r + R * 0.55;
        if (dx * dx + dy * dy < rr * rr) {
          if (!b.padT) b.padT = {};
          const lastP = b.padT[pad.id] != null ? b.padT[pad.id] : -99;
          if (t - lastP > 1.0) {
            b.padT[pad.id] = t;
            b.vx = pad.kickX + (50 - pad.x) * 0.12;
            b.vy = pad.kickY;
            if (!padHits) padHits = [];
            padHits.push({ x: pad.x, y: pad.y, pid: b.pid });
          }
        }
      }
    }
    for (let i = 0; i < balls.length; i++) for (let j = i + 1; j < balls.length; j++) {
      const a = balls[i], b = balls[j];
      const dx = b.x - a.x, dy = b.y - a.y, min = R * 2;
      const d2 = dx * dx + dy * dy;
      if (d2 < min * min && d2 > 1e-6) {
        const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, push = (min - d) / 2;
        a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
        const rv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (rv < 0) {
          const jm = -(1 + 0.9) * rv / 2;
          a.vx -= jm * nx; a.vy -= jm * ny; b.vx += jm * nx; b.vy += jm * ny;
        }
      }
    }
    for (let i = balls.length - 1; i >= 0; i--) {
      const b = balls[i];
      const sp = Math.hypot(b.vx, b.vy);
      const cap = (b.hitBoostUntil && now < b.hitBoostUntil) ? HIT_MAXSP : MAXSP;
      if (sp > cap) { b.vx *= cap / sp; b.vy *= cap / sp; }
      if (b.y > H + 1) outBall(b, now);
    }
  }
  if (padHits) for (const ph of padHits) fxBroadcast({ k: 'boost', x: r1(ph.x), y: r1(ph.y), pid: ph.pid }, false);
}
function simTick(now) {
  if (!S.isHost || S.phase !== 'playing' || !HOST.sim) return;
  let dt = (now - HOST.lastSimTick) / 1000;
  if (!(dt > 0)) { HOST.lastSimTick = now; return; }
  dt = Math.min(0.05, dt);
  if (now - HOST.lastSimTick > 200) dt = Math.min(0.2, (now - HOST.lastSimTick) / 1000);
  HOST.lastSimTick = now;
  const tau = Math.max(0, (now - HOST.startedAt) / 1000);
  stepPhysics(dt, now, tau);
  if (S.phase !== 'playing') return;
  botStep(now);
  if (now - HOST.startedAt >= ROUND_MS) hostFinish();
  else if (HOST.finishAt && now >= HOST.finishAt) hostFinish();
}

/* ---------- GUEST: state apply / takeover ---------- */
function onStateMessage(msg) {
  if (S.isHost) {
    if (msg.host === S.myId) return;
    if (msg.term > S.term || (msg.term === S.term && msg.host < S.myId)) {
      // 다른 방장이 더 최신 → 물러남
      S.isHost = false; HOST.sim = null; HOST.finishAt = 0; clearTimeout(HOST.cdTimer); clearTimeout(HOST.takeoverTimer); HOST.takeoverTimer = null;
    } else return;
  } else {
    if (msg.term < S.term) return;
    if (msg.term === S.term && S.hostId && msg.host !== S.hostId) return;
  }
  S.hostId = msg.host; S.term = msg.term;
  S.phase = msg.phase || 'lobby'; S.round = msg.round || 0; S.rank = Array.isArray(msg.rank) ? msg.rank.slice() : [];
  // 방장이 뽑은 mapSeed 가 바뀌면 즉시 같은 buildMap 으로 동일한 랜덤 장애물 맵을 만든다
  if (msg.mapSeed != null && ((msg.mapSeed >>> 0) !== (S.mapSeed >>> 0) || !S.mapPlan)) buildMap(msg.mapSeed >>> 0);
  const olds = new Map(S.players.map(p => [p.id, p]));
  S.players = (msg.players || []).map(q => {
    const o = olds.get(q.id);
    return {
      id: q.id, name: q.n, color: q.c, score: q.s || 0, ready: !!q.r, alive: !!q.a, outOrder: q.o || 0,
      inRound: !!q.i, seat: q.st, left: !!q.l, bot: !!q.b, joinedAt: o ? o.joinedAt : Date.now()
    };
  }).sort((a, b) => a.seat - b.seat);
  if (S.phase === 'lobby') S.players = S.players.filter(p => !p.left);
  for (const p of S.players) if (!S.lastSeen[p.id]) S.lastSeen[p.id] = performance.now();

  if (S.joinPending && !S.joined) {
    if (findP(S.myId)) joinSuccess(); else return;
  }
  if (!S.joined && S.screen === 'join' && findP(S.myId)) joinSuccess();
  if (!S.joined) return;
  if (msg.host === S.myId && !S.isHost) { becomeHost(); return; }
  if (S.joined && !meP()) {
    if (!JOIN.rehello) {
      JOIN.rehello = setInterval(() => netSend({ t: 'hello', id: S.myId, name: S.myName, color: S.myColor, joinedAt: S.joinedAt }), 800);
    }
  } else if (JOIN.rehello) { clearInterval(JOIN.rehello); JOIN.rehello = null; }

  if (S.isHost) { onRosterChanged(); return; } // we stepped down and adopted
  if (S.phase === 'lobby') {
    if (S.fx.length) S.fx = [];
    S.snaps = []; S.dispBalls = new Map(); S.trails = new Map(); S.prevBalls = new Map(); S.bumperFlash = new Map();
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
  dlog('becomeHost', 'term', (S.term || 0) + 1, 'phase', S.phase);
  S.isHost = true; S.hostId = S.myId; S.term = (S.term || 0) + 1;
  S.players = S.players.filter(p => !p.left);
  { const mp = findP(S.myId); if (mp && S.phase === 'lobby') mp.ready = true; } // 새 방장 자동 레디
  S.lastSeen[S.myId] = performance.now();
  const now = performance.now();
  if (S.phase === 'playing') {
    const src = S.dispBalls && S.dispBalls.size ? S.dispBalls : new Map();
    const balls = [];
    for (const p of S.players) {
      if (p.inRound && p.alive && p.left === false) {
        const d = src.get(p.id);
        balls.push({ pid: p.id, x: d ? d.x : W / 2, y: d ? d.y : 20, vx: 0, vy: 10, lastTouchBy: null, padT: {},
          botNextAt: p.bot ? now + BOT_MIN_MS + Math.random() * (BOT_MAX_MS - BOT_MIN_MS) : null });
      }
    }
    HOST.startedAt = now - (ROUND_MS - Math.max(0, timeLeftNow()));
    HOST.lastSimTick = now;
    HOST.outN = S.players.reduce((m, p) => Math.max(m, p.outOrder || 0), 0);
    HOST.botHits = 0;
    HOST.sim = { balls };
    HOST.finishAt = balls.length <= 1 ? now + 600 : 0;
    S.snaps = [];
  } else if (S.phase === 'countdown') {
    S.phase = 'lobby'; S.cdActive = false; countdown.hidden = true;
    for (const p of S.players) { p.ready = false; p.inRound = false; p.alive = false; }
    HOST.sim = null; HOST.finishAt = 0;
  } else {
    HOST.sim = null; HOST.finishAt = 0;
  }
  HOST.lastStateBeat = 0;
  toast('방장이 나가서 내가 방장이 됐어요! 👑');
  Sound.ready(true);
  bcastState();
  syncScreenFromPhase();
  onRosterChanged();
}
function onBye(id) {
  dlog('bye', id, 'isHost', S.isHost);
  if (S.isHost) { if (id !== S.myId) hostRemovePlayer(id); return; }
  if (id === S.hostId) {
    S.lastSeen[id] = performance.now() - 100000;
    scheduleTakeover(120);
  }
}

/* ---------- countdown UI ---------- */
function startCountdownUI() {
  if (S.cdActive) return;
  S.cdActive = true; S.cdStart = performance.now(); S.cdShown = -1;
  countdown.hidden = false; cdNum.className = 'cd-num'; cdNum.textContent = '3';
  Sound.ensure();
}
function updateCountdownUI(now) {
  if (!S.cdActive) return;
  const el = now - S.cdStart;
  let step, txt;
  if (el < 3000) { step = Math.floor(el / 1000); txt = String(3 - step); }
  else if (el < CD_TOTAL) { step = 3; txt = '출발!'; }
  else { S.cdActive = false; countdown.hidden = true; return; }
  if (step !== S.cdShown) {
    S.cdShown = step;
    cdNum.textContent = txt;
    cdNum.className = 'cd-num' + (step === 3 ? ' go' : '');
    cdNum.style.animation = 'none'; void cdNum.offsetWidth; cdNum.style.animation = '';
    if (step < 3) Sound.tick(); else { Sound.go(); vibrate(25); }
  }
}
function syncScreenFromPhase() {
  if (!S.joined) return;
  const me = meP();
  if (S.phase === 'countdown') {
    if (S.camPhase !== 'countdown') { S.cam.y = 0; S.cam.init = true; }
    S.camPhase = 'countdown';
  }
  if (S.phase === 'lobby') {
    S.cdActive = false; countdown.hidden = true; resultOverlay.hidden = true;
    S.camPhase = 'lobby';
    if (S.screen !== 'lobby') showScreen('lobby');
    renderLobby();
  } else if (S.phase === 'result') {
    S.cdActive = false; countdown.hidden = true;
    S.camPhase = 'result';
    if (S.screen !== 'game') showScreen('game');
    renderGameHud(); renderResultOverlay();
  } else {
    if (me && me.inRound) {
      if (S.screen !== 'game') showScreen('game');
      resultOverlay.hidden = true;
      if (S.phase === 'countdown' && !S.cdActive) startCountdownUI();
      renderGameHud();
    } else {
      if (S.screen !== 'lobby') showScreen('lobby');
      renderLobby();
    }
  }
}

/* ---------- FX (visual + sound + haptics) ---------- */
function shakeScreen(now, amp, dur) { S.shake = { until: now + dur, amp }; }
function fxBroadcast(fxo, localSkipVisual) {
  applyFx(fxo, !!localSkipVisual);
  netSend(Object.assign({ t: 'fx' }, fxo));
}
function spawnParts(x, y, col, n, p) {
  const now = performance.now();
  const arr = [];
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.9;
    arr.push({ a, sp: 24 + Math.random() * 50 * (0.7 + (p || 0.3)), r: 0.5 + Math.random() * 0.9 });
  }
  S.fx.push({ k: 'parts', x, y, t0: now, dur: 520, col, arr });
  if (S.fx.length > 70) S.fx.splice(0, S.fx.length - 70);
}
function pushBanner(t1, t2, self) {
  S.fx = S.fx.filter(f => f.k !== 'banner');
  S.fx.push({ k: 'banner', t1, t2: t2 || '', t0: performance.now(), dur: 1500, self: !!self });
}
function applyFx(fx, skipVisual) {
  const now = performance.now();
  if (!fx || !fx.k) return;
  if (fx.k === 'hit') {
    const target = findP(fx.target);
    const attacker = findP(fx.by);
    const p = fx.p || 0.3;
    S.lastHitFx = { by: fx.by, target: fx.target, p, t: Math.round(now) };
    if (!skipVisual) {
      S.fx.push({ k: 'ring', x: fx.x, y: fx.y, t0: now, dur: 400, col: '#FFFFFF' });
      S.fx.push({ k: 'text', text: '톡!', x: fx.x, y: fx.y - 6, t0: now, dur: 560, size: 5.2 + 2.2 * p, col: '#FFE8A3' });
      spawnParts(fx.x, fx.y, target ? colorOf(target).bg : '#FFD24C', Math.round(6 + 8 * p), p);
      Sound.pop(0.75 + p * 0.5);
      if (p > 0.8) shakeScreen(now, 1.0, 110);
      // v1.3.0: 내 공이 다른 사람/봇에게 맞았을 때 — 공격자 색 링 1.8초 + 테두리 번쩍 + 상단 배너 + 진동
      if (fx.target === S.myId && fx.by !== S.myId) {
        S.fx.push({ k: 'alertRing', pid: fx.target, col: attacker ? colorOf(attacker).bg : '#FF5E6C', t0: now, dur: 1800 });
        showAttackAlert(fx.by);
      }
    }
    if (fx.by === S.myId && fx.target !== S.myId) vibrate(18);
    else if (fx.target === S.myId && fx.by !== S.myId) { /* showAttackAlert 에서 진동 */ }
    else if (fx.by === S.myId && fx.target === S.myId) vibrate(14);
  } else if (fx.k === 'out') {
    const p = findP(fx.pid), a = fx.by && fx.by !== fx.pid ? findP(fx.by) : null;
    S.fx.push({ k: 'ring', x: fx.x, y: fx.y, t0: now, dur: 520, col: fx.self ? '#A78BFA' : '#FF5E6C' });
    spawnParts(fx.x, fx.y, p ? colorOf(p).bg : '#FFD24C', 12, 0.8);
    pushBanner((p ? p.name : '?') + ' 아웃!', fx.self ? '자책골 −1' : (a ? '→ ' + a.name + ' +1' : ''), fx.self);
    if (fx.self && fx.pid === S.myId) { Sound.selfOut(); vibrate([70, 50, 100]); }
    else if (fx.pid === S.myId) { Sound.out(); vibrate([40, 40, 90]); }
    else if (fx.by === S.myId) { Sound.ko(); vibrate([20, 30, 20]); }
    else Sound.out(0.7);
  } else if (fx.k === 'left') {
    const p = findP(fx.pid);
    pushBanner((p ? p.name : '?') + ' 나감', '', false);
    Sound.out(0.55);
  } else if (fx.k === 'boost') {
    S.fx.push({ k: 'ring', x: fx.x, y: fx.y, t0: now, dur: 360, col: '#FFD24C' });
    spawnParts(fx.x, fx.y, '#FFD24C', 9, 0.5);
    Sound.boost();
    if (fx.pid === S.myId) vibrate(20);
  }
}

/* ============================================================
   BOARD LAYOUT + CAMERA + INPUT
   ============================================================ */
function resizeGame() {
  const rect = boardWrap.getBoundingClientRect();
  if (rect.width < 10 || rect.height < 10) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cw = Math.round(rect.width * dpr), ch = Math.round(rect.height * dpr);
  if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
  let scale, viewH;
  if (S.cam.mode === 'full') {
    scale = Math.min(rect.width / W, rect.height / H);
    viewH = H;
  } else {
    // 보드 너비 W 기준 스케일 + 데스크톱·가로에서는 MIN_VIEW_H 로 최대 확대 제한
    scale = Math.min(rect.width / W, rect.height / MIN_VIEW_H);
    viewH = Math.min(H, rect.height / scale);
  }
  const ox = (rect.width - W * scale) / 2;
  const oy = (rect.height - viewH * scale) / 2;
  S.lay = { scale, ox, oy, cssW: rect.width, cssH: rect.height };
  S.viewH = viewH;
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
  return {
    x: (e.clientX - rect.left - lay.ox) / lay.scale,
    y: S.cam.y + (e.clientY - rect.top - lay.oy) / lay.scale
  };
}
function canIHit() {
  if (S.phase !== 'playing' || !S.joined) return false;
  const me = meP();
  return !!(me && me.inRound && me.alive && !me.left);
}
function nearestBallAt(x, y, maxD) {
  let best = null, bd = maxD * maxD;
  for (const [pid, p] of S.dispBalls) {
    const dx = p.x - x, dy = p.y - y, d2 = dx * dx + dy * dy;
    if (d2 <= bd) { bd = d2; best = pid; }
  }
  return best;
}
function computeImpulse(dx, dy, dtMs) {
  const len = Math.hypot(dx, dy);
  if (len < 3) return { ix: 0, iy: 12, power: 0.12 }; // v1.2.0: 짧게 톡 — 힘 50% 하향
  const dt = Math.max(0.03, dtMs / 1000);
  const speed = len / dt;
  const factor = clamp(0.75 + speed / 700, 0.8, 1.35);
  let ix = dx * 0.36 * factor;
  let iy = 10 + dy * 0.42 * factor;
  ix = clamp(ix, -38, 38); iy = clamp(iy, -12, 58);
  return { ix, iy, power: Math.min(1, Math.hypot(ix, iy) / 190) };
}
function fireHit(targetPid, tx, ty, imp) {
  if (!canIHit() || !targetPid) return;
  const now = performance.now();
  const col = COLORS[S.myColor % COLORS.length].bg;
  // 슬래시(방향 화살표) 잔상 — 내가 친 방향으로
  S.fx.push({ k: 'slash', x0: tx, y0: ty, x1: tx + imp.ix * 0.17, y1: ty + imp.iy * 0.17, t0: now, dur: 300, col: '#E8F7FF' });
  if (S.isHost) {
    if (!HOST.sim) return;
    const ball = HOST.sim.balls.find(b => b.pid === targetPid);
    if (ball) applyHitToBall(S.myId, ball, imp.ix, imp.iy);
  } else {
    S.fx.push({ k: 'ring', x: tx, y: ty, t0: now, dur: 360, col: '#FFFFFF' });
    S.fx.push({ k: 'text', text: '톡!', x: tx, y: ty - 6, t0: now, dur: 500, size: 5.2, col: '#FFE8A3' });
    spawnParts(tx, ty, col, 6, 0.3);
    Sound.pop(0.9);
    netSend({ t: 'hit', id: S.myId, ball: targetPid, x: r1(tx), y: r1(ty), ix: r1(imp.ix), iy: r1(imp.iy) });
  }
}

let gest = null;
cv.addEventListener('pointerdown', e => {
  Sound.ensure();
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  e.preventDefault();
  if (gest) return;
  const p = evBoardPos(e);
  gest = { id: e.pointerId, x0: p.x, y0: p.y, px: p.x, py: p.y, cx0: e.clientX, cy0: e.clientY, t0: performance.now(), ball: null };
  try { cv.setPointerCapture(e.pointerId); } catch (err) {}
  S.fx.push({ k: 'ring', x: p.x, y: p.y, t0: performance.now(), dur: 300, col: '#4CC9FF' });
  if (canIHit()) gest.ball = nearestBallAt(p.x, p.y, R + 13);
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
  const lay = S.lay || { scale: 1 };
  // 손가락 이동량은 화면(클라이언트) 기준으로 재서 카메라 스크롤과 무관하게 그대로 반영
  const dx = (e.clientX - g.cx0) / lay.scale;
  const dy = (e.clientY - g.cy0) / lay.scale;
  if (!canIHit()) return;
  let target = g.ball || nearestBallAt(g.x0, g.y0, R + 13);
  if (!target) return;
  const imp = computeImpulse(dx, dy, performance.now() - g.t0);
  fireHit(target, g.x0, g.y0, imp);
}
cv.addEventListener('pointerup', e => { e.preventDefault(); endGesture(e, false); }, { passive: false });
cv.addEventListener('pointercancel', e => endGesture(e, true));

/* ---------- per-frame view of balls ---------- */
function updateDisplayBalls(now) {
  if (S.isHost && HOST.sim && S.phase === 'playing') {
    const m = new Map();
    for (const b of HOST.sim.balls) m.set(b.pid, { x: b.x, y: b.y });
    S.dispBalls = m;
    return;
  }
  if (S.phase !== 'playing') { if (!S.isHost) S.dispBalls = new Map(); return; }
  const snaps = S.snaps;
  if (!snaps.length) { if (!S.isHost) S.dispBalls = new Map(); return; }
  const b = snaps[snaps.length - 1];
  const m = new Map();
  if (snaps.length === 1) {
    for (const e of b.b) m.set(e[0], { x: e[1], y: e[2] });
  } else {
    const a = snaps[snaps.length - 2];
    const target = now - 70;
    let t = 0;
    if (target >= a.at && target <= b.at) t = (target - a.at) / Math.max(1, (b.at - a.at));
    else if (target > b.at) t = 1;
    const am = new Map();
    for (const e of a.b) am.set(e[0], e);
    for (const e of b.b) {
      const pa = am.get(e[0]);
      if (!pa) { m.set(e[0], { x: e[1], y: e[2] }); continue; }
      m.set(e[0], { x: pa[1] + (e[1] - pa[1]) * t, y: pa[2] + (e[2] - pa[2]) * t });
    }
  }
  S.dispBalls = m;
}

/* ---------- camera update ---------- */
function pickLeadBall() {
  let best = null;
  for (const [pid, p] of S.dispBalls) {
    const pl = findP(pid);
    if (!pl || !(pl.inRound && pl.alive && !pl.left)) continue;
    if (!best || p.y > best.y) best = p;
  }
  return best;
}
function updateCamera(dt, now) {
  if (!S.lay) return;
  const viewH = S.viewH;
  const maxCam = Math.max(0, H - viewH);
  if (S.cam.frozen) { S.cam.y = clamp(S.cam.y, 0, maxCam); return; }
  if (S.phase === 'countdown') {
    if (S.camPhase !== 'countdown') { S.cam.y = 0; S.cam.init = true; }
    S.camPhase = 'countdown';
    return;
  }
  if (S.phase !== 'playing') { S.camPhase = S.phase; return; }
  S.camPhase = 'playing';
  // v1.3.1: 추적 중인 공이 아웃/퇴장했으면 OUT 안내 후 선두 추적으로 안전 복귀
  if (S.cam.mode === 'player') {
    const fp = followedPlayer();
    if (!fp || !fp.inRound || !fp.alive || fp.left) {
      const nm = fp ? fp.name : '추적 대상';
      S.cam.mode = 'lead'; S.cam.followPid = null;
      renderCamToggle();
      if (S.screen === 'game') renderGameHud();
      const nowMs = performance.now();
      if (!S.lastFollowOutToast || nowMs - S.lastFollowOutToast > 900) {
        S.lastFollowOutToast = nowMs;
        toast(`${nm} 아웃! 카메라를 선두로 바꿨어요`, 1900);
      }
    }
  }
  if (S.cam.mode === 'full' || maxCam <= 0.01) { S.cam.y = 0; S.cam.init = true; return; }
  let focus = null;
  if (S.cam.mode === 'player') {
    focus = S.dispBalls.get(S.cam.followPid) || pickLeadBall();
  } else if (S.cam.mode === 'me') {
    const me = meP();
    if (me && me.inRound && me.alive && !me.left) focus = S.dispBalls.get(S.myId) || null;
    if (!focus) focus = pickLeadBall();
  } else {
    focus = pickLeadBall();
  }
  if (!focus) return;
  const targetY = clamp(focus.y - viewH * 0.40, 0, maxCam);
  if (!S.cam.init) { S.cam.y = targetY; S.cam.init = true; return; }
  const k = 1 - Math.exp(-Math.min(0.05, Math.max(0.001, dt)) * 8.5);
  S.cam.y += (targetY - S.cam.y) * k;
  if (S.cam.y < 0) S.cam.y = 0; else if (S.cam.y > maxCam) S.cam.y = maxCam;
}

/* ---------- motion trail + bumper flash detection ---------- */
function pushTrails(now) {
  for (const [pid, pos] of S.dispBalls) {
    let tr = S.trails.get(pid);
    if (!tr) { tr = []; S.trails.set(pid, tr); }
    const last = tr[tr.length - 1];
    if (!last || now - last.t > 10) {
      tr.push({ x: pos.x, y: pos.y, t: now });
      if (tr.length > 14) tr.shift();
    }
    while (tr.length && now - tr[0].t > 240) tr.shift();
  }
  for (const pid of Array.from(S.trails.keys())) if (!S.dispBalls.has(pid)) S.trails.delete(pid);
}
function updateBumperFlash(now) {
  for (const [pid, pos] of S.dispBalls) {
    const prev = S.prevBalls.get(pid);
    if (prev) {
      const dt = (now - prev.t) / 1000;
      if (dt > 0.004 && dt < 0.13) {
        const sp = Math.hypot(pos.x - prev.x, pos.y - prev.y) / dt;
        if (sp > 55) {
          for (const p of PINS) {
            if (!p.big) continue;
            const d = Math.hypot(pos.x - p.x, pos.y - p.y);
            if (d < R + p.r + 2.4) {
              const key = p.x + ',' + p.y;
              const lastF = S.bumperFlash.get(key) || 0;
              if (now - lastF > 220) {
                S.bumperFlash.set(key, now);
                S.fx.push({ k: 'flash', x: p.x, y: p.y, r: p.r, t0: now, dur: 380 });
                S.fx.push({ k: 'ring', x: p.x, y: p.y, t0: now, dur: 420, col: '#FF9AA4' });
                spawnParts(pos.x, pos.y, '#FF8A93', 8, 0.5);
                Sound.pop(0.4);
                if (pid === S.myId) shakeScreen(now, 0.7, 90);
              }
              break;
            }
          }
        }
      }
    }
  }
  const m = new Map();
  for (const [pid, pos] of S.dispBalls) m.set(pid, { x: pos.x, y: pos.y, t: now });
  S.prevBalls = m;
}

/* ============================================================
   DRAWING — 다크 아케이드 / 네온 메탈
   ============================================================ */
function drawScene(ctx, now, tau) {
  const vy0 = Math.max(0, S.cam.y - 8), vy1 = Math.min(H, S.cam.y + S.viewH + 8);
  // 구간별 조명 그라데이션
  for (const z of ZONES) {
    if (z.y1 < vy0 || z.y0 > vy1) continue;
    const g = ctx.createLinearGradient(0, z.y0, 0, z.y1);
    g.addColorStop(0, z.top); g.addColorStop(1, z.bot);
    ctx.fillStyle = g; ctx.fillRect(0, z.y0, W, z.y1 - z.y0);
    // 구간 상단 은은한 조명
    const ag = ctx.createLinearGradient(0, z.y0, 0, z.y0 + 26);
    ag.addColorStop(0, hexA(z.accent, 0.11)); ag.addColorStop(1, hexA(z.accent, 0));
    ctx.fillStyle = ag; ctx.fillRect(0, z.y0, W, 26);
  }
  // 미세 그리드 (브러시드 메탈 질감)
  ctx.save();
  ctx.strokeStyle = 'rgba(150,185,255,.055)'; ctx.lineWidth = 0.22;
  ctx.beginPath();
  const gy0 = Math.floor(vy0 / 10) * 10;
  for (let y = gy0; y <= vy1; y += 10) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
  for (let x = 10; x < W; x += 10) { ctx.moveTo(x, vy0); ctx.lineTo(x, vy1); }
  ctx.stroke();
  // 은은한 수평 브러시 노이즈
  ctx.strokeStyle = 'rgba(255,255,255,.018)'; ctx.lineWidth = 0.5;
  ctx.beginPath();
  for (let y = gy0 + 3.5; y <= vy1; y += 7) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
  ctx.stroke();
  ctx.restore();
  // 구간 구분 네온 라인
  for (let i = 1; i < ZONES.length - 1; i++) {
    const y = ZONES[i].y0, ac = ZONES[i].accent;
    if (y < vy0 - 4 || y > vy1 + 4) continue;
    ctx.save();
    ctx.strokeStyle = hexA(ac, 0.55); ctx.lineWidth = 0.45; ctx.shadowColor = ac; ctx.shadowBlur = 4;
    ctx.beginPath(); ctx.moveTo(4, y); ctx.lineTo(W - 4, y); ctx.stroke();
    ctx.restore();
    // 양쪽 삼각형 마커
    ctx.fillStyle = hexA(ac, 0.6);
    ctx.beginPath(); ctx.moveTo(3.2, y - 1.3); ctx.lineTo(5.6, y); ctx.lineTo(3.2, y + 1.3); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(W - 3.2, y - 1.3); ctx.lineTo(W - 5.6, y); ctx.lineTo(W - 3.2, y + 1.3); ctx.closePath(); ctx.fill();
  }
  drawGutter(ctx, tau);
}
function drawGutter(ctx, tau) {
  const gy = H - 14;
  if (gy > S.cam.y + S.viewH + 4) return;
  // 위험 경고 줄무늬
  ctx.save();
  ctx.beginPath(); ctx.rect(0, gy, W, 14); ctx.clip();
  ctx.fillStyle = '#1B0710'; ctx.fillRect(0, gy, W, 14);
  ctx.strokeStyle = 'rgba(255,90,100,.16)'; ctx.lineWidth = 2.6;
  for (let x = -16; x < W + 16; x += 7) { ctx.beginPath(); ctx.moveTo(x, gy + 14); ctx.lineTo(x + 14, gy); ctx.stroke(); }
  ctx.restore();
  // 네온 경계선
  const pulse = 0.6 + 0.4 * Math.sin(tau * 4.2);
  ctx.save();
  ctx.strokeStyle = hexA('#FF4D5E', 0.55 + 0.25 * pulse); ctx.lineWidth = 0.55; ctx.shadowColor = '#FF4D5E'; ctx.shadowBlur = 5;
  ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke();
  ctx.restore();
  // OUT 거터 4구멍 (네온 글로우)
  for (let i = 0; i < 4; i++) {
    const x = 8 + i * 22.5, y = gy + 3.5, w = 17, h = 7;
    ctx.save();
    roundRectPath(ctx, x, y, w, h, 3.5); ctx.fillStyle = '#0B0308'; ctx.fill();
    ctx.shadowColor = '#FF4D5E'; ctx.shadowBlur = 4 + 3 * pulse;
    ctx.lineWidth = 0.7; ctx.strokeStyle = hexA('#FF4D5E', 0.85); ctx.stroke();
    ctx.restore();
    roundRectPath(ctx, x + 1.7, y + 1.9, w - 3.4, h - 3.8, 1.9);
    ctx.fillStyle = hexA('#FF4D5E', 0.18 + 0.14 * pulse); ctx.fill();
  }
  ctx.save();
  ctx.font = '900 2.7px "Apple SD Gothic Neo","Noto Sans KR","Noto Sans CJK KR",sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = hexA('#FF9AA4', 0.55);
  ctx.fillText('O U T', W / 2, gy - 3.4);
  ctx.restore();
}

function drawCapsuleBar(ctx, ax, ay, bx, by, r, hue, glow) {
  const h = HUE[hue] || HUE.steel;
  const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1;
  const nx = -dy / L, ny = dx / L;
  ctx.save();
  ctx.lineCap = 'round';
  // 그림자
  ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = r * 2 + 2.0;
  ctx.beginPath(); ctx.moveTo(ax + 0.4, ay + 1.1); ctx.lineTo(bx + 0.4, by + 1.1); ctx.stroke();
  // 외곽 네온 글로우
  if (glow !== false) {
    ctx.save(); ctx.shadowColor = h.main; ctx.shadowBlur = 5;
    ctx.strokeStyle = hexA(h.main, 0.5); ctx.lineWidth = r * 2 + 0.6;
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); ctx.restore();
  }
  // 다크 림
  ctx.strokeStyle = '#060A14'; ctx.lineWidth = r * 2 + 1.4;
  ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
  // 베벨 메탈 바디 (단면 그라데이션)
  const gr = ctx.createLinearGradient(ax - nx * r, ay - ny * r, ax + nx * r, ay + ny * r);
  gr.addColorStop(0, h.hi); gr.addColorStop(0.28, h.main); gr.addColorStop(0.72, h.dark); gr.addColorStop(1, '#0A1120');
  ctx.strokeStyle = gr; ctx.lineWidth = r * 2 - 0.3;
  ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
  // 반사 엣지 하이라이트
  ctx.strokeStyle = hexA('#FFFFFF', 0.65); ctx.lineWidth = 0.42;
  ctx.beginPath(); ctx.moveTo(ax - nx * r * 0.48, ay - ny * r * 0.48); ctx.lineTo(bx - nx * r * 0.48, by - ny * r * 0.48); ctx.stroke();
  // 중앙 레일 점선
  ctx.setLineDash([2.2, 2.2]); ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 0.4;
  ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

function drawPin(ctx, p, tau) {
  if (p.big) {
    const pulse = 0.5 + 0.5 * Math.sin(tau * 3 + p.x * 0.21);
    // 코랄 글로우
    const hg = ctx.createRadialGradient(p.x, p.y, p.r * 0.5, p.x, p.y, p.r * 2.2);
    hg.addColorStop(0, hexA('#FF5E6C', 0.36 + 0.14 * pulse)); hg.addColorStop(1, hexA('#FF5E6C', 0));
    ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 2.2, 0, 7); ctx.fill();
    // 그림자
    ctx.beginPath(); ctx.ellipse(p.x + 0.5, p.y + 1.7, p.r * 0.95, p.r * 0.78, 0, 0, 7); ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.fill();
    // 베이스 링
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r + 0.95, 0, 7); ctx.fillStyle = '#141C30'; ctx.fill();
    ctx.lineWidth = 0.65; ctx.strokeStyle = hexA('#FF9AA4', 0.65); ctx.stroke();
    // 메탈/유리 돔
    const g = ctx.createRadialGradient(p.x - p.r * 0.34, p.y - p.r * 0.4, p.r * 0.08, p.x, p.y, p.r * 1.06);
    g.addColorStop(0, '#FFE9E4'); g.addColorStop(0.26, '#FF9099'); g.addColorStop(0.66, '#FF3D56'); g.addColorStop(1, '#5E0B1B');
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fillStyle = g; ctx.fill();
    // 동심원
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 0.62, 0, 7); ctx.lineWidth = 0.5; ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.stroke();
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 0.27, 0, 7); ctx.fillStyle = hexA('#FFE9E4', 0.9); ctx.fill();
    // 스펙큘러
    ctx.beginPath(); ctx.ellipse(p.x - p.r * 0.34, p.y - p.r * 0.45, p.r * 0.3, p.r * 0.17, -0.6, 0, 7); ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.fill();
  } else {
    // 그림자
    ctx.beginPath(); ctx.arc(p.x + 0.25, p.y + 0.85, p.r + 0.15, 0, 7); ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.fill();
    // 크롬 볼트 핀
    const g = ctx.createRadialGradient(p.x - p.r * 0.4, p.y - p.r * 0.45, p.r * 0.08, p.x, p.y, p.r * 1.12);
    g.addColorStop(0, '#FFFFFF'); g.addColorStop(0.3, '#C9D4EA'); g.addColorStop(0.7, '#6B799B'); g.addColorStop(1, '#1D2540');
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fillStyle = g; ctx.fill();
    ctx.lineWidth = 0.38; ctx.strokeStyle = 'rgba(160,200,255,.6)'; ctx.stroke();
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 0.36, 0, 7); ctx.fillStyle = '#141B2E'; ctx.fill();
    ctx.beginPath(); ctx.arc(p.x - p.r * 0.1, p.y - p.r * 0.12, p.r * 0.15, 0, 7); ctx.fillStyle = 'rgba(200,225,255,.8)'; ctx.fill();
  }
}

function drawPad(ctx, pad, tau) {
  const pul = 0.5 + 0.5 * Math.sin(tau * 5 + pad.x);
  const dir = pad.kickX < 0 ? -1 : 1;
  ctx.save();
  const g = ctx.createRadialGradient(pad.x, pad.y, 0.5, pad.x, pad.y, pad.r * 1.9);
  g.addColorStop(0, hexA('#FFD24C', 0.36 + 0.2 * pul)); g.addColorStop(1, hexA('#FFD24C', 0));
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(pad.x, pad.y, pad.r * 1.9, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.arc(pad.x, pad.y, pad.r, 0, 7); ctx.fillStyle = '#1C1606'; ctx.fill();
  ctx.lineWidth = 0.75; ctx.strokeStyle = '#FFD24C'; ctx.shadowColor = '#FFD24C'; ctx.shadowBlur = 5; ctx.stroke(); ctx.shadowBlur = 0;
  ctx.strokeStyle = '#FFE9A8'; ctx.lineWidth = 0.85; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (let k = 0; k < 2; k++) {
    const off = (k * 2.0 - 1.0 + (pul - 0.5) * 0.8) * dir;
    ctx.beginPath();
    ctx.moveTo(pad.x + off - 1.5 * dir, pad.y - 1.8); ctx.lineTo(pad.x + off + 0.6 * dir, pad.y); ctx.lineTo(pad.x + off - 1.5 * dir, pad.y + 1.8);
    ctx.stroke();
  }
  ctx.restore();
}

function drawSpinner(ctx, m, tau) {
  const st = moverState(m, tau);
  const h = HUE[m.hue] || HUE.coral;
  const ang = st.ang;
  ctx.save();
  // 회전 궤적 링 + 스위프 글로우
  ctx.beginPath(); ctx.arc(m.cx, m.cy, m.len + m.r + 1.3, 0, 7);
  ctx.fillStyle = hexA(h.main, 0.05); ctx.fill();
  ctx.setLineDash([2.0, 3.0]); ctx.lineDashOffset = (m.omega > 0 ? -1 : 1) * tau * 14;
  ctx.strokeStyle = hexA(h.main, 0.32); ctx.lineWidth = 0.45; ctx.stroke();
  ctx.setLineDash([]);
  // 잔상 (이전 각도 고스트 바)
  ctx.lineCap = 'round';
  for (let k = 4; k >= 1; k--) {
    const a2 = ang - m.omega * 0.05 * k;
    const c2 = Math.cos(a2), s2 = Math.sin(a2);
    ctx.strokeStyle = hexA(h.main, 0.06 + 0.035 * (4 - k)); ctx.lineWidth = m.r * 2;
    ctx.beginPath(); ctx.moveTo(m.cx - c2 * m.len, m.cy - s2 * m.len); ctx.lineTo(m.cx + c2 * m.len, m.cy + s2 * m.len); ctx.stroke();
  }
  // 바 그림자
  ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = m.r * 2 + 1.8;
  ctx.beginPath(); ctx.moveTo(st.ax + 0.4, st.ay + 1.2); ctx.lineTo(st.bx + 0.4, st.by + 1.2); ctx.stroke();
  // 네온 림 글로우
  ctx.save(); ctx.shadowColor = h.main; ctx.shadowBlur = 5;
  ctx.strokeStyle = hexA(h.main, 0.65); ctx.lineWidth = m.r * 2 + 0.7;
  ctx.beginPath(); ctx.moveTo(st.ax, st.ay); ctx.lineTo(st.bx, st.by); ctx.stroke(); ctx.restore();
  // 다크 림
  ctx.strokeStyle = '#05080F'; ctx.lineWidth = m.r * 2 + 1.2;
  ctx.beginPath(); ctx.moveTo(st.ax, st.ay); ctx.lineTo(st.bx, st.by); ctx.stroke();
  // 브러시드 스틸 바디 (바 방향 그라데이션)
  const g = ctx.createLinearGradient(st.ax, st.ay, st.bx, st.by);
  g.addColorStop(0, '#55648A'); g.addColorStop(0.2, '#DCE6F7'); g.addColorStop(0.42, '#8A9BBD'); g.addColorStop(0.62, '#EEF4FF'); g.addColorStop(0.84, '#7483A6'); g.addColorStop(1, '#3E4A68');
  ctx.strokeStyle = g; ctx.lineWidth = m.r * 2 - 0.35;
  ctx.beginPath(); ctx.moveTo(st.ax, st.ay); ctx.lineTo(st.bx, st.by); ctx.stroke();
  // 네온 코어 라인
  ctx.setLineDash([1.6, 1.4]); ctx.strokeStyle = hexA(h.main, 0.95); ctx.lineWidth = 0.55;
  ctx.shadowColor = h.main; ctx.shadowBlur = 3.5;
  ctx.beginPath();
  ctx.moveTo(m.cx - Math.cos(ang) * (m.len - 1.6), m.cy - Math.sin(ang) * (m.len - 1.6));
  ctx.lineTo(m.cx + Math.cos(ang) * (m.len - 1.6), m.cy + Math.sin(ang) * (m.len - 1.6));
  ctx.stroke(); ctx.setLineDash([]); ctx.shadowBlur = 0;
  // 양끝 네온 팁
  for (const [tx, ty] of [[st.ax, st.ay], [st.bx, st.by]]) {
    ctx.beginPath(); ctx.arc(tx, ty, m.r + 0.35, 0, 7); ctx.fillStyle = '#070B14'; ctx.fill();
    ctx.beginPath(); ctx.arc(tx, ty, m.r * 0.65, 0, 7); ctx.fillStyle = h.hi; ctx.shadowColor = h.main; ctx.shadowBlur = 5; ctx.fill(); ctx.shadowBlur = 0;
  }
  // 허브
  ctx.beginPath(); ctx.arc(m.cx, m.cy, m.r + 2.7, 0, 7); ctx.fillStyle = '#101828'; ctx.fill();
  ctx.lineWidth = 0.55; ctx.strokeStyle = hexA(h.main, 0.85); ctx.stroke();
  ctx.beginPath(); ctx.arc(m.cx, m.cy, m.r + 0.9, 0, 7); ctx.fillStyle = h.main; ctx.shadowColor = h.main; ctx.shadowBlur = 5; ctx.fill(); ctx.shadowBlur = 0;
  ctx.beginPath(); ctx.arc(m.cx, m.cy, 1.05, 0, 7); ctx.fillStyle = '#060A14'; ctx.fill();
  // 회전 방향 화살표
  ctx.beginPath(); ctx.arc(m.cx, m.cy, m.len + m.r + 2.6, ang, ang + (m.omega > 0 ? 0.55 : -0.55), m.omega < 0);
  ctx.strokeStyle = hexA(h.main, 0.8); ctx.lineWidth = 0.7; ctx.stroke();
  ctx.restore();
}

function drawSlider(ctx, m, tau) {
  const st = moverState(m, tau);
  const h = HUE[m.hue] || HUE.gold;
  const x0 = m.cx - m.amp - m.half - 2.4, x1 = m.cx + m.amp + m.half + 2.4;
  const y = m.y;
  ctx.save();
  ctx.lineCap = 'round';
  // 가이드 레일 홈
  ctx.strokeStyle = '#04070D'; ctx.lineWidth = m.r * 2 + 1.5;
  ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
  ctx.strokeStyle = 'rgba(120,150,210,.16)'; ctx.lineWidth = m.r * 2 - 0.7;
  ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
  // 레일 LED 점선 흐름
  ctx.setLineDash([1.4, 3.0]); ctx.lineDashOffset = -tau * 16 * Math.sign(m.omega);
  ctx.strokeStyle = hexA(h.main, 0.5); ctx.lineWidth = 0.5;
  ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
  ctx.setLineDash([]);
  // 레일 스톱
  for (const ex of [x0, x1]) {
    ctx.beginPath(); ctx.arc(ex, y, m.r + 0.8, 0, 7); ctx.fillStyle = '#111A2E'; ctx.fill();
    ctx.lineWidth = 0.5; ctx.strokeStyle = hexA(h.main, 0.65); ctx.stroke();
  }
  // 슬라이더 바 그림자
  ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = m.r * 2 + 1.8;
  ctx.beginPath(); ctx.moveTo(st.ax + 0.4, y + 1.2); ctx.lineTo(st.bx + 0.4, y + 1.2); ctx.stroke();
  // 네온 림
  ctx.save(); ctx.shadowColor = h.main; ctx.shadowBlur = 5;
  ctx.strokeStyle = hexA(h.main, 0.7); ctx.lineWidth = m.r * 2 + 0.7;
  ctx.beginPath(); ctx.moveTo(st.ax, y); ctx.lineTo(st.bx, y); ctx.stroke(); ctx.restore();
  // 다크 림
  ctx.strokeStyle = '#05080F'; ctx.lineWidth = m.r * 2 + 1.2;
  ctx.beginPath(); ctx.moveTo(st.ax, y); ctx.lineTo(st.bx, y); ctx.stroke();
  // 메탈 바디
  const g = ctx.createLinearGradient(st.ax, y - m.r, st.bx, y + m.r);
  g.addColorStop(0, '#DCE6F7'); g.addColorStop(0.25, '#93A3C5'); g.addColorStop(0.5, '#EFF4FF'); g.addColorStop(0.78, '#7685A8'); g.addColorStop(1, '#3B4763');
  ctx.strokeStyle = g; ctx.lineWidth = m.r * 2 - 0.35;
  ctx.beginPath(); ctx.moveTo(st.ax, y); ctx.lineTo(st.bx, y); ctx.stroke();
  // LED 스트립
  ctx.beginPath(); ctx.moveTo(st.ax + 1.4, y); ctx.lineTo(st.bx - 1.4, y);
  ctx.strokeStyle = h.main; ctx.lineWidth = 0.7; ctx.shadowColor = h.main; ctx.shadowBlur = 4.5; ctx.stroke(); ctx.shadowBlur = 0;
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
      if (age > 240) continue;
      const dtt = Math.max(0.008, (b.t - a.t) / 1000);
      const speed = Math.hypot(b.x - a.x, b.y - a.y) / dtt;
      const f = clamp(speed / 190, 0, 1);
      if (f < 0.05) continue;
      const al = (1 - age / 240) * (0.10 + 0.48 * f);
      ctx.strokeStyle = hexA(c.bg, al * 0.85);
      ctx.lineWidth = R * (0.3 + 0.62 * (1 - age / 240));
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    ctx.restore();
  }
}

function drawMarble(ctx, x, y, pl, isMe, now) {
  const c = colorOf(pl);
  ctx.save();
  // 바닥 그림자
  ctx.beginPath(); ctx.ellipse(x, y + R + 1.15, R * 0.82, R * 0.3, 0, 0, 7); ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.fill();
  // 컬러 글로우
  const glow = ctx.createRadialGradient(x, y, R * 0.6, x, y, R * 1.95);
  glow.addColorStop(0, hexA(c.bg, 0.32)); glow.addColorStop(1, hexA(c.bg, 0));
  ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(x, y, R * 1.95, 0, 7); ctx.fill();
  // 유리/메탈 구체 본체
  if (isMe) { ctx.save(); ctx.shadowColor = c.bg; ctx.shadowBlur = 6; }
  const g = ctx.createRadialGradient(x - R * 0.36, y - R * 0.42, R * 0.08, x, y, R * 1.06);
  g.addColorStop(0, c.hi); g.addColorStop(0.34, c.bg); g.addColorStop(0.84, c.dark); g.addColorStop(1, '#070A12');
  ctx.beginPath(); ctx.arc(x, y, R, 0, 7); ctx.fillStyle = g; ctx.fill();
  if (isMe) ctx.restore();
  // 림 라이트
  ctx.lineWidth = 0.62; ctx.strokeStyle = hexA(c.hi, 0.85); ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, R - 0.85, 0, 7); ctx.strokeStyle = 'rgba(255,255,255,.18)'; ctx.lineWidth = 0.4; ctx.stroke();
  // 스펙큘러 하이라이트
  ctx.beginPath(); ctx.ellipse(x - R * 0.36, y - R * 0.44, R * 0.3, R * 0.16, -0.6, 0, 7); ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fill();
  ctx.beginPath(); ctx.arc(x + R * 0.3, y + R * 0.34, R * 0.095, 0, 7); ctx.fillStyle = 'rgba(255,255,255,.4)'; ctx.fill();
  // 내 공 포커스 링 (골드/화이트)
  if (isMe) {
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, R + 1.85, 0, 7); ctx.setLineDash([2.5, 1.7]); ctx.lineDashOffset = -(now / 70) % 4.2;
    ctx.lineWidth = 0.95; ctx.strokeStyle = '#FFF0B8'; ctx.shadowColor = '#FFD24C'; ctx.shadowBlur = 4; ctx.stroke();
    ctx.restore();
  }
  // 이름표: 작은 반투명 다크 필 + 컬러 도트
  const name = pl.name || '?';
  const fs = 3.1;
  ctx.font = `800 ${fs}px "Apple SD Gothic Neo","Noto Sans KR","Noto Sans CJK KR",sans-serif`;
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  let tw = 0; try { tw = ctx.measureText(name).width; } catch (e) { tw = name.length * fs; }
  const dot = 1.5, pw = 2.8 + dot * 2 + 1.4 + tw + 2.8, ph = 5.4;
  let py = y - R - ph - 1.4; if (py < 0.7) py = 0.7;
  const px = clamp(x - pw / 2, 0.8, W - pw - 0.8);
  roundRectPath(ctx, px, py, pw, ph, 2.7);
  ctx.fillStyle = isMe ? 'rgba(24,20,6,.82)' : 'rgba(8,12,22,.76)'; ctx.fill();
  ctx.lineWidth = 0.5; ctx.strokeStyle = isMe ? '#FFD24C' : 'rgba(255,255,255,.28)'; ctx.stroke();
  ctx.beginPath(); ctx.arc(px + 2.8 + dot - 0.4, py + ph / 2, dot, 0, 7); ctx.fillStyle = c.bg; ctx.fill();
  ctx.fillStyle = isMe ? '#FFE9A8' : '#E6EDFF';
  ctx.fillText(name, px + 2.8 + dot * 2 + 1.4, py + ph / 2 + 0.15);
  ctx.restore();
}

function drawFxList(ctx, now) {
  if (!S.fx.length) return;
  const keep = [];
  for (const f of S.fx) {
    // rAF 타임스탬프가 같은 프레임의 performance.now()보다 살짝 이를 수 있으므로 음수는 0으로 보정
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
      g.addColorStop(0, 'rgba(255,244,240,.9)'); g.addColorStop(0.45, 'rgba(255,110,125,.55)'); g.addColorStop(1, 'rgba(255,94,108,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(f.x, f.y, rr * 1.7, 0, 7); ctx.fill();
    } else if (f.k === 'slash') {
      ctx.globalAlpha = Math.max(0, 1 - t);
      ctx.lineCap = 'round';
      ctx.strokeStyle = f.col || '#E8F7FF'; ctx.lineWidth = 1.9 * (1 - t) + 0.4; ctx.shadowColor = '#4CC9FF'; ctx.shadowBlur = 5;
      ctx.beginPath(); ctx.moveTo(f.x0, f.y0); ctx.lineTo(f.x1, f.y1); ctx.stroke();
      const ang = Math.atan2(f.y1 - f.y0, f.x1 - f.x0);
      ctx.beginPath();
      ctx.moveTo(f.x1, f.y1); ctx.lineTo(f.x1 - Math.cos(ang - 0.5) * 3.2, f.y1 - Math.sin(ang - 0.5) * 3.2);
      ctx.moveTo(f.x1, f.y1); ctx.lineTo(f.x1 - Math.cos(ang + 0.5) * 3.2, f.y1 - Math.sin(ang + 0.5) * 3.2);
      ctx.stroke();
    } else if (f.k === 'text') {
      const rise = 10 * t;
      ctx.globalAlpha = Math.max(0, 1 - t * t);
      const sc = t < 0.22 ? 0.55 + (t / 0.22) * 0.6 : 1.15 - Math.min(0.15, (t - 0.22) * 0.25);
      ctx.translate(f.x, f.y - rise); ctx.scale(sc, sc); ctx.rotate(-0.08);
      ctx.font = `900 ${f.size || 5.5}px "Apple SD Gothic Neo","Noto Sans KR","Noto Sans CJK KR",sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 1.5; ctx.strokeStyle = '#070B14'; ctx.lineJoin = 'round'; ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = f.col || '#FFE8A3'; ctx.shadowColor = f.col || '#FFD24C'; ctx.shadowBlur = 4; ctx.fillText(f.text, 0, 0);
    } else if (f.k === 'parts') {
      ctx.fillStyle = f.col || '#FFD24C';
      ctx.shadowColor = f.col || '#FFD24C'; ctx.shadowBlur = 3;
      for (const q of f.arr) {
        const dist = q.sp * (t - 0.35 * t * t) * 1.05;
        const px = f.x + Math.cos(q.a) * dist;
        const py = f.y + Math.sin(q.a) * dist + 26 * t * t;
        ctx.globalAlpha = Math.max(0, 1 - t);
        ctx.beginPath(); ctx.arc(px, py, q.r * (1 - t * 0.45), 0, 7); ctx.fill();
      }
    } else if (f.k === 'alertRing') {
      // 내 공 주위에 공격자 색 링이 약 1.8초 은은하게 남는다
      const pos = S.dispBalls.get(f.pid);
      if (!pos) { keep.pop(); ctx.restore(); continue; }
      const fade = t > 0.8 ? Math.max(0, 1 - (t - 0.8) / 0.2) : 1;
      const pul = 0.72 + 0.28 * Math.sin(t * 22 + f.t0 * 0.01);
      ctx.globalAlpha = fade * (0.42 + 0.34 * pul);
      const rr = R + 1.95 + 0.42 * pul;
      ctx.beginPath(); ctx.arc(pos.x, pos.y, rr, 0, 7);
      ctx.lineWidth = 1.15; ctx.strokeStyle = f.col || '#FF5E6C';
      ctx.shadowColor = f.col || '#FF5E6C'; ctx.shadowBlur = 5; ctx.stroke();
    } else if (f.k === 'banner') {
      const e = t < 0.12 ? t / 0.12 : 1;
      const a = t < 0.82 ? 1 : Math.max(0, 1 - (t - 0.82) / 0.18);
      ctx.globalAlpha = a;
      const by = S.cam.y + S.viewH * 0.42;
      ctx.translate(W / 2, by); ctx.scale(0.78 + 0.22 * e, 0.78 + 0.22 * e);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = '900 7px "Apple SD Gothic Neo","Noto Sans KR","Noto Sans CJK KR",sans-serif';
      const tw1 = Math.min(W - 8, ctx.measureText(f.t1).width);
      ctx.font = '800 4.2px "Apple SD Gothic Neo","Noto Sans KR","Noto Sans CJK KR",sans-serif';
      const tw2 = f.t2 ? Math.min(W - 8, ctx.measureText(f.t2).width) : 0;
      const bw = Math.max(tw1, tw2) + 12, bh = f.t2 ? 19 : 13;
      ctx.beginPath(); roundRectPath(ctx, -bw / 2, -bh / 2, bw, bh, 5);
      ctx.fillStyle = 'rgba(10,14,26,.92)'; ctx.fill();
      ctx.lineWidth = 1.2; ctx.strokeStyle = f.self ? '#A78BFA' : '#FF5E6C'; ctx.shadowColor = f.self ? '#A78BFA' : '#FF5E6C'; ctx.shadowBlur = 6; ctx.stroke(); ctx.shadowBlur = 0;
      ctx.font = '900 7px "Apple SD Gothic Neo","Noto Sans KR","Noto Sans CJK KR",sans-serif';
      ctx.fillStyle = '#F2F6FF'; ctx.fillText(f.t1, 0, f.t2 ? -3.4 : 0.3);
      if (f.t2) { ctx.font = '800 4.2px "Apple SD Gothic Neo","Noto Sans KR","Noto Sans CJK KR",sans-serif'; ctx.fillStyle = f.self ? '#C4B5FD' : '#FFB3BA'; ctx.fillText(f.t2, 0, 4.6); }
    }
    ctx.restore();
  }
  S.fx = keep;
}

function drawGestureAim(ctx) {
  if (!gest) return;
  const dx = gest.px - gest.x0, dy = gest.py - gest.y0;
  if (Math.hypot(dx, dy) < 1.5) return;
  ctx.save();
  ctx.globalAlpha = 0.75; ctx.lineCap = 'round';
  ctx.strokeStyle = '#E8F7FF'; ctx.lineWidth = 0.7; ctx.shadowColor = '#4CC9FF'; ctx.shadowBlur = 4;
  ctx.setLineDash([2.2, 2.0]);
  ctx.beginPath(); ctx.moveTo(gest.x0, gest.y0); ctx.lineTo(gest.px, gest.py); ctx.stroke();
  ctx.setLineDash([]);
  const ang = Math.atan2(dy, dx);
  ctx.beginPath();
  ctx.moveTo(gest.px, gest.py); ctx.lineTo(gest.px - Math.cos(ang - 0.5) * 3.6, gest.py - Math.sin(ang - 0.5) * 3.6);
  ctx.moveTo(gest.px, gest.py); ctx.lineTo(gest.px - Math.cos(ang + 0.5) * 3.6, gest.py - Math.sin(ang + 0.5) * 3.6);
  ctx.stroke();
  ctx.restore();
}

/* 우측 미니맵 — 전체 맵 0~H 진행 막대 + 구간 눈금 + 생존 공 + 현재 뷰포트 + OUT 존 */
function drawMinimap(ctx, now, tau) {
  const lay = S.lay; if (!lay) return;
  if (S.viewH >= H - 1) return; // 전체 보기에서는 맵 전체가 이미 보임
  const h = lay.cssH;
  const mw = 10, top = 12, bot = h - 12, mh = bot - top;
  const x0 = lay.ox + W * lay.scale - 18;
  ctx.save();
  // 미니맵 배경 + 네온 외곽 글로우
  roundRectPath(ctx, x0, top, mw, mh, 5); ctx.fillStyle = 'rgba(6,10,20,.68)'; ctx.fill();
  ctx.save(); roundRectPath(ctx, x0, top, mw, mh, 5); ctx.clip();
  // OUT 존
  const outH = Math.max(3, mh * 14 / H);
  ctx.fillStyle = 'rgba(255,77,94,.65)'; ctx.fillRect(x0, bot - outH, mw, outH);
  // 구간 눈금 + 구간별 색 띠
  for (let i = 1; i < ZONES.length - 1; i++) {
    const zy = top + mh * ZONES[i].y0 / H;
    ctx.fillStyle = hexA(ZONES[i].accent, 0.45); ctx.fillRect(x0, zy - 0.5, mw, 1.0);
    const zNext = top + mh * ZONES[i].y1 / H;
    ctx.fillStyle = hexA(ZONES[i].accent, 0.08); ctx.fillRect(x0, zy, mw, Math.max(0, zNext - zy));
  }
  // 현재 뷰포트 창
  const vy = top + mh * clamp(S.cam.y / H, 0, 1);
  const vh = Math.max(6, mh * (S.viewH / H));
  ctx.fillStyle = 'rgba(255,210,76,.24)'; ctx.fillRect(x0, vy, mw, Math.min(mh, vh));
  ctx.restore();
  // 뷰포트 브래킷
  ctx.strokeStyle = '#FFD24C'; ctx.lineWidth = 1.2;
  const y0b = Math.max(top, vy), y1b = Math.min(bot, vy + vh);
  ctx.beginPath(); ctx.moveTo(x0 - 3, y0b); ctx.lineTo(x0, y0b); ctx.moveTo(x0 - 3, y1b); ctx.lineTo(x0, y1b); ctx.stroke();
  // 테두리
  roundRectPath(ctx, x0, top, mw, mh, 5); ctx.lineWidth = 1.0; ctx.strokeStyle = 'rgba(140,190,255,.6)'; ctx.shadowColor = '#4CC9FF'; ctx.shadowBlur = 4; ctx.stroke(); ctx.shadowBlur = 0;
  // 생존 공 점
  const cx = x0 + mw / 2;
  for (const [pid, p] of S.dispBalls) {
    const pl = findP(pid); if (!pl || !pl.inRound) continue;
    if (!(pl.alive && !pl.left)) continue;
    const by = top + mh * clamp(p.y / H, 0, 1);
    const c = colorOf(pl);
    if (pid === S.myId) {
      const pul = 0.5 + 0.5 * Math.sin(tau * 6);
      ctx.beginPath(); ctx.arc(cx, by, 5.0 + pul * 1.3, 0, 7); ctx.fillStyle = hexA('#FFD24C', 0.18 + 0.16 * pul); ctx.fill();
      ctx.beginPath(); ctx.arc(cx, by, 4.3, 0, 7); ctx.fillStyle = '#FFD24C'; ctx.shadowColor = '#FFD24C'; ctx.shadowBlur = 6; ctx.fill(); ctx.shadowBlur = 0;
      ctx.beginPath(); ctx.arc(cx, by, 2.8, 0, 7); ctx.fillStyle = c.bg; ctx.fill();
      ctx.lineWidth = 0.8; ctx.strokeStyle = '#0A0E18'; ctx.stroke();
    } else {
      ctx.beginPath(); ctx.arc(cx, by, 2.9, 0, 7); ctx.fillStyle = c.bg; ctx.shadowColor = c.bg; ctx.shadowBlur = 3; ctx.fill(); ctx.shadowBlur = 0;
      ctx.lineWidth = 0.7; ctx.strokeStyle = 'rgba(8,12,22,.9)'; ctx.stroke();
    }
  }
  ctx.restore();
}

function draw(now) {
  const ctx = cctx, lay = S.lay, dpr = S.dpr;
  if (!lay) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cv.width, cv.height);
  let shx = 0, shy = 0;
  if (S.shake && now < S.shake.until) { shx = (Math.random() - 0.5) * S.shake.amp * lay.scale; shy = (Math.random() - 0.5) * S.shake.amp * lay.scale; }
  const scale = lay.scale, viewH = S.viewH;
  const bw = W * scale, bh = viewH * scale;
  const cx = lay.ox + shx, cy = lay.oy + shy;
  const tau = roundTau(now);

  // ---- scene (clipped to visible window) ----
  ctx.save();
  ctx.beginPath(); roundRectPath(ctx, cx, cy, bw, bh, 10); ctx.clip();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.translate(0, -S.cam.y);

  drawScene(ctx, now, tau);
  for (const w of WALLS) drawCapsuleBar(ctx, w.ax, w.ay, w.bx, w.by, w.r, w.hue);
  for (const pad of PADS) drawPad(ctx, pad, tau);
  for (const p of PINS) drawPin(ctx, p, tau);
  for (const m of MOVERS) { if (m.kind === 'spin') drawSpinner(ctx, m, tau); else drawSlider(ctx, m, tau); }
  drawTrails(ctx, now);
  for (const [pid, pos] of S.dispBalls) {
    const pl = findP(pid); if (!pl) continue;
    drawMarble(ctx, pos.x, pos.y, pl, pid === S.myId, now);
  }
  drawFxList(ctx, now);
  if (S.phase === 'playing') drawGestureAim(ctx);
  ctx.restore();

  // ---- metallic frame + neon rim ----
  ctx.save();
  roundRectPath(ctx, cx, cy, bw, bh, 10);
  ctx.lineWidth = 3.4; ctx.strokeStyle = '#04070D'; ctx.stroke();
  const bg = ctx.createLinearGradient(0, cy, 0, cy + bh);
  bg.addColorStop(0, '#C8D6F0'); bg.addColorStop(0.5, '#5E6E90'); bg.addColorStop(1, '#2A3654');
  roundRectPath(ctx, cx, cy, bw, bh, 10);
  ctx.lineWidth = 1.5; ctx.strokeStyle = bg; ctx.stroke();
  roundRectPath(ctx, cx + 1.5, cy + 1.5, bw - 3, bh - 3, 9);
  ctx.lineWidth = 0.8; ctx.strokeStyle = 'rgba(76,201,255,.5)'; ctx.shadowColor = '#4CC9FF'; ctx.shadowBlur = 6; ctx.stroke();
  ctx.restore();

  // ---- minimap ----
  drawMinimap(ctx, now, tau);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

/* ---------- rAF loop ---------- */
let lastHudText = '';
let lastFrame = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (S.screen !== 'game') { lastFrame = now; return; }
  const dt = lastFrame ? Math.min(0.05, Math.max(0.001, (now - lastFrame) / 1000)) : 0.016;
  lastFrame = now;
  if (S.isHost && S.phase === 'playing' && HOST.sim) simTick(now);
  updateDisplayBalls(now);
  if (S.phase === 'playing') S.lastTau = roundTau(now);
  pushTrails(now);
  updateBumperFlash(now);
  updateCamera(dt, now);
  draw(now);
  updateCountdownUI(now);
  const tl = timeLeftNow();
  const t = `⏱ ${fmtTime(tl)}`;
  if (t !== lastHudText) {
    lastHudText = t; hudTimer.textContent = t;
    hudTimer.classList.toggle('warn', tl <= 10000 && S.phase === 'playing');
  }
}
requestAnimationFrame(frame);

/* ---------- periodic timers ---------- */
setInterval(() => { // beat
  if (NET.room && S.joined) netSend({ t: 'beat', id: S.myId, n: S.myName, c: S.myColor });
}, 1500);
setInterval(() => { // snapshots (host, 16Hz)
  if (S.isHost && S.phase === 'playing' && HOST.sim) {
    const now = performance.now();
    const b = HOST.sim.balls.map(bb => [bb.pid, Math.round(bb.x * 10) / 10, Math.round(bb.y * 10) / 10]);
    netSend({ t: 'snap', seq: ++HOST.snapSeq, tl: Math.max(0, ROUND_MS - (now - HOST.startedAt)), b });
  }
}, SNAP_MS);
setInterval(() => { // housekeeping 400ms
  const now = performance.now();
  if (!NET.room || !S.joined) return;
  if (S.isHost) {
    for (const p of S.players.slice()) {
      if (p.id === S.myId || p.bot) continue; // 봇은 하트비트를 보내지 않으므로 제거 대상에서 제외
      if (p.left) { if (S.phase === 'lobby') hostRemovePlayer(p.id); continue; }
      if (now - (S.lastSeen[p.id] || 0) > 6000) hostRemovePlayer(p.id);
    }
    if (now - HOST.lastStateBeat > 1000) bcastState();
  } else if (S.hostId) {
    if (now - (S.lastSeen[S.hostId] || 0) > 5500) scheduleTakeover(250);
  }
}, 400);
setInterval(() => { // host watchdog when rAF throttled in background
  if (S.isHost && S.phase === 'playing' && HOST.sim) {
    const now = performance.now();
    if (now - HOST.lastSimTick > 140) simTick(now);
  }
}, 200);

/* ---------- reset ---------- */
function resetRoomState() {
  clearInterval(JOIN.helloTimer); JOIN.helloTimer = null;
  clearInterval(JOIN.rehello); JOIN.rehello = null;
  clearTimeout(HOST.cdTimer); HOST.cdTimer = null;
  clearTimeout(HOST.takeoverTimer); HOST.takeoverTimer = null;
  S.room = null; S.creator = false; S.solo = false; S.soloResult = null;
  S.joined = false; S.joinPending = false; S.joinT0 = 0;
  S.isHost = false; S.hostId = null; S.term = 0;
  S.phase = 'lobby'; S.round = 0;
  S.players = []; S.rank = [];
  clearViewFx(); S.camPhase = ''; S.cam.frozen = false;
  S.cam.followPid = null; S.lastFollowOutToast = 0;
  lastScoreHtml = ''; if (scoreStrip) scoreStrip.innerHTML = '';
  renderCamTarget();
  S.cdActive = false; countdown.hidden = true; resultOverlay.hidden = true;
  S.resultKey = ''; S.lastSeen = {}; S.timeLeft = ROUND_MS;
  S.lastHit = null; S.lastHitFx = null; clearAttackAlert();
  HOST.sim = null; HOST.startedAt = 0; HOST.lastSimTick = 0; HOST.finishAt = 0; HOST.outN = 0; HOST.snapSeq = 0; HOST.lastStateBeat = 0;
  HOST.botSeq = 0; HOST.botHits = 0;
  gest = null;
}

/* ============================================================
   SHARE / COPY
   ============================================================ */
async function doShare() {
  if (!S.room || S.solo) return;
  Sound.ensure();
  const link = shareLink(), text = shareText();
  // 안드로이드 앱: 네이티브 카톡 직접 공유(카톡 미설치 시 기본 공유 시트)
  try {
    const BR = bridge();
    if (BR && typeof BR.share === 'function') {
      BR.share('복불복 미니게임 · 햅틱볼', text, link);
      return;
    }
  } catch (e) {}
  // 웹/카톡 인앱 브라우저: 링크 복사 후 다크 글래스 하단 공유 팝업 시트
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
  // 안드로이드 앱: 네이티브 클립보드 (토스트 없음 — 시트가 열릴 때 겹침 방지)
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
      await navigator.share({ title: '복불복 미니게임 · 햅틱볼', text: shareSheetData.text, url: shareSheetData.link });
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
  if (S.solo) { if (confirm('1인 테스트를 끝내고 홈으로 나갈까요?')) leaveRoom(); return; }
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
rosterList.onclick = (e) => {
  const btn = e.target.closest('[data-remove]'); if (!btn) return;
  e.preventDefault();
  if (!S.isHost) return;
  const id = btn.getAttribute('data-remove');
  const p = findP(id); if (!p || !p.bot) return;
  Sound.ensure(); Sound.pop(0.5); vibrate(10);
  if (hostRemoveBot(id)) toast(`${p.name} 뺐어요`);
};
$('joinShareBtn').onclick = doShare;
$('joinCopyBtn').onclick = doCopy;
$('lobbyShareBtn').onclick = doShare;
$('lobbyCopyBtn').onclick = doCopy;
$('resultShareBtn').onclick = () => {
  if (S.solo) { Sound.pop(); leaveRoom(); return; }
  doShare();
};
$('joinCancelBtn').onclick = () => { Sound.pop(); cancelJoin(); };
$('rematchBtn').onclick = () => {
  Sound.ensure();
  if (S.phase !== 'result') return;
  if (S.solo) { soloStartRound(); return; }
  if (S.isHost) hostRematch();
  else { netSend({ t: 'rematch', id: S.myId }); toast('한 판 더 요청을 보냈어요!'); vibrate(12); }
};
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
window.__pinballGoHome = function () {
  try {
    if (S.screen === 'home') { if (S.sub === 'room') goHomePick(); return; }
    if (S.solo || S.room) leaveRoom();
    else { showScreen('home'); goHomePick(); }
  } catch (e) {}
};

/* ---------- init ---------- */
buildMap(nextMapSeed());
renderGameList();
renderCamToggle();
updateNetPill();
routeFromURL();
if (S.screen === 'home' && !S.room) showScreen('home');

/* ---------- debug hooks (테스트용) ---------- */
window.__cp = {
  VERSION, S, NET, HOST, COLORS, PINS, WALLS, MOVERS, PADS, ZONES, W, H, R, ROUND_MS, MIN_VIEW_H, buildMap, MODULE_NAMES, MAP_MID_Y0, MAP_BOT_Y0, MAP_SLOT_H, BOT_NAMES, MAX_PLAYERS,
  debug: {
    state() {
      return {
        screen: S.screen, room: S.room, solo: !!S.solo, myId: S.myId, name: S.myName, color: S.myColor,
        soloResult: S.soloResult ? { survivedMs: Math.round(S.soloResult.survivedMs), out: !!S.soloResult.out } : null,
        isHost: S.isHost, hostId: S.hostId, term: S.term, phase: S.phase, round: S.round,
        mapSeed: S.mapSeed, mapOrder: S.mapPlan ? S.mapPlan.order.slice() : null,
        joined: S.joined, joinPending: S.joinPending, cdActive: S.cdActive,
        players: S.players.map(p => ({ id: p.id, name: p.name, seat: p.seat, score: p.score, ready: !!p.ready, alive: !!p.alive, outOrder: p.outOrder || 0, inRound: !!p.inRound, left: !!p.left, bot: !!p.bot, host: p.id === S.hostId })),
        rank: S.rank.slice(), tl: Math.round(timeLeftNow()),
        balls: Array.from(S.dispBalls.entries()).map(([id, p]) => ({ id, x: +p.x.toFixed(1), y: +p.y.toFixed(1) })),
        brokers: Array.from(NET.clients.values()).filter(r => r.ok).map(r => r.name),
        snapN: S.snaps.length, fxN: S.fx.length,
        camY: +(S.cam.y || 0).toFixed(2), viewH: +(S.viewH || 0).toFixed(1), camMode: S.cam.mode,
        followPid: S.cam.followPid || null,
        camTarget: (S.cam.mode === 'player' && followedPlayer()) ? followedPlayer().name : null,
        camTargetVisible: !!(camTargetTag && !camTargetTag.hidden),
        camTargetText: camTargetTag && !camTargetTag.hidden ? camTargetTag.textContent : '',
        selChipPid: (() => { const el = scoreStrip && scoreStrip.querySelector('.chip.sel'); return el ? el.getAttribute('data-follow') : null; })(),
        scale: S.lay ? +(S.lay.scale || 0).toFixed(3) : 0,
        tau: +roundTau(performance.now()).toFixed(2),
        lastHit: S.lastHit ? { by: S.lastHit.by, pid: S.lastHit.pid, ix: S.lastHit.ix, iy: S.lastHit.iy, t: Math.round(S.lastHit.t) } : null,
        lastHitFx: S.lastHitFx ? { by: S.lastHitFx.by, target: S.lastHitFx.target, p: S.lastHitFx.p, t: S.lastHitFx.t } : null,
        botHits: HOST.botHits || 0,
        attackAlert: S.attackAlert ? { by: S.attackAlert.by, name: S.attackAlert.name, text: S.attackAlert.text, t: S.attackAlert.t } : null,
        attackBannerVisible: !!(attackBannerEl && !attackBannerEl.hidden && attackBannerEl.classList.contains('show')),
        attackFlashOn: !!(attackFlashEl && attackFlashEl.classList.contains('on')),
        alertRings: S.fx.filter(f => f.k === 'alertRing').length
      };
    },
    simBalls() {
      if (!HOST.sim) return null;
      return HOST.sim.balls.map(b => ({ pid: b.pid, x: +b.x.toFixed(1), y: +b.y.toFixed(1), vx: +b.vx.toFixed(1), vy: +b.vy.toFixed(1), lastTouchBy: b.lastTouchBy }));
    },
    boardToClient(x, y) {
      const rect = cv.getBoundingClientRect(); const lay = S.lay || { scale: 1, ox: 0, oy: 0 };
      return { x: rect.left + lay.ox + x * lay.scale, y: rect.top + lay.oy + (y - S.cam.y) * lay.scale };
    },
    setCamMode(m) { setCamMode(m, true); return S.cam.mode; },
    follow(pid) { return followPlayer(pid, true); },
    freezeCam(y) { S.cam.frozen = (y != null); if (y != null) S.cam.y = y; return S.cam.mode; },
    forceOut(pid, byId) {
      if (!S.isHost || !HOST.sim) return false;
      const b = HOST.sim.balls.find(x => x.pid === pid); if (!b) return false;
      if (byId !== undefined) b.lastTouchBy = byId;
      b.y = H + 3; b.x = clamp(b.x, R, W - R); return true;
    },
    hit(pid, ix, iy) {
      if (!S.isHost || !HOST.sim) return false;
      const b = HOST.sim.balls.find(x => x.pid === pid); if (!b) return false;
      applyHitToBall(S.myId, b, ix, iy); return true;
    },
    /* 테스트용: 봇이 특정 공을 치게 한다 (applyHitToBall 경로 그대로) */
    botHit(botPid, targetPid, ix, iy) {
      if (!S.isHost || !HOST.sim) return false;
      const bp = findP(botPid); if (!bp || !bp.bot) return false;
      const tb = HOST.sim.balls.find(x => x.pid === targetPid); if (!tb) return false;
      HOST.botHits = (HOST.botHits || 0) + 1;
      applyHitToBall(botPid, tb, ix != null ? ix : 24, iy != null ? iy : 34); return true;
    },
    addBot() { return hostAddBot(); },
    removeBot(id) { return hostRemoveBot(id); },
    botPickImpulse,
    /* 자연 낙하 테스트: 방장 물리만으로 n개 공을 굴려 아웃까지 걸리는 시간과 끼임 여부를 잰다 */
    fastFall(n, maxSec, seed) {
      n = Math.max(1, n || 1); maxSec = maxSec || 120;
      const prevSeed = S.mapSeed;
      const saved = { phase: S.phase, players: S.players, isHost: S.isHost, joined: S.joined, screen: S.screen, sim: HOST.sim, startedAt: HOST.startedAt, outN: HOST.outN, finishAt: HOST.finishAt, fx: S.fx };
      if (seed != null) buildMap(seed >>> 0);
      const planInfo = S.mapPlan ? { seed: S.mapSeed, order: S.mapPlan.order.slice(), flips: S.mapPlan.flips.slice(), speeds: S.mapPlan.speeds.slice(), variants: S.mapPlan.variants.slice() } : null;
      const roster = [];
      for (let i = 0; i < n; i++) roster.push({ id: 'sim' + i, name: 'sim' + i, color: i % COLORS.length, score: 0, ready: false, alive: true, outOrder: 0, seat: i, inRound: true, left: false });
      S.players = roster; S.phase = 'playing'; S.isHost = true; S.joined = false; S.screen = 'sim'; S.fx = [];
      const t0 = 1e7; let now = t0; let tau = 0; const dt = 1 / 120;
      HOST.startedAt = t0; HOST.outN = 0; HOST.finishAt = 0;
      const balls = roster.map((p, i) => ({ pid: p.id, x: W * (i + 1) / (n + 1), y: -R - i * 9, vx: 0, vy: 8, lastTouchBy: null, padT: {} }));
      HOST.sim = { balls };
      const outAt = {}, maxStill = {}, still = {}, stillPos = {};
      const path = []; let nextPath = 0;
      let alive = n;
      while (alive > 0 && tau < maxSec) {
        stepPhysics(dt, now, tau);
        tau += dt; now += dt * 1000;
        if (tau >= nextPath) { nextPath += 0.5; const b0 = HOST.sim.balls[0]; if (b0) path.push([+tau.toFixed(1), +b0.x.toFixed(1), +b0.y.toFixed(1), +b0.vx.toFixed(0), +b0.vy.toFixed(0)]); }
        for (const p of S.players) if (outAt[p.id] == null && !p.alive) { outAt[p.id] = +tau.toFixed(2); alive--; }
        for (const b of HOST.sim.balls) {
          const sp = Math.hypot(b.vx, b.vy);
          if (sp < 4) { still[b.pid] = (still[b.pid] || 0) + dt; if (still[b.pid] > (maxStill[b.pid] || 0)) { maxStill[b.pid] = still[b.pid]; stillPos[b.pid] = [+b.x.toFixed(1), +b.y.toFixed(1)]; } }
          else still[b.pid] = 0;
        }
      }
      const times = Object.keys(outAt).sort((a, b) => outAt[a] - outAt[b]).map(k => outAt[k]);
      const res = {
        n, maxSec, plan: planInfo, outCount: times.length, outTimes: times,
        min: times.length ? times[0] : null, max: times.length ? times[times.length - 1] : null,
        avg: times.length ? +(times.reduce((a, b) => a + b, 0) / times.length).toFixed(2) : null,
        stillAlive: HOST.sim.balls.map(b => ({ pid: b.pid, x: +b.x.toFixed(1), y: +b.y.toFixed(1), vx: +b.vx.toFixed(1), vy: +b.vy.toFixed(1) })),
        maxStill: Object.keys(maxStill).reduce((o, k) => { o[k] = +maxStill[k].toFixed(1); return o; }, {}),
        stillPos, path
      };
      S.phase = saved.phase; S.players = saved.players; S.isHost = saved.isHost; S.joined = saved.joined; S.screen = saved.screen; S.fx = saved.fx;
      HOST.sim = saved.sim; HOST.startedAt = saved.startedAt; HOST.outN = saved.outN; HOST.finishAt = saved.finishAt;
      if (seed != null && prevSeed) buildMap(prevSeed);
      return res;
    },
    /* 현재 맵의 지오메트리 경계·개수 (겹침/구간 이탈 검증용) */
    mapInfo(seed) {
      if (seed != null) buildMap(seed >>> 0);
      const mk = o => ({ minY: +Math.min(o.minY, o.maxY).toFixed(2), maxY: +Math.max(o.minY, o.maxY).toFixed(2) });
      let pinBounds = { minY: 1e9, maxY: -1e9 }, wallBounds = { minY: 1e9, maxY: -1e9 }, movBounds = { minY: 1e9, maxY: -1e9 }, padBounds = { minY: 1e9, maxY: -1e9 };
      for (const p of PINS) { pinBounds.minY = Math.min(pinBounds.minY, p.y - p.r); pinBounds.maxY = Math.max(pinBounds.maxY, p.y + p.r); }
      for (const w of WALLS) { wallBounds.minY = Math.min(wallBounds.minY, w.ay - w.r, w.by - w.r); wallBounds.maxY = Math.max(wallBounds.maxY, w.ay + w.r, w.by + w.r); }
      for (const m of MOVERS) {
        if (m.kind === 'spin') { movBounds.minY = Math.min(movBounds.minY, m.cy - m.len - m.r); movBounds.maxY = Math.max(movBounds.maxY, m.cy + m.len + m.r); }
        else { movBounds.minY = Math.min(movBounds.minY, m.y - m.r); movBounds.maxY = Math.max(movBounds.maxY, m.y + m.r); }
      }
      for (const p of PADS) { padBounds.minY = Math.min(padBounds.minY, p.y - p.r); padBounds.maxY = Math.max(padBounds.maxY, p.y + p.r); }
      return { seed: S.mapSeed, plan: S.mapPlan ? JSON.parse(JSON.stringify(S.mapPlan)) : null,
        counts: { pins: PINS.length, walls: WALLS.length, movers: MOVERS.length, pads: PADS.length },
        bounds: { pins: mk(pinBounds), walls: mk(wallBounds), movers: mk(movBounds), pads: mk(padBounds) } };
    },
    computeImpulse, normalizeName, stepPhysics, applyHitToBall,
    logs() { return DBG.logs.slice(-60); }
  }
};
})();
