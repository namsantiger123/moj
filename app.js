/* Mathmatics Online Judge 화면 로직: 저장소, 라우팅, 각 화면 */
{
  const M = window.MOJ;
  const J = window.MathJudge;
  const S = window.MOJStats;
  const view = document.getElementById('view');
  /* 수식 입력기는 무거워서 화면을 먼저 그린 뒤에 받는다 */
  let HAS_ML = !!window.MathfieldElement;
  const N = window.MOJNet || { online: false };
  const ONLINE = !!N.online;
  const ADMIN = () => !ONLINE || N.isAdmin();
  const LOGGED = () => !ONLINE || !!N.me;
  const setupML = () => {
    try {
      MathfieldElement.fontsDirectory = new URL('vendor/mathlive/fonts/', location.href).href;
      MathfieldElement.soundsDirectory = null;
      MathfieldElement.plonkSound = null;
      MathfieldElement.keypressSound = null;
    } catch (e) { /* 기본값 사용 */ }
  };
  if (HAS_ML) setupML();

  /* ───────── 공용 도구 ───────── */
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function tex(src, display) {
    if (!window.katex) return esc(src);
    try { return katex.renderToString(String(src), { displayMode: !!display, throwOnError: false, strict: 'ignore', macros: { '\\exponentialE': 'e', '\\imaginaryI': 'i', '\\differentialD': '\\mathrm{d}' } }); } catch (e) { return esc(src); }
  }
  /* 본문: $…$ 인라인 수식, $$…$$ 블록 수식, > 로 시작하는 줄은 조건 상자, **굵게** */
  function inline(s) {
    let out = '', i = 0;
    while (i < s.length) {
      if (s[i] === '$') {
        const dbl = s[i + 1] === '$';
        const close = s.indexOf(dbl ? '$$' : '$', i + (dbl ? 2 : 1));
        if (close > 0) { out += tex(s.slice(i + (dbl ? 2 : 1), close), dbl); i = close + (dbl ? 2 : 1); continue; }
      }
      out += esc(s[i]); i++;
    }
    return out.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  }
  /* 문제 본문(prob=true)에서는 (가)(나)·글머리 줄과 '다음 조건' 뒤 문단을 상자로, 수식만 있는 줄과 구간별 함수는 가운데로 */
  const CONDL = /^(\((가|나|다|라|마)\)|-\s|●)/, CONDE = /^\(([A-Da-d]|i{1,3}|iv|v)\)\s/;
  const MLINE = /^(\$[^$]+\$[,.\s]*)+$/, CENTER = '<div class="mline">';
  const mline = (ls) => `${CENTER}${ls.map((l) => inline(l.trim().replace(/\$([^$]+)\$/g, (m, t) => `$\\displaystyle ${t}$`))).join('<br>')}</div>`;
  function para(s, prob) {
    if (prob) {
      /* 구간별 함수는 한 줄로 떼어 가운데에. 뒤따르는 쉼표는 같이 옮긴다 */
      s = s.replace(/(^|[^$])\$(?!\$)([^$]*\\begin\{(?:cases|array)\}[^$]*)\$([,.]?)/g, (m, a, t, c) => `${a}$$${t}${c}$$`);
    }
    return s.split(/(\$\$[^$]+\$\$)/).map((x) => (/^\$\$/.test(x) ? inline(x) : x.replace(/^[ \n]+|[ \n]+$/g, '').split('\n').map(inline).join('<br>'))).join('');
  }
  function renderStmt(text, prob) {
    const blocks = String(text || '').replace(/\r/g, '').replace(/(<|&lt;)br\s*\/?(>|&gt;)/gi, '\n\n').replace(/(<|&lt;)\/?b(>|&gt;)/gi, '**').split(/\n{2,}/);
    const ja = /[\u3040-\u30ff]/.test(String(text)), out = []; let prev = '';
    const cond = (ls) => { const h = ls.map((l) => `<div class="cdl">${inline(l.replace(/^>\s?/, ''))}</div>`).join(''), z = out[out.length - 1]; if (z && z.k === 'c') z.h += h; else out.push({ k: 'c', h }); };
    const isC = (l) => l.startsWith('>') || (prob && !ja && (CONDL.test(l) || CONDE.test(l)));
    blocks.forEach((b) => {
      if (!b.trim()) return;
      const lines = b.split('\n'), before = prev; prev = b;
      /* 그림: 한 줄에 ![설명](fig/파일.png) 만 쓴다. 사이트 안 fig 폴더의 그림만 허용 */
      const fm = b.trim().match(/^!\[([^\]]*)\]\((fig\/[A-Za-z0-9_\-]+\.(?:png|svg|jpg|webp))\)$/);
      if (fm) { out.push({ h: `<figure class="fig"><img src="${fm[2]}" alt="${esc(fm[1] || '그림')}" loading="lazy"></figure>` }); return; }
      if (lines.every((l) => l.startsWith('>'))) { cond(lines); return; }
      if (prob && !b.includes('$$')) {
        if (lines.every((l) => MLINE.test(l.trim()))) { out.push({ h: mline(lines) }); return; }
        if (!ja && /(다음 (두 |세 |네 )?조건|the following (two |three )?conditions?)/.test(before) && !/^\(\d\)/.test(b) && !lines.some(isC) && !/구하시오|하자\.|Find |\bLet /.test(b)) { cond(lines); return; }
        const isM = (l) => MLINE.test(l.trim()) && /[=<>]|\\(le|ge|ne|sum|int|frac)/.test(l);
        if (lines.some(isC) || lines.some(isM)) {
          let buf = []; const flush = () => { if (buf.length) out.push({ h: `<p>${para(buf.join('\n'), prob)}</p>` }); buf = []; };
          lines.forEach((l) => { if (isC(l)) { flush(); cond([l]); } else if (isM(l)) { flush(); out.push({ h: mline([l]) }); } else buf.push(l); }); flush(); return;
        }
      }
      out.push({ h: `<p>${para(b, prob)}</p>` });
    });
    return out.map((x) => (x.k === 'c' ? `<div class="cond">${x.h}</div>` : x.h)).join('');
  }
  const fmtTime = (t) => { if (!t) return '관리자 자동'; const d = new Date(t); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
  function badge(lv, cls = '') {
    const L = M.levelOf(lv);
    return `<span class="tb ${cls}" style="--c:${L.tier.color};--k:${L.tier.ink};--r:${L.tier.ring || 'transparent'}" title="${esc(L.label)} · ${L.xp} XP">${esc(L.short)}</span>`;
  }
  function toast(msg) {
    const el = document.createElement('div');
    el.className = 'toast'; el.textContent = msg; el.setAttribute('role', 'status');
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }
  const VERDICT = { AC: '맞았습니다', WA: '틀렸습니다', FORMAT: '입력 형식 오류', FORM: '꼴이 다릅니다' };

  /* ───────── 저장소 (localStorage, 안 되면 메모리) ───────── */
  const SAMPLES = []; /* 온라인 판: 문제는 서버에서 받는다 */
  const SAMPLE_BOOKS = [];
  const SAMPLE_REV = 12;
  /* 기출 문제 은행 (bank.js). 예시 문제와 달리 '예시 지우기'로 지워지지 않는다 */
  const BANK = (window.MOJ_BANK || []).map((p) => Object.assign({ bank: true, created: Date.UTC(2026, 11, 19) + p.id }, p));
  const BANK_BOOKS = window.MOJ_BANK_BOOKS || [];
  const blank = () => ({ v: 1, problems: SAMPLES.concat(BANK).map((p) => JSON.parse(JSON.stringify(p))), subs: [], books: JSON.parse(JSON.stringify(SAMPLE_BOOKS.concat(BANK_BOOKS))), bankRev: window.MOJ_BANK_REV || 0,
    nextPid: 1012, nextSid: 1, nextBid: 3, sampleRev: SAMPLE_REV, profile: { name: '나' } });

  let db, storageOk = true;
  function load() {
    try {
      const raw = localStorage.getItem(M.SITE.storageKey);
      if (raw) { const d = JSON.parse(raw); if (d && Array.isArray(d.problems)) return d; }
    } catch (e) { storageOk = false; }
    return blank();
  }
  function save() {
    if (ONLINE || !storageOk) return;
    try { localStorage.setItem(M.SITE.storageKey, JSON.stringify(db)); } catch (e) { storageOk = false; toast('이 브라우저에는 기록을 저장할 수 없습니다.'); }
  }
  db = ONLINE ? { v: 1, problems: [], hidden: [], subs: [], books: [], votes: {}, profile: { name: '…' }, nextPid: 0, nextSid: 0, nextBid: 0 } : load();
  if (!ONLINE) S.fit(db.problems);
  /* 예시 문제 갱신: 이미 저장된 브라우저에도 새 예시를 반영한다. 직접 고친 문제(예시 표시가 없어진 문제)는 그대로 둔다 */
  if (!ONLINE && (db.sampleRev || 1) < SAMPLE_REV) {
    SAMPLES.forEach((sp) => {
      const cur = db.problems.find((x) => x.id === sp.id);
      if (!cur) db.problems.push(JSON.parse(JSON.stringify(sp)));
      else if (cur.sample) Object.assign(cur, JSON.parse(JSON.stringify(sp)));
    });
    db.books = db.books.filter((x) => !(x.id === 2 && x.title === '입력 연습'));
    SAMPLE_BOOKS.forEach((b) => { const cb = db.books.find((x) => x.id === b.id); if (!cb) db.books.push(JSON.parse(JSON.stringify(b))); else Object.assign(cb, { title: b.title, desc: b.desc, pids: b.pids.slice() }); });
    db.problems.sort((a, b) => a.id - b.id);
    db.nextPid = Math.max(db.nextPid || 0, ...db.problems.map((p) => p.id + 1));
    db.nextBid = Math.max(db.nextBid || 0, ...db.books.map((b) => b.id + 1));
    db.sampleRev = SAMPLE_REV;
    save();
  }
  /* 문제 은행 갱신: 새 문제는 넣고, 직접 고치지 않은 은행 문제는 새 내용으로 바꾼다 */
  if (!ONLINE && (db.bankRev || 0) < (window.MOJ_BANK_REV || 0)) {
    BANK.forEach((bp) => {
      const cur = db.problems.find((x) => x.id === bp.id);
      if (!cur) db.problems.push(JSON.parse(JSON.stringify(bp)));
      else if (cur.bank) Object.assign(cur, JSON.parse(JSON.stringify(bp)));
    });
    db.books = db.books.filter((x) => !x.bank || BANK_BOOKS.some((b) => b.id === x.id));
    BANK_BOOKS.forEach((b) => { const cur = db.books.find((x) => x.id === b.id); if (!cur) db.books.push(JSON.parse(JSON.stringify(b))); else if (cur.bank) Object.assign(cur, JSON.parse(JSON.stringify(b))); });
    db.problems.sort((a, b) => a.id - b.id);
    db.books.sort((a, b) => a.id - b.id);
    db.nextPid = Math.max(db.nextPid || 0, ...db.problems.map((p) => p.id + 1));
    db.nextBid = Math.max(db.nextBid || 0, ...db.books.map((b) => b.id + 1));
    db.bankRev = window.MOJ_BANK_REV;
    save();
  }

  /* ───────── 통계 ───────── */
  /* 문제·제출 색인: 목록이 바뀐 때만 다시 만든다 */
  const IX = {};
  const idx = (k, src, make) => { const c = IX[k]; if (c && c.src === src && c.n === src.length) return c.v; const v = make(src); IX[k] = { src, n: src.length, v }; return v; };
  const none = [];
  const byId = (id) => idx('p', db.problems, (l) => new Map(l.map((p) => [p.id, p]))).get(+id) || (db.hidden || none).find((p) => p.id === +id);
  const subIx = () => idx('s', db.subs, (l) => { const m = new Map(); for (const s of l) { const a = m.get(s.pid); if (a) a.push(s); else m.set(s.pid, [s]); } return m; });
  const subsOf = (pid) => subIx().get(pid) || none;
  const solvedSet = () => new Set(db.subs.filter((s) => s.v === 'AC').map((s) => s.pid));
  const triedSet = () => new Set(db.subs.map((s) => s.pid));
  const myXp = () => [...solvedSet()].reduce((s, id) => { const p = byId(id); return s + (p ? M.levelOf(p.lv).xp : 0); }, 0);
  function stateOf(pid) {
    const ss = subsOf(pid);
    if (!ss.length) return '';
    return ss.some((s) => s.v === 'AC') ? 'AC' : 'WA';
  }
  function rateOf(pid) {
    if (db.stats) { const g = db.stats.get(pid); return g && g.tries ? Math.round((100 * g.acs) / g.tries) + '%' : '–'; }
    const ss = subsOf(pid);
    if (!ss.length) return '–';
    return Math.round((100 * ss.filter((s) => s.v === 'AC').length) / ss.length) + '%';
  }

  async function logout() { await N.signOut(); await reload(); drawMe(); toast('로그아웃했습니다.'); location.hash = '#home'; }
  function drawMe() {
    const me = document.getElementById('me');
    const no = document.getElementById('nout'); if (no) { no.hidden = !(ONLINE && N.me); no.onclick = logout; }
    if (ONLINE && !N.me) { me.innerHTML = '<span class="btn sm">로그인</span>'; me.setAttribute('href', '#login'); me.setAttribute('aria-label', '로그인'); return; }
    me.setAttribute('href', '#profile');
    const r = S.rating(db), ut = S.userTier(r.total);
    me.innerHTML = `${ut.lv >= 1 ? badge(ut.lv) : '<span class="tb" style="--c:var(--soft);--k:var(--mute)">Unrated</span>'}<span class="bar" aria-hidden="true"><i style="width:${Math.round(ut.frac * 100)}%"></i></span><span>${r.total.toLocaleString()}</span>`;
    me.setAttribute('aria-label', `내 프로필 · 레이팅 ${r.total}`);
  }

  /* ───────── 수식 입력칸 ───────── */
  function mathField(value, onEnter) {
    if (HAS_ML) {
      const mf = new MathfieldElement();
      mf.value = value || '';
      mf.smartFence = true;
      mf.setAttribute('math-virtual-keyboard-policy', 'auto');
      mf.addEventListener('keydown', (e) => { if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter(); } });
      mf.getValue2 = () => mf.value;
      return mf;
    }
    const inp = document.createElement('input');
    inp.type = 'text'; inp.value = value || ''; inp.placeholder = 'LaTeX로 입력 (예: \\frac{1}{2})'; inp.setAttribute('data-raw-tex', '');
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter(); } });
    inp.getValue2 = () => inp.value;
    return inp;
  }

  /* ───────── 화면 수식 키패드 (휴대폰·태블릿용) ───────── */
  const TOUCH = matchMedia('(pointer: coarse)').matches;
  const KP = {
    '기본': [['7', '7'], ['8', '8'], ['9', '9'], ['분수', '\\frac{#@}{#?}', 'frac'], ['(', '('], [')', ')'],
      ['4', '4'], ['5', '5'], ['6', '6'], ['×', '\\cdot '], ['+', '+'], ['−', '-'],
      ['1', '1'], ['2', '2'], ['3', '3'], ['x²', '^{2}', 'sq'], ['xⁿ', '^{#0}', 'pow'], ['√', '\\sqrt{#0}', 'sqrt'],
      ['0', '0'], ['.', '.'], [',', ','], ['=', '='], ['π', '\\pi '], ['i', 'i']],
    '함수': [['sin', '\\sin '], ['cos', '\\cos '], ['tan', '\\tan '], ['ln', '\\ln '], ['log', '\\log_{#0}'], ['e', 'e'],
      ['ⁿ√', '\\sqrt[#0]{#?}', 'nrt'], ['|x|', '\\left|#0\\right|', 'abs'], ['∞', '\\infty '], ['°', '^{\\circ}'], ['!', '!'], ['θ', '\\theta '],
      ['<', '<'], ['>', '>'], ['≤', '\\le '], ['≥', '\\ge '], ['≠', '\\ne '], ['∪', '\\cup '],
      ['또는', '\\lor '], ['[ ]', '\\left[#0\\right]', 'br'], ['행렬', '\\begin{pmatrix}#0&#?\\\\#?&#?\\end{pmatrix}', 'mat'], ['없음', '\\text{없음}'], ['발산', '\\text{발산}'], ['모든 실수', '\\text{모든 실수}']],
    '문자': 'xyzntkabcmpqrs'.split('').map((c) => [c, c]).concat([['α', '\\alpha '], ['β', '\\beta '], ['λ', '\\lambda '], ['ω', '\\omega '], ['A', 'A'], ['B', 'B']]),
  };
  function attachKeypad(fields, after) {
    if (!HAS_ML || !fields.length) return;
    let cur = fields[0];
    fields.forEach((f) => f.addEventListener('focusin', () => { cur = f; }));
    const box = document.createElement('div');
    box.className = 'kpw';
    const open0 = TOUCH;
    box.innerHTML = `<div class="row kpbar"><button type="button" class="btn sm" data-kpt aria-expanded="${open0}">${open0 ? '키패드 접기' : '수식 키패드'}</button>${TOUCH ? '<button type="button" class="btn sm" data-abc>문자 키보드</button>' : ''}</div>
      <div class="kp" ${open0 ? '' : 'hidden'}><div class="kptabs" role="tablist">${Object.keys(KP).map((k, i) => `<button type="button" role="tab" aria-selected="${i === 0}" data-tab="${k}">${k}</button>`).join('')}</div>
      ${Object.entries(KP).map(([k, keys], i) => `<div class="kpg" data-g="${k}" ${i ? 'hidden' : ''}>${keys.map(([lab, src]) => `<button type="button" class="kk" data-ins="${esc(src)}">${esc(lab)}</button>`).join('')}</div>`).join('')}
      <div class="kpg kpnav"><button type="button" class="kk" data-cmd="moveToPreviousChar" aria-label="왼쪽">←</button><button type="button" class="kk" data-cmd="moveToNextChar" aria-label="오른쪽">→</button><button type="button" class="kk" data-cmd="moveToNextPlaceholder" aria-label="다음 칸">⇥</button><button type="button" class="kk" data-cmd="deleteBackward" aria-label="지우기">⌫</button><button type="button" class="kk" data-clear aria-label="모두 지우기">AC</button>${fields.length > 1 ? '<button type="button" class="kk" data-nextf>다음 답</button>' : ''}</div></div>`;
    after.appendChild(box);
    const kp = box.querySelector('.kp');
    /* 키패드가 열려 있으면 휴대폰 자체 키보드가 뜨지 않게 한다 */
    const quiet = (on) => fields.forEach((f) => {
      f.mathVirtualKeyboardPolicy = 'manual';
      const sink = f.shadowRoot && f.shadowRoot.querySelector('[part=keyboard-sink], textarea');
      if (sink) sink.setAttribute('inputmode', on ? 'none' : 'text');
    });
    requestAnimationFrame(() => quiet(TOUCH && !kp.hidden));
    box.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
    box.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.hasAttribute('data-kpt')) { kp.hidden = !kp.hidden; b.textContent = kp.hidden ? '수식 키패드' : '키패드 접기'; b.setAttribute('aria-expanded', !kp.hidden); quiet(TOUCH && !kp.hidden); return; }
      if (b.hasAttribute('data-abc')) { quiet(false); cur.focus(); return; }
      if (b.dataset.tab) { box.querySelectorAll('[data-tab]').forEach((t) => t.setAttribute('aria-selected', t === b)); box.querySelectorAll('[data-g]').forEach((g) => (g.hidden = g.dataset.g !== b.dataset.tab)); return; }
      if (b.hasAttribute('data-nextf')) { cur = fields[(fields.indexOf(cur) + 1) % fields.length]; cur.focus(); return; }
      if (b.hasAttribute('data-clear')) { cur.value = ''; cur.focus(); return; }
      if (b.dataset.cmd) { cur.executeCommand(b.dataset.cmd); cur.focus(); return; }
      if (b.dataset.ins != null) { cur.insert(b.dataset.ins, { selectionMode: 'placeholder', focus: true }); cur.focus(); }
    });
  }

  const TYPE_HELP = {
    value: ['값 하나를 입력합니다.', '3\\sqrt{2},\\ \\tfrac{7}{12},\\ 2+3i'],
    expr: ['식을 입력합니다. 전개하든 묶든 같은 식이면 정답입니다.', 'x^2+2x+1'],
    form: ['문제에서 요구한 꼴로 정리해서 입력합니다. 항과 인수의 순서는 상관없습니다.', '(x+1)^2'],
    set: ['답을 모두 쉼표로 나눠 입력합니다. 순서는 상관없습니다.', 'x=1,\\ 3'],
    tuple: ['순서쌍을 괄호 안에 입력합니다.', '(2,\\,-1)'],
    interval: ['구간이나 부등식으로 입력합니다. 여러 덩어리는 ∪ 로 잇거나 or 를 쳐서 잇습니다.', 'x<-1\\lor x>3'],
    equation: ['등호가 있는 방정식으로 입력합니다.', 'x^2+y^2=4'],
    matrix: ['아래 행렬 넣기 버튼으로 틀을 만든 뒤, Tab으로 칸을 옮겨 가며 입력합니다.', '\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}'],
  };
  const typeHelp = (t) => { const h = TYPE_HELP[t] || TYPE_HELP.value; return `${esc(h[0])} 예: ${tex(h[1])}`; };

  const noticePanel = () => (window.MOJExt ? MOJExt.noticePanelHtml() : '');
  /* 실시간으로 들어오는 문제: 직접 고치지 않은 문제만 바꾼다 */
  function upsertLive(list) {
    let n = 0;
    list.forEach((lp) => {
      const cur = byId(lp.id);
      const np = Object.assign(JSON.parse(JSON.stringify(lp)), { live: true, created: lp.created || Date.now() });
      if (!cur) { db.problems.push(np); n++; } else if (cur.live || cur.bank) { if (JSON.stringify(Object.assign({}, cur, { created: 0 })) !== JSON.stringify(Object.assign({}, np, { created: 0 }))) { Object.assign(cur, np, { created: cur.created }); n++; } }
    });
    if (!n) return;
    db.problems.sort((a, b) => a.id - b.id);
    db.nextPid = Math.max(db.nextPid || 0, ...db.problems.map((p) => p.id + 1));
    save();
  }

  /* ───────── 라우팅 ───────── */
  let query = '';
  const filt = { course: '', subject: '', tier: '', state: '' };
  const sortBy = { key: 'id', dir: 1 };
  /* ───────── 문제 언어: 한국어 / 영어(일본 본고사는 일본어 원문) ───────── */
  const TR_V = 35, UI_V = 3;
  /* LG: 사이트 전체 언어, LJ: 일본 본고사 문제만 따로 고른 언어(없으면 LG를 따른다) */
  let LG = 'ko', LJ = null; const lazy = {};
  try { LG = localStorage.getItem('moj-lang') === 'alt' ? 'alt' : 'ko'; LJ = localStorage.getItem('moj-jp'); } catch (e) {}
  const JP = (id) => id >= 20000 && id < 26000;
  const load1 = (src) => lazy[src] || (lazy[src] = new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = src;
    s.onload = () => ok(); s.onerror = () => { delete lazy[src]; s.remove(); no(new Error('번역을 불러오지 못했습니다. 잠시 뒤 다시 눌러 주세요.')); };
    document.head.appendChild(s);
  }));
  const loadTr = () => load1('tr.js?v=' + TR_V), loadUi = () => load1('i18n.js?v=' + UI_V);
  const lbs = () => document.querySelectorAll('#lbtn,.nlang');
  const uiLang = () => { lbs().forEach((b) => { b.textContent = LG === 'alt' ? '한국어' : 'English'; b.lang = LG === 'alt' ? 'ko' : 'en'; }); if (window.MOJ_I18N) MOJ_I18N[LG === 'alt' ? 'on' : 'off'](); };
  const T_ = (s) => (LG === 'alt' && window.MOJ_I18N ? MOJ_I18N.tr(s) : s);
  const hash = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) >>> 0; return h; };
  const fresh = (e, p) => e === p.tr || e.h === hash(p.statement || '');
  /* 서버 본문이 번역할 때와 조금 달라도 번역을 보인다. 많이 다르면 다른 문제로 본다 */
  const near = (e, p) => fresh(e, p) || Math.abs((p.statement || '').length - e.n) <= Math.max(60, e.n * 0.35);
  const lgOf = (p) => (JP(p.id) && LJ ? LJ : LG);
  const trBy = (p, lg) => { if (lg !== 'alt') return null; if (p.tr) return p.tr; const e = window.MOJ_TR && window.MOJ_TR[p.id]; return e && (e.j || near(e, p)) ? e : null; };
  const trOf = (p) => trBy(p, lgOf(p));
  const ptl = (p) => { const e = trBy(p, LG); return (e && e.t) || p.title; };
  const pst = (p) => { const e = trOf(p); return (e && (e.j || e.s)) || p.statement; };
  const ptx = (p, t = ptl(p)) => (window.MOJExt && MOJExt.title ? MOJExt.title(Object.assign({}, p, { title: t })) : t);
  const langSw = (alt, p) => { const lg = p ? lgOf(p) : LG; return `<span class="langsw" role="group" aria-label="문제 언어"><button type="button" data-lg="ko" aria-pressed="${lg === 'ko'}">한국어</button><button type="button" data-lg="alt" aria-pressed="${lg === 'alt'}">${alt}</button></span>`; };
  const keepLg = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} };
  async function setLang(lg) {
    try { if (lg === 'alt') await Promise.all([loadUi(), loadTr()]); } catch (e) { toast(e.message); return; }
    LG = lg; LJ = null; keepLg('moj-lang', lg); keepLg('moj-jp', null); uiLang();
  }
  async function bootLang() {
    if (LG === 'alt') await Promise.all([loadUi(), loadTr()]).catch(() => {});
    uiLang();
    lbs().forEach((b) => b.addEventListener('click', async () => { await setLang(LG === 'alt' ? 'ko' : 'alt'); menu(false); route(true); }));
  }
  function bindLang(redraw, p) {
    const bs = view.querySelectorAll('.langsw button'), jp = p && JP(p.id);
    const paint = () => { const lg = p ? lgOf(p) : LG; bs.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lg === lg))); redraw(); };
    bs.forEach((b) => b.addEventListener('click', async () => {
      if (!jp) { await setLang(b.dataset.lg); if (b.isConnected) paint(); return; }
      try { if (b.dataset.lg === 'alt') await loadTr(); } catch (e) { toast(e.message); return; }
      LJ = b.dataset.lg; keepLg('moj-jp', LJ); if (b.isConnected) paint();
    }));
    if (p && lgOf(p) === 'alt' && !window.MOJ_TR) loadTr().then(() => { if (!bs[0] || bs[0].isConnected) paint(); }).catch(() => {});
  }
  function drawStmt(p) {
    const box = document.getElementById('pstmt'), e = trOf(p); if (!box) return;
    view.querySelector('.ptitle').innerHTML = inline(ptx(p, (e && e.t) || p.title));
    box.lang = e ? (e.j ? 'ja' : 'en') : 'ko';
    const orig = (sum) => `<details><summary>${T_(sum)}</summary>${renderStmt(p.statement, true)}</details>`;
    box.innerHTML = e && e.j ? `${renderStmt(e.j, true)}<div lang="ko" class="janote"><p class="small muted">${T_(e.m ? '시험지 문제를 이 사이트의 답 형식에 맞게 고친 글입니다.' : '시험지 원문입니다.')}</p>${orig('한국어 문제 보기')}</div>`
      : e ? renderStmt(e.s, true) + (fresh(e, p) ? '' : `<div class="janote">${orig('한국어 문제 보기')}</div>`)
        : (lgOf(p) === 'alt' && window.MOJ_TR ? `<p class="small muted">${T_('이 문제는 아직 번역이 없어 한국어로 보여 드립니다.')}</p>` : '') + renderStmt(p.statement, true);
    view.querySelectorAll('#slots .lab').forEach((x, i) => { x.innerHTML = inline((e && e.l && e.l[i]) || p.parts[i].label || ''); });
  }
  function route(keep) {
    const h = (location.hash || '#home').slice(1);
    if (h.startsWith('dm/') && window.MOJExt) { MOJExt.arena(); document.querySelectorAll('header nav a').forEach((a) => a.classList.toggle('on', a.dataset.nav === 'friends')); drawMe(); if (keep !== true) window.scrollTo(0, 0); MOJExt.views.dm(decodeURIComponent(h.slice(3))); return; }
    if (h.startsWith('u/')) { drawMe(); if (keep !== true) window.scrollTo(0, 0); viewUser(decodeURIComponent(h.slice(2))); return; }
    if (window.MOJExt && MOJExt.arena) MOJExt.arena();
    const [name, arg] = [h.replace(/-\d+$/, ''), (h.match(/-(\d+)$/) || [])[1]];
    document.querySelectorAll('header nav a').forEach((a) => a.classList.toggle('on', a.dataset.nav === name || (name === 'p' && a.dataset.nav === 'problems') || (name === 'book' && a.dataset.nav === 'books') || (name === 'edit' && a.dataset.nav === 'new') || ((name === 'post' || name === 'write') && a.dataset.nav === 'board') || (name === 'contest' && a.dataset.nav === 'contests') || (name === 'group' && a.dataset.nav === 'groups')));
    drawMe();
    if (keep !== true) window.scrollTo(0, 0);
    const EV = (window.MOJExt && MOJExt.views) || {};
    if (EV[name]) { EV[name](arg); return; }
    const V = { home: viewHome, problems: viewProblems, p: () => viewProblem(arg), status: viewStatus, wrong: viewWrong, rank: viewRank, books: viewBooks, book: () => viewBook(arg), bookedit: () => viewBookEdit(arg), tiers: viewTiers, profile: viewProfile, new: () => viewEdit(null), edit: () => viewEdit(arg), data: viewData, login: viewLogin, review: viewReview, account: viewAccount, sync: viewSync };
    (V[name] || viewHome)();
    if (name === 'p' && window.MOJExt && MOJExt.arena) MOJExt.arena();
    /* 좁은 화면에서는 잔디를 최근 날짜 쪽으로 넘겨 둔다 */
    requestAnimationFrame(() => document.querySelectorAll('.grass').forEach((g) => { const sc = g.parentElement; sc.scrollLeft = sc.scrollWidth; }));
  }
  addEventListener('hashchange', route);
  const head = document.querySelector('header'), mbtn = document.getElementById('mbtn');
  const menu = (on) => { head.classList.toggle('open', on); mbtn.setAttribute('aria-expanded', on); };
  mbtn.addEventListener('click', () => menu(!head.classList.contains('open')));
  addEventListener('hashchange', () => menu(false));
  document.querySelector('header nav').addEventListener('click', (e) => { if (e.target.closest('a')) menu(false); });
  document.addEventListener('click', (e) => { if (!head.contains(e.target)) menu(false); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && head.classList.contains('open')) { menu(false); mbtn.focus(); } });
  document.getElementById('hs').addEventListener('submit', (e) => {
    e.preventDefault(); menu(false);
    const q = document.getElementById('hq').value.trim();
    if (/^\d+$/.test(q) && byId(q)) { location.hash = '#p-' + q; return; }
    query = q; if (location.hash === '#problems') viewProblems(); else location.hash = '#problems';
  });

  /* ───────── 홈 ───────── */
  /* 정렬 기준: 열 이름 → 비교에 쓸 값 */
  const SORT_KEYS = {
    id: { name: '번호', val: (p) => p.id },
    lv: { name: '티어', val: (p) => p.lv * 100000 + p.id },
    title: { name: '제목', val: (p) => p.title },
    subject: { name: '과목', val: (p) => (p.subject || '') + ' ' + String(p.id).padStart(6, '0') },
    rate: { name: '정답 비율', val: (p) => { if (db.stats) { const g = db.stats.get(p.id); return g && g.tries ? g.acs / g.tries : -1; } const ss = subsOf(p.id); return ss.length ? ss.filter((x) => x.v === 'AC').length / ss.length : -1; } },
    tried: { name: '제출 수', val: (p) => subsOf(p.id).length },
    new: { name: '추가된 순서', val: (p) => p.created || 0 },
  };
  function sortList(list, key, dir) {
    const f = (SORT_KEYS[key] || SORT_KEYS.id).val;
    return list.slice().sort((a, b) => {
      const x = f(a), y = f(b);
      const c = typeof x === 'string' ? x.localeCompare(y, 'ko') : x - y;
      return (c || a.id - b.id) * dir;
    });
  }
  /* 제목 아래에 붙는 단원 키워드(과목 제외). 누르면 그 단원으로 검색한다 */
  function kws(p) {
    const u = [...new Set(p.units || [])].filter((x) => x && x !== p.subject);
    return u.length ? `<div class="kws">${u.map((x) => `<button type="button" class="kw" data-kw="${esc(x)}">${esc(x)}</button>`).join('')}</div>` : '';
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-kw]'); if (!b) return;
    query = b.dataset.kw; filt.course = ''; filt.subject = ''; filt.tier = ''; filt.state = '';
    if (location.hash === '#problems') { viewProblems(); window.scrollTo(0, 0); } else location.hash = '#problems';
  });
  function problemRows(list, sort) {
    if (!list.length) return '<div class="empty">아직 문제가 없습니다. <a href="#new">문제 만들기</a>에서 첫 문제를 올려 보세요.</div>';
    const th = (k, label) => {
      if (!sort) return `<th>${label}</th>`;
      const on = sort.key === k;
      return `<th aria-sort="${on ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none'}"><button type="button" class="thb ${on ? 'on' : ''}" data-sort="${k}">${label}${on ? (sort.dir > 0 ? ' ▲' : ' ▼') : ''}</button></th>`;
    };
    return `<div class="scroll"><table class="ptable"><thead><tr>${th('id', '번호')}${th('lv', '티어')}${th('title', '제목')}${th('subject', '과목')}${th('rate', '정답 비율')}</tr></thead><tbody>${list.map((p) => {
      const st = stateOf(p.id);
      return `<tr><td class="n">${p.id}</td><td>${badge(p.lv)}</td><td class="tt"><a href="#p-${p.id}">${inline(ptl(p))}</a>${st ? `&nbsp;<span class="st ${st}">${st === 'AC' ? '✓' : '✗'}</span>` : ''}${kws(p)}</td><td class="muted sj">${esc(p.subject || '')}</td><td class="muted rt">${rateOf(p.id)}</td></tr>`;
    }).join('')}</tbody></table></div>`;
  }

  function grassHtml(days, small) {
    const lvl = (n) => (n === 0 ? 0 : n === 1 ? 1 : n <= 3 ? 2 : n <= 5 ? 3 : 4);
    return `<div class="grass ${small ? 'sm' : ''}" role="img" aria-label="최근 1년 동안 날마다 푼 문제 수">${days.map((d) => `<i class="g${d.future ? 'x' : lvl(d.n)}" title="${d.k} · ${d.n}문제"></i>`).join('')}</div>`;
  }
  function tierChip(lv, cls = '') {
    if (lv < 1) return `<span class="tb ${cls}" style="--c:var(--soft);--k:var(--mute)">Unrated</span>`;
    return badge(lv, cls);
  }

  /* 오늘 풀어 볼 문제: 날마다 정해진 차례로 고른다. 풀거나 넘기면 그다음 문제가 나온다 */
  const dayNo = () => { const d = new Date(); return Math.floor((d.getTime() - d.getTimezoneOffset() * 6e4) / 864e5); };
  const skips = () => { try { const x = JSON.parse(localStorage.getItem('moj-skip')); return x && x.d === dayNo() ? x.ids : []; } catch (e) { return []; } };
  function pickToday(solved, lv) {
    const day = dayNo(), t0 = new Date(); t0.setHours(0, 0, 0, 0);
    const now = new Set(db.subs.filter((s) => s.v === 'AC' && s.at >= +t0).map((s) => s.pid)), skip = new Set(skips());
    let pool = db.problems.filter((p) => !solved.has(p.id)); const allDone = !pool.length && db.problems.length > 0;
    if (allDone) pool = db.problems.filter((p) => !now.has(p.id));
    const fit = pool.filter((p) => (allDone ? p.lv >= 16 : lv < 1 ? p.lv <= 5 : p.lv >= lv - 5 && p.lv <= lv + 3)); if (fit.length > skip.size) pool = fit;
    const left = pool.filter((p) => !skip.has(p.id)); if (left.length) pool = left;
    const key = (p) => { let h = (p.id * 2654435761 + day * 40503) >>> 0; h ^= h >>> 15; h = Math.imul(h, 2246822519) >>> 0; h ^= h >>> 13; return h >>> 0; };
    let today = null, best = Infinity; for (const p of pool) { const k = key(p); if (k < best) { best = k; today = p; } }
    return { today, done: now.size, allDone };
  }
  document.addEventListener('click', (e) => {
    if (!e.target.closest || !e.target.closest('#tskip')) return;
    const id = +e.target.closest('#tskip').dataset.id; try { localStorage.setItem('moj-skip', JSON.stringify({ d: dayNo(), ids: skips().concat(id) })); } catch (er) { /* 저장 불가 */ }
    viewHome();
  });
  function viewHome() {
    const solved = solvedSet();
    const r = S.rating(db), ut = S.userTier(r.total), st = S.streak(db);
    const { today, done, allDone } = pickToday(solved, ut.lv);
    const recs = S.recommend(db, 5);
    const recent = [...db.problems].sort((a, b) => (b.created || 0) - (a.created || 0) || b.id - a.id).slice(0, 6);
    const counts = M.TIERS.map((t, i) => db.problems.filter((p) => Math.ceil(p.lv / 5) === i + 1).length);
    const maxC = Math.max(1, ...counts);
    view.innerHTML = `
      <section class="hero">
        <div class="today">
          ${today ? `<span class="k">${allDone ? '다시 풀어 볼 문제' : done ? '다음으로 풀어 볼 문제' : '오늘 풀어 볼 문제'} · ${today.id}번</span>
          <div class="row">${badge(today.lv)}<span class="small" style="opacity:.8">${esc(today.subject || '')}</span></div>
          <h2>${inline(ptl(today))}</h2>
          <div class="stmt">${renderStmt(pst(today), true)}</div>
          <div class="row"><a class="btn pri" href="#p-${today.id}">풀러 가기</a><button class="btn tskip" type="button" id="tskip" data-id="${today.id}">다른 문제</button></div>` : `<span class="k">오늘 풀어 볼 문제</span><h2>아직 문제가 없습니다</h2><a class="btn pri" href="#new">문제 만들기</a>`}
        </div>
        <a class="panel mecard" href="#profile" style="text-decoration:none">
          <div class="row" style="justify-content:space-between"><b style="font-size:18px">${esc(db.profile.name)}</b><span class="small muted">프로필 보기</span></div>
          <div class="row">${tierChip(ut.lv, 'lg')}<span class="big">${r.total.toLocaleString()}</span><span class="muted">레이팅</span></div>
          <div><div class="pbar" style="--c:${ut.L ? ut.L.tier.color : 'var(--ink)'}"><i style="width:${Math.round(ut.frac * 100)}%"></i></div>
          <p class="note">${ut.next ? `${esc(ut.next.label)}까지 ${ut.toNext}` : '최고 단계입니다'}</p></div>
          <div class="stats"><div><b>${r.solved}</b><span>푼 문제</span></div><div><b>${r.cls ? 'Class ' + r.cls : '–'}</b><span>클래스</span></div><div><b>${st.cur}일</b><span>스트릭${st.today ? '' : ' · 오늘 아직'}</span></div></div>
        </a>
      </section>
      <section class="panel" style="margin-bottom:20px"><div class="ph"><h2>풀이 기록</h2><span class="small muted">최근 1년 · 최장 스트릭 ${st.best}일</span></div><div class="scroll">${grassHtml(S.grass(db), true)}</div></section>
      <section class="cols">
        <div class="grid">
          <div class="panel"><div class="ph"><h2>추천 문제</h2><span class="small muted">약한 단원에서 내 티어 근처로 골랐습니다</span></div>
            ${recs.length ? `<div class="scroll"><table class="stack ln l-rec"><tbody>${recs.map(({ p, why }) => `<tr><td class="n">${p.id}</td><td>${badge(p.lv)}</td><td><a href="#p-${p.id}">${inline(ptl(p))}</a></td><td class="muted small">${esc(why)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">추천할 문제가 없습니다. 모두 풀었거나 문제가 아직 적습니다.</div>'}
          </div>
          <div class="panel"><div class="ph"><h2>새로 올라온 문제</h2><a href="#problems">모두 보기 (${db.problems.length})</a></div>${problemRows(recent)}</div>
        </div>
        <div class="side">
          ${noticePanel()}
          <div class="panel"><div class="ph"><h2>티어별 문제 수</h2></div>
            <div class="dist">${M.TIERS.map((t, i) => `<div class="r"><span class="tb" style="--c:${t.color};--k:${t.ink};--r:${t.ring || 'transparent'}">${t.name}</span><div class="pbar" style="--c:${t.color}"><i style="width:${(100 * counts[i]) / maxC}%"></i></div><em>${counts[i]}</em></div>`).join('')}</div>
          </div>
          <div class="panel"><div class="ph"><h2>문제집</h2><a href="#books">모두 보기</a></div>
            ${db.books.length ? db.books.slice(0, 4).map((b) => { const n = b.pids.filter((id) => solved.has(id)).length; return `<p style="margin:0 0 12px"><a href="#book-${b.id}"><b>${esc(b.title)}</b></a><br><span class="small muted">${n} / ${b.pids.length} 문제</span></p>`; }).join('') : '<p class="muted small">아직 문제집이 없습니다.</p>'}
          </div>
        </div>
      </section>`;
  }

  /* ───────── 문제 목록 ───────── */
  const PAGE = 100; let shown = PAGE, shownKey = '';
  function viewProblems() {
    const subjects = M.SUBJECTS.filter((s) => !filt.course || s.course === filt.course);
    view.innerHTML = `
      <div class="ph"><h1 class="pt">문제</h1>${langSw('English')}</div><p class="sub">전체 ${db.problems.length}문제</p>
      <div class="filters">
        <input type="search" id="fq" placeholder="번호, 제목, 단원 검색" value="${esc(query)}" aria-label="검색">
        <select id="fc" aria-label="과정"><option value="">모든 과정</option>${Object.keys(M.TAXO).map((c) => `<option ${filt.course === c ? 'selected' : ''}>${c}</option>`).join('')}</select>
        <select id="fs" aria-label="과목"><option value="">모든 과목</option>${subjects.map((s) => `<option ${filt.subject === s.subject ? 'selected' : ''}>${esc(s.subject)}</option>`).join('')}</select>
        <select id="ft" aria-label="티어"><option value="">모든 티어</option>${M.TIERS.map((t, i) => `<option value="${i + 1}" ${filt.tier == i + 1 ? 'selected' : ''}>${t.name}</option>`).join('')}</select>
        <select id="fx" aria-label="풀이 상태"><option value="">전체</option><option value="AC" ${filt.state === 'AC' ? 'selected' : ''}>맞힌 문제</option><option value="WA" ${filt.state === 'WA' ? 'selected' : ''}>틀린 문제</option><option value="none" ${filt.state === 'none' ? 'selected' : ''}>안 푼 문제</option></select>
        <select id="fo" aria-label="정렬">${[['id', 1, '번호 작은 순'], ['id', -1, '번호 큰 순'], ['lv', 1, '쉬운 문제부터'], ['lv', -1, '어려운 문제부터'], ['rate', -1, '정답 비율 높은 순'], ['rate', 1, '정답 비율 낮은 순'], ['tried', -1, '제출 많은 순'], ['new', -1, '최근 추가 순'], ['title', 1, '제목 가나다순'], ['subject', 1, '과목별']].map(([k, d, n]) => `<option value="${k}:${d}" ${sortBy.key === k && sortBy.dir === d ? 'selected' : ''}>${n}</option>`).join('')}</select>
      </div>
      <div class="panel" id="plist"></div>`;
    const draw = () => {
      const q = query.toLowerCase();
      const list = db.problems.filter((p) => {
        if (q && !(String(p.id).includes(q) || p.title.toLowerCase().includes(q) || ptl(p).toLowerCase().includes(q) || (p.units || []).some((u) => (u + ' ' + T_(u)).toLowerCase().includes(q)) || (p.subject + ' ' + T_(p.subject || '')).toLowerCase().includes(q))) return false;
        if (filt.course && M.courseOf(p.subject) !== filt.course) return false;
        if (filt.subject && p.subject !== filt.subject) return false;
        if (filt.tier && Math.ceil(p.lv / 5) !== +filt.tier) return false;
        const st = stateOf(p.id);
        if (filt.state === 'AC' && st !== 'AC') return false;
        if (filt.state === 'WA' && st !== 'WA') return false;
        if (filt.state === 'none' && st) return false;
        return true;
      });
      const sorted = sortList(list, sortBy.key, sortBy.dir), key = JSON.stringify([query, filt, sortBy]);
      if (key !== shownKey) { shownKey = key; shown = PAGE; }
      document.getElementById('plist').innerHTML = list.length || !db.problems.length ? `<p class="small muted" style="margin:0 0 8px">${list.length}문제 · ${SORT_KEYS[sortBy.key].name} ${sortBy.dir > 0 ? '오름차순' : '내림차순'}</p>` + problemRows(sorted.slice(0, shown), sortBy) + (sorted.length > shown ? `<button class="btn pmore" type="button" id="pmore">더 보기 (${shown} / ${sorted.length})</button>` : '') : '<div class="empty">조건에 맞는 문제가 없습니다.</div>';
      const pm = document.getElementById('pmore'); if (pm) pm.addEventListener('click', () => { shown += PAGE; draw(); });
      document.querySelectorAll('#plist [data-sort]').forEach((b) => b.addEventListener('click', () => {
        const k = b.dataset.sort;
        if (sortBy.key === k) sortBy.dir = -sortBy.dir; else { sortBy.key = k; sortBy.dir = k === 'rate' ? -1 : 1; }
        const o = document.getElementById('fo'); if (o) o.value = `${sortBy.key}:${sortBy.dir}`;
        draw();
        const again = document.querySelector(`#plist [data-sort="${k}"]`); if (again) again.focus();
      }));
    };
    draw();
    document.getElementById('fq').addEventListener('input', (e) => { query = e.target.value; draw(); });
    bindLang(() => draw());
    document.getElementById('fc').addEventListener('change', (e) => { filt.course = e.target.value; filt.subject = ''; viewProblems(); });
    document.getElementById('fs').addEventListener('change', (e) => { filt.subject = e.target.value; draw(); });
    document.getElementById('ft').addEventListener('change', (e) => { filt.tier = e.target.value; draw(); });
    document.getElementById('fx').addEventListener('change', (e) => { filt.state = e.target.value; draw(); });
    document.getElementById('fo').addEventListener('change', (e) => { const [k, d] = e.target.value.split(':'); sortBy.key = k; sortBy.dir = +d; draw(); });
  }

  /* ───────── 문제 풀기 ───────── */
  function ansHtml(a) {
    if (a && a.auto) return '<span class="muted small">자동 정답 처리</span>';
    if (Array.isArray(a)) return a.map((x, i) => `(${i + 1}) ${tex(x)}`).join('&nbsp;&nbsp;');
    return tex(a);
  }
  function viewProblem(id) {
    const p = byId(id);
    if (!p) { view.innerHTML = '<div class="panel empty">없는 문제입니다. <a href="#problems">문제 목록</a></div>'; return; }
    const L = M.levelOf(p.lv);
    const multi = p.type === 'multi';
    const parts = multi ? p.parts : [{ label: '', type: p.type }];
    view.innerHTML = `
      <div class="cols">
        <article class="panel">
          ${window.MOJExt ? MOJExt.banner(p) : ''}
          <div class="phead"><span class="id">${p.id}번</span>${badge(p.lv)}${langSw(JP(p.id) ? '日本語' : 'English', p)}${ONLINE && N.me ? '<button class="btn sm pshare" type="button" id="pshare">공유</button>' : ''}</div>
          <h1 class="ptitle">${inline(ptx(p))}</h1>
          ${(() => { let t = 0, a = 0; if (db.stats) { const g = db.stats.get(p.id); if (g) { t = g.tries || 0; a = g.acs || 0; } } else { const ss = subsOf(p.id); t = ss.length; a = ss.filter((s) => s.v === 'AC').length; }
            return `<div class="scroll"><table class="pinfo"><thead><tr><th>난이도</th><th>유형</th><th>제출</th><th>정답</th><th>정답 비율</th><th>태그</th></tr></thead><tbody><tr><td>${badge(p.lv)} ${L.xp} XP</td><td>${esc(J.TYPES[p.type] ? J.TYPES[p.type].name : '값')}</td><td>${t}</td><td>${a}</td><td>${t ? Math.round(100 * a / t) + '%' : '–'}</td><td>${[p.subject].concat(p.units || []).filter(Boolean).map((u) => `<span class="chip">${esc(u)}</span>`).join(' ')}</td></tr></tbody></table></div>`; })()}
          <div class="stmt" id="pstmt"></div>
          <section class="ans" aria-label="답 입력">
            <h3>답</h3>
            <div id="slots"></div>
            <div class="row"><button class="btn pri" id="go">제출 (Enter)</button><span class="small muted">${HAS_ML ? '수식 칸에서 / 를 누르면 분수, ^ 는 지수, sqrt 는 루트가 됩니다.' : '수식 입력기를 불러오지 못해 LaTeX로 입력합니다.'}</span></div>
            <div id="result" aria-live="polite"></div>
          </section>
          <div id="sol"></div>
        </article>
        <aside class="side">
          ${((h) => (h.trim() ? `<div class="panel pside">${h}</div>` : ''))(`${p.status && p.status !== 'approved' ? `<p class="note"><b>${p.status === 'pending' ? '승인 대기 중' : '반려됨'}</b>${p.note ? ' · ' + esc(p.note) : ''}</p>` : ''}${ADMIN() ? `<p class="note"><a href="#edit-${p.id}">이 문제 고치기</a></p>${ONLINE ? `<div class="row" style="align-items:center;margin-top:6px"><label class="small muted" for="lvsel">난이도 바꾸기</label><select id="lvsel">${M.LEVELS.map((L, i) => `<option value="${i + 1}" ${p.lv === i + 1 ? 'selected' : ''}>${esc(L.label)}</option>`).join('')}</select><button class="btn sm" id="lvsave">저장</button></div>` : ''}` : ''}${rubricHtml(p)}`)}
          <div class="panel" id="pboard"></div>
          <div class="panel"><div class="ph"><h2>난이도 기여</h2></div><div id="vote"></div></div>
          <div class="panel"><div class="ph"><h2>내 제출</h2></div><div id="mine"></div></div>
        </aside>
      </div>`;
    drawStmt(p);
    bindLang(() => { drawStmt(p); drawSol(); }, p);
    bindRubric(p);
    const ps = document.getElementById('pshare'); if (ps) ps.addEventListener('click', () => MOJExt.shareProblem(p));
    const slots = document.getElementById('slots');
    const fields = parts.map((part, i) => {
      const wrap = document.createElement('div');
      wrap.className = 'slot';
      wrap.innerHTML = `${part.label ? `<span class="lab">${inline(part.label)}</span>` : ''}<span class="typehint">${typeHelp(part.type)}</span>`;
      const f = mathField('', submit);
      f.setAttribute('aria-label', part.label ? `${part.label} 답` : '답');
      wrap.insertBefore(f, wrap.lastChild);
      if (part.type === 'matrix' && HAS_ML) {
        const mb = document.createElement('div');
        mb.className = 'row';
        [['2×2', '\\begin{pmatrix}#0&#?\\\\#?&#?\\end{pmatrix}'], ['3×3', '\\begin{pmatrix}#0&#?&#?\\\\#?&#?&#?\\\\#?&#?&#?\\end{pmatrix}'], ['2×1', '\\begin{pmatrix}#0\\\\#?\\end{pmatrix}']].forEach(([lab, src]) => {
          const b = document.createElement('button');
          b.type = 'button'; b.className = 'btn sm'; b.textContent = lab + ' 행렬 넣기';
          b.addEventListener('click', () => { f.focus(); f.insert(src, { selectionMode: 'placeholder' }); });
          mb.appendChild(b);
        });
        wrap.appendChild(mb);
      }
      slots.appendChild(wrap);
      return f;
    });
    function drawMine() {
      const arena = window.MOJExt && MOJExt.inArena && MOJExt.inArena();
      const ss = subsOf(p.id).filter((s) => !(arena && s.ans && s.ans.auto)).reverse();
      document.getElementById('mine').innerHTML = ss.length ? `<table><tbody>${ss.slice(0, 10).map((s) => `<tr><td><span class="st ${s.v}">${VERDICT[s.v]}</span><br><span class="small muted">${fmtTime(s.at)}</span></td><td>${ansHtml(s.ans)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted small" style="margin:0">아직 제출하지 않았습니다.</p>';
    }
    /* 해설: 한국어 뒤에 <!--en--> 로 영어 해설이 붙어 있다 */
    const solOf = (q) => { const [ko, en] = (q.solution || '').split('<!--en-->'); return (lgOf(q) === 'alt' && en ? en : ko).trim(); };
    function drawSol() {
      const ok = stateOf(p.id) === 'AC';
      if (ONLINE && ok && !p.hasSecret) {
        N.solution(p.id).then((sec) => { if (sec) { N.merge(p, sec); drawSol(); } }).catch(() => {});
        return;
      }
      const te = trOf(p), lab = (x, i) => (te && te.l && te.l[i]) || x.label || '';
      document.getElementById('sol').innerHTML = ok && (p.solution || p.answers) ? `<details class="sol" style="margin-top:20px"><summary>${T_('정답과 해설 보기')}</summary><div class="stmt" style="margin-top:12px"><p><b>${T_('정답')}</b> ${multi ? p.parts.map((x, i) => `${inline(lab(x, i))} ${x.answers.map((a) => tex(a)).join(', ')}`).join('<br>') : p.answers.map((a) => tex(a)).join(` ${T_('또는')} `)}</p>${renderStmt(solOf(p))}</div></details>` : '';
    }
    let busy = false;
    async function submit() {
      if (busy) return;
      if (ONLINE && !N.me) { document.getElementById('result').innerHTML = '<div class="verdict FORMAT"><b>로그인이 필요합니다</b><small><a href="#login">로그인하거나 가입</a>한 뒤 제출할 수 있습니다.</small></div>'; return; }
      const vals = fields.map((f) => f.getValue2().trim());
      const empty = vals.findIndex((v) => !v);
      if (empty >= 0) {
        document.getElementById('result').innerHTML = `<div class="verdict FORMAT"><b>빈 칸이 있습니다</b><small>${multi ? esc(parts[empty].label) + ' 칸을' : '답을'} 입력한 뒤 제출하세요.</small></div>`;
        fields[empty].focus();
        return;
      }
      const before = S.rating(db).total;
      const first = stateOf(p.id) !== 'AC';
      const ans = multi ? vals : vals[0];
      let r, s;
      if (ONLINE) {
        const go = document.getElementById('go');
        busy = true; go.disabled = true; go.textContent = '채점 중…';
        try {
          const x = await N.submit(p.id, ans);
          r = { verdict: x.verdict, message: x.message, parts: x.parts };
          s = { id: x.id, pid: p.id, ans, v: x.verdict, at: x.at }; N.note(s);
          if (db.stats) { const g = db.stats.get(p.id) || { tries: 0, acs: 0, solvers: 0 }; g.tries++; if (x.verdict === 'AC') g.acs++; db.stats.set(p.id, g); }
        } catch (e) {
          document.getElementById('result').innerHTML = `<div class="verdict FORMAT"><b>제출하지 못했습니다</b><small>${esc(e.message)}</small></div>`;
          return;
        } finally { busy = false; go.disabled = false; go.textContent = '제출 (Enter)'; }
      } else {
        r = J.grade(ans, p);
        s = { id: db.nextSid++, pid: p.id, ans, v: r.verdict, at: Date.now() };
      }
      db.subs.push(s); save();
      if (window.MOJExt) { try { MOJExt.onSubmit(p, s); } catch (e) { /* 대회 기록 실패는 채점에 영향 없음 */ } }
      const gained = r.verdict === 'AC' && first;
      const after = S.rating(db).total;
      const tb = S.userTier(before), ta = S.userTier(after);
      let extra = '';
      if (gained) extra = `<span class="xpup">+${L.xp} XP · 레이팅 ${before} → ${after}</span>${ta.lv > tb.lv ? ` · 티어가 ${esc(ta.L.label)}(으)로 올랐습니다` : ''}`;
      const partMsg = r.parts ? r.parts.map((x, i) => `${esc(parts[i].label || '(' + (i + 1) + ')')} ${x.verdict === 'AC' ? '✓' : '✗ ' + (VERDICT[x.verdict] || '')}${x.message && x.verdict !== 'AC' ? ' – ' + esc(x.message) : ''}`).join(' · ') : '';
      document.getElementById('result').innerHTML = `<div class="verdict ${r.verdict}"><b>${VERDICT[r.verdict]}</b><small>${r.message && !r.parts ? esc(r.message) : partMsg || `제출 #${s.id} · ${fmtTime(s.at)}`}</small>${extra ? `<small>${extra}</small>` : ''}</div>`;
      drawMe(); drawMine(); drawSol(); drawVote();
    }
    /* 난이도 기여: 맞힌 사람만 체감 난이도와 단원을 제안한다 */
    function drawVote() {
      const box = document.getElementById('vote');
      const vs = S.voteSummary(db, p.id);
      if (stateOf(p.id) !== 'AC') {
        box.innerHTML = `<p class="small muted" style="margin:0">문제를 맞히면 체감 난이도와 단원을 제안할 수 있습니다. 제안이 쌓이면 관리자가 공식 난이도에 반영합니다.</p>${vs ? `<p class="small" style="margin:8px 0 0">체감 난이도 ${badge(vs.lv)} (${vs.n}명)</p>` : ''}`;
        return;
      }
      const mine = vs ? vs.mine : { lv: p.lv, units: p.units || [] };
      const units = (M.TAXO[M.courseOf(p.subject)] || {})[p.subject] || [];
      box.innerHTML = `${vs ? `<p class="small" style="margin:0 0 10px">체감 난이도 ${badge(vs.lv)} · 의견 ${vs.n}개</p>` : ''}
        <div class="ed" style="gap:10px">
          <label class="f">체감 난이도<select id="vlv">${M.TIERS.map((t, ti) => `<optgroup label="${t.name}">${M.ROMAN.map((rm, ri) => { const lv = ti * 5 + ri + 1; return `<option value="${lv}" ${mine.lv === lv ? 'selected' : ''}>${t.name} ${rm}</option>`; }).join('')}</optgroup>`).join('')}</select></label>
          <div class="f" style="font-size:14px;color:var(--mute)">단원<div class="unitbox">${units.map((u) => `<button type="button" class="chip ${mine.units.includes(u) ? 'on' : ''}" aria-pressed="${mine.units.includes(u)}" data-u="${esc(u)}">${esc(u)}</button>`).join('')}</div></div>
          <label class="f">한 줄 의견 (선택)<input type="text" id="vcm" value="${esc(mine.note || '')}" maxlength="80" placeholder="예: 복소수로 보면 금방 풀림"></label>
          <button class="btn sm" id="vgo">${vs ? '의견 고치기' : '의견 내기'}</button>
        </div>`;
      const pick = new Set(mine.units);
      box.querySelectorAll('[data-u]').forEach((b) => b.addEventListener('click', () => { const u = b.dataset.u; if (pick.has(u)) pick.delete(u); else pick.add(u); b.classList.toggle('on'); b.setAttribute('aria-pressed', pick.has(u)); }));
      document.getElementById('vgo').addEventListener('click', async () => {
        db.votes = db.votes || {};
        const v = { lv: +document.getElementById('vlv').value, units: [...pick], note: document.getElementById('vcm').value.trim(), at: Date.now() };
        if (ONLINE) { try { await N.vote(p.id, v); } catch (e) { toast(e.message); return; } }
        db.votes[p.id] = v;
        save(); toast('난이도 의견을 저장했습니다.'); drawVote(); drawMe();
      });
    }
    document.getElementById('go').addEventListener('click', submit);
    drawMine(); drawSol(); drawVote();
    if (window.MOJExt) MOJExt.problemAside(p, document.getElementById('pboard')); else document.getElementById('pboard').remove();
    attachKeypad(fields, document.getElementById('slots'));
  }

  /* ───────── 채점 현황 / 오답 노트 ───────── */
  function viewStatus() {
    if (ONLINE) {
      view.innerHTML = '<h1 class="pt">채점 현황</h1><p class="sub">모든 회원의 최근 제출입니다. 답 내용은 본인만 볼 수 있습니다.</p><div class="panel" id="stbox"><p class="muted">불러오는 중…</p></div>';
      N.fast('status', () => N.status(150), (rows) => {
        const box = document.getElementById('stbox'); if (!box) return;
        box.innerHTML = rows.length ? `<div class="scroll"><table class="stack ln l-status"><thead><tr><th>제출</th><th>아이디</th><th>문제</th><th>결과</th><th>시각</th></tr></thead><tbody>${rows.map((s) => { const p = byId(s.pid); return `<tr><td class="n">${s.id}</td><td><a href="#u/${encodeURIComponent(s.handle)}">${esc(s.handle)}</a></td><td>${p ? `<a href="#p-${p.id}">${p.id} ${inline(ptl(p))}</a>` : s.pid}</td><td><span class="st ${esc(s.verdict)}">${VERDICT[s.verdict] || esc(s.verdict)}</span></td><td class="muted small">${fmtTime(Date.parse(s.created_at))}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="empty">아직 제출이 없습니다.</div>';
      }).catch((e) => { const box = document.getElementById('stbox'); if (box) box.innerHTML = `<p class="muted">${esc(e.message)}</p>`; });
      return;
    }
    const list = db.subs.slice().reverse().slice(0, 200);
    view.innerHTML = `<h1 class="pt">채점 현황</h1><p class="sub">최근 제출 ${list.length}개</p>
      <div class="panel">${list.length ? `<div class="scroll"><table class="stack"><thead><tr><th>제출</th><th>문제</th><th>결과</th><th>답</th><th>시각</th></tr></thead><tbody>${list.map((s) => { const p = byId(s.pid); return `<tr><td class="n">${s.id}</td><td>${p ? `<a href="#p-${p.id}">${p.id} ${inline(ptl(p))}</a>` : s.pid}</td><td><span class="st ${s.v}">${VERDICT[s.v]}</span></td><td>${ansHtml(s.ans)}</td><td class="muted small">${fmtTime(s.at)}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="empty">아직 제출이 없습니다.</div>'}</div>`;
  }

  function viewWrong() {
    const solved = solvedSet();
    const tried = [...triedSet()].map(byId).filter(Boolean);
    const open = tried.filter((p) => !solved.has(p.id));
    const fixed = tried.filter((p) => solved.has(p.id) && subsOf(p.id).some((s) => s.v !== 'AC'));
    const row = (p) => {
      const wrong = subsOf(p.id).filter((s) => s.v !== 'AC');
      const last = wrong[wrong.length - 1];
      return `<tr><td class="n">${p.id}</td><td>${badge(p.lv)}</td><td><a href="#p-${p.id}">${inline(ptl(p))}</a></td><td>${wrong.length}번</td><td>${last ? ansHtml(last.ans) : ''}</td></tr>`;
    };
    const table = (rows) => `<div class="scroll"><table class="stack ln l-wrong"><thead><tr><th>번호</th><th>티어</th><th>제목</th><th>틀린 횟수</th><th>마지막 오답</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    view.innerHTML = `<h1 class="pt">오답 노트</h1><p class="sub">틀린 적이 있는 문제를 모았습니다.</p>
      <div class="grid">
        <div class="panel"><div class="ph"><h2>아직 못 푼 문제 (${open.length})</h2></div>${open.length ? table(open.map(row).join('')) : '<div class="empty">없습니다.</div>'}</div>
        <div class="panel"><div class="ph"><h2>틀렸다가 맞힌 문제 (${fixed.length})</h2></div>${fixed.length ? table(fixed.map(row).join('')) : '<div class="empty">없습니다.</div>'}</div>
      </div>`;
  }

  /* ───────── 프로필 ───────── */
  const unitTable = (us) => `<div class="scroll"><table class="stack ln l-unit"><thead><tr><th>단원</th><th>과목</th><th>푼 문제</th><th>최고 티어</th><th>점수</th></tr></thead><tbody>${us.map((u) => `<tr><td>${esc(u.unit)}</td><td class="muted">${esc(u.subject)}</td><td>${u.solved} / ${u.total}</td><td>${u.best ? badge(u.best) : '<span class="muted">–</span>'}</td><td>${u.score}점</td></tr>`).join('')}</tbody></table></div>`;
  const BGS = { plain: '무늬 없음', grid: '모눈종이', coord: '좌표평면', wave: '사인파', dots: '격자점' };
  const ACCENTS = ['#16181D', ...M.TIERS.slice(0, 5).map((t) => t.color), '#9A3412'];
  /* 티어 휘장: 그 티어를 달성하면 쓸 수 있다 */
  function emblemSvg(ti) {
    const t = M.TIERS[ti]; if (!t) return '';
    const c = t.color, g = ti === 5 ? '#F2C94C' : '#fff', lt = ti === 5 ? '#F2C94C' : c;
    let o = '';
    if (ti >= 3) { /* 날개 */
      const wing = (sx) => [0, 1, 2, 3].map((k) => `<path d="M${60 + sx * 40} ${52 + k * 9} q${sx * (22 - k * 3)} ${-14 + k * 2} ${sx * (30 - k * 5)} ${-4 + k * 6} q${-sx * 12} 2 ${-sx * (30 - k * 5)} ${8 + k}z" fill="${c}" stroke="${g}" stroke-width="1" opacity="${1 - k * 0.12}"/>`).join('');
      o += wing(-1) + wing(1);
    }
    if (ti >= 2) { /* 월계수 */
      for (let k = 0; k < 6; k++) { const a = (200 + k * 22) * Math.PI / 180, b = (-20 - k * 22) * Math.PI / 180;
        [a, b].forEach((q, j) => { const x = 60 + 45 * Math.cos(q), y = 60 - 45 * Math.sin(q) + 8; o += `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="3.2" ry="7" transform="rotate(${(j ? 1 : -1) * (30 + k * 22)} ${x.toFixed(1)} ${y.toFixed(1)})" fill="${lt}" opacity=".9"/>`; }); }
    }
    o += `<circle cx="60" cy="60" r="40" fill="none" stroke="${c}" stroke-width="${ti >= 4 ? 6 : 4.5}"/><circle cx="60" cy="60" r="${ti >= 4 ? 43.5 : 42.6}" fill="none" stroke="${g}" stroke-width="1.2" opacity=".9"/>`;
    if (ti >= 4) o += `<circle cx="60" cy="60" r="36.8" fill="none" stroke="${g}" stroke-width="1" opacity=".8"/>`;
    if (ti >= 1) { /* 꼭대기 장식 */
      o += ti === 5 ? `<path d="M60 2 l5 10 11 1.5 -8 7.5 2 11 -10 -5.5 -10 5.5 2 -11 -8 -7.5 11 -1.5z" fill="#F2C94C" stroke="#141414" stroke-width="1"/>`
        : `<path d="M60 ${ti >= 3 ? 4 : 9} l9 12 -9 ${ti >= 3 ? 12 : 9} -9 ${ti >= 3 ? -12 : -9}z" fill="${c}" stroke="${g}" stroke-width="1.3"/>`;
    }
    if (ti >= 4) o += `<path d="M60 96 l6 8 -6 8 -6 -8z" fill="${g === '#fff' ? c : g}" stroke="${g}" stroke-width="1"/>`;
    /* 이름판 */
    o += `<rect x="30" y="${ti >= 4 ? 100 : 96}" width="60" height="15" rx="4" fill="${c}" stroke="${g}" stroke-width="1"/><text x="60" y="${ti >= 4 ? 111 : 107}" text-anchor="middle" font-size="9" font-weight="800" fill="${ti === 5 ? '#F2C94C' : t.ink}" font-family="inherit">${t.name}</text>`;
    return `<svg class="emb" viewBox="-6 -4 132 124" aria-hidden="true">${ti === 5 ? '<defs><radialGradient id="rg"><stop offset="60%" stop-color="#F2C94C" stop-opacity=".35"/><stop offset="100%" stop-color="#F2C94C" stop-opacity="0"/></radialGradient></defs><circle cx="60" cy="60" r="58" fill="url(#rg)"/>' : ''}${o}</svg>`;
  }
  const EMB_IDS = M.TIERS.map((t) => t.id);
  function avatarHtml(prof) {
    const ti = EMB_IDS.indexOf(prof.badge || '');
    const inner = prof.avatar ? `<img src="${esc(prof.avatar)}" alt="">` : esc((prof.name || '?').slice(0, 1).toUpperCase());
    return `<div class="avw${ti >= 0 ? ' has-emb' : ''}"><div class="ava" aria-hidden="true">${inner}</div>${ti >= 0 ? emblemSvg(ti) : ''}</div>`;
  }
  /* 사진을 줄여 데이터 URL로: 프로필 사진은 정사각형, 배경은 가로로 긴 직사각형 */
  function shrinkImage(file, w, h, q) {
    return new Promise((res, rej) => {
      if (!file || !/^image\//.test(file.type)) { rej(new Error('그림 파일을 골라 주세요.')); return; }
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        const k = Math.max(w / img.width, h / img.height), sw = w / k, sh = h / k;
        const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h);
        cx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, 0, 0, w, h);
        URL.revokeObjectURL(url); res(cv.toDataURL('image/jpeg', q));
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('그림을 읽지 못했습니다.')); };
      img.src = url;
    });
  }

  /* 난이도 채점표 (bank/rubric.py와 같은 기준) */
  const RUBRIC = [
    ['개념 범위', ['중학·기본 정의', '공통수학 표준', '대수·미적분Ⅰ', '미적분Ⅱ·확통·기하', '대학 과정']],
    ['풀이 단계', ['한 단계', '두 단계', '세 단계', '네 단계', '다섯~여섯 단계', '일곱 단계 이상']],
    ['발상', ['공식 바로 적용', '(0과 2 사이)', '교과서 표준 유형', '(2와 4 사이)', '유형 결합·조건 재해석', '(4와 6 사이)', '비표준 아이디어 하나', '(6과 8 사이)', '비표준 아이디어 둘 이상·대회급']],
    ['경우·조건 처리', ['없음', '두 경우 또는 조건 하나', '세~네 경우', '경우가 많고 정리 필요', '경우를 체계적으로 세야 함']],
    ['계산량', ['짧음', '보통', '김', '매우 김']],
    ['함정', ['없음', '놓치기 쉬운 조건 하나', '여러 개']],
  ];
  const RMAX = RUBRIC.reduce((s, r) => s + r[1].length - 1, 0);
  const rubricLv = (sc) => Math.max(1, Math.min(30, Math.round(1 + (sc.reduce((a, b) => a + b, 0) - 3) * 29 / 17)));
  function rubricHtml(p) {
    const sc = p.rubric, admin = ADMIN() && ONLINE;
    if (!sc && !admin) return '';
    const cur = sc || RUBRIC.map(() => 0);
    return `<details class="rub"><summary>난이도 채점표${sc ? ` · ${sc.reduce((a, b) => a + b, 0)}점 / ${RMAX}점` : ' · 아직 채점 안 됨'}</summary>
      <table class="rubt"><tbody>${RUBRIC.map(([name, lv], i) => `<tr><th>${name}</th><td>${admin ? `<select data-ri="${i}">${lv.map((t, k) => `<option value="${k}" ${cur[i] === k ? 'selected' : ''}>${k}점 · ${esc(t)}</option>`).join('')}</select>` : `<b>${cur[i]}</b> / ${lv.length - 1} · <span class="muted">${esc(lv[cur[i]])}</span>`}</td></tr>`).join('')}</tbody></table>
      <p class="small muted">합계가 3점 이하이면 레벨 1, 20점 이상이면 레벨 30이고, 그 사이는 1 + (합계 − 3) × 29 ÷ 17을 반올림합니다. (레벨 1~5 피타고라스, 6~10 뉴턴, 11~15 데카르트, 16~20 오일러, 21~25 가우스, 26~30 리만)</p>
      ${admin ? `<div class="row"><span class="small" id="rprev"></span><button class="btn sm pri" id="rsave">이 점수로 저장</button></div>` : ''}</details>`;
  }
  function bindRubric(p) {
    const sels = [...document.querySelectorAll('[data-ri]')]; if (!sels.length) return;
    const read = () => sels.map((x) => +x.value);
    const show = () => { const sc = read(), lv = rubricLv(sc); document.getElementById('rprev').textContent = `합계 ${sc.reduce((a, b) => a + b, 0)}점 → ${M.LEVELS[lv - 1].label}`; };
    sels.forEach((x) => x.addEventListener('change', show)); show();
    document.getElementById('rsave').addEventListener('click', async () => {
      const sc = read();
      try { await N.setLevel(p.id, rubricLv(sc), sc); toast('난이도를 채점표대로 바꿨습니다.'); await reload(); route(); } catch (er) { toast(er.message); }
    });
  }
  document.addEventListener('click', async (e) => {
    if (!e.target || e.target.id !== 'lvsave') return;
    const m = location.hash.match(/#p-(\d+)/); if (!m) return;
    const lv = +document.getElementById('lvsel').value;
    try { await N.setLevel(+m[1], lv); toast('난이도를 바꿨습니다.'); await reload(); route(); } catch (er) { toast(er.message); }
  });
  /* 관리자: 새로 만든 문제를 서버에 반영. 열쇠가 기억되어 있으면 화면을 여는 것만으로 시작한다 */
  let bootDone; const boot = new Promise((r) => { bootDone = r; }); let syncing = null;
  function viewSync() {
    const page = (h) => { view.innerHTML = `<section class="panel ed syncp"><div class="ph"><h2>문제 반영</h2></div>${h}</section>`; };
    const on = () => location.hash.startsWith('#sync');
    const bar = (f, t) => { if (!on()) return; const b = view.querySelector('.syncp .pbar i'); if (!b) page('<div class="pbar"><i></i></div><p class="muted" id="sst" role="status"></p>'); view.querySelector('.syncp .pbar i').style.width = Math.round(f * 100) + '%'; document.getElementById('sst').textContent = t; };
    let key = ''; try { key = localStorage.getItem('moj-sync-key') || ''; } catch (e) {}
    const ask = (msg) => {
      page(`${msg ? `<p>${esc(msg)}</p>` : ''}<label class="f">열쇠<input type="text" id="sk" value="${esc(key)}" placeholder="32자리 열쇠" autocomplete="off"></label><p class="small muted">한 번 넣으면 이 브라우저가 기억합니다.</p><div class="row"><button class="btn pri" id="sgo">반영하기</button></div>`);
      document.getElementById('sgo').addEventListener('click', () => { key = document.getElementById('sk').value.trim(); try { localStorage.setItem('moj-sync-key', key); } catch (e) {} run(); });
    };
    const names = (t, a) => (a.length ? `<div><b>${t} ${a.length}개</b><ul class="synl">${a.slice(0, 30).map((p) => `<li><a href="#p-${p.id}">${p.id}. ${inline(p.title)}</a></li>`).join('')}</ul>${a.length > 30 ? `<p class="small muted">그 밖에 ${a.length - 30}개</p>` : ''}</div>` : '');
    async function run() {
      if (!syncing) { bar(0.1, '바뀐 문제를 찾는 중'); syncing = N.syncPack(key, bar).finally(() => { syncing = null; }); } else bar(0.3, '반영하는 중');
      try {
        const r = await syncing, any = r.added.length + r.fixed.length + r.gone;
        if (any) reload();
        if (on()) page(`<p><b>${any ? '반영했습니다.' : '이미 최신입니다.'}</b> <span class="muted">문제 ${r.total}개</span></p>${names('새 문제', r.added)}${names('고친 문제', r.fixed)}${r.gone ? `<p class="small muted">뺀 문제 ${r.gone}개</p>` : ''}`);
      } catch (e) {
        if (!on()) { toast(e.message || String(e)); return; }
        if (e.key) { ask(e.message); return; }
        page(`<p>반영하지 못했습니다. ${esc(e.message || e)}</p><div class="row"><button class="btn pri" id="sre">다시 하기</button></div>`);
        document.getElementById('sre').addEventListener('click', run);
      }
    }
    const go = () => { if (!on()) return; if (!ONLINE || !N.isAdmin()) { page('<p>관리자로 로그인해야 쓸 수 있습니다.</p>'); return; } if (key) run(); else ask(''); };
    if (!ONLINE) { go(); return; }
    bar(0.05, '준비하는 중'); boot.then(go);
  }
  function viewProfile(other) {
    if (ONLINE && !N.me && !other) { location.hash = '#login'; return; }
    const r = S.rating(db), ut = S.userTier(r.total), st = S.streak(db);
    const P = new Map(db.problems.map((p) => [p.id, p]));
    const fa = S.firstAC(db);
    const solvedP = [...fa.keys()].map((id) => P.get(id)).filter(Boolean);
    const byTier = M.TIERS.map((t, i) => ({ t, n: solvedP.filter((p) => Math.ceil(p.lv / 5) === i + 1).length, all: db.problems.filter((p) => Math.ceil(p.lv / 5) === i + 1).length }));
    const subj = S.subjectStats(db).filter((s) => s.total);
    const maxScore = Math.max(1, ...subj.map((s) => s.score));
    const units = S.unitStats(db).filter((u) => u.total).sort((a, b) => b.score - a.score);
    const recent = [...fa.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([id, at]) => ({ p: P.get(id), at })).filter((x) => x.p);
    const cl = S.classOf(solvedP.map((p) => p.lv));
    const accent = db.profile.accent || '#16181D';
    view.innerHTML = `
      <section class="pban ${db.profile.banner ? 'bg-photo' : 'bg-' + esc(db.profile.bg || 'grid')}" style="--pa:${accent}${db.profile.banner ? `;background-image:linear-gradient(rgba(0,0,0,.25),rgba(0,0,0,.45)),url('${esc(db.profile.banner)}')` : ''}">
        <div class="pid">
          ${avatarHtml(db.profile)}
          <div><div class="row"><h1 class="pname">${esc(db.profile.name)}</h1></div>
          <p class="pbio">${esc(db.profile.bio || (other ? '' : '상태 메시지를 적어 보세요.'))}</p></div>
          ${other ? '' : `<div class="row" style="margin-left:auto"><button class="btn sm" id="pedit">꾸미기</button>${ONLINE && N.me ? '<a class="btn sm" href="#account">계정</a><button class="btn sm" id="pout">로그아웃</button>' : ''}</div>`}
        </div>
      </section>
      <section class="pstats">
        <div class="panel"><span class="small muted">티어</span><div class="row" style="margin-top:6px">${tierChip(ut.lv, 'lg')}</div><div class="pbar" style="margin-top:12px;--c:${ut.L ? ut.L.tier.color : 'var(--ink)'}"><i style="width:${Math.round(ut.frac * 100)}%"></i></div><p class="note">${ut.next ? `${esc(ut.next.label)}까지 레이팅 ${ut.toNext}` : '최고 단계'}</p></div>
        <div class="panel"><span class="small muted">레이팅</span><b class="big" style="display:block;margin-top:6px">${r.total.toLocaleString()}</b><p class="note">상위 200문제 ${r.top} + 해결 수 ${r.countBonus} + 클래스 ${r.classBonus} + 기여 ${r.voteBonus}</p></div>
        <div class="panel"><span class="small muted">클래스</span><b class="big" style="display:block;margin-top:6px">${r.cls || '–'}</b><p class="note">${cl.prog[r.cls] ? `클래스 ${r.cls + 1}: ${esc(M.levelOf(cl.prog[r.cls].min).label)} 이상 ${cl.prog[r.cls].have}/${cl.prog[r.cls].need}문제` : '최고 클래스'}</p></div>
        <div class="panel"><span class="small muted">스트릭</span><b class="big" style="display:block;margin-top:6px">${st.cur}일</b><p class="note">최장 ${st.best}일 · 푼 날 ${st.days}일${st.today ? '' : ' · 오늘 아직 안 풂'}</p></div>
      </section>
      <section class="panel" style="margin-bottom:20px"><div class="ph"><h2>풀이 잔디</h2><span class="small muted">새로 푼 문제 수 기준</span></div><div class="scroll">${grassHtml(S.grass(db))}</div>
        <div class="row small muted" style="margin-top:8px;gap:6px">적음 <i class="gk g0"></i><i class="gk g1"></i><i class="gk g2"></i><i class="gk g3"></i><i class="gk g4"></i> 많음</div></section>
      <section class="cols">
        <div class="grid">
          <div class="panel"><div class="ph"><h2>과목별 실력</h2><span class="small muted">과목마다 푼 문제 상위 50개 점수 합</span></div>
            ${subj.length ? `<div class="dist subj">${subj.map((s) => `<div class="r"><span>${esc(s.subject)}</span><div class="pbar"><i style="width:${(100 * s.score) / maxScore}%"></i></div><em>${s.solved}/${s.total} · ${s.score}점</em></div>`).join('')}</div>` : '<div class="empty">아직 문제가 없습니다.</div>'}
          </div>
          <div class="panel"><div class="ph"><h2>단원별 기록</h2><span class="small muted">약한 단원은 홈의 추천 문제에 반영됩니다</span></div>
            ${units.length ? unitTable(units.slice(0, 10)) + (units.length > 10 ? `<details class="more"><summary>나머지 ${units.length - 10}개 단원 보기</summary>${unitTable(units.slice(10))}</details>` : '') : '<div class="empty">아직 기록이 없습니다.</div>'}
          </div>
          <div class="panel"><div class="ph"><h2>최근에 푼 문제</h2></div>
            ${recent.length ? `<div class="scroll"><table class="stack ln l-rec"><tbody>${recent.map(({ p, at }) => `<tr><td class="n">${p.id}</td><td>${badge(p.lv)}</td><td><a href="#p-${p.id}">${inline(ptl(p))}</a></td><td class="muted small">${fmtTime(at)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">아직 푼 문제가 없습니다.</div>'}
          </div>
        </div>
        <div class="side">
          <div class="panel"><div class="ph"><h2>티어 분포</h2><span class="small muted">푼 문제 / 전체</span></div>
            <div class="dist">${byTier.map(({ t, n, all }) => `<div class="r"><span class="tb" style="--c:${t.color};--k:${t.ink};--r:${t.ring || 'transparent'}">${t.name}</span><div class="pbar" style="--c:${t.color}"><i style="width:${all ? (100 * n) / all : 0}%"></i></div><em>${n}/${all}</em></div>`).join('')}</div>
          </div>
          <div class="panel"><div class="ph"><h2>클래스 진행</h2></div>
            <div class="dist">${cl.prog.map((c) => `<div class="r" style="grid-template-columns:64px minmax(0,1fr) 44px"><span class="${c.done ? '' : 'muted'}">Class ${c.k}</span><div class="pbar"><i style="width:${(100 * c.have) / c.need}%"></i></div><em>${c.have}/${c.need}</em></div>`).join('')}</div>
            <p class="note">클래스 k는 정해진 티어 이상 문제를 일정 개수 풀면 오릅니다. 문제가 많이 쌓이면 관리자가 클래스별 문제 목록을 직접 정하는 방식으로 바꿀 수 있습니다.</p>
          </div>
        </div>
      </section>
      <div id="pdlg"></div>`;
    if (other) return;
    { const po = document.getElementById('pout'); if (po) po.addEventListener('click', logout); }
    document.getElementById('pedit').addEventListener('click', () => {
      const box = document.getElementById('pdlg');
      const myTi = ut.lv ? Math.ceil(ut.lv / 5) - 1 : -1;
      let bg = db.profile.bg || 'grid', ac = accent, av = db.profile.avatar || '', bn = db.profile.banner || '', em = db.profile.badge || '';
      box.innerHTML = `<div class="panel ed" style="margin-top:20px" role="region" aria-label="프로필 꾸미기"><div class="ph"><h2>프로필 꾸미기</h2></div>
        ${ONLINE ? '' : `<label class="f">이름<input type="text" id="fn" value="${esc(db.profile.name)}" maxlength="24"></label>`}
        <label class="f">상태 메시지<input type="text" id="fb" value="${esc(db.profile.bio || '')}" maxlength="60" placeholder="예: 오늘은 적분 10문제"></label>
        <div class="f" style="font-size:14px;color:var(--mute)">프로필 사진<div class="row" style="align-items:center"><div id="avprev">${avatarHtml({ name: db.profile.name, avatar: av, badge: em })}</div><label class="btn sm">사진 고르기<input type="file" id="favf" accept="image/*" hidden></label><button type="button" class="btn sm" id="favx">사진 지우기</button></div></div>
        <div class="f" style="font-size:14px;color:var(--mute)">배경 사진<div class="row" style="align-items:center"><div id="bnprev" class="bnprev" style="${bn ? `background-image:url('${esc(bn)}')` : ''}">${bn ? '' : '없음'}</div><label class="btn sm">사진 고르기<input type="file" id="fbnf" accept="image/*" hidden></label><button type="button" class="btn sm" id="fbnx">사진 지우기</button></div><p class="note" style="margin:6px 0 0">배경 사진이 있으면 아래 무늬와 색 대신 사진이 보입니다.</p></div>
        <div class="f" style="font-size:14px;color:var(--mute)">배경 무늬<div class="row">${Object.entries(BGS).map(([k, n]) => `<button type="button" class="chip ${((db.profile.bg || 'grid') === k) ? 'on' : ''}" data-bg="${k}" aria-pressed="${(db.profile.bg || 'grid') === k}">${n}</button>`).join('')}</div></div>
        <div class="f" style="font-size:14px;color:var(--mute)">배경 색<div class="row">${ACCENTS.map((c) => `<button type="button" class="sw ${accent === c ? 'on' : ''}" data-ac="${c}" style="background:${c}" aria-pressed="${accent === c}" aria-label="색 ${c}"></button>`).join('')}</div></div>
        <div class="f" style="font-size:14px;color:var(--mute)">티어 휘장 <span class="small">(그 티어를 달성하면 쓸 수 있습니다)</span>
          <div class="embs"><button type="button" class="embc ${em ? '' : 'on'}" data-em="" aria-pressed="${!em}"><span class="embn">없음</span></button>${M.TIERS.map((t, i) => { const ok = i <= myTi; return `<button type="button" class="embc ${em === t.id ? 'on' : ''}" data-em="${t.id}" ${ok ? '' : 'disabled'} aria-pressed="${em === t.id}" title="${ok ? t.name + ' 휘장' : t.name + ' 티어를 달성하면 쓸 수 있습니다'}">${emblemSvg(i)}<span class="embn">${ok ? esc(t.name) : '🔒 ' + esc(t.name)}</span></button>`; }).join('')}</div></div>
        <div class="row"><button class="btn pri" id="fsave">저장</button><button class="btn" id="fcancel">닫기</button></div></div>`;
      const redrawAv = () => { document.getElementById('avprev').innerHTML = avatarHtml({ name: db.profile.name, avatar: av, badge: em }); };
      box.querySelectorAll('[data-bg]').forEach((b) => b.addEventListener('click', () => { bg = b.dataset.bg; box.querySelectorAll('[data-bg]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); }));
      box.querySelectorAll('[data-ac]').forEach((b) => b.addEventListener('click', () => { ac = b.dataset.ac; box.querySelectorAll('[data-ac]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); }));
      box.querySelectorAll('[data-em]').forEach((b) => b.addEventListener('click', () => { em = b.dataset.em; box.querySelectorAll('[data-em]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); redrawAv(); }));
      document.getElementById('favf').addEventListener('change', async (e) => { try { av = await shrinkImage(e.target.files[0], 192, 192, 0.85); redrawAv(); } catch (er) { toast(er.message); } });
      document.getElementById('favx').addEventListener('click', () => { av = ''; redrawAv(); });
      const bnp = document.getElementById('bnprev');
      document.getElementById('fbnf').addEventListener('change', async (e) => { try { bn = await shrinkImage(e.target.files[0], 1200, 320, 0.8); bnp.style.backgroundImage = `url('${bn}')`; bnp.textContent = ''; } catch (er) { toast(er.message); } });
      document.getElementById('fbnx').addEventListener('click', () => { bn = ''; bnp.style.backgroundImage = ''; bnp.textContent = '없음'; });
      document.getElementById('fcancel').addEventListener('click', () => { box.innerHTML = ''; });
      document.getElementById('fsave').addEventListener('click', async () => {
        if (em && EMB_IDS.indexOf(em) > myTi) { toast('아직 쓸 수 없는 휘장입니다.'); return; }
        const f = { bio: document.getElementById('fb').value.trim().slice(0, 80), bg, accent: ac, avatar: av, banner: bn, badge: em };
        if (ONLINE) { try { await N.saveProfile(f); } catch (e) { toast(e.message); return; } }
        else f.name = document.getElementById('fn').value.trim() || '나';
        Object.assign(db.profile, f);
        if (ONLINE && N.me) Object.assign(N.me, f);
        save(); toast('프로필을 저장했습니다.'); viewProfile(); drawMe();
      });
      box.scrollIntoView({ behavior: 'smooth' });
    });
  }

  /* ───────── 랭킹 ───────── */
  /* 다른 회원의 기록으로 레이팅을 계산할 때 쓰는 가짜 저장소 */
  const fakeDb = (subs, nvotes, prof) => ({ problems: db.problems, subs, votes: Object.fromEntries(Array.from({ length: nvotes || 0 }, (_, i) => [i, 1])), profile: prof, books: db.books });
  const rankRows = (rows) => rows.map((u) => { const d = fakeDb((u.solved || []).map((pid) => ({ pid, v: 'AC', at: 0 })), +u.votes, {}); const rr = S.rating(d), t = S.userTier(rr.total); return { h: u.handle, r: rr, t, chip: tierChip(t.lv) }; })
    .sort((a, b) => b.r.total - a.r.total || b.r.solved - a.r.solved || a.h.localeCompare(b.h));
  function viewRank() {
    if (ONLINE) {
      view.innerHTML = '<h1 class="pt">랭킹</h1><p class="sub">레이팅 순입니다. 레이팅은 푼 문제 상위 200개의 난이도 합에 해결 수, 클래스, 난이도 기여 보너스를 더한 값입니다.</p><div class="panel" id="rkbox"><p class="muted">불러오는 중…</p></div>';
      N.fast('rank', () => N.ranking(), (rows) => {
        const box = document.getElementById('rkbox'); if (!box) return;
        const list = rankRows(rows);
        box.innerHTML = `<div class="scroll"><table class="stack ln l-rank"><thead><tr><th>순위</th><th>아이디</th><th>티어</th><th>레이팅</th><th>클래스</th><th>푼 문제</th></tr></thead><tbody>${list.map((x, i) => `<tr${N.me && N.me.handle === x.h ? ' class="mine"' : ''}><td class="n">${i + 1}</td><td><a href="#u/${encodeURIComponent(x.h)}"><b>${esc(x.h)}</b></a></td><td>${tierChip(x.t.lv)}</td><td>${x.r.total.toLocaleString()}</td><td>${x.r.cls || '–'}</td><td>${x.r.solved}</td></tr>`).join('')}</tbody></table></div>`;
      }).catch((e) => { const box = document.getElementById('rkbox'); if (box) box.innerHTML = `<p class="muted">${esc(e.message)}</p>`; });
      return;
    }
    const r = S.rating(db), ut = S.userTier(r.total);
    view.innerHTML = `<h1 class="pt">랭킹</h1>
      <p class="sub">레이팅 순입니다. 지금은 서버에 연결하지 않아 이 브라우저의 기록만 보입니다. 서버를 붙이면 모든 회원이 함께 나옵니다.</p>
      <div class="panel"><div class="scroll"><table class="stack ln l-rank"><thead><tr><th>순위</th><th>이름</th><th>티어</th><th>레이팅</th><th>클래스</th><th>푼 문제</th></tr></thead>
      <tbody><tr><td class="n">1</td><td><a href="#profile"><b>${esc(db.profile.name)}</b></a></td><td>${tierChip(ut.lv)}</td><td>${r.total.toLocaleString()}</td><td>${r.cls || '–'}</td><td>${r.solved}</td></tr></tbody></table></div></div>`;
  }

  /* ───────── 티어 표 ───────── */
  function viewTiers() {
    const ut = S.userTier(S.rating(db).total);
    const counts = {};
    db.problems.forEach((p) => { counts[p.lv] = (counts[p.lv] || 0) + 1; });
    view.innerHTML = `<h1 class="pt">티어</h1>
      <p class="sub">문제 난이도는 피타고라스부터 리만까지 6티어, 티어마다 V(쉬움)부터 I(어려움)까지 5단계로 모두 30단계입니다. 내 티어는 레이팅으로 정합니다. 레이팅은 푼 문제 중 어려운 순서로 200개의 단계 번호를 더하고, 푼 문제 수·클래스·난이도 기여 보너스를 더한 값입니다. 높은 티어에 가려면 어려운 문제를 많이 풀어야 합니다.</p>
      <div class="panel"><div class="scroll"><table class="ladder"><thead><tr><th>단계</th><th>이름</th><th style="text-align:right">문제 점수</th><th style="text-align:right">문제 XP</th><th style="text-align:right">이 티어가 되는 레이팅</th><th style="text-align:right">문제 수</th></tr></thead>
      <tbody>${M.LEVELS.slice().reverse().map((L) => `<tr class="${L.lv === ut.lv ? 'mine' : ''}"><td>${badge(L.lv)}</td><td>${esc(L.label)}${L.lv === ut.lv ? ' <span class="chip on">지금 내 티어</span>' : ''}</td><td class="x">${L.lv}</td><td class="x">${L.xp.toLocaleString()}</td><td class="x">${S.THRESH[L.lv - 1].toLocaleString()}</td><td class="x">${counts[L.lv] || 0}</td></tr>`).join('')}</tbody></table></div></div>`;
  }

  /* ───────── 문제집 ───────── */
  function viewBooks() {
    const solved = solvedSet();
    view.innerHTML = `<div class="ph"><h1 class="pt">문제집</h1>${ADMIN() ? '<a class="btn pri" href="#bookedit-0">새 문제집</a>' : ''}</div>
      <div class="grid">${db.books.length ? db.books.map((b) => { const n = b.pids.filter((id) => solved.has(id)).length; const f = b.pids.length ? n / b.pids.length : 0; return `<a class="panel" href="#book-${b.id}" style="text-decoration:none;display:grid;gap:8px"><b style="font-size:18px">${esc(b.title)}</b><span class="muted small">${esc(b.desc || '')}</span><div class="pbar"><i style="width:${Math.round(f * 100)}%"></i></div><span class="small muted">${n} / ${b.pids.length} 문제</span></a>`; }).join('') : '<div class="panel empty">아직 문제집이 없습니다.</div>'}</div>`;
  }
  function viewBook(id) {
    const b = db.books.find((x) => x.id === +id);
    if (!b) { location.hash = '#books'; return; }
    const list = b.pids.map(byId).filter(Boolean);
    view.innerHTML = `<div class="ph"><h1 class="pt">${esc(b.title)}</h1>${ADMIN() ? `<a class="btn sm" href="#bookedit-${b.id}">고치기</a>` : ''}</div><p class="sub">${esc(b.desc || '')}</p><div class="panel">${problemRows(list)}</div>`;
  }
  function viewBookEdit(id) {
    if (!ADMIN()) { location.hash = '#books'; return; }
    const b = +id ? db.books.find((x) => x.id === +id) : { id: 0, title: '', desc: '', pids: [] };
    if (!b) { location.hash = '#books'; return; }
    view.innerHTML = `<h1 class="pt">${b.id ? '문제집 고치기' : '새 문제집'}</h1>
      <form class="panel ed" id="bf">
        <label class="f">제목<input type="text" id="bt" value="${esc(b.title)}" required></label>
        <label class="f">설명<input type="text" id="bd" value="${esc(b.desc)}"></label>
        <label class="f">문제 번호 (쉼표로 구분)<input type="text" id="bp" value="${b.pids.join(', ')}" placeholder="1001, 1002, 1003"></label>
        <p class="small muted" id="bmsg"></p>
        <div class="row"><button class="btn pri" type="submit">저장</button>${b.id ? '<button class="btn del" type="button" id="bdel">삭제</button>' : ''}<a class="btn" href="#books">취소</a></div>
      </form>`;
    document.getElementById('bf').addEventListener('submit', (e) => {
      e.preventDefault();
      const pids = (document.getElementById('bp').value.match(/\d+/g) || []).map(Number);
      const missing = pids.filter((x) => !byId(x));
      if (missing.length) { document.getElementById('bmsg').textContent = `없는 문제 번호: ${missing.join(', ')}`; return; }
      const nid = b.id || (ONLINE ? Math.max(0, ...db.books.map((x) => x.id)) + 1 : db.nextBid++);
      const nb = { id: nid, title: document.getElementById('bt').value.trim() || '이름 없는 문제집', desc: document.getElementById('bd').value.trim(), pids };
      (ONLINE ? N.saveBook(nb) : Promise.resolve()).then(() => {
        db.books = db.books.filter((x) => x.id !== nb.id).concat(nb).sort((x, y) => x.id - y.id);
        save(); location.hash = '#book-' + nb.id;
      }).catch((err) => { document.getElementById('bmsg').textContent = err.message; });
    });
    const del = document.getElementById('bdel');
    if (del) armDelete(del, () => { (ONLINE ? N.deleteBook(b.id) : Promise.resolve()).then(() => { db.books = db.books.filter((x) => x.id !== b.id); save(); location.hash = '#books'; }).catch((err) => toast(err.message)); });
  }
  /* 확인 창 대신 두 번 누르기 */
  function armDelete(btn, fn) {
    let armed = false;
    btn.addEventListener('click', () => {
      if (!armed) { armed = true; btn.textContent = '한 번 더 누르면 삭제'; setTimeout(() => { armed = false; btn.textContent = '삭제'; }, 3000); return; }
      fn();
    });
  }

  /* ───────── 문제 만들기 ───────── */
  const TYPE_KEYS = ['value', 'expr', 'form', 'set', 'tuple', 'interval', 'equation', 'matrix', 'multi'];
  function viewEdit(id) {
    if (ONLINE && !N.me) { location.hash = '#login'; return; }
    const src = id ? byId(id) : null;
    if (id && !src) { location.hash = '#new'; return; }
    if (src && !ADMIN()) { location.hash = '#p-' + src.id; return; }
    const d = src ? JSON.parse(JSON.stringify(src)) : { id: 0, title: '', lv: 1, subject: '공통수학1', units: [], type: 'value', answers: [''], statement: '', solution: '', parts: [{ label: '(1)', type: 'value', answers: [''] }] };
    if (!d.parts || !d.parts.length) d.parts = [{ label: '(1)', type: 'value', answers: [''] }];
    if (!d.answers || !d.answers.length) d.answers = [''];
    d.opt = d.opt || {};

    view.innerHTML = `<div class="ph"><h1 class="pt">${src ? `${src.id}번 고치기` : '문제 만들기'}</h1>${src ? `<a class="btn sm" href="#p-${src.id}">문제 보기</a>` : ''}</div>
      <div class="cols">
        <div class="panel ed">
          <label class="f">제목<input type="text" id="et" value="${esc(d.title)}" placeholder="예: 이차부등식의 해"></label>
          <div class="two">
            <label class="f">난이도<select id="el">${M.TIERS.map((t, ti) => `<optgroup label="${t.name}">${M.ROMAN.map((r, ri) => { const lv = ti * 5 + ri + 1; return `<option value="${lv}" ${d.lv === lv ? 'selected' : ''}>${t.name} ${r} (${t.xp[ri]} XP)</option>`; }).join('')}</optgroup>`).join('')}</select></label>
            <label class="f">과목<select id="es">${Object.entries(M.TAXO).map(([c, subs]) => `<optgroup label="${c}">${Object.keys(subs).map((s) => `<option ${d.subject === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</optgroup>`).join('')}</select></label>
          </div>
          <div class="f" style="font-size:14px;color:var(--mute)">단원 (여러 개 고를 수 있음)<div class="unitbox" id="eu"></div></div>
          <label class="f">문제 본문 <span class="small">수식은 $…$, 가운데 수식은 $$…$$, 조건 상자는 줄 앞에 &gt;</span><textarea id="eb" rows="8" placeholder="이차부등식 $x^2-2x-3>0$의 해를 구하시오.">${esc(d.statement)}</textarea></label>
          <div class="two">
            <label class="f">답 유형<select id="ey">${TYPE_KEYS.map((k) => `<option value="${k}" ${d.type === k ? 'selected' : ''}>${J.TYPES[k].name}</option>`).join('')}</select></label>
            <div class="typehint" id="eyh" style="align-self:end"></div>
          </div>
          <div id="eans"></div>
          <details><summary class="small">채점 옵션</summary>
            <div class="two" style="margin-top:10px">
              <label class="f">정수로 넣을 변수 <input type="text" id="oi" value="${esc((d.opt.intVars || []).join(', '))}" placeholder="예: n, k"></label>
              <label class="f">e, i를 변수로 볼 때 <input type="text" id="ov" value="${esc((d.opt.vars || []).join(', '))}" placeholder="예: e"></label>
              <label class="f">허용 오차 (상대) <input type="number" id="or" step="any" value="${d.opt.relTol != null ? d.opt.relTol : ''}" placeholder="비우면 정확한 값만"></label>
            </div>
            <p class="note">근삿값을 받는 문제만 허용 오차를 적습니다. 예: 0.01이면 1% 안쪽까지 정답.</p>
          </details>
          <label class="f">해설 (맞힌 뒤에 보입니다)<textarea id="ex" rows="5">${esc(d.solution)}</textarea></label>
          <p id="emsg" class="small" style="color:var(--bad);margin:0" role="alert"></p>
          <div class="row"><button class="btn pri" id="esave">${ONLINE && !ADMIN() ? '승인 요청하기' : '저장'}</button>${src ? '<button class="btn del" id="edel">삭제</button>' : ''}</div>
        </div>
        <aside class="side">
          <div class="panel"><div class="ph"><h2>미리보기</h2></div><div class="preview"><h3 id="pvt" style="margin-bottom:10px"></h3><div class="stmt" id="pvb"></div></div></div>
          <div class="panel"><div class="ph"><h2>채점해 보기</h2></div><div id="tbox" class="slot"></div><div class="row" style="margin-top:10px"><button class="btn sm" id="tgo">채점</button></div><div id="tres" style="margin-top:10px" aria-live="polite"></div></div>
        </aside>
      </div>`;

    const $ = (i) => document.getElementById(i);
    function drawUnits() {
      const units = (M.TAXO[M.courseOf(d.subject)] || {})[d.subject] || [];
      d.units = d.units.filter((u) => units.includes(u));
      $('eu').innerHTML = units.map((u) => `<button type="button" class="chip ${d.units.includes(u) ? 'on' : ''}" aria-pressed="${d.units.includes(u)}" data-u="${esc(u)}">${esc(u)}</button>`).join('');
      $('eu').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
        const u = b.dataset.u;
        d.units = d.units.includes(u) ? d.units.filter((x) => x !== u) : d.units.concat(u);
        drawUnits();
      }));
    }
    function drawPreview() {
      $('pvt').textContent = d.title || '제목';
      $('pvb').innerHTML = renderStmt(d.statement, true) || '<span class="muted">본문을 쓰면 여기에 보입니다.</span>';
    }
    /* 정답 칸 목록 (answers 배열 하나) */
    function answerList(host, arr, type, onChange) {
      host.innerHTML = '';
      const box = document.createElement('div');
      box.className = 'anslist';
      arr.forEach((a, i) => {
        const row = document.createElement('div');
        row.className = 'a';
        const f = mathField(a);
        f.setAttribute('aria-label', `정답 ${i + 1}`);
        f.addEventListener('input', () => { arr[i] = f.getValue2(); onChange && onChange(); });
        const rm = document.createElement('button');
        rm.type = 'button'; rm.className = 'btn sm'; rm.textContent = '빼기';
        rm.disabled = arr.length === 1;
        rm.addEventListener('click', () => { arr.splice(i, 1); answerList(host, arr, type, onChange); });
        row.append(f, rm);
        box.appendChild(row);
      });
      const add = document.createElement('button');
      add.type = 'button'; add.className = 'btn sm'; add.textContent = '다른 정답 추가';
      add.addEventListener('click', () => { arr.push(''); answerList(host, arr, type, onChange); });
      host.append(box, add);
    }
    function drawAnswers() {
      $('eyh').innerHTML = d.type === 'multi' ? '소문항마다 칸과 정답을 따로 정합니다.' : typeHelp(d.type);
      const host = $('eans');
      host.innerHTML = '';
      if (d.type !== 'multi') {
        const h = document.createElement('div');
        h.className = 'f'; h.style.cssText = 'font-size:14px;color:var(--mute);display:grid;gap:6px';
        h.textContent = '정답 (같은 답의 다른 표현이 있으면 추가)';
        const inner = document.createElement('div');
        h.appendChild(inner);
        host.appendChild(h);
        answerList(inner, d.answers, d.type);
      } else {
        d.parts.forEach((part, i) => {
          const box = document.createElement('div');
          box.className = 'part';
          box.innerHTML = `<div class="two"><label class="f">칸 이름<input type="text" value="${esc(part.label)}"></label><label class="f">답 유형<select>${TYPE_KEYS.filter((k) => k !== 'multi').map((k) => `<option value="${k}" ${part.type === k ? 'selected' : ''}>${J.TYPES[k].name}</option>`).join('')}</select></label></div><div></div><div class="row"><button type="button" class="btn sm">이 소문항 빼기</button></div>`;
          const [lab, sel] = box.querySelectorAll('input,select');
          lab.addEventListener('input', () => { part.label = lab.value; });
          sel.addEventListener('change', () => { part.type = sel.value; });
          answerList(box.children[1], part.answers, part.type);
          const rm = box.querySelector('.row button');
          rm.disabled = d.parts.length === 1;
          rm.addEventListener('click', () => { d.parts.splice(i, 1); drawAnswers(); drawTest(); });
          host.appendChild(box);
        });
        const add = document.createElement('button');
        add.type = 'button'; add.className = 'btn sm'; add.textContent = '소문항 추가';
        add.addEventListener('click', () => { d.parts.push({ label: `(${d.parts.length + 1})`, type: 'value', answers: [''] }); drawAnswers(); drawTest(); });
        host.appendChild(add);
      }
    }
    let testFields = [];
    function drawTest() {
      const box = $('tbox');
      box.innerHTML = '';
      const parts = d.type === 'multi' ? d.parts : [{ label: '' }];
      testFields = parts.map((part) => {
        if (part.label) { const s = document.createElement('span'); s.className = 'lab'; s.textContent = part.label; box.appendChild(s); }
        const f = mathField('', runTest);
        f.setAttribute('aria-label', '시험 답');
        box.appendChild(f);
        return f;
      });
      $('tres').innerHTML = '<p class="small muted" style="margin:0">학생처럼 답을 넣어 채점이 의도대로 되는지 확인합니다.</p>';
    }
    function collect() {
      const list = (s) => s.split(/[,\s]+/).filter(Boolean);
      d.title = $('et').value.trim();
      d.statement = $('eb').value;
      d.solution = $('ex').value;
      d.lv = +$('el').value;
      d.subject = $('es').value;
      const opt = {};
      if (list($('oi').value).length) opt.intVars = list($('oi').value);
      if (list($('ov').value).length) opt.vars = list($('ov').value);
      if ($('or').value !== '') opt.relTol = +$('or').value;
      d.opt = opt;
    }
    /* 채점 엔진에 넘길 문제 객체 (옵션을 유형별 설정 자리에 넣는다) */
    function toProblem(x) {
      const cfgFor = (t, base) => Object.assign(base, { [t]: Object.assign({}, x.opt), [t === 'form' ? 'expr' : t]: Object.assign({}, x.opt) });
      if (x.type === 'multi') return Object.assign({}, x, { parts: x.parts.map((pt) => cfgFor(pt.type, { label: pt.label, type: pt.type, answers: pt.answers.map((a) => a.trim()).filter(Boolean) })) });
      return cfgFor(x.type, Object.assign({}, x, { answers: x.answers.map((a) => a.trim()).filter(Boolean) }));
    }
    function runTest() {
      collect();
      const prob = toProblem(d);
      const vals = testFields.map((f) => f.getValue2().trim());
      if (vals.some((v) => !v)) { $('tres').innerHTML = '<div class="verdict FORMAT"><b>빈 칸이 있습니다</b></div>'; return; }
      const r = J.grade(d.type === 'multi' ? vals : vals[0], prob);
      $('tres').innerHTML = `<div class="verdict ${r.verdict}"><b>${VERDICT[r.verdict]}</b>${r.message ? `<small>${esc(r.message)}</small>` : ''}</div>`;
    }
    function validate(prob) {
      if (!prob.title) return '제목을 적으세요.';
      if (!prob.statement.trim()) return '문제 본문을 적으세요.';
      const check = (part, name) => {
        if (!part.answers.length) return `${name}정답을 하나 이상 적으세요.`;
        for (const a of part.answers) { const m = J.checkAnswer(a, part); if (m) return `${name}정답 "${a}"을 해석할 수 없습니다: ${m}`; }
        return null;
      };
      if (prob.type === 'multi') { for (const pt of prob.parts) { const m = check(pt, `${pt.label || '소문항'} `); if (m) return m; } return null; }
      return check(prob, '');
    }

    drawUnits(); drawPreview(); drawAnswers(); drawTest();
    $('et').addEventListener('input', () => { d.title = $('et').value; drawPreview(); });
    $('eb').addEventListener('input', () => { d.statement = $('eb').value; drawPreview(); });
    $('es').addEventListener('change', () => { d.subject = $('es').value; drawUnits(); });
    $('ey').addEventListener('change', () => { d.type = $('ey').value; drawAnswers(); drawTest(); });
    $('tgo').addEventListener('click', runTest);
    $('esave').addEventListener('click', () => {
      collect();
      const prob = toProblem(d);
      const err = validate(prob);
      if (err) { $('emsg').textContent = err; return; }
      const out = { id: src ? src.id : ONLINE ? Math.max(1000, ...db.problems.concat(db.hidden || []).map((x) => x.id).filter((x) => x < 100000)) + 1 : db.nextPid++, title: prob.title, lv: prob.lv, subject: prob.subject, units: prob.units, type: prob.type, statement: prob.statement, solution: prob.solution, opt: d.opt, created: src ? src.created : Date.now() };
      if (prob.type === 'multi') out.parts = prob.parts; else { out.answers = prob.answers; Object.assign(out, { [prob.type]: prob[prob.type], expr: prob.expr }); }
      if (ONLINE) {
        $('esave').disabled = true;
        N.saveProblem(out, !src).then((nid) => {
          out.id = nid; out.hasSecret = true;
          if (ADMIN()) { out.status = 'approved'; db.problems = db.problems.filter((x) => x.id !== out.id).concat(out).sort((a, b) => a.id - b.id); toast(`${out.id}번 문제를 저장했습니다.`); }
          else { out.status = 'pending'; out.author = N.user.id; db.hidden = (db.hidden || []).concat(out); toast(`${out.id}번으로 냈습니다. 관리자가 승인하면 공개됩니다.`); }
          location.hash = '#p-' + out.id;
        }).catch((err) => { $('emsg').textContent = err.message; $('esave').disabled = false; });
        return;
      }
      db.problems = db.problems.filter((x) => x.id !== out.id).concat(out).sort((a, b) => a.id - b.id);
      save();
      toast(`${out.id}번 문제를 저장했습니다.`);
      location.hash = '#p-' + out.id;
    });
    const del = $('edel');
    if (del) armDelete(del, async () => {
      if (ONLINE) { try { await N.deleteProblem(src.id); } catch (err) { toast(err.message); return; } db.hidden = (db.hidden || []).filter((x) => x.id !== src.id); }
      db.problems = db.problems.filter((x) => x.id !== src.id);
      db.books.forEach((b) => { b.pids = b.pids.filter((x) => x !== src.id); });
      save(); toast(`${src.id}번 문제를 지웠습니다.`); location.hash = '#problems';
    });
  }

  /* ───────── 데이터 ───────── */
  function viewData() {
    if (ONLINE) { location.hash = '#account'; return; }
    const samples = db.problems.filter((p) => p.sample).length;
    view.innerHTML = `<h1 class="pt">데이터</h1><p class="sub">${storageOk ? '기록은 이 브라우저에 저장됩니다. 다른 기기로 옮길 때는 내보내기 → 가져오기를 쓰세요.' : '이 브라우저는 저장을 막고 있어서, 창을 닫으면 기록이 사라집니다.'}</p>
      <div class="grid">
        <div class="panel ed"><div class="ph"><h2>이름</h2></div><div class="row"><input type="text" id="dn" value="${esc(db.profile.name)}" style="max-width:280px" aria-label="이름"><button class="btn" id="dns">저장</button></div></div>
        <div class="panel ed"><div class="ph"><h2>내보내기</h2></div><textarea id="dout" rows="6" readonly aria-label="내보낸 데이터">${esc(JSON.stringify(db))}</textarea><div class="row"><button class="btn" id="dcopy">복사</button><span class="small muted">문제 ${db.problems.length}개, 제출 ${db.subs.length}개, 문제집 ${db.books.length}개</span></div></div>
        <div class="panel ed"><div class="ph"><h2>가져오기</h2></div><textarea id="din" rows="6" placeholder="내보낸 데이터를 붙여 넣으세요" aria-label="가져올 데이터"></textarea>
          <div class="row"><button class="btn" id="dmerge">문제만 합치기</button><button class="btn" id="dall">전부 바꾸기</button></div><p class="small" id="dmsg" style="margin:0"></p></div>
        <div class="panel ed"><div class="ph"><h2>정리</h2></div>
          <div class="row"><button class="btn" id="dsam" ${samples ? '' : 'disabled'}>예시 문제 ${samples}개 지우기</button><button class="btn" id="dsubs">제출 기록 지우기</button><button class="btn del" id="dreset">처음 상태로</button></div>
          <p class="note">버튼은 한 번 더 눌러야 실행됩니다.</p></div>
      </div>`;
    const $ = (i) => document.getElementById(i);
    $('dns').addEventListener('click', () => { db.profile.name = $('dn').value.trim() || '나'; save(); toast('이름을 바꿨습니다.'); });
    $('dcopy').addEventListener('click', async () => { try { await navigator.clipboard.writeText($('dout').value); toast('복사했습니다.'); } catch (e) { $('dout').select(); toast('선택해 두었습니다. Ctrl+C로 복사하세요.'); } });
    const parse = () => { try { const d = JSON.parse($('din').value); if (!d || !Array.isArray(d.problems)) throw 0; return d; } catch (e) { $('dmsg').textContent = '데이터를 읽을 수 없습니다.'; return null; } };
    $('dmerge').addEventListener('click', () => {
      const d = parse(); if (!d) return;
      let n = 0;
      d.problems.forEach((p) => { if (!byId(p.id)) { db.problems.push(p); n++; } });
      db.problems.sort((a, b) => a.id - b.id);
      db.nextPid = Math.max(db.nextPid, ...db.problems.map((p) => p.id + 1));
      save(); $('dmsg').textContent = `새 문제 ${n}개를 합쳤습니다 (번호가 겹치는 문제는 건너뜀).`;
    });
    armDelete2($('dall'), () => { const d = parse(); if (!d) return; db = d; save(); toast('데이터를 바꿨습니다.'); route(); });
    armDelete2($('dsam'), () => { const ids = new Set(db.problems.filter((p) => p.sample).map((p) => p.id)); db.problems = db.problems.filter((p) => !p.sample); db.subs = db.subs.filter((s) => !ids.has(s.pid)); db.books.forEach((b) => { b.pids = b.pids.filter((x) => !ids.has(x)); }); db.books = db.books.filter((b) => b.pids.length); save(); toast('예시 문제를 지웠습니다.'); route(); });
    armDelete2($('dsubs'), () => { db.subs = []; save(); toast('제출 기록을 지웠습니다.'); route(); });
    armDelete2($('dreset'), () => { db = blank(); save(); toast('처음 상태로 돌렸습니다.'); route(); });
  }
  function armDelete2(btn, fn) {
    const label = btn.textContent;
    let armed = false;
    btn.addEventListener('click', () => {
      if (!armed) { armed = true; btn.textContent = '한 번 더 누르면 실행'; setTimeout(() => { armed = false; btn.textContent = label; }, 3000); return; }
      fn();
    });
  }


  /* ───────── 계정 (온라인) ───────── */
  function viewLogin() {
    if (!ONLINE) { location.hash = '#home'; return; }
    if (N.me) { location.hash = '#account'; return; }
    let mode = sessionStorage.getItem('moj-login-mode') || 'in';
    const draw = () => {
      view.innerHTML = `<div class="authbox panel ed">
        <div class="kptabs" role="tablist"><button type="button" role="tab" aria-selected="${mode === 'in'}" data-m="in">로그인</button><button type="button" role="tab" aria-selected="${mode === 'up'}" data-m="up">회원가입</button></div>
        <form id="af" class="ed" style="gap:14px">
          <label class="f">아이디<input type="text" id="ah" autocomplete="username" autocapitalize="off" spellcheck="false" maxlength="20" required></label>
          <label class="f">비밀번호<input type="password" id="ap" autocomplete="${mode === 'in' ? 'current-password' : 'new-password'}" required minlength="6"></label>
          ${mode === 'up' ? '<label class="f">비밀번호 확인<input type="password" id="ap2" autocomplete="new-password" required minlength="6"></label><p class="small muted" style="margin:0">아이디는 영문, 숫자, 밑줄(_)로 3~20자입니다. 가입한 뒤에는 바꿀 수 없습니다. 비밀번호를 잊으면 관리자에게 초기화를 부탁해야 하니 잘 기억해 두세요.</p>' : ''}
          <p class="small" id="amsg" role="alert" style="margin:0;color:var(--bad)"></p>
          <button class="btn pri" type="submit" id="ago">${mode === 'in' ? '로그인' : '가입하기'}</button>
        </form></div>`;
      view.querySelectorAll('[data-m]').forEach((b) => b.addEventListener('click', () => { mode = b.dataset.m; sessionStorage.setItem('moj-login-mode', mode); draw(); }));
      document.getElementById('af').addEventListener('submit', async (e) => {
        e.preventDefault();
        const h = document.getElementById('ah').value.trim(), pw = document.getElementById('ap').value;
        const msg = document.getElementById('amsg'), go = document.getElementById('ago');
        if (mode === 'up' && pw !== document.getElementById('ap2').value) { msg.textContent = '비밀번호 확인이 맞지 않습니다.'; return; }
        go.disabled = true; msg.textContent = '';
        try {
          if (mode === 'in') await N.signIn(h, pw); else await N.signUp(h, pw);
          await reload(); toast(mode === 'in' ? `${N.me.handle}님, 어서 오세요.` : '가입했습니다.'); location.hash = '#home';
        } catch (err) { msg.textContent = err.message; go.disabled = false; }
      });
      document.getElementById('ah').focus();
    };
    draw();
  }
  function viewAccount() {
    if (!ONLINE) { location.hash = '#data'; return; }
    if (!N.me) { location.hash = '#login'; return; }
    view.innerHTML = `<h1 class="pt">계정</h1><div class="grid">
      <section class="panel ed"><div class="ph"><h2>${esc(N.me.handle)}</h2>${N.me.is_super ? '<span class="chip on">최고 관리자</span>' : N.me.is_admin ? '<span class="chip on">관리자</span>' : ''}</div>
        <p class="small muted" style="margin:0">가입 ${fmtTime(Date.parse(N.me.created_at)).slice(0, 10)}</p>
        <div class="row"><a class="btn" href="#profile">프로필</a><a class="btn" href="#u/${encodeURIComponent(N.me.handle)}">남에게 보이는 프로필</a><button class="btn" id="aout">로그아웃</button></div></section>
      <section class="panel ed"><div class="ph"><h2>비밀번호 바꾸기</h2></div>
        <label class="f">새 비밀번호<input type="password" id="np1" autocomplete="new-password" minlength="6"></label>
        <label class="f">새 비밀번호 확인<input type="password" id="np2" autocomplete="new-password" minlength="6"></label>
        <div class="row"><button class="btn" id="npgo">바꾸기</button><span class="small" id="npmsg"></span></div></section>
      ${(db.hidden || []).some((p) => p.author === N.user.id) ? `<section class="panel"><div class="ph"><h2>내가 낸 문제</h2></div><table><tbody>${db.hidden.filter((p) => p.author === N.user.id).map((p) => `<tr><td class="n">${p.id}</td><td><a href="#p-${p.id}">${inline(ptl(p))}</a></td><td class="small">${p.status === 'pending' ? '승인 대기' : '반려'}${p.note ? ' · ' + esc(p.note) : ''}</td></tr>`).join('')}</tbody></table></section>` : ''}
    </div>`;
    document.getElementById('aout').addEventListener('click', logout);
    document.getElementById('npgo').addEventListener('click', async () => {
      const a = document.getElementById('np1').value, b = document.getElementById('np2').value, m = document.getElementById('npmsg');
      if (a !== b) { m.textContent = '두 칸이 다릅니다.'; return; }
      try { await N.changePassword(a); m.textContent = '바꿨습니다.'; document.getElementById('np1').value = document.getElementById('np2').value = ''; } catch (e) { m.textContent = e.message; }
    });
  }
  /* 관리: 출제 승인, 관리자 지정 */
  let reviewAt = 0;
  function viewReview() {
    if (!ONLINE || !N.isAdmin()) { location.hash = '#home'; return; }
    if (Date.now() - reviewAt > 5000) { reviewAt = Date.now(); reload().then(() => { if (location.hash === '#review') viewReview(); }); }
    const pend = (db.hidden || []).filter((p) => p.status === 'pending').sort((a, b) => a.id - b.id);
    const lvOpts = (sel) => M.LEVELS.map((L) => `<option value="${L.lv}" ${L.lv === sel ? 'selected' : ''}>${esc(L.label)}</option>`).join('');
    view.innerHTML = `<h1 class="pt">관리</h1><p class="sub">회원이 낸 문제를 확인하고 공개합니다. 문제를 눌러 직접 풀어 보거나 고친 뒤 승인할 수 있습니다.</p>
      <section class="panel" style="margin-bottom:20px"><div class="ph"><h2>승인 대기 ${pend.length}</h2></div>
        ${pend.length ? `<div class="scroll"><table class="stack"><thead><tr><th>번호</th><th>제목</th><th>과목</th><th>난이도</th><th>처리</th></tr></thead><tbody>${pend.map((p) => `<tr><td class="n">${p.id}</td><td><a href="#p-${p.id}">${inline(ptl(p))}</a></td><td class="small">${esc(p.subject || '')}</td><td><select data-lv="${p.id}" aria-label="공개 난이도">${lvOpts(p.lv)}</select></td><td><div class="row"><button class="btn sm pri" data-ok="${p.id}">승인</button><button class="btn sm del" data-no="${p.id}">반려</button></div></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">대기 중인 문제가 없습니다.</div>'}
      </section>
      ${N.isSuper() ? `<section class="panel ed"><div class="ph"><h2>관리자 지정</h2><span class="small muted">최고 관리자만 할 수 있습니다</span></div><div id="admlist" class="small muted">불러오는 중…</div>
        <div class="row"><input type="text" id="admh" placeholder="아이디" style="max-width:220px" aria-label="아이디"><button class="btn sm" id="admadd">관리자로</button><button class="btn sm" id="admrm">관리자 해제</button></div></section>` : ''}`;
    view.querySelectorAll('[data-ok],[data-no]').forEach((b) => b.addEventListener('click', async () => {
      const ok = !!b.dataset.ok, pid = +(b.dataset.ok || b.dataset.no);
      const lv = +view.querySelector(`[data-lv="${pid}"]`).value;
      const why = ok ? '' : (prompt('반려 사유 (선택)') || '');
      try { await N.review(pid, ok, lv, why); } catch (e) { toast(e.message); return; }
      const p = byId(pid);
      if (p) { p.lv = lv; p.note = why; p.status = ok ? 'approved' : 'rejected'; if (ok) { db.hidden = db.hidden.filter((x) => x.id !== pid); db.problems = db.problems.concat(p).sort((a, c) => a.id - c.id); } }
      toast(ok ? `${pid}번을 공개했습니다.` : `${pid}번을 반려했습니다.`); viewReview();
    }));
    if (N.isSuper()) {
      const drawAdm = () => N.admins().then((rows) => { const el = document.getElementById('admlist'); if (el) el.innerHTML = rows.map((r) => `<span class="chip">${esc(r.handle)}${r.is_super ? ' (최고)' : ''}</span>`).join(' '); });
      drawAdm();
      const set = (flag) => async () => { const h = document.getElementById('admh').value.trim(); if (!h) return; try { await N.setAdmin(h, flag); toast('바꿨습니다.'); drawAdm(); } catch (e) { toast(e.message); } };
      document.getElementById('admadd').addEventListener('click', set(true));
      document.getElementById('admrm').addEventListener('click', set(false));
    }
  }
  /* 다른 회원의 프로필 */
  function viewUser(h) {
    if (!ONLINE) { location.hash = '#profile'; return; }
    view.innerHTML = '<div class="panel empty">불러오는 중…</div>';
    N.userPage(h).then((u) => {
      if (!u) { view.innerHTML = '<div class="panel empty">없는 회원입니다.</div>'; return; }
      const saved = db;
      db = fakeDb((u.subs || []).map((x, i) => ({ id: i, pid: x.pid, v: x.v, at: x.at })), 0, { name: u.handle, bio: u.bio, bg: u.bg, accent: u.accent, badge: u.badge, avatar: u.avatar, banner: u.banner });
      try { viewProfile(true); } finally { db = saved; }
      const pb = view.querySelector('.pban .pid'); if (pb && window.MOJExt) MOJExt.friendButton(pb, u.handle);
    }).catch((e) => { view.innerHTML = `<div class="panel empty">${esc(e.message)}</div>`; });
  }

  function setDb(d) {
    d.problems.forEach((p) => { if (p.opt) { p[p.type] = Object.assign({}, p.opt); if (p.type === 'form') p.expr = Object.assign({}, p.opt); } });
    db = d; S.fit(db.problems);
  }
  function whoAmI() {
    document.querySelectorAll('[data-nav=review]').forEach((a) => (a.hidden = !N.isAdmin()));
    document.querySelectorAll('[data-nav=data]').forEach((a) => (a.hidden = true));
    drawMe();
  }
  let turn = 0;
  /* 서버에서 새로 받는다. 화면에 보이는 것과 달라졌으면 참 */
  async function reload() {
    if (!ONLINE) return false;
    const my = ++turn, was = db; let d;
    try { d = await N.load(); } catch (e) { if (my === turn) toast(e.message); whoAmI(); return false; }
    if (my !== turn || d.uid !== (N.user ? N.user.id : '')) return false; /* 그사이 다시 불렀거나 로그인이 바뀌었다 */
    /* 받는 동안 낸 제출은 잃지 않는다 */
    if (was.uid === d.uid) { const have = new Set(d.subs.map((s) => s.id)), top = d.subs.reduce((m, s) => Math.max(m, s.id), 0); was.subs.forEach((s) => { if (s.id > top && !have.has(s.id)) d.subs.push(s); }); }
    setDb(d); whoAmI();
    if (window.MOJExt && MOJExt.userChanged) MOJExt.userChanged();
    return !d.same;
  }
  /* 뒤에서 받은 자료로 화면을 다시 그린다. 입력하던 것이 있으면 건드리지 않는다 */
  function refreshView() {
    const h = (location.hash || '#home').slice(1).replace(/-\d+$/, ''), a = document.activeElement;
    const empty = !!view.querySelector('[data-wait]') || /없는 문제입니다/.test(view.textContent.slice(0, 80));
    if (!empty) {
      if (/^(edit|new|write|bookedit|account|login|sync|dm\/|group|friends|contest|review|data)/.test(h)) return;
      if (a && view.contains(a) && /^(INPUT|TEXTAREA|SELECT|MATH-FIELD)$/.test(a.tagName)) return;
      if ([...view.querySelectorAll('math-field,#slots input')].some((x) => (x.value || '').trim()) || (h === 'p' && view.querySelector('.verdict,details[open],dialog'))) return;
    }
    route(true);
  }

  /* 예시 문제의 채점 옵션 자리 맞추기 */
  db.problems.forEach((p) => { if (p.opt) { p[p.type] = Object.assign({}, p.opt); if (p.type === 'form') p.expr = Object.assign({}, p.opt); } });
  const API = { inline, ptl, T_, db: () => db, save, byId, toast, route, renderStmt, fmtTime, badge, armDelete: armDelete2, upsertLive, solvedSet, M, view, net: N, online: ONLINE, reload, rankRows, mathField, attachKeypad };
  /* 화면을 그린 뒤 수식 입력기를 받고, 입력칸이 있는 화면이면 바꿔 끼운다 */
  async function bringML() {
    if (HAS_ML) return;
    try { await load1('vendor/mathlive/mathlive.min.js'); await customElements.whenDefined('math-field'); } catch (e) { return; }
    HAS_ML = !!window.MathfieldElement; if (!HAS_ML) return;
    setupML();
    if (/^#(p-|new|edit)/.test(location.hash) && view.querySelector('[data-raw-tex]') && ![...view.querySelectorAll('[data-raw-tex]')].some((x) => x.value.trim() || x === document.activeElement)) route(true);
  }
  const soon = (f) => (window.requestIdleCallback ? requestIdleCallback(f, { timeout: 1200 }) : setTimeout(f, 200));
  const needML = () => /^#(p-|new|edit)/.test(location.hash);
  if (ONLINE) {
    view.innerHTML = '<div class="panel empty" data-wait>서버에서 문제를 불러오는 중…</div>';
    (async () => {
      let shown = false;
      const start = (d) => { setDb(d); whoAmI(); shown = true; route(); if (needML()) bringML(); };
      const langs = bootLang();
      const snap = await N.peek().catch(() => null), who = N.user ? N.user.id : '';
      if (window.MOJExt) MOJExt.init(API);
      if (snap) { await langs; start(snap); }
      const real = N.init().catch(() => { /* 로그인 정보 없음 */ });
      if (!snap) {
        /* 처음 온 브라우저: 함께 올려 둔 문제 묶음으로 먼저 그리고, 서버 자료는 이어서 받는다 */
        try { const b = await N.base(); await langs; await real; if (N.me) b.profile = { name: N.me.handle }; start(b); } catch (e) { /* 서버 자료를 기다린다 */ }
      }
      await real; N.ready = true;
      if (shown && (!snap || who !== (N.user ? N.user.id : ''))) { whoAmI(); if (window.MOJExt) MOJExt.userChanged(); if (/^#(dm|friends|group|contest|board|post|write|notices|review|rank|status|u\/)/.test(location.hash)) route(true); }
      const diff = await reload(); await langs;
      bootDone();
      if (!shown) route(); else if (diff) refreshView();
      N.onAuth(async () => { await reload(); route(true); });
      if (needML()) bringML(); else soon(bringML);
      if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => {});
    })();
  } else {
    if (window.MOJExt) MOJExt.init(API);
    bootLang().then(() => { route(); if (needML()) bringML(); else soon(bringML); });
  }
  addEventListener('hashchange', () => { if (needML()) bringML(); });
}
