'use strict';
/* =========================================================================
 * 페르소나 화면 공통 데이터 계층 (DMF 모듈: web.persona.core, MUTABLE)
 *
 * care.html(요양원 병실)과 school.html(초등학교 교실)이 함께 쓴다.
 * 설계 원칙(docs/ARCHITECTURE.md)을 그대로 따른다.
 *  - D-1 탐지와 해석 분리: 이상 여부는 서버(/api/current·trend·anomalies) 판정을 그대로 받는다.
 *        질환 프로필은 그 결과를 사람·학급 기준으로 '해석'만 한다 (등급 상향, 관심 지표 강조).
 *  - D-2 센서 이상 분리: 값 고정 · 값 없음 · 수신 지연 지표는 'unknown'. 절대 '좋음'으로 보이지 않는다.
 *  - D-3 기준값 한 곳: 경계값은 /api/config(analysis.py THRESHOLDS)만 쓴다. 이 파일은 새 경계값을 만들지 않는다.
 *  - D-6 신뢰도: 예측·도달 예상은 trend.reliable 일 때만 쓴다.
 *
 * 서버에 연결할 수 없으면(파일로 직접 열었을 때 등) '시연' 모드로 전환하고 화면에 항상 표시한다.
 * ========================================================================= */
(function (global) {
  const GROUP_KEY = { temp: 'dht_temp_C', humi: 'dht_humi_pct', co2: 'co2_ppm', pm25: 'pm25_ugm3', voc: 'voc_level' };
  const GROUPS = Object.keys(GROUP_KEY);
  const RANK = { unknown: -1, good: 0, caution: 1, danger: 2 };
  const DECIMALS = { temp: 1, humi: 0, co2: 0, pm25: 0, voc: 0 };
  const UNIT = { temp: '°C', humi: '%', co2: 'ppm', pm25: '㎍/㎥', voc: '등급' };

  // 서버가 없을 때만 쓰는 '시연용 사본'. 실제 기준은 analysis.py THRESHOLDS 이며 /api/config 로 받는다.
  const DEMO_CONFIG = {
    thresholds: {
      temp: { low_danger: 16, low_caution: 18, high_caution: 26, high_danger: 28 },
      humi: { low_danger: 20, low_caution: 30, high_caution: 60, high_danger: 70 },
      co2: { high_caution: 1000, high_danger: 2000 },
      pm25: { high_caution: 35, high_danger: 75 },
      voc: { high_caution: 1, high_danger: 2 },
    },
    stale_sec: 60,
  };

  // 시연 시나리오: 값은 가상의 예시이며 실제 측정값이 아니다.
  const SCENARIOS = {
    good:     { label: '정상', v: { temp: 22.4, humi: 46, co2: 640, pm25: 11, voc: 0 }, out: { pm25: 14, temp: 6 } },
    rising:   { label: '곧 환기 필요 (예측)', v: { temp: 23.1, humi: 44, co2: 930, pm25: 13, voc: 0 }, out: { pm25: 15, temp: 7 },
                trend: { co2: { reliable: true, slope_per_h: 240, forecast_level: 'caution', eta: { hours: 0.3, target: 1000 } } } },
    stuffy:   { label: '답답함 (CO₂ 주의)', v: { temp: 24.2, humi: 50, co2: 1450, pm25: 14, voc: 0 }, out: { pm25: 16, temp: 8 } },
    dust:     { label: '미세먼지 주의 · 바깥도 나쁨', v: { temp: 22.0, humi: 41, co2: 780, pm25: 46, voc: 0 }, out: { pm25: 68, temp: 9 } },
    dry_cold: { label: '춥고 건조함', v: { temp: 17.3, humi: 26, co2: 620, pm25: 9, voc: 0 }, out: { pm25: 12, temp: -3 } },
    hot:      { label: '덥고 눅눅함', v: { temp: 27.4, humi: 66, co2: 820, pm25: 18, voc: 0 }, out: { pm25: 20, temp: 31 } },
    danger:   { label: '위험 (CO₂ · 미세먼지)', v: { temp: 23.5, humi: 48, co2: 2250, pm25: 81, voc: 2 }, out: { pm25: 30, temp: 10 } },
    sensor:   { label: '센서 이상 (CO₂ 값 고정)', v: { temp: 22.6, humi: 45, co2: 813, pm25: 12, voc: 0 }, out: { pm25: 14, temp: 6 },
                issues: { co2: { type: 'flatline', desc: 'CO₂ 값이 1시간 12분 동안 813ppm로 고정' } } },
    stopped:  { label: '수신 중단', v: { temp: 22.0, humi: 45, co2: 700, pm25: 12, voc: 0 }, out: { pm25: 14, temp: 6 }, stale: 3 * 3600 },
  };

  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 저장 불가 환경 */ } },
  };

  function levelOf(th, g, v) {
    if (v === null || v === undefined) return null;
    const t = th[g];
    if (t.high_danger !== undefined && v > t.high_danger) return 'danger';
    if (t.low_danger !== undefined && v < t.low_danger) return 'danger';
    if (t.high_caution !== undefined && v > t.high_caution) return 'caution';
    if (t.low_caution !== undefined && v < t.low_caution) return 'caution';
    return 'good';
  }
  // 적정 범위를 벗어난 방향: 'low' | 'high' | null
  function direction(th, g, v) {
    if (v === null || v === undefined) return null;
    const t = th[g];
    if (t.low_caution !== undefined && v < t.low_caution) return 'low';
    if (t.high_caution !== undefined && v > t.high_caution) return 'high';
    return null;
  }
  function fmt(g, v, withUnit = true) {
    if (v === null || v === undefined || Number.isNaN(v)) return '–';
    const s = g === 'co2' ? Math.round(v).toLocaleString('ko-KR') : v.toFixed(DECIMALS[g]);
    return withUnit ? `${s}${g === 'voc' ? '' : UNIT[g]}` : s;
  }
  function worse(a, b) { return RANK[a] >= RANK[b] ? a : b; }

  /* ---------------------------------------------------------------- 스냅샷 */
  // 화면이 쓰는 공통 형태: { mode, time, stale, ageSec, th, outdoor, m: { g: {value, level, ok, issue, trend} } }

  function fromLive(cfg, cur, tr, an) {
    const last = cur.time * 1000;
    const issues = {};
    for (const e of an?.events || []) {
      // D-2: 최근 2분 안에 끝나지 않은 센서 이상(값 고정)만 현재 상태에 반영
      if (e.kind !== 'sensor' || e.end < last - 120000 || !e.metric) continue;
      const g = GROUPS.find(x => GROUP_KEY[x] === e.metric);
      if (g) issues[g] = { type: e.type, desc: e.desc };
    }
    const m = {};
    for (const g of GROUPS) {
      const c = cur.metrics[GROUP_KEY[g]] || {};
      if (!c.ok && !issues[g]) issues[g] = { type: 'missing', desc: '최근 1분 동안 값이 들어오지 않음' };
      m[g] = { value: c.value ?? null, level: c.level ?? null, ok: !!c.ok, issue: issues[g] || null,
               trend: tr?.metrics?.[GROUP_KEY[g]] || null };
    }
    return { mode: 'live', time: last, stale: !!cur.stale, ageSec: Date.now() / 1000 - cur.time,
             th: cfg.thresholds, m, outdoor: null };
  }

  function fromScenario(id) {
    const sc = SCENARIOS[id] || SCENARIOS.good;
    const th = DEMO_CONFIG.thresholds;
    const m = {};
    for (const g of GROUPS) {
      const v = sc.v[g];
      m[g] = { value: v, level: levelOf(th, g, v), ok: true, issue: sc.issues?.[g] || null, trend: sc.trend?.[g] || null };
    }
    const age = sc.stale || 2;
    return { mode: 'demo', scenario: id, time: Date.now() - age * 1000, stale: !!sc.stale, ageSec: age,
             th, m, outdoor: { pm25: sc.out.pm25, temp: sc.out.temp, source: '시연 값' } };
  }

  /* ---------------------------------------------------------------- 해석 */
  // conditions: [{ id, watch: { group: 'low' | 'high' | 'both' } }]
  // 반환: { overall, items: { g: { level, base, dir, focus, escalated, by, soon, reason } }, focusGroups }
  function evaluate(snap, conditions = []) {
    const watch = {};
    for (const c of conditions) {
      for (const [g, dir] of Object.entries(c.watch || {})) {
        (watch[g] ||= { dirs: new Set(), by: [] }).dirs.add(dir);
        watch[g].by.push(c.id);
      }
    }
    const items = {};
    let worst = 'good', anyUnknown = false;
    for (const g of GROUPS) {
      const x = snap.m[g];
      const w = watch[g];
      const it = { base: x.level, dir: null, watched: !!w, focus: false, escalated: false, by: [], soon: null, reason: null };
      if (snap.stale) { it.level = 'unknown'; it.reason = 'stopped'; }
      else if (x.issue || !x.ok || x.level === null) { it.level = 'unknown'; it.reason = 'sensor'; }
      else {
        it.dir = direction(snap.th, g, x.value);
        it.level = x.level;
        // 관심 지표가 해당 방향으로 벗어나면 그 사람·학급에게는 한 단계 높게 알린다 (기준값은 그대로)
        if (w && it.dir && (w.dirs.has('both') || w.dirs.has(it.dir))) {
          it.focus = true;
          it.by = w.by.filter(id => {
            const d = conditions.find(c => c.id === id).watch[g];
            return d === 'both' || d === it.dir;
          });
          if (x.level === 'caution') { it.level = 'danger'; it.escalated = true; }
        }
        it.soon = soonOf(snap.th, g, x, w);
      }
      if (it.level === 'unknown') anyUnknown = true;
      else worst = worse(worst, it.level);
      items[g] = it;
    }
    let overall = worst;
    if (snap.stale) overall = 'stopped';
    else if (worst === 'good' && anyUnknown) overall = 'check';
    return { overall, items, anyUnknown };
  }

  // D-6: 신뢰할 수 있는 추세에서, 지금보다 나빠지는 방향으로 1시간 안에 기준에 닿는 경우만
  function soonOf(th, g, x, w) {
    const tr = x.trend;
    if (!tr || !tr.reliable || x.level !== 'good') return null;
    const t = th[g];
    if (tr.eta && tr.eta.hours <= 1) {
      const highs = [t.high_caution, t.high_danger].filter(v => v !== undefined);
      const lows = [t.low_caution, t.low_danger].filter(v => v !== undefined);
      const near = (arr) => arr.some(v => Math.abs(v - tr.eta.target) <= Math.max(0.6, Math.abs(v) * 0.01));
      const outward = tr.slope_per_h > 0 ? near(highs) : near(lows);
      if (outward) {
        const dir = tr.slope_per_h > 0 ? 'high' : 'low';
        return { minutes: Math.max(1, Math.round(tr.eta.hours * 60)), dir, watched: !!w };
      }
    }
    if (RANK[tr.forecast_level] > RANK.good) {
      return { minutes: 30, dir: tr.slope_per_h > 0 ? 'high' : 'low', watched: !!w };
    }
    return null;
  }

  /* ---------------------------------------------------------------- 수집 기록 재생
   * air_log.csv에 실제로 수집된 구간을 1분 평균(/api/series)으로 불러와 시간 순서대로 보여 준다.
   *  - 등급: /api/config 경계값으로 판정 (서버 level_of 와 같은 식, D-3)
   *  - 센서 이상: /api/anomalies 의 sensor 이벤트 구간 (사후 탐지 결과 기준, D-2)
   *  - 수신 공백: 공백 구간을 한 장면으로 넣고 '측정 멈춤'으로 보여 준다
   *  - 예측(미리 알림): 재생 시점의 trend 가 없으므로 표시하지 않는다 (D-6)
   *  - 바깥 공기: Open-Meteo 과거 시간별 기록 (당시 값)
   */
  const R = { loaded: false, loading: null, t: [], v: {}, gap: [], events: [], scenes: [], i: 0, playing: false,
              step: 1, timer: null, outdoor: null, first: null, last: null };
  const STEP_LABEL = { 1: '1초에 1분', 10: '1초에 10분', 60: '1초에 1시간' };

  async function loadReplay() {
    if (R.loaded) return;
    if (R.loading) return R.loading;
    R.loading = (async () => {
      const [health, an] = await Promise.all([api('health', {}, 15000), api('anomalies', {}, 20000)]);
      if (!health.first) throw new Error('수집 기록 없음');
      R.first = health.first; R.last = health.last;
      R.events = an.events.slice().sort((a, b) => a.start - b.start);
      const gaps = R.events.filter(e => e.type === 'gap');
      // 수집 구간(공백 사이)을 48시간 단위로 나눠 1분 버킷으로 받는다 (points ≤ 3000)
      const segs = [];
      let s = health.first;
      for (const g of gaps) { segs.push([s, g.start, g]); s = g.end; }
      segs.push([s, health.last, null]);
      for (const g of GROUPS) R.v[g] = [];
      for (const [a, b, gap] of segs) {
        for (let c = a; c <= b; c += 48 * 3600e3) {
          const sr = await api('series', { start: c, end: Math.min(b, c + 48 * 3600e3) + 1000, points: 3000 }, 30000);
          sr.t.forEach((t, k) => {
            if (R.t.length && t <= R.t[R.t.length - 1]) return;
            R.t.push(t); R.gap.push(null);
            for (const g of GROUPS) R.v[g].push(sr.metrics[GROUP_KEY[g]]?.mean[k] ?? null);
          });
        }
        if (gap) {   // 공백 자체를 한 장면으로
          R.t.push(gap.start + 60000); R.gap.push(gap);
          for (const g of GROUPS) R.v[g].push(null);
        }
      }
      // 장면: 환경 이상 · 센서 이상(값 고정) · 수신 공백
      R.scenes = R.events.filter(e => e.kind === 'env' || e.type === 'flatline' || e.type === 'gap').map(e => {
        const at = e.type === 'gap' ? e.start + 60000 : e.start + Math.min(120000, (e.end - e.start) / 2);
        return { label: e.desc, sev: e.severity, kind: e.kind, at, i: indexAt(at) };
      });
      R.i = R.scenes.find(x => x.kind === 'env')?.i ?? 0;
      R.loaded = true;
      loadReplayOutdoor();
    })();
    try { await R.loading; } finally { R.loading = null; }
  }

  function indexAt(ms) {
    let lo = 0, hi = R.t.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (R.t[mid] <= ms) lo = mid; else hi = mid - 1; }
    return lo;
  }

  async function loadReplayOutdoor() {
    const loc = store.get('loc') || { lat: 37.5665, lon: 126.978, name: '서울' };
    const ymd = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const q = `latitude=${loc.lat}&longitude=${loc.lon}&timezone=auto&timeformat=unixtime&start_date=${ymd(R.first)}&end_date=${ymd(R.last)}`;
    try {
      const [aq, wx] = await Promise.all([
        fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?${q}&hourly=pm2_5`).then(r => r.json()),
        fetch(`https://api.open-meteo.com/v1/forecast?${q}&hourly=temperature_2m`).then(r => r.json()),
      ]);
      R.outdoor = { aq: aq?.hourly || null, wx: wx?.hourly || null, source: `${loc.name || '저장된 위치'} · 당시 기록` };
    } catch { R.outdoor = null; }
    emit();
  }
  function outdoorAt(ms) {
    const o = R.outdoor;
    if (!o) return null;
    const near = h => {
      if (!h?.time?.length) return null;
      const k = Math.round((ms / 1000 - h.time[0]) / 3600);
      return k >= 0 && k < h.time.length ? k : null;
    };
    const a = near(o.aq), w = near(o.wx);
    const pm25 = a === null ? null : o.aq.pm2_5[a];
    const temp = w === null ? null : o.wx.temperature_2m[w];
    return pm25 === null && temp === null ? null : { pm25, temp, source: o.source };
  }

  function fromReplay() {
    const i = R.i, t = R.t[i], gap = R.gap[i];
    const m = {};
    for (const g of GROUPS) {
      const value = R.v[g][i];
      const ev = R.events.find(e => e.kind === 'sensor' && e.metric === GROUP_KEY[g] && e.start <= t && t <= e.end);
      m[g] = { value, level: levelOf(S.cfg.thresholds, g, value), ok: value !== null,
               issue: ev ? { type: ev.type, desc: ev.desc } : (value === null && !gap ? { type: 'missing', desc: '이 1분 동안 값 없음' } : null),
               trend: null };
    }
    const scene = R.events.filter(e => e.kind === 'env' && e.start <= t && t <= e.end);
    return { mode: 'replay', time: t, stale: !!gap, ageSec: gap ? (t - gap.start) / 1000 : 0, gap,
             th: S.cfg.thresholds, m, outdoor: outdoorAt(t),
             replay: { i, n: R.t.length, playing: R.playing, step: R.step, first: R.first, last: R.last, now: scene } };
  }

  function stopPlay() { R.playing = false; clearInterval(R.timer); R.timer = null; }
  const replay = {
    get loaded() { return R.loaded; },
    get scenes() { return R.scenes; },
    get info() { return { i: R.i, n: R.t.length, t: R.t[R.i], playing: R.playing, step: R.step, stepLabel: STEP_LABEL } },
    seek(i) { R.i = Math.max(0, Math.min(R.t.length - 1, i | 0)); emit(); },
    seekTime(ms) { replay.seek(indexAt(ms)); },
    scene(k) { const s = R.scenes[k]; if (s) replay.seek(s.i); },
    nextScene(dir = 1) {
      const t = R.t[R.i];
      const s = dir > 0 ? R.scenes.find(x => x.at > t + 60000) : R.scenes.slice().reverse().find(x => x.at < t - 60000);
      if (s) replay.seek(s.i);
    },
    setStep(n) { R.step = STEP_LABEL[n] ? n : 1; emit(); },
    toggle() {
      if (R.playing) { stopPlay(); emit(); return; }
      if (R.i >= R.t.length - 1) R.i = 0;
      R.playing = true;
      R.timer = setInterval(() => {
        if (R.i >= R.t.length - 1) { stopPlay(); emit(); return; }
        R.i = Math.min(R.t.length - 1, R.i + R.step);
        emit();
      }, 1000);
      emit();
    },
  };

  /* ---------------------------------------------------------------- 연결 · 갱신 */
  const S = { mode: null, scenario: null, cfg: null, cur: null, tr: null, an: null, outdoor: null, timers: [], onUpdate: null, key: null };

  async function api(path, q = {}, timeoutMs = 4000) {
    const qs = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined && v !== null));
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const r = await fetch(`/api/${path}?${qs}`, { signal: ctl.signal, cache: 'no-store' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } finally { clearTimeout(to); }
  }

  function emit() {
    if (!S.onUpdate) return;
    let snap = null;
    if (S.mode === 'demo') snap = fromScenario(S.scenario);
    else if (S.mode === 'replay') snap = R.loaded && R.t.length ? fromReplay() : null;
    else if (S.cfg && S.cur && !S.cur.empty) { snap = fromLive(S.cfg, S.cur, S.tr, S.an); snap.outdoor = S.outdoor; }
    if (snap) S.onUpdate(snap);
    else S.onUpdate({ mode: S.mode, empty: true });
  }

  function clearTimers() { S.timers.forEach(clearInterval); S.timers = []; stopPlay(); }

  async function pollCurrent() {
    try { S.cur = await api('current'); } catch { /* 일시 오류: 이전 값 유지, stale 판정은 서버 시각 기준 */ }
    emit();
  }
  async function pollSlow() {
    const last = S.cur?.time;
    const [tr, an] = await Promise.allSettled([
      api('trend', { window: 30 }),
      api('anomalies', last ? { start: (last - 7200) * 1000 } : {}),
    ]);
    if (tr.status === 'fulfilled') S.tr = tr.value;
    if (an.status === 'fulfilled') S.an = an.value;
    emit();
  }
  // 외부 공기: 창문을 열어도 되는지 판단할 때만 쓴다. 병실·교실 화면은 위치 권한 창을 띄우지 않는다.
  async function pollOutdoor() {
    const loc = store.get('loc') || { lat: 37.5665, lon: 126.978, name: '서울' };
    const q = `latitude=${loc.lat}&longitude=${loc.lon}&timezone=auto`;
    try {
      const [aq, wx] = await Promise.all([
        fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?${q}&current=pm2_5`).then(r => r.json()),
        fetch(`https://api.open-meteo.com/v1/forecast?${q}&current=temperature_2m`).then(r => r.json()),
      ]);
      S.outdoor = { pm25: aq?.current?.pm2_5 ?? null, temp: wx?.current?.temperature_2m ?? null, source: loc.name || '저장된 위치' };
    } catch { S.outdoor = null; }
    emit();
  }

  async function goLive() {
    clearTimers();
    S.mode = 'live';
    S.cfg = await api('config', {}, 2500);
    await pollCurrent();
    pollSlow();
    pollOutdoor();
    S.timers.push(setInterval(pollCurrent, 5000), setInterval(pollSlow, 60000), setInterval(pollOutdoor, 600000));
  }

  function goDemo(id) {
    clearTimers();
    S.mode = 'demo';
    S.scenario = SCENARIOS[id] ? id : 'good';
    emit();
  }

  // at: epoch ms 또는 'YYYY-MM-DDTHH:MM'(로컬) 또는 생략(첫 환경 이상 장면)
  async function goReplay(at) {
    clearTimers();
    S.cfg = S.cfg || await api('config', {}, 2500);
    S.mode = 'replay';
    emit();   // 불러오는 중 표시
    await loadReplay();
    if (at) {
      const ms = typeof at === 'number' ? at : new Date(at).getTime();
      if (!Number.isNaN(ms)) R.i = indexAt(ms);
    }
    emit();
  }

  function remember(mode, arg) { if (S.key) store.set(`${S.key}.mode`, { mode, arg: arg ?? null }); }

  // 시작 순서: URL(?demo=시나리오 · ?replay[=YYYY-MM-DDTHH:MM]) → 직원/선생님이 마지막으로 고른 모드 → 실시간
  // 서버에 연결할 수 없으면 가상 시연으로 전환한다.
  async function start(onUpdate, opts = {}) {
    S.onUpdate = onUpdate;
    S.key = opts.key || null;
    const p = new URLSearchParams(location.search);
    let want = S.key ? store.get(`${S.key}.mode`) : null;
    if (p.has('demo')) want = { mode: 'demo', arg: p.get('demo') || 'good' };
    else if (p.has('replay')) want = { mode: 'replay', arg: p.get('replay') || null };
    if (want?.mode === 'demo') { goDemo(want.arg); return 'demo'; }
    try {
      if (want?.mode === 'replay') { await goReplay(want.arg); return 'replay'; }
      await goLive(); return 'live';
    } catch { goDemo('good'); return 'demo'; }
  }
  async function setMode(mode, arg) {
    try {
      if (mode === 'live') await goLive();
      else if (mode === 'replay') await goReplay(arg);
      else goDemo(arg);
      remember(mode, mode === 'demo' ? S.scenario : null);
      return true;
    } catch {
      goDemo(S.scenario || 'good');
      return false;
    }
  }

  /* ---------------------------------------------------------------- 재생 막대 (두 화면 공통) */
  const pad2 = n => String(n).padStart(2, '0');
  function fmtStamp(ms, withYear) {
    const d = new Date(ms), h = d.getHours();
    return `${d.getMonth() + 1}월 ${d.getDate()}일 ${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${pad2(d.getMinutes())}`;
  }
  // container 에 재생 막대를 그린다. 매 갱신마다 호출해도 된다 (슬라이더 조작 중에는 위치만 갱신).
  function renderReplayBar(el, snap) {
    if (!el) return;
    if (S.mode !== 'replay') { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    if (!R.loaded) { el.innerHTML = '<span class="rp-label">수집 기록을 불러오는 중…</span>'; return; }
    const info = replay.info;
    if (!el.dataset.built) {
      el.innerHTML = `
        <button class="rp-btn" data-rp="prev" aria-label="이전 장면">⏮</button>
        <button class="rp-btn rp-play" data-rp="play" aria-label="재생"></button>
        <button class="rp-btn" data-rp="next" aria-label="다음 장면">⏭</button>
        <input class="rp-range" type="range" min="0" step="1" aria-label="재생 위치">
        <span class="rp-label"></span>`;
      el.querySelector('[data-rp=prev]').addEventListener('click', () => replay.nextScene(-1));
      el.querySelector('[data-rp=next]').addEventListener('click', () => replay.nextScene(1));
      el.querySelector('[data-rp=play]').addEventListener('click', () => replay.toggle());
      el.querySelector('.rp-range').addEventListener('input', e => replay.seek(+e.target.value));
      el.dataset.built = '1';
    }
    const rg = el.querySelector('.rp-range');
    rg.max = info.n - 1;
    if (document.activeElement !== rg) rg.value = info.i;
    el.querySelector('[data-rp=play]').textContent = info.playing ? '⏸' : '▶';
    el.querySelector('[data-rp=play]').setAttribute('aria-label', info.playing ? '멈춤' : '재생');
    const now = snap?.replay?.now?.[0];
    el.querySelector('.rp-label').textContent = snap?.gap
      ? `${fmtStamp(snap.gap.start)} ~ ${fmtStamp(snap.gap.end)} 수신 공백`
      : `${fmtStamp(info.t)}${now ? ` · ${now.desc}` : ''}`;
  }

  // 직원/선생님 메뉴용: 모드 선택 · 장면 · 재생 속도
  function renderDataControls(el, { liveLabel = '실시간 센서', demoLabel = '가상 시연' } = {}) {
    const M = S.mode;
    el.innerHTML = `
      <p><span class="seg">
        <button data-mode="live" aria-pressed="${M === 'live'}">${liveLabel}</button><button data-mode="replay" aria-pressed="${M === 'replay'}">수집 기록 (air_log.csv)</button><button data-mode="demo" aria-pressed="${M === 'demo'}">${demoLabel}</button>
      </span></p>
      ${M === 'replay' && R.loaded ? `
        <p>장면 <select data-dc="scene" aria-label="수집 기록 장면"><option value="">— 실제 이상 이벤트로 이동 —</option>${
          R.scenes.map((s, k) => `<option value="${k}">${esc(fmtStamp(s.at))} · ${s.kind === 'sensor' ? '[센서] ' : ''}${esc(s.label)}</option>`).join('')}</select></p>
        <p>재생 속도 <span class="seg">${Object.entries(STEP_LABEL).map(([n, l]) => `<button data-step="${n}" aria-pressed="${+n === R.step}">${l}</button>`).join('')}</span></p>
        <p class="muted">air_log.csv 실제 수집 기록 ${fmtStamp(R.first)} ~ ${fmtStamp(R.last)} · 1분 평균 ${R.t.length.toLocaleString('ko-KR')}개 장면 · 이상 이벤트 ${R.scenes.length}건.
          등급은 /api/config 경계값, 센서 이상은 사후 탐지 구간 기준입니다. 재생 중에는 미리 알림(예측)을 표시하지 않습니다.</p>` : ''}
      ${M === 'demo' ? `<p>상황 <select data-dc="scenario" aria-label="가상 상황">${Object.entries(SCENARIOS).map(([k, v]) =>
          `<option value="${k}" ${k === S.scenario ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select></p>
        <p class="muted">가상 시연 값은 예시이며 실제 측정값이 아닙니다. 수집 기록에 없는 상황(더위 · 건조 등)을 보여 줄 때 씁니다.</p>` : ''}
      ${M === 'live' ? '<p class="muted">서버(/api/current · trend · anomalies)의 판정을 그대로 씁니다. 5초마다 갱신합니다.</p>' : ''}
      <p class="muted" data-dc="note"></p>`;
    el.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', async () => {
      el.querySelector('[data-dc=note]').textContent = b.dataset.mode === 'replay' && !R.loaded ? '수집 기록을 불러오는 중…' : '';
      const ok = await setMode(b.dataset.mode, b.dataset.mode === 'demo' ? (S.scenario || 'good') : null);
      renderDataControls(el, { liveLabel, demoLabel });
      if (!ok) el.querySelector('[data-dc=note]').textContent = '서버에 연결할 수 없어 가상 시연을 보여 줍니다. (python3 server.py 실행 후 이 화면 주소로 접속)';
    }));
    el.querySelector('[data-dc=scene]')?.addEventListener('change', e => { if (e.target.value !== '') replay.scene(+e.target.value); });
    el.querySelectorAll('[data-step]').forEach(b => b.addEventListener('click', () => { replay.setStep(+b.dataset.step); renderDataControls(el, { liveLabel, demoLabel }); }));
    el.querySelector('[data-dc=scenario]')?.addEventListener('change', e => { setMode('demo', e.target.value); });
  }

  /* ---------------------------------------------------------------- 보조 */
  // 창문 열기 판단: 바깥 미세먼지가 주의 기준 이하일 때만 '깨끗함'
  function outdoorClean(snap) {
    const p = snap.outdoor?.pm25;
    if (p === null || p === undefined) return null;
    return p <= snap.th.pm25.high_caution;
  }

  function speak(text, rate = 0.9) {
    if (!('speechSynthesis' in global)) return false;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ko-KR';
    u.rate = rate;
    const ko = speechSynthesis.getVoices().find(v => v.lang && v.lang.startsWith('ko'));
    if (ko) u.voice = ko;
    speechSynthesis.speak(u);
    return true;
  }

  function fmtAge(sec) {
    sec = Math.max(0, Math.round(sec));
    const d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60);
    if (d) return `${d}일 ${h}시간`;
    if (h) return `${h}시간 ${m}분`;
    if (m) return `${m}분`;
    return `${sec}초`;
  }

  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  global.PersonaCore = {
    GROUPS, GROUP_KEY, RANK, UNIT, SCENARIOS,
    start, setMode, evaluate, levelOf, direction, outdoorClean, fmt, fmtAge, fmtStamp, speak, store, esc,
    replay, renderReplayBar, renderDataControls,
    get mode() { return S.mode; }, get scenario() { return S.scenario; },
  };
})(window);
