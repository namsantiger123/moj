/*
 * solved.ac 방식 통계: 레이팅, 사용자 티어, 클래스, 스트릭, 잔디, 단원별 실력, 업적
 * 입력은 저장소 db 하나. 화면과 무관한 순수 계산만 둔다 (서버로 옮길 때 그대로 쓸 수 있게).
 *
 * 레이팅 = 푼 문제 중 난이도 상위 200개의 점수 합 + 푼 문제 수 보너스 + 클래스 보너스 + 기여 보너스
 *   문제 점수 = 난이도 번호(피타고라스 V = 1 … 리만 I = 30)
 *   사용자 티어 = solved.ac와 같은 레이팅 경계 (피타고라스 V 30, … 리만 I 3000)
 */
(function (g) {
  'use strict';
  const M = g.MOJ;
  const DAY = 864e5;

  /* 첫 정답 기록: pid → 처음 맞힌 시각 */
  const FA = new WeakMap(), RT = new WeakMap();
  function firstAC(db) {
    const c = FA.get(db.subs); if (c && c.n === db.subs.length) return c.m;
    const m = new Map(); FA.set(db.subs, { n: db.subs.length, m });
    for (const s of db.subs) if (s.v === 'AC' && !m.has(s.pid)) m.set(s.pid, s.at);
    return m;
  }
  const byId = (db) => { const m = new Map(); db.problems.forEach((p) => m.set(p.id, p)); return m; };

  /* 클래스: [필요한 문제 수, 최소 난이도] — 관리자가 나중에 문제 목록으로 바꿀 수 있다 */
  const CLASSES = [
    { k: 1, need: 5, min: 1 }, { k: 2, need: 10, min: 4 }, { k: 3, need: 15, min: 7 }, { k: 4, need: 20, min: 10 },
    { k: 5, need: 25, min: 13 }, { k: 6, need: 25, min: 16 }, { k: 7, need: 25, min: 19 }, { k: 8, need: 25, min: 22 },
    { k: 9, need: 25, min: 25 }, { k: 10, need: 25, min: 28 },
  ];
  const CLASS_BONUS = [0, 25, 50, 100, 150, 200, 210, 220, 230, 240, 250];

  function classOf(lvs) {
    let cur = 0;
    const prog = CLASSES.map((c) => {
      const have = lvs.filter((l) => l >= c.min).length;
      return { ...c, have: Math.min(have, c.need), done: have >= c.need };
    });
    for (const c of prog) { if (c.done) cur = c.k; else break; }
    return { cls: cur, prog };
  }

  function rating(db) {
    const vn = Object.keys(db.votes || {}).length, c = RT.get(db.subs);
    if (c && c.p === db.problems && c.pn === db.problems.length && c.n === db.subs.length && c.v === vn) return c.r;
    const r = rating0(db); RT.set(db.subs, { p: db.problems, pn: db.problems.length, n: db.subs.length, v: vn, r }); return r;
  }
  function rating0(db) {
    const P = byId(db);
    const solved = [...firstAC(db).keys()].map((id) => P.get(id)).filter(Boolean);
    const lvs = solved.map((p) => p.lv).sort((a, b) => b - a);
    const top = lvs.slice(0, 200).reduce((s, l) => s + l, 0);
    const countBonus = Math.round(175 * (1 - Math.pow(0.995, solved.length)));
    const { cls } = classOf(lvs);
    const votes = Object.keys(db.votes || {}).length;
    const voteBonus = Math.round(25 * (1 - Math.pow(0.9, votes)));
    const total = top + countBonus + CLASS_BONUS[cls] + voteBonus;
    return { total, top, countBonus, classBonus: CLASS_BONUS[cls], voteBonus, solved: solved.length, cls };
  }

  /* 레이팅 경계: THRESH[lv-1]이 그 단계가 되는 최소 레이팅 (solved.ac보다 천천히 오르도록 넓혔다) */
  const BASE = [100, 200, 300, 400, 520, 660, 820, 1000, 1200, 1420, 1660, 1920, 2200, 2480, 2760, 3040, 3320, 3600, 3860, 4120, 4360, 4600, 4840, 5060, 5280, 5480, 5680, 5860, 6020, 6160];
  /*
   * 지금 있는 문제를 다 풀면 리만 I이 되도록 경계를 문제 구성에 맞춘다.
   * 위쪽 경계일수록 많이, 아래쪽은 거의 그대로 둔다. 어려운 문제가 늘면 경계도 BASE까지 올라간다.
   */
  const THRESH = BASE.slice();
  function fit(problems) {
    const lvs = problems.filter((p) => p.id < 90000 && (!p.status || p.status === 'approved')).map((p) => p.lv).sort((a, b) => b - a);
    if (lvs.length < 200) return;
    const max = lvs.slice(0, 200).reduce((s, l) => s + l, 0) + Math.round(175 * (1 - Math.pow(0.995, lvs.length))) + CLASS_BONUS[classOf(lvs).cls];
    const T = BASE[29], f = Math.min(1, (max * 0.97) / T);
    BASE.forEach((t, i) => { THRESH[i] = Math.round((t * (1 - ((1 - f) * t) / T)) / 10) * 10; });
  }
  /* 레이팅 → 사용자 티어. 50 미만은 아직 티어 없음 */
  function userTier(r) {
    let lv = 0;
    while (lv < 30 && r >= THRESH[lv]) lv++;
    const L = lv >= 1 ? M.levelOf(lv) : null;
    const next = lv < 30 ? M.levelOf(lv + 1) : null;
    const lo = lv ? THRESH[lv - 1] : 0, hi = lv < 30 ? THRESH[lv] : lo;
    return { lv, L, next, frac: lv >= 30 ? 1 : (r - lo) / (hi - lo), toNext: lv >= 30 ? 0 : hi - r };
  }

  /* 날짜 열쇠 (로컬 날짜) */
  const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const startOfDay = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

  /* 잔디: 최근 53주, 날마다 새로 푼 문제 수 */
  function grass(db, now = Date.now()) {
    const cnt = new Map();
    for (const t of firstAC(db).values()) { const k = dayKey(t); cnt.set(k, (cnt.get(k) || 0) + 1); }
    const today = startOfDay(now);
    const end = today + (6 - new Date(today).getDay()) * DAY; /* 이번 주 토요일 */
    const start = end - (53 * 7 - 1) * DAY;
    const days = [];
    for (let t = start; t <= end; t += DAY) {
      const k = dayKey(t);
      days.push({ k, n: cnt.get(k) || 0, future: t > today });
    }
    return days;
  }

  /* 스트릭: 새 문제를 하나 이상 푼 날이 이어진 일수 */
  function streak(db, now = Date.now()) {
    const set = new Set([...firstAC(db).values()].map(dayKey));
    let cur = 0;
    let t = startOfDay(now);
    if (!set.has(dayKey(t))) t -= DAY; /* 오늘 아직 안 풀었으면 어제부터 센다 */
    while (set.has(dayKey(t))) { cur++; t -= DAY; }
    const sorted = [...set].sort();
    let best = 0, run = 0, prev = null;
    for (const k of sorted) {
      const tt = new Date(k + 'T00:00:00').getTime();
      run = prev !== null && Math.round((tt - prev) / DAY) === 1 ? run + 1 : 1;
      best = Math.max(best, run);
      prev = tt;
    }
    return { cur, best, today: set.has(dayKey(now)), days: set.size };
  }

  /* 단원별 실력: 그 단원에서 푼 문제 상위 20개 점수 합 */
  function unitStats(db) {
    const P = byId(db);
    const solved = new Set(firstAC(db).keys());
    const tried = new Set(db.subs.map((s) => s.pid));
    const rows = [], at = new Map();
    db.problems.forEach((p) => new Set(p.units || []).forEach((u) => { const k = p.subject + '|' + u, a = at.get(k); if (a) a.push(p); else at.set(k, [p]); }));
    Object.entries(M.TAXO).forEach(([course, subs]) => Object.entries(subs).forEach(([subject, units]) => {
      units.forEach((unit) => {
        const ps = at.get(subject + '|' + unit) || [];
        const s = ps.filter((p) => solved.has(p.id));
        const lvs = s.map((p) => p.lv).sort((a, b) => b - a);
        rows.push({ course, subject, unit, total: ps.length, solved: s.length, tried: ps.filter((p) => tried.has(p.id)).length,
          score: lvs.slice(0, 20).reduce((a, b) => a + b, 0), best: lvs[0] || 0 });
      });
    }));
    return rows;
  }
  function subjectStats(db) {
    const P = byId(db);
    const solved = new Set(firstAC(db).keys());
    return M.SUBJECTS.map(({ course, subject }) => {
      const ps = db.problems.filter((p) => p.subject === subject);
      const lvs = ps.filter((p) => solved.has(p.id)).map((p) => p.lv).sort((a, b) => b - a);
      return { course, subject, total: ps.length, solved: lvs.length, score: lvs.slice(0, 50).reduce((a, b) => a + b, 0) };
    });
  }

  /* 추천: 시도했거나 문제가 있는 단원 중 실력이 낮은 단원에서, 내 티어 근처의 안 푼 문제 */
  function recommend(db, n = 5) {
    const solved = new Set(firstAC(db).keys());
    const myLv = Math.max(1, userTier(rating(db).total).lv);
    const units = unitStats(db).filter((u) => u.total > u.solved).sort((a, b) => (a.score - b.score) || (b.tried - a.tried));
    const out = [];
    const seen = new Set();
    for (const u of units) {
      const cand = db.problems.filter((p) => !solved.has(p.id) && !seen.has(p.id) && p.subject === u.subject && (p.units || []).includes(u.unit))
        .sort((a, b) => Math.abs(a.lv - (myLv + 1)) - Math.abs(b.lv - (myLv + 1)));
      if (cand[0]) { out.push({ p: cand[0], why: `${u.subject} · ${u.unit}` }); seen.add(cand[0].id); }
      if (out.length >= n) break;
    }
    return out;
  }

  /* 랜덤 디펜스: 범위 안의 안 푼 문제 하나 */
  function randomPick(db, lo, hi, subject) {
    const solved = new Set(firstAC(db).keys());
    const c = db.problems.filter((p) => !solved.has(p.id) && p.lv >= lo && p.lv <= hi && (!subject || p.subject === subject));
    return c.length ? c[Math.floor(Math.random() * c.length)] : null;
  }

  /* 업적 */
  function achievements(db) {
    const P = byId(db);
    const fa = firstAC(db);
    const solved = [...fa.keys()].map((id) => P.get(id)).filter(Boolean);
    const st = streak(db);
    const r = rating(db);
    const votes = Object.keys(db.votes || {}).length;
    const tierFirst = M.TIERS.map((t, i) => ({ id: 'tier-' + t.id, name: `${t.name} 입문`, desc: `${t.name} 티어 문제를 처음 해결`, got: solved.some((p) => Math.ceil(p.lv / 5) === i + 1), color: t.color, ink: t.ink, ring: t.ring }));
    const list = [
      { id: 'first', name: '첫 정답', desc: '문제를 처음 해결', got: solved.length >= 1 },
      { id: 'solve10', name: '열 문제', desc: '문제 10개 해결', got: solved.length >= 10 },
      { id: 'solve50', name: '오십 문제', desc: '문제 50개 해결', got: solved.length >= 50 },
      { id: 'solve100', name: '백 문제', desc: '문제 100개 해결', got: solved.length >= 100 },
      { id: 'streak7', name: '일주일 연속', desc: '7일 연속 해결', got: st.best >= 7 },
      { id: 'streak30', name: '한 달 연속', desc: '30일 연속 해결', got: st.best >= 30 },
      { id: 'streak100', name: '백 일 연속', desc: '100일 연속 해결', got: st.best >= 100 },
      { id: 'class1', name: '클래스 1', desc: '클래스 1 달성', got: r.cls >= 1 },
      { id: 'class5', name: '클래스 5', desc: '클래스 5 달성', got: r.cls >= 5 },
      { id: 'class10', name: '클래스 10', desc: '클래스 10 달성', got: r.cls >= 10 },
      { id: 'vote10', name: '난이도 기여자', desc: '난이도 의견 10개', got: votes >= 10 },
      { id: 'nowrong', name: '한 번에', desc: '오일러 이상 문제를 첫 제출에 해결', got: solved.some((p) => p.lv >= 16 && db.subs.find((s) => s.pid === p.id).v === 'AC') },
      { id: 'allc1', name: '공통수학1 완주', desc: '공통수학1 모든 단원에서 한 문제 이상', got: M.TAXO['고교']['공통수학1'].every((u) => solved.some((p) => p.subject === '공통수학1' && (p.units || []).includes(u))) },
      ...tierFirst,
    ];
    return list;
  }

  /* 내 난이도 의견 집계 (서버를 붙이면 모든 사람 의견의 평균이 된다) */
  function voteSummary(db, pid) {
    const v = (db.votes || {})[pid];
    const all = v ? [v] : [];
    if (!all.length) return null;
    const avg = all.reduce((s, x) => s + x.lv, 0) / all.length;
    return { n: all.length, avg, lv: Math.round(avg), mine: v };
  }

  g.MOJStats = { THRESH, fit, firstAC, rating, userTier, classOf, CLASSES, CLASS_BONUS, grass, streak, unitStats, subjectStats, recommend, randomPick, achievements, voteSummary, dayKey };
})(typeof window !== 'undefined' ? window : globalThis);
