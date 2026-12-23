/* MOJ 공유 기능: 공지, 게시판, 대회, 실시간 문제 추가.
   공유 저장소(db)에 연결되면 여러 사람이 같은 글과 대회를 보고, 연결되지 않으면 이 기기에만 저장한다. */
window.MOJExt = (() => {
  let A = null; /* app.js가 넘겨주는 도구 */
  const views = {};
  const LKEY = 'moj-social-v1';
  const COLS = ['notices', 'posts', 'replies', 'contests', 'cres', 'live', 'cqa'];
  const C = { mode: 'local', db: null, uid: 'local', real: true, canWrite: true, data: {}, loaded: false };
  /* 미리보기 중에는 관리자도 참가자로 취급한다 */
  Object.defineProperty(C, 'admin', { get: () => C.real && !previewing() });
  COLS.forEach((c) => (C.data[c] = []));

  /* ── 로컬 저장 ── */
  function lload() { try { return JSON.parse(localStorage.getItem(LKEY)) || {}; } catch (e) { return {}; } }
  function lsave(d) { try { localStorage.setItem(LKEY, JSON.stringify(d)); } catch (e) { /* 저장 불가 */ } }
  function localInit() {
    const d = lload();
    COLS.forEach((c) => (C.data[c] = Object.entries(d[c] || {}).map(([id, v]) => Object.assign({ id }, v))));
    C.loaded = true;
  }
  const newId = () => String(Date.now()) + String(Math.floor(Math.random() * 900) + 100);

  async function put(col, id, body) {
    if (C.mode === 'server') {
      const isNew = !C.data[col].some((x) => x.id === id);
      try { await A.net.put(col, id, body, isNew); } catch (e) { A.toast(e.message); return false; }
      await refresh(col); return true;
    }
    if (C.mode === 'cloud') {
      try { await C.db.collection(col).doc(id).set(body); return true; } catch (e) {
        A.toast(e && e.code === 'quota_exceeded' ? '저장 공간이 가득 찼습니다.' : '저장하지 못했습니다. 이 화면에서는 글을 쓸 권한이 없을 수 있습니다.');
        return false;
      }
    }
    const d = lload(); d[col] = d[col] || {}; d[col][id] = body; lsave(d);
    const i = C.data[col].findIndex((x) => x.id === id);
    const row = Object.assign({ id }, body);
    if (i >= 0) C.data[col][i] = row; else C.data[col].push(row);
    changed(col); return true;
  }
  async function del(col, id) {
    if (C.mode === 'server') { try { await A.net.del(col, id); } catch (e) { A.toast(e.message); } await refresh(col); return; }
    if (C.mode === 'cloud') { try { await C.db.collection(col).doc(id).delete(); } catch (e) { A.toast('지우지 못했습니다.'); } return; }
    const d = lload(); if (d[col]) delete d[col][id]; lsave(d);
    C.data[col] = C.data[col].filter((x) => x.id !== id); changed(col);
  }

  /* ── MOJ 서버 (Supabase) ── */
  const SCOLS = ['notices', 'posts', 'replies', 'contests'];
  async function refresh(col) {
    const was = C.loaded && JSON.stringify(C.data[col]);
    try { C.data[col] = await A.net.rows(col); if (was !== JSON.stringify(C.data[col])) A.net.keep('soc-' + col, C.data[col]); } catch (e) { /* 다음에 다시 */ }
    if (col === 'contests') { const p = JSON.stringify([CP, EN]); await loadPids(); if (p !== JSON.stringify([CP, EN])) { changed(col); return; } }
    if (was !== JSON.stringify(C.data[col])) changed(col);
  }
  /* 실시간 연결이 끊겨도 화면에 들어올 때마다 새로 받는다 */
  const seen = {};
  function freshen(...cols) {
    if (C.mode !== 'server') return;
    cols.forEach((c) => { if (Date.now() - (seen[c] || 0) > 8000) { seen[c] = Date.now(); refresh(c); } });
  }
  function serverUser() {
    const N = A.net;
    C.uid = N.user ? N.user.id : '';
    C.real = N.isAdmin();
    C.canWrite = !!N.me;
  }
  async function serverInit() {
    C.mode = 'server';
    COLS.forEach((c) => (C.data[c] = []));
    serverUser();
    await Promise.all(SCOLS.map(async (c) => { const o = await A.net.cached('soc-' + c); if (o && !C.data[c].length) { C.data[c] = o; C.loaded = true; } }));
    if (C.loaded) rerender();
    await Promise.all(SCOLS.map(refresh));
    C.loaded = true;
    SCOLS.forEach((col) => A.net.watch(col, () => refresh(col)));
    rerender();
  }

  /* ── 공유 저장소 연결 ── */
  async function connect() {
    if (!(window.claude && typeof claude.use === 'function')) return;
    let db = null, user = null;
    try { [db, user] = await Promise.all([claude.use('db'), claude.use('user')]); } catch (e) { return; }
    if (!db) return;
    C.db = db; C.mode = 'cloud';
    COLS.forEach((c) => (C.data[c] = []));
    try {
      C.uid = (user && (await user.id())) || '';
      const own = user ? await user.isOwner() : false;
      const ed = user ? await user.canEdit() : false;
      C.real = !!(own || ed);
      const cw = user ? await user.can('data.write') : null;
      C.canWrite = cw !== false;
    } catch (e) { C.real = false; }
    const timer = setTimeout(() => { if (!C.loaded) { C.slow = true; rerender(); } }, 10000);
    COLS.forEach((col) => {
      db.collection(col).onSnapshot((snap) => {
        C.data[col] = snap.docs.filter((d) => d.exists).map((d) => Object.assign({ id: d.id }, d.data()));
        if (!snap.metadata.fromCache) { C.loaded = true; C.slow = false; clearTimeout(timer); }
        changed(col);
      }, () => { C.loaded = true; clearTimeout(timer); });
    });
    rerender();
  }

  function changed(col) {
    if (col === 'live') { A.upsertLive(C.data.live.map((x) => x.p).filter((p) => p && p.id)); }
    rerender(col);
  }
  let rt = 0;
  function rerender(col) {
    clearTimeout(rt);
    rt = setTimeout(() => {
      /* 글을 쓰는 중에는 화면을 다시 그리지 않는다 */
      const a = document.activeElement;
      if (a && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && a.type !== 'button') || a.tagName === 'MATH-FIELD' || a.tagName === 'SELECT')) return;
      const h = (location.hash || '#home').slice(1).replace(/-\d+$/, '');
      const live = { home: 1, board: 1, post: 1, notices: 1, contests: 1, contest: 1, problems: col === 'live', p: col === 'posts' };
      if (live[h]) A.route(true);
    }, 150);
  }

  /* ── 도구 ── */
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nick = () => (C.mode === 'server' ? (A.net.me ? A.net.me.handle : '손님') : (A.db().profile && A.db().profile.name) || '익명');
  const ago = (t) => { const s = (Date.now() - t) / 1000; if (s < 60) return '방금'; if (s < 3600) return Math.floor(s / 60) + '분 전'; if (s < 86400) return Math.floor(s / 3600) + '시간 전'; return A.fmtTime(t).slice(0, 10); };
  const mine = (x) => x.uid === C.uid;
  const KINDS = { q: '질문', h: '힌트', f: '자유' };
  const syncNote = () => (C.mode === 'server' ? '' : C.mode === 'cloud'
    ? (C.slow ? '<p class="small muted">공유 저장소의 응답이 늦습니다. 보이는 내용이 최신이 아닐 수 있습니다.</p>' : '')
    : '<p class="small muted">공유 저장소에 연결되지 않아 이 기기에만 저장됩니다.</p>');

  /* ── 공지 ── */
  function noticesSorted() { return C.data.notices.slice().sort((a, b) => (b.pin ? 1 : 0) - (a.pin ? 1 : 0) || b.at - a.at); }
  function noticePanelHtml() {
    const ns = noticesSorted().slice(0, 3);
    return `<div class="panel notice"><div class="ph"><h2>공지사항</h2><a href="#notices">모두 보기</a></div>${ns.length ? ns.map((n) => `<a class="nrow" href="#notices"><span>${n.pin ? '<b class="pin">고정</b> ' : ''}${esc(n.title)}</span><time>${ago(n.at)}</time></a>`).join('') : '<p class="small muted" style="margin:0">아직 공지가 없습니다.</p>'}</div>`;
  }
  views.notices = () => {
    freshen('notices');
    const ns = noticesSorted();
    A.view.innerHTML = `<h1 class="pt">공지사항</h1><p class="sub">관리자가 올리는 안내입니다.</p>${syncNote()}
      ${C.admin ? `<section class="panel" style="margin-bottom:20px"><div class="ph"><h2>공지 쓰기</h2></div><div class="ed"><label class="f">제목<input type="text" id="nt" maxlength="80"></label><label class="f">내용 ($수식$ 사용 가능)<textarea id="nb"></textarea></label><label class="row small"><input type="checkbox" id="np"> 맨 위에 고정</label><div class="row"><button class="btn pri" id="ngo">공지 올리기</button></div></div></section>` : ''}
      <div class="grid">${ns.length ? ns.map((n) => `<article class="panel"><div class="ph"><h2>${n.pin ? '<b class="pin">고정</b> ' : ''}${esc(n.title)}</h2><span class="small muted">관리자 · ${A.fmtTime(n.at)}</span></div><div class="stmt">${A.renderStmt(n.body)}</div>${C.admin ? `<div class="row"><button class="btn sm" data-pin="${esc(n.id)}">${n.pin ? '고정 풀기' : '고정'}</button><button class="btn sm del" data-del="${esc(n.id)}">지우기</button></div>` : ''}</article>`).join('') : '<div class="panel empty">공지가 없습니다.</div>'}</div>`;
    if (!C.admin) return;
    document.getElementById('ngo').addEventListener('click', async () => {
      const title = document.getElementById('nt').value.trim(), body = document.getElementById('nb').value.trim();
      if (!title) { A.toast('제목을 입력하세요.'); return; }
      if (await put('notices', newId(), { title, body, pin: document.getElementById('np').checked, at: Date.now() })) { A.toast('공지를 올렸습니다.'); A.route(true); }
    });
    A.view.querySelectorAll('[data-del]').forEach((b) => A.armDelete(b, () => del('notices', b.dataset.del)));
    A.view.querySelectorAll('[data-pin]').forEach((b) => b.addEventListener('click', () => { const n = C.data.notices.find((x) => x.id === b.dataset.pin); if (n) { const { id, ...rest } = n; put('notices', id, Object.assign(rest, { pin: !n.pin })); } }));
  };

  /* ── 게시판 ── */
  const bf = { kind: '', pid: '' };
  function postRows(list) {
    const rc = {}; C.data.replies.forEach((r) => (rc[r.post] = (rc[r.post] || 0) + 1));
    return list.length ? `<div class="scroll"><table class="stack ln l-post"><thead><tr><th>분류</th><th>제목</th><th>문제</th><th>쓴 사람</th><th>댓글</th><th>시간</th></tr></thead><tbody>${list.map((x) => `<tr><td><span class="kind k${esc(x.kind)}">${KINDS[x.kind] || '자유'}</span></td><td><a href="#post-${esc(x.id)}">${esc(x.title)}</a>${x.solved ? ' <span class="chip">해결</span>' : ''}</td><td>${x.pid ? `<a href="#p-${+x.pid}">${+x.pid}</a>` : '<span class="muted">–</span>'}</td><td>${esc(x.nick)}</td><td>${rc[x.id] || 0}</td><td class="small muted">${ago(x.at)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">글이 없습니다.</div>';
  }
  views.board = () => {
    freshen('posts', 'replies');
    let list = C.data.posts.slice().sort((a, b) => b.at - a.at);
    if (bf.kind) list = list.filter((x) => x.kind === bf.kind);
    if (bf.pid) list = list.filter((x) => String(x.pid) === String(bf.pid));
    A.view.innerHTML = `<h1 class="pt">게시판</h1><p class="sub">문제에 대한 질문, 힌트, 자유로운 이야기를 나눕니다. 힌트 글은 누르기 전까지 가려집니다.</p>${syncNote()}
      <div class="panel"><div class="row" style="margin-bottom:14px;justify-content:space-between"><div class="row" role="group" aria-label="분류">${[['', '전체'], ['q', '질문'], ['h', '힌트'], ['f', '자유']].map(([k, n]) => `<button class="chip ${bf.kind === k ? 'on' : ''}" data-k="${k}">${n}</button>`).join('')}
        <label class="row small" style="gap:6px">문제 번호<input type="number" id="bpid" value="${esc(bf.pid)}" style="width:110px;min-height:36px"></label></div>
        ${C.canWrite ? '<a class="btn pri sm" href="#write">글쓰기</a>' : ''}</div>${postRows(list)}</div>`;
    A.view.querySelectorAll('[data-k]').forEach((b) => b.addEventListener('click', () => { bf.kind = b.dataset.k; views.board(); }));
    document.getElementById('bpid').addEventListener('change', (e) => { bf.pid = e.target.value.trim(); views.board(); });
  };
  views.write = () => {
    if (!C.canWrite) { location.hash = C.mode === 'server' ? '#login' : '#board'; return; }
    const pre = sessionStorage.getItem('moj-write-pid') || '';
    sessionStorage.removeItem('moj-write-pid');
    A.view.innerHTML = `<h1 class="pt">글쓰기</h1><p class="sub">수식은 $x^2$처럼 달러 기호로 감쌉니다. 남이 볼 답이나 풀이 전체는 힌트로 올려 주세요.</p>
      <div class="panel ed"><div class="two"><label class="f">분류<select id="wk"><option value="q">질문</option><option value="h">힌트</option><option value="f">자유</option></select></label><label class="f">문제 번호 (선택)<input type="number" id="wp" value="${esc(pre)}"></label></div>
      ${C.mode === 'server' ? '' : `<label class="f">닉네임<input type="text" id="wn" maxlength="20" value="${esc(nick())}"></label>`}
      <label class="f">제목<input type="text" id="wt" maxlength="80"></label><label class="f">내용<textarea id="wb" style="min-height:200px"></textarea></label>
      <div class="f"><span class="small muted">미리 보기</span><div class="stmt pv" id="wpv"></div></div>
      <div class="row"><button class="btn pri" id="wgo">올리기</button><a class="btn" href="#board">취소</a></div></div>`;
    const pv = () => (document.getElementById('wpv').innerHTML = A.renderStmt(document.getElementById('wb').value));
    document.getElementById('wb').addEventListener('input', pv);
    document.getElementById('wgo').addEventListener('click', async () => {
      const title = document.getElementById('wt').value.trim(), body = document.getElementById('wb').value.trim();
      if (!title || !body) { A.toast('제목과 내용을 모두 입력하세요.'); return; }
      const nk = C.mode === 'server' ? nick() : (document.getElementById('wn').value.trim() || '익명');
      const id = newId();
      const ok = await put('posts', id, { kind: document.getElementById('wk').value, pid: +document.getElementById('wp').value || 0, title, body, nick: nk, uid: C.uid, at: Date.now() });
      if (ok) location.hash = '#post-' + id;
    });
  };
  views.post = (id) => {
    freshen('posts', 'replies');
    const x = C.data.posts.find((p) => p.id === String(id));
    if (!x) { A.view.innerHTML = `<div class="panel empty">${C.loaded ? '없는 글입니다.' : '글을 불러오는 중입니다.'} <a href="#board">게시판</a></div>`; return; }
    const rs = C.data.replies.filter((r) => r.post === x.id).sort((a, b) => a.at - b.at);
    const canMod = (o) => mine(o) || C.admin;
    const body = A.renderStmt(x.body);
    A.view.innerHTML = `<p class="small"><a href="#board">← 게시판</a></p>
      <article class="panel"><div class="phead"><span class="kind k${esc(x.kind)}">${KINDS[x.kind] || '자유'}</span>${x.pid ? `<a class="chip" href="#p-${+x.pid}">${+x.pid}번 문제</a>` : ''}${x.solved ? '<span class="chip on">해결</span>' : ''}</div>
        <h1 class="ptitle">${esc(x.title)}</h1><p class="small muted">${esc(x.nick)} · ${A.fmtTime(x.at)}</p>
        ${x.kind === 'h' ? `<details class="hint"><summary>힌트 보기</summary><div class="stmt">${body}</div></details>` : `<div class="stmt">${body}</div>`}
        ${canMod(x) ? `<div class="row">${x.kind === 'q' ? `<button class="btn sm" id="psolve">${x.solved ? '해결 표시 풀기' : '해결됨으로 표시'}</button>` : ''}<button class="btn sm del" id="pdel">글 지우기</button></div>` : ''}
      </article>
      <section class="panel" style="margin-top:20px"><div class="ph"><h2>댓글 ${rs.length}</h2></div>
        ${rs.map((r) => `<div class="reply${r.hint ? ' rh' : ''}"><p class="small muted" style="margin:0 0 4px"><b>${esc(r.nick)}</b> · ${ago(r.at)}${canMod(r) ? ` · <button class="linkbtn" data-rdel="${esc(r.id)}">지우기</button>` : ''}</p>${r.hint ? `<details><summary>힌트 댓글 보기</summary><div class="stmt">${A.renderStmt(r.body)}</div></details>` : `<div class="stmt">${A.renderStmt(r.body)}</div>`}</div>`).join('') || '<p class="muted small">첫 댓글을 남겨 보세요.</p>'}
        ${C.canWrite ? `<div class="ed" style="margin-top:16px"><textarea id="rb" placeholder="댓글 ($수식$ 사용 가능)" style="min-height:90px"></textarea><div class="row"><label class="row small"><input type="checkbox" id="rh"> 힌트라서 가려 두기</label><button class="btn pri sm" id="rgo">댓글 달기</button></div></div>` : ''}
      </section>`;
    const pd = document.getElementById('pdel');
    if (pd) A.armDelete(pd, async () => { await del('posts', x.id); location.hash = '#board'; });
    const ps = document.getElementById('psolve');
    if (ps) ps.addEventListener('click', () => { const { id: _i, ...rest } = x; put('posts', x.id, Object.assign(rest, { solved: !x.solved })); });
    A.view.querySelectorAll('[data-rdel]').forEach((b) => A.armDelete(b, () => del('replies', b.dataset.rdel)));
    const rg = document.getElementById('rgo');
    if (rg) rg.addEventListener('click', async () => {
      const body = document.getElementById('rb').value.trim();
      if (!body) return;
      if (await put('replies', newId(), { post: x.id, body, hint: document.getElementById('rh').checked, nick: nick(), uid: C.uid, at: Date.now() })) { document.getElementById('rb').value = ''; document.activeElement.blur(); A.route(true); }
    });
  };
  /* 문제 화면 옆 칸 */
  function problemAside(p, box) {
    const ps = C.data.posts.filter((x) => +x.pid === p.id).sort((a, b) => b.at - a.at);
    box.innerHTML = `<div class="ph"><h2>질문과 힌트</h2><span class="small muted">${ps.length}개</span></div>
      ${ps.slice(0, 5).map((x) => `<p style="margin:0 0 8px"><span class="kind k${esc(x.kind)}">${KINDS[x.kind] || '자유'}</span> <a href="#post-${esc(x.id)}">${esc(x.title)}</a></p>`).join('') || '<p class="small muted" style="margin:0 0 10px">아직 글이 없습니다.</p>'}
      <div class="row">${ps.length > 5 ? '<button class="btn sm" id="pball">모두 보기</button>' : ''}${C.canWrite ? '<button class="btn sm" id="pbw">질문·힌트 쓰기</button>' : ''}</div>`;
    const a = box.querySelector('#pball'); if (a) a.addEventListener('click', () => { bf.pid = String(p.id); bf.kind = ''; location.hash = '#board'; });
    const w = box.querySelector('#pbw'); if (w) w.addEventListener('click', () => { sessionStorage.setItem('moj-write-pid', p.id); location.hash = '#write'; });
  }

  /* ── 대회 ── */
  const cstate = (c, now = Date.now()) => (c.cancel ? 'cancel' : now < c.start ? 'soon' : now < c.end ? 'run' : 'done');
  const CS = { soon: '예정', run: '진행 중', done: '종료', cancel: '취소됨' };
  function preview() { if (!C.real) return null; try { return JSON.parse(sessionStorage.getItem('moj-prev')); } catch (e) { return null; } }
  function previewing() {
    const pv = preview(); if (!pv || !pv.id) return false;
    if (location.hash === '#contest-' + pv.id) return true;
    const m = location.hash.match(/^#p-(\d+)$/), c = m && C.data.contests.find((x) => x.id === pv.id);
    return !!(c && pidsOf(c).includes(+m[1]));
  }
  const contestOf = (id) => {
    const c = C.data.contests.find((x) => x.id === String(id)), pv = c && preview();
    return pv && pv.id === c.id ? Object.assign({}, c, { start: pv.at, end: pv.at + (c.end - c.start), cancel: false, preview: true }) : c;
  };
  const LET = (i) => String.fromCharCode(65 + i);
  const strip = (t) => String(t || '').replace(/^\s*\[[^\]]*\]\s*/, '');
  const dur = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? h + ':' : '') + String(m).padStart(2, '0') + ':' + String(x).padStart(2, '0'); };
  const toLocalInput = (t) => { const d = new Date(t - new Date(t).getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };
  /* 서버에서는 문제 목록이 따로 있다 (시작 전에는 관리자만 받는다) */
  let CP = {};
  let pidsDone; const pidsOk = new Promise((r) => { pidsDone = r; });
  async function loadPids() { try { await loadPids0(); } finally { pidsDone(); } }
  async function loadPids0() { if (C.mode === 'server') { try { CP = await A.net.contestPids(); } catch (e) { /* 다음에 */ } try { EN = (await A.net.entries()) || EN; } catch (e) { /* 다음에 */ } } }
  let EN = [];
  const myUid = () => (A.net && A.net.user ? A.net.user.id : null);
  const entered = (c) => C.mode !== 'server' || EN.some((e) => e.cid === c.id && e.uid === myUid());
  const entrants = (c) => EN.filter((e) => e.cid === c.id).length;
  const pidsOf = (c) => (C.mode === 'server' ? CP[c.id] || c.pids : c.pids) || [];
  const SC = (c) => Object.assign({ type: 'icpc', pen: 20, pts: [], freeze: 0 }, c.scoring || {});
  const SCDESC = (c) => { const k = SC(c); return k.type === 'score'
    ? `점수제: 맞힌 문제의 배점 합이 높은 순, 같으면 패널티(맞힌 시각(분) + 틀린 횟수 × ${k.pen}분)가 적은 순${k.freeze ? ` · 끝나기 ${k.freeze}분 전부터 순위표 동결` : ''}`
    : `맞힌 수가 많은 순, 같으면 패널티(맞힌 시각(분) + 그 전에 틀린 횟수 × ${k.pen}분)가 적은 순${k.freeze ? ` · 끝나기 ${k.freeze}분 전부터 순위표 동결` : ''}`; };

  function scoringForm(c) {
    const k = SC(c || {});
    return `<fieldset class="f" style="border:1px solid var(--line);border-radius:12px;padding:12px"><legend class="small">점수 산정</legend>
      <div class="two"><label class="f">방식<select id="kt"><option value="icpc" ${k.type === 'icpc' ? 'selected' : ''}>맞힌 수 + 패널티 (ICPC식)</option><option value="score" ${k.type === 'score' ? 'selected' : ''}>문제별 배점 합 + 패널티</option></select></label>
      <label class="f">틀릴 때마다 패널티 (분)<input type="number" id="kp" min="0" value="${k.pen}"></label></div>
      <div class="two"><label class="f">배점 (점수제일 때, 쉼표로 A, B, C… 순서)<input type="text" id="kpts" value="${esc((k.pts || []).join(', '))}" placeholder="예: 100, 200, 300 (비우면 모두 100점)"></label>
      <label class="f">순위표 동결 (끝나기 몇 분 전, 0이면 안 함)<input type="number" id="kf" min="0" value="${k.freeze}"></label></div></fieldset>`;
  }
  function readScoring() {
    return { type: document.getElementById('kt').value, pen: Math.max(0, +document.getElementById('kp').value || 0),
      pts: document.getElementById('kpts').value.split(/[,\s]+/).filter(Boolean).map(Number).filter((x) => x >= 0),
      freeze: Math.max(0, +document.getElementById('kf').value || 0) };
  }
  function contestForm(c) {
    const start = c ? c.start : Date.now() + 3600000, mins = c ? Math.round((c.end - c.start) / 60000) : 120;
    return `<label class="f">대회 이름<input type="text" id="ct" maxlength="60" value="${esc(c ? c.title : '')}"></label><label class="f">설명<textarea id="cd" style="min-height:80px">${esc(c ? c.desc || '' : '')}</textarea></label>
      <div class="two"><label class="f">시작<input type="datetime-local" id="cs" value="${toLocalInput(start)}"></label><label class="f">진행 시간 (분)<input type="number" id="cm" value="${mins}" min="1"></label></div>
      <label class="f">문제 번호 (쉼표로 구분, 순서대로 A, B, C…)<input type="text" id="cp" value="${c ? pidsOf(c).join(', ') : ''}" placeholder="예: 2504, 6015, 2520"></label>
      <label class="row small"><input type="checkbox" id="chide" ${!c || c.hide !== false ? 'checked' : ''}> 대회가 시작되기 전에는 문제를 관리자 말고는 아무도 못 보게 하기</label>
      ${scoringForm(c)}`;
  }
  function readForm() {
    const title = document.getElementById('ct').value.trim();
    const start = new Date(document.getElementById('cs').value).getTime();
    const mins = +document.getElementById('cm').value;
    const raw = document.getElementById('cp').value.split(/[,\s]+/).filter(Boolean).map(Number);
    const pids = raw.filter((v) => v && A.byId(v));
    if (!title || !start || !(mins > 0) || !pids.length) { A.toast('이름, 시작 시각, 시간, 있는 문제 번호를 모두 넣어 주세요.'); return null; }
    if (pids.length < raw.length) A.toast(`없는 문제 번호는 뺐습니다: ${raw.filter((v) => !pids.includes(v)).join(', ')}`);
    return { title, desc: document.getElementById('cd').value.trim(), start, end: start + mins * 60000, pids, hide: document.getElementById('chide').checked, scoring: readScoring() };
  }
  /* 대회 저장: 서버에서는 문제 목록을 따로 두고 시작 전 비공개를 건다 */
  async function saveContest(id, prev, f) {
    const body = Object.assign({}, prev || {}, { title: f.title, desc: f.desc, start: f.start, end: f.end, hide: f.hide, scoring: f.scoring, n: f.pids.length, at: (prev && prev.at) || Date.now() });
    delete body.id; delete body.uid;
    if (C.mode === 'server') {
      delete body.pids;
      const old = prev ? pidsOf(prev) : [];
      if (!(await put('contests', id, body))) return false;
      try {
        await A.net.setContestPids(id, f.pids, f.start);
        const gone = old.filter((p) => !f.pids.includes(p));
        await A.net.hideProblems(gone, null);
        await A.net.hideProblems(f.pids, f.hide && !body.cancel && f.start > Date.now() ? f.start : null);
      } catch (e) { A.toast(e.message); return false; }
      CP[id] = f.pids; await A.reload(); return true;
    }
    body.pids = f.pids;
    return put('contests', id, body);
  }

  views.contests = () => {
    freshen('contests');
    const cs = C.data.contests.slice().sort((a, b) => b.start - a.start);
    A.view.innerHTML = `<h1 class="pt">대회</h1><p class="sub">정해진 시간 안에 문제를 풀어 순위를 겨룹니다. 점수 매기는 방식은 대회마다 다르니 대회 화면에서 확인해 주세요.</p>${syncNote()}
      ${C.admin ? `<details class="panel" style="margin-bottom:20px"><summary><b>대회 만들기</b></summary><div class="ed" style="margin-top:14px">${contestForm(null)}
        <div class="row"><button class="btn pri" id="cgo">대회 만들기</button></div></div></details>` : ''}
      <div class="grid">${cs.length ? cs.map((c) => { const st = cstate(c); return `<a class="panel crow" href="#contest-${esc(c.id)}"><span class="cst ${st}">${CS[st]}</span><b>${esc(c.title)}</b><span class="small muted">${A.fmtTime(c.start)} · ${Math.round((c.end - c.start) / 60000)}분 · ${c.n || pidsOf(c).length}문제 · ${SC(c).type === 'score' ? '점수제' : '맞힌 수 + 패널티'}</span></a>`; }).join('') : '<div class="panel empty">열린 대회가 없습니다.</div>'}</div>`;
    const go = document.getElementById('cgo');
    if (go) go.addEventListener('click', async () => {
      const f = readForm(); if (!f) return;
      const id = newId();
      if (await saveContest(id, null, f)) location.hash = '#contest-' + id;
    });
  };

  /* 순위 계산 */
  function rank(c, raw, admin) {
    const k = SC(c), pids = pidsOf(c);
    const len = c.end - c.start, cut = k.freeze && !admin && Date.now() < c.end ? len - k.freeze * 60000 : Infinity;
    const rows = raw.map((r) => {
      let solved = 0, pen = 0, score = 0;
      const cells = pids.map((pid, i) => {
        const x = Object.assign({}, r.e[pid] || {});
        if (x.ac != null && x.ac >= cut) { x.frozen = true; x.ac = null; }
        if (x.ac != null) { solved++; pen += Math.floor(x.ac / 60000) + k.pen * (x.wa || 0); score += k.pts[i] != null ? k.pts[i] : 100; }
        return x;
      });
      return { nick: r.nick, me: r.me, solved, pen, score, cells };
    }).filter((r) => C.mode === 'server' || r.cells.some((x) => x.ac != null || x.wa || x.frozen));
    const key = (r) => (k.type === 'score' ? [-r.score, r.pen] : [-r.solved, r.pen]);
    rows.sort((a, b) => { const x = key(a), y = key(b); return x[0] - y[0] || x[1] - y[1]; });
    rows.forEach((r, i) => { const p = rows[i - 1]; r.rank = p && key(p)[0] === key(r)[0] && key(p)[1] === key(r)[1] ? p.rank : i + 1; });
    return { rows, frozen: cut !== Infinity && Date.now() >= c.start + cut, k };
  }
  function boardHtml(c, raw) {
    const { rows, frozen, k } = rank(c, raw, C.admin), pids = pidsOf(c);
    const head = `<tr><th>순위</th><th>이름</th>${k.type === 'score' ? '<th>점수</th>' : '<th>맞힘</th>'}<th>패널티</th>${pids.map((_, i) => `<th>${LET(i)}${k.type === 'score' ? `<br><small>${k.pts[i] != null ? k.pts[i] : 100}</small>` : ''}</th>`).join('')}</tr>`;
    const cell = (x) => (x.ac != null ? `<td class="ok">+${x.wa || ''}<br><small>${Math.floor(x.ac / 60000)}</small></td>` : x.frozen ? `<td class="fz">?${x.wa ? `<br><small>-${x.wa}</small>` : ''}</td>` : x.wa ? `<td class="no">-${x.wa}</td>` : '<td></td>');
    return (frozen ? '<p class="small muted">순위표가 동결되었습니다. 동결 뒤의 결과는 대회가 끝나면 공개됩니다.</p>' : '')
      + (rows.length ? `<div class="scroll"><table class="sb"><thead>${head}</thead><tbody>${rows.map((r) => `<tr class="${r.me ? 'mine' : ''}"><td>${r.rank}</td><td>${esc(r.nick)}</td><td><b>${k.type === 'score' ? r.score : r.solved}</b></td><td>${r.pen}</td>${r.cells.map(cell).join('')}</tr>`).join('')}</tbody></table></div>` : '<div class="empty">아직 제출이 없습니다.</div>');
  }
  /* 내 제출로 만든 대회 기록 (관리자 자동 정답은 뺀다) */
  function myCells(c) {
    const e = {}, pids = pidsOf(c);
    A.db().subs.filter((x) => x.at >= c.start && x.at < c.end && pids.includes(x.pid) && !(x.ans && x.ans.auto)).forEach((x) => { const t = (e[x.pid] = e[x.pid] || {}); if (t.ac != null) return; if (x.v === 'AC') t.ac = x.at - c.start; else t.wa = (t.wa || 0) + 1; });
    return e;
  }
  async function boardRaw(c) {
    if (c.preview) return [{ nick: nick(), me: true, e: myCells(c) }];
    if (C.mode !== 'server') return C.data.cres.map((r) => ({ nick: r.nick || '익명', me: r.id === C.uid, e: (r.c || {})[c.id] || {} }));
    const by = {};
    (await A.net.contestBoard(c.id)).forEach((r) => { const u = (by[r.handle] = by[r.handle] || {}); if (r.pid != null) u[r.pid] = { ac: r.ac_ms == null ? null : +r.ac_ms, wa: r.wa }; });
    return Object.entries(by).map(([h, e]) => ({ nick: h, me: !!A.net.me && A.net.me.handle === h, e }));
  }
  function board(c) {
    if (c.cancel) return '<div class="empty">취소된 대회라 순위를 매기지 않습니다.</div>';
    setTimeout(async () => {
      let h; try { h = boardHtml(c, await boardRaw(c)); } catch (e) { h = `<p class="muted small">${esc(e.message)}</p>`; }
      const el = document.getElementById('cboard'); if (el) el.innerHTML = h;
    }, 0);
    return '<div id="cboard"><p class="muted small">불러오는 중…</p></div>';
  }

  /* 대회 공지와 질문 */
  async function qaList(c) {
    if (C.mode === 'server') { try { return await A.net.cqa(c.id); } catch (e) { return []; } }
    return (C.data.cqa || []).filter((x) => x.cid === c.id && (C.admin || x.kind === 'n' || x.pub || x.uid === C.uid)).sort((a, b) => a.at - b.at);
  }
  async function qaPut(c, id, data, isNew) {
    if (C.mode === 'server') { try { await A.net.cqaPut(c.id, id, data, isNew); return true; } catch (e) { A.toast(e.message); return false; } }
    return put('cqa', id, Object.assign({ cid: c.id, uid: C.uid }, data));
  }
  async function qaDel(id) { if (C.mode === 'server') { try { await A.net.cqaDel(id); } catch (e) { A.toast(e.message); } } else await del('cqa', id); }
  async function drawQA(c) {
    const box = document.getElementById('cqa'); if (!box) return;
    const all = await qaList(c), pids = pidsOf(c);
    if (!document.body.contains(box)) return;
    const ns = all.filter((x) => x.kind === 'n').sort((a, b) => b.at - a.at), qs = all.filter((x) => x.kind === 'q').sort((a, b) => b.at - a.at);
    const pl = (pid) => (pid && pids.includes(+pid) ? `<b>${LET(pids.indexOf(+pid))}</b> · ` : '');
    const st = cstate(c), canAsk = C.canWrite && !C.admin && (st === 'run' || st === 'soon');
    const pOpts = `<option value="">전체</option>${pids.map((pid, i) => `<option value="${pid}">${LET(i)}번</option>`).join('')}`;
    box.innerHTML = `<div class="ph"><h2>대회 공지 · 질문</h2></div>
      ${C.admin ? `<div class="ed" style="margin-bottom:14px"><textarea id="qn" placeholder="참가자 모두에게 보일 공지 ($수식$ 사용 가능)" style="min-height:70px"></textarea><div class="row"><button class="btn pri sm" id="qngo">공지 올리기</button></div></div>` : ''}
      ${ns.map((n) => `<div class="cnote"><p class="small muted" style="margin:0 0 4px"><b class="pin">공지</b> ${A.fmtTime(n.at)}${C.admin ? ` · <button class="linkbtn" data-qdel="${esc(n.id)}">지우기</button>` : ''}</p><div class="stmt">${A.renderStmt(n.body)}</div></div>`).join('')}
      ${canAsk ? `<div class="ed" style="margin:14px 0"><div class="row"><label class="small">문제 <select id="qp">${pOpts}</select></label></div><textarea id="qq" placeholder="관리자에게 질문하기 (답변은 나와 관리자만 보며, 관리자가 모두에게 공개할 수 있습니다)" style="min-height:70px"></textarea><div class="row"><button class="btn sm" id="qgo">질문 보내기</button></div></div>` : ''}
      ${qs.length ? qs.map((q) => `<div class="cq${q.ans ? '' : ' wait'}"><p class="small muted" style="margin:0 0 4px">${pl(q.pid)}${C.admin ? `<b>${esc(q.nick || '')}</b> · ` : ''}${A.fmtTime(q.at)}${q.pub ? ' · 모두에게 공개' : ''}${q.ans ? '' : ' · 답변 대기'}${(C.admin || (q.uid === C.uid && !q.ans)) ? ` · <button class="linkbtn" data-qdel="${esc(q.id)}">지우기</button>` : ''}</p>
        <div class="stmt">${A.renderStmt(q.body)}</div>
        ${q.ans ? `<div class="cans"><b class="small">답변</b><div class="stmt">${A.renderStmt(q.ans)}</div></div>` : ''}
        ${C.admin ? `<div class="ed" style="margin-top:8px"><textarea data-qa="${esc(q.id)}" placeholder="답변" style="min-height:56px">${esc(q.ans || '')}</textarea><div class="row"><label class="row small"><input type="checkbox" data-qpub="${esc(q.id)}" ${q.pub ? 'checked' : ''}> 모두에게 공개</label><button class="btn sm pri" data-qans="${esc(q.id)}">답변 저장</button></div></div>` : ''}</div>`).join('') : `<p class="small muted">${C.admin ? '아직 들어온 질문이 없습니다.' : '공개된 질문이 없습니다.'}</p>`}`;
    const qn = document.getElementById('qngo');
    if (qn) qn.addEventListener('click', async () => { const body = document.getElementById('qn').value.trim(); if (!body) return; if (await qaPut(c, newId(), { kind: 'n', body, at: Date.now() }, true)) { A.toast('대회 공지를 올렸습니다.'); drawQA(c); } });
    const qg = document.getElementById('qgo');
    if (qg) qg.addEventListener('click', async () => { const body = document.getElementById('qq').value.trim(); if (!body) return; const pid = +document.getElementById('qp').value || null; if (await qaPut(c, newId(), { kind: 'q', body, pid, nick: nick(), at: Date.now() }, true)) { A.toast('질문을 보냈습니다.'); drawQA(c); } });
    box.querySelectorAll('[data-qans]').forEach((b) => b.addEventListener('click', async () => {
      const q = qs.find((x) => x.id === b.dataset.qans); if (!q) return;
      const ans = box.querySelector(`[data-qa="${q.id}"]`).value.trim();
      const data = { kind: 'q', body: q.body, pid: q.pid || null, nick: q.nick || '', at: q.at, pub: box.querySelector(`[data-qpub="${q.id}"]`).checked };
      if (ans) data.ans = ans;
      if (await qaPut(c, q.id, data, false)) { A.toast('답변을 저장했습니다.'); drawQA(c); }
    }));
    box.querySelectorAll('[data-qdel]').forEach((b) => A.armDelete(b, async () => { await qaDel(b.dataset.qdel); drawQA(c); }));
  }

  /* 관리자 권한 */
  function adminPanel(c) {
    if (!C.admin) return '';
    const st = cstate(c);
    return `<section class="panel" style="margin-top:20px"><div class="ph"><h2>관리자</h2></div>
      <div class="row">${st === 'soon' ? '<button class="btn sm pri" data-ca="startnow">지금 시작</button>' : ''}
      ${st === 'run' ? '<button class="btn sm" data-ca="ext10">10분 연장</button><button class="btn sm" data-ca="endnow">지금 끝내기</button>' : ''}
      ${st === 'done' ? '<button class="btn sm" data-ca="reopen">30분 다시 열기</button>' : ''}
      ${c.cancel ? '<button class="btn sm" data-ca="uncancel">취소 철회</button>' : '<button class="btn sm del" data-ca="cancel">대회 취소</button>'}
      <button class="btn sm del" data-ca="delete">대회 삭제</button></div>
      <details style="margin-top:14px"><summary>대회 정보·문제·점수 방식 고치기</summary><div class="ed" style="margin-top:12px">${contestForm(c)}<div class="row"><button class="btn pri sm" id="cedit">저장</button></div></div></details></section>`;
  }
  function bindAdmin(c) {
    if (!C.admin) return;
    const save = async (patch, msg) => {
      const f = Object.assign({ title: c.title, desc: c.desc || '', start: c.start, end: c.end, pids: pidsOf(c), hide: c.hide !== false, scoring: SC(c) }, patch.f || {});
      const prev = Object.assign({}, c, patch.c || {});
      if (await saveContest(c.id, prev, f)) { A.toast(msg); A.route(true); }
    };
    const now = Date.now(), len = c.end - c.start;
    const act = {
      startnow: () => save({ f: { start: now, end: now + len } }, '대회를 시작했습니다.'),
      ext10: () => save({ f: { end: c.end + 600000 } }, '10분 늘렸습니다.'),
      endnow: () => save({ f: { end: Date.now() } }, '대회를 끝냈습니다.'),
      reopen: () => save({ f: { end: Date.now() + 1800000 } }, '30분 동안 다시 열었습니다.'),
      cancel: () => save({ c: { cancel: true }, f: { hide: false } }, '대회를 취소했습니다. 문제 비공개도 풀었습니다.'),
      uncancel: () => save({ c: { cancel: false } }, '취소를 철회했습니다.'),
      delete: async () => {
        if (C.mode === 'server') { try { await A.net.hideProblems(pidsOf(c), null); } catch (e) { A.toast(e.message); return; } }
        await del('contests', c.id); A.toast('대회를 지웠습니다.'); location.hash = '#contests';
        if (C.mode === 'server') A.reload();
      },
    };
    A.view.querySelectorAll('[data-ca]').forEach((b) => {
      const fn = act[b.dataset.ca];
      if (b.classList.contains('del') || b.dataset.ca === 'endnow') A.armDelete(b, fn); else b.addEventListener('click', fn);
    });
    const e = document.getElementById('cedit');
    if (e) e.addEventListener('click', async () => { const f = readForm(); if (!f) return; if (await saveContest(c.id, c, f)) { A.toast('저장했습니다.'); A.route(true); } });
  }

  let tick = 0, qtick = 0;
  views.contest = (id) => {
    clearInterval(tick); clearInterval(qtick);
    freshen('contests');
    const c = contestOf(id);
    if (!c) { A.view.innerHTML = `<div class="panel empty">${C.loaded ? '없는 대회입니다.' : '대회를 불러오는 중입니다.'} <a href="#contests">대회 목록</a></div>`; return; }
    const st = cstate(c), pids = pidsOf(c);
    const showP = C.admin || (st === 'done') || (st === 'run' && (c.preview || entered(c))) || (st === 'cancel' && pids.length);
    let myE = ((C.data.cres.find((r) => r.id === C.uid) || {}).c || {})[c.id] || {};
    if (C.mode === 'server') myE = myCells(c);
    const k = SC(c);
    A.view.innerHTML = `<p class="small"><a href="#contests">← 대회 목록</a></p>
      <section class="panel chead"><div><span class="cst ${st}">${CS[st]}</span><h1 class="ptitle">${esc(c.title)}</h1><p class="small muted">${A.fmtTime(c.start)} ~ ${A.fmtTime(c.end)}</p><p class="small">${esc(SCDESC(c))}</p>${c.desc ? `<div class="stmt">${A.renderStmt(c.desc)}</div>` : ''}</div>
        <div class="clock"><span class="small muted" id="clab">${st === 'soon' ? '시작까지' : st === 'run' ? '남은 시간' : st === 'cancel' ? '취소된 대회입니다' : '대회가 끝났습니다'}</span><b id="cclk">${st === 'soon' || st === 'run' ? dur((st === 'soon' ? c.start : c.end) - Date.now()) : ''}</b></div></section>
      <div class="cols" style="margin-top:20px"><div style="display:grid;gap:20px;align-content:start"><section class="panel"><div class="ph"><h2>문제</h2>${st === 'run' ? '<span class="small muted">여기서 들어간 문제의 제출이 대회 기록에 들어갑니다</span>' : st === 'soon' && C.admin ? '<span class="small muted">관리자에게만 보입니다</span>' : ''}</div>
        ${showP ? `<table class="cplist"><tbody>${pids.map((pid, i) => { const p = A.byId(pid); const x = myE[pid] || {}; return `<tr><td class="n"><b>${LET(i)}</b></td><td>${p ? A.badge(p.lv) : ''}</td><td><a href="#p-${pid}" data-cp="${pid}">${p ? A.inline(strip(p.title)) : pid + '번'}</a></td>${k.type === 'score' ? `<td class="small muted">${k.pts[i] != null ? k.pts[i] : 100}점</td>` : ''}<td class="small">${x.ac != null ? '<span class="st AC">맞힘</span>' : x.wa ? `<span class="st WA">${x.wa}번 틀림</span>` : ''}</td></tr>`; }).join('')}</tbody></table>` : `<div class="empty">${st === 'run' ? '대회에 입장하면 문제가 보입니다.' : '대회가 시작되면 문제가 공개됩니다.'}${c.n ? ` (${c.n}문제)` : ''}</div>`}
      </section><section class="panel"><div class="ph"><h2>순위표</h2></div>${board(c)}</section></div>
      <aside class="panel" id="cqa"><p class="muted small">공지와 질문을 불러오는 중…</p></aside></div>${adminPanel(c)}`;
    A.view.querySelectorAll('[data-cp]').forEach((a) => a.addEventListener('click', () => { if (cstate(c) === 'run') sessionStorage.setItem('moj-contest', c.id); else sessionStorage.removeItem('moj-contest'); }));
    bindAdmin(c);
    if (C.mode === 'server' && (st === 'soon' || st === 'run')) {
      const h = A.view.querySelector('.chead > div'), w = document.createElement('div'); w.className = 'row'; w.style.marginTop = '12px';
      if (C.admin) w.innerHTML = `<span class="chip">관리자</span><span class="small muted">입장하지 않아도 모든 문제를 볼 수 있습니다 · 참가자 ${entrants(c)}명</span>`;
      else if (c.preview || entered(c)) w.innerHTML = `<span class="chip on">입장 완료</span><span class="small muted">참가자 ${entrants(c) + (c.preview ? 1 : 0)}명${st === 'soon' ? ' · 시작하면 문제가 열립니다' : ''}</span>`;
      else if (!myUid()) w.innerHTML = `<a class="btn pri" href="#login">로그인하고 입장하기</a><span class="small muted">참가자 ${entrants(c)}명</span>`;
      else {
        w.innerHTML = `<button class="btn pri" type="button" id="cjoin">대회 입장</button><span class="small muted">참가자 ${entrants(c)}명 · 입장한 사람만 문제를 보고 순위표에 오릅니다</span>`;
        w.querySelector('#cjoin').addEventListener('click', async (e) => {
          e.target.disabled = true;
          try { await A.net.enter(c.id); EN.push({ cid: c.id, uid: myUid() }); A.toast('대회에 입장했습니다.'); await A.reload(); A.route(true); }
          catch (err) { A.toast(err.message); e.target.disabled = false; }
        });
      }
      if (h) h.appendChild(w);
    }
    if (C.admin && pids.length && cstate(c) !== 'run') {
      const b = document.createElement('button'); b.className = 'btn sm'; b.textContent = '참가자 화면 미리보기'; b.style.marginTop = '10px';
      b.addEventListener('click', () => { sessionStorage.setItem('moj-prev', JSON.stringify({ id: c.id, at: Date.now() })); sessionStorage.setItem('moj-contest', c.id); A.route(); });
      const h = A.view.querySelector('.chead > div'); if (h) h.appendChild(b);
    }
    drawQA(c);
    if (st === 'run' || st === 'soon') qtick = setInterval(() => { const a = document.activeElement; if (!document.getElementById('cqa')) { clearInterval(qtick); return; } if (a && a.tagName === 'TEXTAREA') return; drawQA(c); }, 20000);
    if (st === 'soon' || st === 'run') tick = setInterval(async () => {
      const el = document.getElementById('cclk'); if (!el) { clearInterval(tick); return; }
      const s2 = cstate(c);
      if (s2 !== st) { clearInterval(tick); if (C.mode === 'server') { await loadPids(); await A.reload(); } A.route(true); return; }
      el.textContent = dur((s2 === 'soon' ? c.start : c.end) - Date.now());
    }, 1000);
  };

  /* 대회 화면 격리: 진행 중인 대회의 문제를 풀 때는 사이트 메뉴를 숨기고 대회 막대만 보인다 */
  const AR = { key: '', c: null, raw: null, at: 0 };
  function arenaContest() {
    const ok = (c) => c && (c.preview || (cstate(c) === 'run' && (entered(c) || C.admin)));
    let m = location.hash.match(/^#contest-(\d+)$/);
    if (m) { const c = contestOf(m[1]); return ok(c) ? { c, pid: 0 } : null; }
    m = location.hash.match(/^#p-(\d+)$/);
    if (!m) return null;
    /* 진행 중인 대회의 문제는 어느 길로 열어도 대회 화면으로 본다 */
    const cs = [sessionStorage.getItem('moj-contest')].concat(C.data.contests.map((x) => x.id)).filter(Boolean).map(contestOf);
    const c = cs.find((x) => ok(x) && pidsOf(x).includes(+m[1]));
    return c ? { c, pid: +m[1] } : null;
  }
  async function arenaBoard(c, force) {
    if (!force && Date.now() - AR.at < 20000 && AR.c === c.id) return;
    if (AR.c !== c.id) AR.raw = null;
    AR.at = Date.now(); AR.c = c.id;
    try { AR.raw = await boardRaw(c); } catch (e) { AR.raw = AR.raw || []; }
    drawArenaInfo(c);
  }
  function drawArenaInfo(c) {
    const bar = document.getElementById('arena'); if (!bar || !AR.raw) return;
    const { rows, k } = rank(c, AR.raw, C.admin), me = rows.find((r) => r.me), mine = me ? me.cells : [];
    bar.querySelectorAll('[data-at]').forEach((a) => { const x = mine[+a.dataset.at] || {}; a.classList.toggle('ok', x.ac != null); a.classList.toggle('no', x.ac == null && !!x.wa); });
    const r = bar.querySelector('#arank'); if (r) r.innerHTML = me ? `<b>${me.rank}위</b> / ${rows.length}명` : `${rows.length}명 참가`;
    const b = document.getElementById('aboard'); if (b && !b.hidden) b.querySelector('.abody').innerHTML = boardHtml(c, AR.raw);
    /* 문제 옆의 작은 순위표: 상위 5명과 나 */
    const s = document.getElementById('amini');
    if (s) {
      const top = rows.slice(0, 5); if (me && !top.includes(me)) top.push(me);
      s.innerHTML = `<div class="ph"><h2>순위</h2><button class="linkbtn small" type="button" data-full>전체 보기</button></div>${top.length ? `<table class="mini"><tbody>${top.map((x) => `<tr class="${x.me ? 'mine' : ''}"><td>${x.rank}</td><td>${esc(x.nick)}</td><td><b>${k.type === 'score' ? x.score + '점' : x.solved + '문제'}</b></td><td class="muted">${x.pen}</td></tr>`).join('')}</tbody></table>` : '<p class="small muted" style="margin:0">아직 참가 기록이 없습니다.</p>'}`;
      s.querySelector('[data-full]').addEventListener('click', () => openBoard(c));
    }
  }
  function closeBoard() { const b = document.getElementById('aboard'); if (b) b.remove(); }
  function openBoard(c) {
    closeBoard();
    const b = document.createElement('div'); b.id = 'aboard'; b.setAttribute('role', 'dialog'); b.setAttribute('aria-label', '순위표');
    b.innerHTML = `<div class="panel"><div class="ph"><h2>순위표</h2><button class="btn sm" type="button" data-x>닫기</button></div><div class="abody"><p class="muted small">불러오는 중…</p></div></div>`;
    b.addEventListener('click', (e) => { if (e.target === b || e.target.closest('[data-x]')) closeBoard(); });
    document.body.appendChild(b); b.querySelector('[data-x]').focus();
    drawArenaInfo(c); arenaBoard(c, true);
  }
  addEventListener('keydown', (e) => { if (e.key === 'Escape') closeBoard(); });
  function leaveArena() { sessionStorage.removeItem('moj-contest'); sessionStorage.removeItem('moj-prev'); }
  function applyArena() {
    const a = arenaContest(), body = document.body;
    let bar = document.getElementById('arena');
    if (!a) { body.classList.remove('arena'); if (bar) bar.remove(); closeBoard(); AR.key = ''; return; }
    const { c, pid } = a, pids = pidsOf(c), key = c.id + ':' + pid + ':' + c.start;
    body.classList.add('arena');
    if (AR.key !== key || !bar) {
      AR.key = key; closeBoard();
      if (!bar) { bar = document.createElement('div'); bar.id = 'arena'; body.insertBefore(bar, body.firstChild); }
      bar.innerHTML = `<div class="wrap ain"><b class="at">${esc(c.title)}</b>
        <div class="ainfo"><span class="arank" id="arank"></span><b class="aclk" id="aclk" title="남은 시간"></b>
        ${pid ? '<button class="btn sm" id="abtn" type="button">순위표</button>' : ''}<button class="btn sm" id="aexit" type="button">${c.preview ? '<span class="wide">미리보기 </span>끝내기' : '나가기'}</button></div>
        <nav class="atabs" aria-label="대회 문제"><a href="#contest-${esc(c.id)}" class="${pid ? '' : 'on'}"><span class="wide">대회 </span>홈</a>${pids.map((q, i) => `<a href="#p-${q}" data-at="${i}" class="${q === pid ? 'on' : ''}">${LET(i)}</a>`).join('')}</nav></div>`;
      const bt = bar.querySelector('#abtn'); if (bt) bt.addEventListener('click', () => openBoard(c));
      const ex = bar.querySelector('#aexit');
      if (c.preview) ex.addEventListener('click', () => { leaveArena(); if (location.hash === '#contest-' + c.id) A.route(); else location.hash = '#contest-' + c.id; });
      else ex.addEventListener('click', () => { leaveArena(); location.hash = '#contests'; });
    }
    const left = c.end - Date.now(), k = document.getElementById('aclk');
    if (k) { k.textContent = dur(left); k.classList.toggle('last', left < 600000); }
    if (pid) {
      const side = A.view.querySelector('.side'), id = A.view.querySelector('.phead .id');
      if (side && !document.getElementById('amini')) { const s = document.createElement('div'); s.className = 'panel'; s.id = 'amini'; s.innerHTML = '<p class="small muted" style="margin:0">순위를 불러오는 중…</p>'; side.insertBefore(s, side.firstChild); }
      if (id) id.textContent = LET(pids.indexOf(pid)) + '번';
    }
    drawArenaIfNew(c);
    arenaBoard(c);
  }
  /* 화면을 다시 그린 직후에만 채운다 */
  function drawArenaIfNew(c) { const s = document.getElementById('amini'), r = document.getElementById('arank'); if (AR.c === c.id && AR.raw && ((s && !s.querySelector('[data-full]')) || (r && !r.textContent))) drawArenaInfo(c); }
  setInterval(() => { try { applyArena(); } catch (e) { /* 다음 틱 */ } }, 1000);
  const liveContestOf = (p) => C.data.contests.find((c) => (cstate(c) === 'run' || cstate(c) === 'soon') && pidsOf(c).includes(p.id));
  function contestBanner(p) {
    const cid = sessionStorage.getItem('moj-contest');
    const c = (cid && C.data.contests.find((x) => x.id === cid && pidsOf(x).includes(p.id))) || liveContestOf(p);
    if (!c || cstate(c) !== 'run') return '';
    return `<a class="cbanner" href="#contest-${esc(c.id)}">대회 진행 중 · ${esc(c.title)} · ${LET(pidsOf(c).indexOf(p.id))}번 · 남은 시간 ${dur(c.end - Date.now())}</a>`;
  }
  async function contestSubmit(p, s) {
    const a = arenaContest(); if (a) setTimeout(() => arenaBoard(a.c, true), 50);
    if (C.mode === 'server') return; /* 서버가 제출 시각으로 직접 센다 */
    const cid = sessionStorage.getItem('moj-contest');
    const c = cid && C.data.contests.find((x) => x.id === cid);
    if (!c || cstate(c, s.at) !== 'run' || !pidsOf(c).includes(p.id) || !C.uid) return;
    const cur = C.data.cres.find((r) => r.id === C.uid);
    const body = cur ? JSON.parse(JSON.stringify((({ id, ...rest }) => rest)(cur))) : { c: {} };
    body.nick = nick(); body.c = body.c || {}; body.c[c.id] = body.c[c.id] || {};
    const e = body.c[c.id][p.id] = body.c[c.id][p.id] || {};
    if (e.ac != null) return;
    if (s.v === 'AC') e.ac = s.at - c.start; else if (s.v === 'WA') e.wa = (e.wa || 0) + 1; else return;
    await put('cres', C.uid, body);
  }

  /* ── 그룹 ── */
  const G = (fn, args) => A.net.group(fn, args);
  const needServer = () => { if (C.mode === 'server') return false; A.view.innerHTML = '<h1 class="pt">그룹</h1><div class="panel empty">그룹은 온라인 사이트에서 쓸 수 있습니다.</div>'; return true; };
  /* 창을 띄워 입력을 받는다. run이 오류를 던지면 창 안에 보여 주고, 끝나면 닫는다 */
  function modal(title, body, label, run, ready) {
    const d = document.createElement('dialog'); d.className = 'dlg';
    d.innerHTML = `<form class="ed"><div class="ph"><h2>${title}</h2><button class="btn sm" type="button" data-x>닫기</button></div>${body}<p class="derr" aria-live="polite"></p>${label ? `<div class="row dend"><button class="btn pri" type="submit">${label}</button></div>` : ''}</form>`;
    const err = d.querySelector('.derr'), go = d.querySelector('[type=submit]');
    d.addEventListener('close', () => d.remove());
    d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-x]')) d.close(); });
    d.querySelector('form').addEventListener('submit', async (e) => { e.preventDefault(); if (!run) return; err.textContent = ''; if (go) go.disabled = true; try { await run(d); d.close(); } catch (er) { err.textContent = er.message; if (go) go.disabled = false; } });
    document.body.appendChild(d); d.showModal(); if (ready) ready(d, err);
    addEventListener('hashchange', () => d.close(), { once: true });
  }
  const gForm = (g) => `<label class="f">이름<input type="text" name="nm" maxlength="30" required value="${esc(g ? g.name : '')}" placeholder="예: 수학 동아리"></label>
    <label class="f">소개 (선택)<input type="text" name="ds" maxlength="200" value="${esc(g ? g.descr : '')}"></label>
    <label class="f">가입 방식<select name="op"><option value="">초대 코드가 있어야 가입</option><option value="1" ${g && g.is_open ? 'selected' : ''}>누구나 가입 (목록에 공개)</option></select></label>`;
  const gVal = (d) => { const f = d.querySelector('form').elements; return { nm: f.nm.value.trim(), ds: f.ds.value.trim(), op: !!f.op.value }; };
  const askJoin = () => modal('초대 코드로 가입', '<label class="f">초대 코드<input type="text" name="c" class="codein" maxlength="8" required autocomplete="off" autocapitalize="characters" placeholder="8자리"></label>', '가입', async (d) => { const id = await G('group_join_code', { c: d.querySelector('[name=c]').value }); A.toast('가입했습니다.'); location.hash = '#group-' + id; });
  const askNew = () => modal('그룹 만들기', gForm(null), '만들기', async (d) => { location.hash = '#group-' + (await G('group_create', gVal(d))); });
  views.groups = async () => {
    if (needServer()) return;
    A.view.innerHTML = `<div class="ghead"><div><h1 class="pt">그룹</h1><p class="sub">함께 미션을 풀고 그룹 안에서 순위를 겨룹니다.</p></div>${C.canWrite ? '<div class="row"><button class="btn" id="gj" type="button">초대 코드로 가입</button><button class="btn pri" id="gm" type="button">그룹 만들기</button></div>' : '<a class="btn pri" href="#login">로그인하고 시작하기</a>'}</div><div id="glist"><p class="muted">불러오는 중…</p></div>`;
    if (C.canWrite) { document.getElementById('gj').addEventListener('click', askJoin); document.getElementById('gm').addEventListener('click', askNew); }
    const fill = (gs) => {
      const box = document.getElementById('glist'); if (!box) return;
    if (gs instanceof Error) { box.innerHTML = `<div class="panel empty">${esc(gs.message)}</div>`; return; }
    const card = (g) => `<a class="panel gcard" href="#group-${g.id}"><b>${esc(g.name)}${g.joined && g.last_msg > lastRead(g.id) ? ' <span class="cst run">새 메시지</span>' : ''}</b><p>${esc(g.descr) || '<span class="muted">소개가 없습니다.</span>'}</p><span class="small muted">${g.n}명 · 그룹장 ${esc(g.owner)}${g.is_open ? '' : ' · 초대 전용'}</span></a>`;
    const my = gs.filter((g) => g.joined), ot = gs.filter((g) => !g.joined);
    box.innerHTML = `<h2 class="gh">내 그룹</h2>${my.length ? `<div class="ggrid">${my.map(card).join('')}</div>` : '<div class="panel empty">아직 가입한 그룹이 없습니다. 초대 코드가 있으면 바로 들어갈 수 있습니다.</div>'}${ot.length ? `<h2 class="gh">${C.admin ? '다른 그룹' : '공개 그룹'}</h2><div class="ggrid">${ot.map(card).join('')}</div>` : ''}`;
    };
    A.net.fast('groups', () => G('group_list'), fill).catch(fill);
  };

  /* 미션 진행: 지정 문제는 마감 전에 맞힌 것(미리 푼 것 포함), 목표 개수는 기간 안에 새로 맞힌 것만 센다 */
  function mDone(m, solved) {
    const ok = new Set(solved.filter(([pid, at, auto]) => at <= m.due && (m.pids.length ? m.pids.includes(pid) : !auto && at >= m.start && (A.byId(pid) || { lv: 0 }).lv >= m.min_lv)).map((x) => x[0]));
    const all = m.pids.length || m.need;
    return { ok, n: Math.min(ok.size, all), all, full: ok.size >= all };
  }
  const dleft = (t) => { const ms = t - Date.now(); return ms < 0 ? '마감' : ms < 3600000 ? Math.ceil(ms / 60000) + '분 남음' : ms < 86400000 ? Math.floor(ms / 3600000) + '시간 남음' : Math.floor(ms / 86400000) + '일 남음'; };
  const pbar = (x) => `<span class="mbar${x.full ? ' full' : ''}" role="img" aria-label="${x.all}개 중 ${x.n}개"><i style="width:${Math.round(100 * x.n / x.all)}%"></i></span>`;
  function missionCard(m, solved, own) {
    const me = A.net.me && A.net.me.handle, over = m.due < Date.now(), mine = solved[me] ? mDone(m, solved[me]) : null;
    const rows = Object.entries(solved).map(([h, s]) => ({ h, x: mDone(m, s) })).sort((a, b) => b.x.n - a.x.n || a.h.localeCompare(b.h)), fin = rows.filter((r) => r.x.full).length;
    return `<article class="mission${over ? ' over' : ''}"><div class="mtop"><h3>${esc(m.title)}</h3><span class="mdue${!over && m.due - Date.now() < 86400000 ? ' hot' : ''}">${dleft(m.due)}</span></div>
      <p class="small muted">${m.pids.length ? `지정 문제 ${m.pids.length}개` : `${esc(A.M.levelOf(m.min_lv).label)} 이상 ${m.need}문제 새로 풀기`} · ${A.fmtTime(m.due)}까지</p>
      ${m.pids.length ? `<div class="mprobs">${m.pids.map((id) => { const p = A.byId(id), d = mine && mine.ok.has(id); return `<a href="#p-${id}" class="${d ? 'done' : ''}">${p ? A.badge(p.lv) : ''}<span>${p ? A.inline(A.ptl(p)) : id + '번'}</span>${d ? '<b aria-label="맞힘">✓</b>' : ''}</a>`; }).join('')}</div>` : ''}
      ${mine ? `<div class="mme"><span>${mine.full ? '완료' : '내 진행'}</span>${pbar(mine)}<b>${mine.n} / ${mine.all}</b></div>` : ''}
      <details><summary>멤버 현황 · ${rows.length}명 중 ${fin}명 완료</summary><div class="mrows">${rows.map((r) => `<div class="${r.h === me ? 'mine' : ''}"><span>${esc(r.h)}</span>${pbar(r.x)}<b>${r.x.n}</b></div>`).join('')}</div></details>
      ${own ? `<div class="row mact"><button class="linkbtn" data-me="${m.id}">고치기</button><button class="linkbtn" data-md="${m.id}">지우기</button></div>` : ''}</article>`;
  }
  function missionForm(gid, m, done) {
    const pad = (n) => String(n).padStart(2, '0'), t = m ? new Date(m.due) : (() => { const x = new Date(Date.now() + 7 * 86400000); x.setHours(23, 59, 0, 0); return x; })();
    const loc = `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}T${pad(t.getHours())}:${pad(t.getMinutes())}`, cnt = !!m && !m.pids.length;
    modal(m ? '미션 고치기' : '미션 만들기', `<label class="f">제목<input type="text" name="t" maxlength="60" required value="${esc(m ? m.title : '')}" placeholder="예: 이번 주 적분 5문제"></label>
      <label class="f">방식<select name="k"><option value="set">정해진 문제 풀기</option><option value="cnt" ${cnt ? 'selected' : ''}>기간 안에 몇 문제 풀기</option></select></label>
      <div data-k="set"><label class="f">문제 번호 (쉼표나 띄어쓰기로 구분)<input type="text" name="ps" inputmode="numeric" value="${m ? m.pids.join(', ') : ''}" placeholder="1001, 1002, 1003"></label><div class="mfound"></div></div>
      <div data-k="cnt" class="two"><label class="f">문제 수<input type="number" name="nd" min="1" max="500" value="${cnt ? m.need : 5}"></label><label class="f">난이도<select name="lv">${A.M.LEVELS.map((L) => `<option value="${L.lv}" ${cnt && m.min_lv === L.lv ? 'selected' : ''}>${esc(L.label)} 이상</option>`).join('')}</select></label></div>
      <label class="f">마감<input type="datetime-local" name="du" required value="${loc}"></label>`, m ? '저장' : '만들기', async (d) => {
      const f = d.querySelector('form').elements, set = f.k.value === 'set', ps = set ? [...new Set((f.ps.value.match(/\d+/g) || []).map(Number))] : [];
      const bad = ps.filter((x) => !A.byId(x));
      if (set && !ps.length) throw new Error('문제 번호를 하나 이상 넣어 주세요.');
      if (bad.length) throw new Error('없는 문제 번호입니다: ' + bad.join(', '));
      const sec = ps.filter(secretPid); if (sec.length) throw new Error('대회가 끝나기 전에는 넣을 수 없는 문제입니다: ' + sec.join(', '));
      if (ps.length > 50) throw new Error('문제는 50개까지 넣을 수 있습니다.');
      await G('group_mission_save', { g: gid, m: m ? m.id : null, t: f.t.value.trim(), ps, nd: set ? 0 : +f.nd.value, lv: set ? 1 : +f.lv.value, du: new Date(f.du.value).toISOString() });
      done();
    }, (d) => {
      const f = d.querySelector('form').elements;
      const draw = () => {
        d.querySelectorAll('[data-k]').forEach((x) => (x.hidden = x.dataset.k !== f.k.value));
        d.querySelector('.mfound').innerHTML = [...new Set((f.ps.value.match(/\d+/g) || []).map(Number))].slice(0, 50).map((id) => { const p = A.byId(id); return `<div>${p ? A.badge(p.lv) + ' ' + A.inline(A.ptl(p)) : `<span class="muted">${id}번: 없는 문제</span>`}</div>`; }).join('');
      };
      f.k.addEventListener('change', draw); f.ps.addEventListener('input', draw); draw();
    });
  }

  /* ── 그룹 채팅 ── */
  const gTab = {};
  const readKey = (g) => (String(g).startsWith('dm:') ? 'moj-read-' : 'moj-gread-') + C.uid + '-' + g;
  const lastRead = (g) => { try { return +localStorage.getItem(readKey(g)) || 0; } catch (e) { return 0; } };
  const setRead = (g, id) => { try { if (id > lastRead(g)) localStorage.setItem(readKey(g), id); } catch (e) { /* 저장 불가 */ } };
  /* 본문: 수식, #문제번호, 주소를 살린다 */
  const chatText = (t) => t.split(/(\$[^$\n]+\$|https?:\/\/[^\s<>"']+|#\d{4,6}(?!\d))/).map((x) => {
    if (/^https?:\/\//.test(x)) return `<a href="${esc(x)}" target="_blank" rel="noopener noreferrer">${esc(x)}</a>`;
    const p = /^#\d+$/.test(x) && A.byId(+x.slice(1));
    return p ? `<a class="cprob" href="#p-${p.id}">${A.badge(p.lv)}<span>${A.inline(A.ptl(p))}</span></a>` : x.split('\n').map(A.inline).join('<br>');
  }).join('');
  let chatOff = null;
  /* T: {key, load(before), say(글), unsay(번호), watch(cb), row(새 줄), canDel} — 그룹 채팅과 친구 채팅이 같은 창을 쓴다.
     보낸 글은 서버 답을 기다리지 않고 바로 보이고, 상대 글은 실시간 알림에 실려 온 내용을 그대로 붙인다. */
  function chatPane(box, T, first, onUnread) {
    if (chatOff) chatOff();
    const gid = T.key, me = A.net.me && A.net.me.handle, ck = 'chat-' + gid, S = { ms: first || [], more: !!first && first.length === 50, busy: false, out: [], wait: !first, live: false };
    box.innerHTML = `<div class="clog" role="log" aria-label="채팅" tabindex="0"></div><button class="btn sm cnew" type="button" hidden>새 메시지 보기</button>
      <div class="cprev" hidden></div><div class="ctools"><button class="btn sm" type="button" data-math>수식 넣기</button><button class="btn sm" type="button" data-prob>문제 공유</button></div><form class="csend"><textarea rows="1" maxlength="1000" placeholder="메시지 보내기" aria-label="메시지"></textarea><button class="btn pri" type="submit">보내기</button></form>`;
    const log = box.querySelector('.clog'), nw = box.querySelector('.cnew'), ta = box.querySelector('textarea');
    const open = () => !box.hidden && !document.hidden, top = () => (S.ms.length ? S.ms[S.ms.length - 1].id : 0), atEnd = () => log.scrollHeight - log.scrollTop - log.clientHeight < 60;
    const unread = () => { if (S.wait) return; if (open() && atEnd()) setRead(gid, Math.max(top(), lastRead(gid))); const r = lastRead(gid); onUnread(S.ms.filter((m) => m.id > r && m.by !== me && !m.gone).length); };
    const day = (t) => { const d = new Date(t); return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`; }, hm = (t) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
    const made = new Map(), html = (b) => { let h = made.get(b); if (h === undefined) { h = chatText(b); made.set(b, h); } return h; };
    /* 서버에 들어간 것이 확인된 글은 '보내는 중' 목록에서 뺀다 */
    const settle = () => { const used = new Set(); S.out = S.out.filter((o) => { const m = S.ms.find((x) => x.id > o.after && x.by === me && !used.has(x.id) && (x.body === o.body || x.gone)); if (m) used.add(m.id); return !m; }); };
    const draw = (end) => {
      const keep = end || atEnd(), y = log.scrollHeight - log.scrollTop;
      let pv = null;
      const all = S.ms.concat(S.out.map((o) => ({ id: 0, o, by: me, body: o.body, at: o.at })));
      log.innerHTML = (S.more ? '<button class="btn sm cmore" type="button">이전 메시지 보기</button>' : '') + (all.length ? all.map((m) => {
        const nd = !pv || day(pv.at) !== day(m.at), same = !nd && pv.by === m.by && m.at - pv.at < 300000, my = m.by === me; pv = m;
        const tail = m.o ? (m.o.err ? `<button class="linkbtn" type="button" data-re="${m.o.k}">다시 보내기</button><button class="linkbtn" type="button" data-dr="${m.o.k}">지우기</button>` : '<span>보내는 중</span>')
          : `${hm(m.at)}${!m.gone && (my || T.canDel) ? `<button class="linkbtn" type="button" data-cd="${m.id}">지우기</button>` : ''}`;
        return `${nd ? `<div class="cday"><span>${day(m.at)}</span></div>` : ''}<div class="cm${my ? ' my' : ''}${same ? ' same' : ''}${m.o ? (m.o.err ? ' err' : ' out') : ''}">${same || my ? '' : `<a class="cby" href="#u/${encodeURIComponent(m.by)}">${esc(m.by)}</a>`}<div class="cl"><div class="cb${m.gone ? ' gone' : ''}">${m.gone ? '지운 메시지입니다' : html(m.body)}</div><span class="ct">${tail}</span></div></div>`;
      }).join('') : `<div class="empty">${S.wait ? '불러오는 중…' : '아직 메시지가 없습니다. 첫 인사를 남겨 보세요.'}</div>`);
      log.scrollTop = keep ? log.scrollHeight : log.scrollHeight - y;
      if (atEnd()) nw.hidden = true;
      log.querySelectorAll('[data-cd]').forEach((b) => A.armDelete(b, async () => { try { await T.unsay(+b.dataset.cd); await pull(); } catch (e) { A.toast(e.message); } }));
      log.querySelectorAll('[data-re],[data-dr]').forEach((b) => b.addEventListener('click', () => {
        const o = S.out.find((x) => x.k === +(b.dataset.re || b.dataset.dr)); if (!o) return;
        S.out = S.out.filter((x) => x !== o); if (b.dataset.re) post(o.body); else draw();
      }));
      const mr = log.querySelector('.cmore'); if (mr) mr.addEventListener('click', async () => { mr.disabled = true; try { const o = await T.load(S.ms[0].id); S.more = o.length === 50; S.ms = o.concat(S.ms); const h = log.scrollHeight; draw(); log.scrollTop = log.scrollHeight - h; } catch (e) { A.toast(e.message); mr.disabled = false; } });
      unread();
    };
    const show = (end) => { settle(); A.net.keep(ck, S.ms.slice(-50)); draw(end); };
    const pull = async () => {
      if (S.busy) { S.again = true; return; } S.busy = true;
      try {
        const n = await T.load(), was = top(), old = JSON.stringify(S.ms), w = S.wait;
        const low = n.length ? n[0].id : 0, high = n.length ? n[n.length - 1].id : 0;
        /* 받는 사이 실시간으로 먼저 붙은 글(더 큰 번호)은 지키고, 화면에 없던 옛글 사이가 비면 새로 받은 것만 쓴다 */
        const head = n.length === 50 && S.ms.some((m) => m.id >= low) ? S.ms.filter((m) => m.id < low) : [];
        if (!head.length) S.more = n.length === 50;
        S.ms = head.concat(n, S.ms.filter((m) => m.id > high && m.rt)); S.wait = false;
        if (w || JSON.stringify(S.ms) !== old) { const far = !w && !atEnd() && top() > was; show(w); if (far && open()) nw.hidden = false; }
      } catch (e) { if (S.wait) { log.innerHTML = `<div class="empty">${esc(e.message)}</div>`; } }
      S.busy = false; if (S.again) { S.again = false; pull(); }
    };
    /* 실시간 알림: 내용이 함께 오므로 서버에 다시 묻지 않는다. 알아볼 수 없으면 새로 받는다 */
    const got = async (ev) => {
      S.live = true;
      let m = null; try { m = ev && ev.new && ev.new.id && !S.wait ? await T.row(ev.new) : null; } catch (e) { m = null; }
      if (m === false) return; /* 다른 대화의 글 */
      if (!m || !m.by) { pull(); return; }
      const i = S.ms.findIndex((x) => x.id === m.id), low = !atEnd();
      if (i >= 0) { if (JSON.stringify([S.ms[i].body, S.ms[i].gone]) === JSON.stringify([m.body, m.gone])) return; S.ms[i] = m; }
      else if (ev.eventType === 'UPDATE' && m.id < top()) return;
      else { S.ms.push(m); S.ms.sort((x, y) => x.id - y.id); }
      show(); if (i < 0 && low && m.by !== me && open()) nw.hidden = false;
    };
    let line = Promise.resolve(), kk = 0;
    /* 보낸 차례가 뒤바뀌지 않게 한 줄로 보낸다 */
    function post(body) {
      const o = { k: ++kk, body, at: Date.now(), after: top() }; S.out.push(o); draw(true);
      line = line.then(async () => {
        try { await T.say(body); if (S.out.includes(o)) setTimeout(() => { if (S.out.includes(o)) pull(); }, S.live ? 700 : 0); } catch (er) { o.err = true; A.toast(er.message); draw(); }
      });
    }
    log.addEventListener('scroll', () => { if (atEnd()) { nw.hidden = true; unread(); } });
    nw.addEventListener('click', () => { log.scrollTop = log.scrollHeight; });
    const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight + 2, 140) + 'px'; };
    /* 수식이나 문제 번호가 들어 있으면 보내기 전에 어떻게 보일지 보여 준다 */
    const pvw = box.querySelector('.cprev'), prev = () => { const on = /\$[^$\n]+\$|#\d{4,6}/.test(ta.value); pvw.hidden = !on; if (on) pvw.innerHTML = chatText(ta.value); };
    const put = (t) => { const a = ta.selectionStart, v = ta.value, l = v.slice(0, a), r = v.slice(ta.selectionEnd), x = (l && !/\s$/.test(l) ? ' ' : '') + t + ' '; ta.value = l + x + r; ta.selectionStart = ta.selectionEnd = a + x.length; grow(); prev(); ta.focus(); };
    ta.addEventListener('input', () => { grow(); prev(); });
    box.querySelector('[data-math]').addEventListener('click', () => askMath(put));
    box.querySelector('[data-prob]').addEventListener('click', () => askProblem((p) => put('#' + p.id)));
    const touch = matchMedia('(pointer:coarse)').matches;
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229 && !touch) { e.preventDefault(); box.querySelector('form').requestSubmit(); } });
    box.querySelector('form').addEventListener('submit', (e) => {
      e.preventDefault(); const b = ta.value.trim(); if (!b) return;
      try { noSecret(b); } catch (er) { A.toast(er.message); return; }
      ta.value = ''; grow(); prev(); post(b); ta.focus();
    });
    let on = false;
    const off = T.watch(got, (st) => { if (st && !on) pull(); on = st; }), vis = () => { if (!document.hidden) pull(); };
    /* 실시간 연결이 살아 있으면 가끔만, 아니면 자주 확인한다 */
    let tick = 0;
    const t = setInterval(() => { if (!document.body.contains(box)) { if (chatOff) chatOff(); return; } tick++; if (!document.hidden && !box.hidden && tick % (S.live && on ? 8 : on ? 2 : 1) === 0) pull(); }, 2500);
    document.addEventListener('visibilitychange', vis);
    chatOff = () => { clearInterval(t); document.removeEventListener('visibilitychange', vis); off(); chatOff = null; };
    draw(true); pull();
    return { show: () => { log.scrollTop = log.scrollHeight; unread(); } };
  }

  /* 끝나지 않은 대회의 문제는 채팅으로 보내거나 미션에 넣을 수 없다 */
  const secretPid = (id) => C.data.contests.some((c) => ['soon', 'run'].includes(cstate(c)) && pidsOf(c).includes(+id));
  const noSecret = (b) => { const x = (b.match(/#\d{4,6}(?!\d)/g) || []).map((t) => +t.slice(1)).filter(secretPid); if (x.length) throw new Error(`대회가 끝나기 전에는 공유할 수 없는 문제입니다: ${x.join(', ')}번`); return b; };
  const toMsg = (r, by) => ({ id: r.id, by, body: r.body, gone: !!r.gone, at: Date.parse(r.at), rt: 1 });
  const groupT = (gid, canDel) => ({ key: gid, canDel, load: (before) => G('group_chat', before ? { g: gid, before } : { g: gid }), say: async (b) => { await pidsOk; return G('group_say', { g: gid, b: noSecret(b) }); }, unsay: (m) => G('group_unsay', { g: gid, m }),
    row: async (r) => (+r.gid !== +gid ? false : toMsg(r, await A.net.nameOf(r.uid))), watch: (cb, st) => A.net.chatWatch('group_msgs', 'gid=eq.' + gid, cb, st) });
  const dmT = (h) => {
    const peer = A.net.uidOf(h).catch(() => '');
    return { key: 'dm:' + h, canDel: false, load: (before) => G('dm_chat', before ? { h, before } : { h }), say: async (b) => { await pidsOk; return G('dm_say', { h, b: noSecret(b) }); }, unsay: (m) => G('dm_unsay', { m }),
      row: async (r) => { const u = await peer, my = A.net.user && A.net.user.id; if (!u) return null; if (r.a === my && r.b === u) return toMsg(r, A.net.me.handle); return r.a === u && r.b === my ? toMsg(r, h) : false; },
      watch: (cb, st) => A.net.chatWatch('dms', '', cb, st) };
  };
  function askMath(done) {
    let mf;
    modal('수식 넣기', '<div class="mslot"></div>', '넣기', async () => { const v = mf.getValue2().replace(/\$/g, '').replace(/\n/g, ' ').trim(); if (!v) throw new Error('수식을 입력해 주세요.'); setTimeout(() => done('$' + v + '$'), 0); }, (d) => {
      const sl = d.querySelector('.mslot'); mf = A.mathField('', () => d.querySelector('form').requestSubmit()); mf.setAttribute('aria-label', '수식'); sl.appendChild(mf); A.attachKeypad([mf], sl); setTimeout(() => mf.focus(), 50);
    });
  }
  function askProblem(done) {
    modal('문제 공유', '<label class="f">번호, 제목, 단원으로 찾기<input type="search" name="q" autocomplete="off"></label><div class="plist" role="list"></div>', '', null, (d) => {
      const q = d.querySelector('[name=q]'), box = d.querySelector('.plist');
      const draw = () => {
        const t = q.value.trim().toLowerCase(), all = A.db().problems.filter((p) => !secretPid(p.id));
        const ls = (t ? all.filter((p) => String(p.id).startsWith(t) || (p.title + ' ' + A.ptl(p)).toLowerCase().includes(t) || (p.units || []).concat(p.subject || '').some((u) => u.toLowerCase().includes(t))) : A.db().subs.filter((x) => !(x.ans && x.ans.auto)).slice(-40).reverse().map((x) => A.byId(x.pid)).filter((p, i, a) => p && !secretPid(p.id) && a.indexOf(p) === i)).slice(0, 30);
        box.innerHTML = (t ? '' : '<p class="small muted">최근에 제출한 문제</p>') + (ls.length ? ls.map((p) => `<button type="button" data-p="${p.id}">${A.badge(p.lv)}<span>${A.inline(A.ptl(p))}</span><small class="muted">${p.id}</small></button>`).join('') : `<p class="muted">${t ? '찾은 문제가 없습니다.' : '아직 없습니다. 위에서 찾아 보세요.'}</p>`);
      };
      box.addEventListener('click', (e) => { const b = e.target.closest('[data-p]'); if (!b) return; d.close(); done(A.byId(+b.dataset.p)); });
      q.addEventListener('input', draw); draw(); q.focus();
    });
  }
  /* 문제 화면의 공유 버튼: 친구나 그룹 채팅으로 보낸다 */
  async function shareProblem(p) {
    if (secretPid(p.id)) { A.toast('대회가 끝나기 전에는 공유할 수 없는 문제입니다.'); return; }
    let f = { friends: [] }, gs = [];
    try { [f, gs] = await Promise.all([G('friend_list').catch(() => f), G('group_list').catch(() => [])]); } catch (e) { /* 아래에서 안내 */ }
    gs = gs.filter((g) => g.joined);
    const none = !f.friends.length && !gs.length, chat = (n, k, t) => `<label class="shr"><input type="radio" name="to" value="${esc(k)}"><span>${esc(n)}</span><small class="muted">${t}</small></label>`;
    modal('문제 공유', `<div class="cprob one">${A.badge(p.lv)}<span>${A.inline(A.ptl(p))}</span></div>${none ? '<p class="muted">보낼 친구나 그룹이 없습니다. 친구 탭에서 친구를 추가해 보세요.</p>' : `<div class="plist">${f.friends.map((x) => chat(x.handle, 'd' + x.handle, '친구')).join('')}${gs.map((g) => chat(g.name, 'g' + g.id, '그룹')).join('')}</div><label class="f">한마디 (선택)<input type="text" name="m" maxlength="500"></label>`}`, none ? '' : '보내기', async (d) => {
      const el = d.querySelector('form').elements, to = el.to.value; if (!to) throw new Error('보낼 곳을 골라 주세요.');
      const b = noSecret(('#' + p.id + ' ' + el.m.value).trim()), k = to.slice(1);
      if (to[0] === 'd') await G('dm_say', { h: k, b }); else await G('group_say', { g: +k, b });
      A.toast('보냈습니다.');
    });
  }

  /* ── 테마: 이 기기에만 저장한다 ── */
  const SKINS = [['', '기본', '#18233A', '#F4F2EC', '#B4441C'], ['sky', '하늘', '#1D4E89', '#EAF2FA', '#1763B6'], ['forest', '숲', '#1F4D3A', '#EDF3EC', '#2A7A4F'], ['blossom', '벚꽃', '#8A2F4F', '#FBEFF2', '#B83361'], ['lavender', '라벤더', '#46357E', '#F1EEF9', '#6A4BC0'], ['sunset', '노을', '#8A3F17', '#FCF0E2', '#B4500F'], ['chalk', '칠판', '#142820', '#1F3A30', '#F2D27A'], ['sea', '밤바다', '#091322', '#0E1B2E', '#7CC4F2']];
  const PATS = [['', '모눈'], ['dots', '점'], ['none', '무늬 없음']], MODES = [['', '자동'], ['light', '밝게'], ['dark', '어둡게']];
  const skinGet = () => { try { return JSON.parse(localStorage.getItem('moj-skin')) || {}; } catch (e) { return {}; } };
  function skinSet(ch) {
    const t = Object.assign(skinGet(), ch), r = document.documentElement;
    try { localStorage.setItem('moj-skin', JSON.stringify(t)); } catch (e) { /* 저장 불가 */ }
    [['skin', t.skin], ['theme', t.mode], ['pat', t.pat]].forEach(([k, v]) => { if (v) r.dataset[k] = v; else delete r.dataset[k]; });
    skinMeta();
  }
  const skinMeta = () => { const m = document.querySelector('meta[name=theme-color]'), h = document.querySelector('header'); if (m && h) m.content = getComputedStyle(h).backgroundColor; };
  function pickSkin() {
    const t = skinGet(), dark = ['chalk', 'sea'];
    const seg = (n, l, ls, cur) => `<fieldset class="seg"><legend>${l}</legend>${ls.map(([v, x]) => `<label><input type="radio" name="${n}" value="${v}" ${(cur || '') === v ? 'checked' : ''}><span>${x}</span></label>`).join('')}</fieldset>`;
    modal('테마', `<fieldset class="skins"><legend>색</legend>${SKINS.map(([k, n, h, b, a]) => `<label><input type="radio" name="skin" value="${k}" ${(t.skin || '') === k ? 'checked' : ''}><span class="skp" style="background:${b}"><i style="background:${h}"></i><i style="background:${a}"></i></span><span>${n}</span></label>`).join('')}</fieldset>${seg('pat', '배경 무늬', PATS, t.pat)}<div class="skm">${seg('mode', '밝기', MODES, t.mode)}</div><p class="small muted skn" style="margin:0"></p>`, '', null, (d) => {
      const f = d.querySelector('form'), show = () => { const only = dark.includes(f.elements.skin.value); d.querySelector('.skm').hidden = only; d.querySelector('.skn').textContent = only ? '이 테마는 늘 어두운 배경입니다. 이 기기에만 저장됩니다.' : '이 기기에만 저장됩니다.'; };
      f.addEventListener('change', () => { skinSet({ skin: f.elements.skin.value, pat: f.elements.pat.value, mode: f.elements.mode.value }); show(); }); show();
    });
  }
  { const b = document.getElementById('tbtn'); if (b) b.addEventListener('click', pickSkin); skinMeta(); }

  /* ── 친구 ── */
  let FR = null;
  const fNew = (x) => x.got > lastRead('dm:' + x.handle);
  function drawBadge() {
    const n = FR ? FR.asked.length + FR.friends.filter(fNew).length : 0;
    document.querySelectorAll('header [data-nav=friends], #mbtn').forEach((a) => { let b = a.querySelector('.gun'); if (!n) { if (b) b.remove(); return; } if (!b) { b = document.createElement('b'); b.className = 'gun'; a.append(' ', b); } b.textContent = n; b.setAttribute('aria-label', '새 소식 ' + n + '개'); });
  }
  let frW = 0;
  async function loadFriends() { const id = A.net.user && A.net.user.id, x = await G('friend_list'); if (id !== (A.net.user && A.net.user.id)) return FR; FR = x; frW = id; A.net.keep('friends', FR); drawBadge(); return FR; }
  /* 지난번 친구 목록이 있으면 바로 쓴다 */
  async function knownFriends() { const id = A.net.user && A.net.user.id; if (FR && frW === id) return FR; const x = await A.net.cached('friends'); if (x && id === (A.net.user && A.net.user.id)) { FR = x; frW = id; drawBadge(); return FR; } return null; }
  function watchFriends() {
    const go = () => { if (C.mode === 'server' && A.net.me && !document.hidden) loadFriends().catch(() => {}); else if (!A.net.me) { FR = null; drawBadge(); } };
    go(); setInterval(go, 60000);
    /* 새 글이 오면 60초를 기다리지 않고 알린다 */
    let off = null, who = '', tm = 0;
    const hook = () => { const id = (A.net.me && A.net.user && A.net.user.id) || ''; if (id === who) return; who = id; if (off) off(); off = id ? A.net.chatWatch('dms', 'b=eq.' + id, () => { clearTimeout(tm); tm = setTimeout(go, 300); }) : null; };
    hook(); setInterval(hook, 2000);
  }
  const fRow = (x, on) => `<a class="fr${on === x.handle ? ' on' : ''}" href="#dm/${encodeURIComponent(x.handle)}"${on === x.handle ? ' aria-current="true"' : ''}><span class="fa" aria-hidden="true">${esc(x.handle[0].toUpperCase())}</span><span class="fm"><b>${esc(x.handle)}</b><small>${x.at ? (x.gone ? '지운 메시지' : (x.mine ? '나: ' : '') + esc(x.last.replace(/\$[^$]+\$/g, '[수식]').replace(/#(\d{4,6})/g, '[문제 $1]').slice(0, 60))) : '대화를 시작해 보세요'}</small></span><span class="ft">${x.at ? ago(x.at) : ''}${fNew(x) ? '<i aria-label="새 메시지"></i>' : ''}</span></a>`;
  function fSide(on) {
    const a = FR.asked, s = FR.sent;
    return `${a.length ? `<div class="fsec"><h2>받은 신청 ${a.length}</h2>${a.map((h) => `<div class="fq"><a href="#u/${encodeURIComponent(h)}">${esc(h)}</a><button class="btn sm pri" data-fy="${esc(h)}">받기</button><button class="btn sm" data-fn="${esc(h)}">거절</button></div>`).join('')}</div>` : ''}
      <div class="flist">${FR.friends.length ? FR.friends.map((x) => fRow(x, on)).join('') : '<div class="empty">아직 친구가 없습니다. 아이디로 친구를 추가해 보세요.</div>'}</div>
      ${s.length ? `<details class="fsec"><summary>보낸 신청 ${s.length}</summary>${s.map((h) => `<div class="fq"><a href="#u/${encodeURIComponent(h)}">${esc(h)}</a><button class="btn sm" data-fc="${esc(h)}">취소</button></div>`).join('')}</details>` : ''}`;
  }
  const askFriend = (after) => modal('친구 추가', '<label class="f">상대 아이디<input type="text" name="h" maxlength="20" required autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="아이디를 그대로 입력"></label>', '신청 보내기', async (d) => { const r = await G('friend_ask', { h: d.querySelector('[name=h]').value.trim() }); A.toast(r === 'ok' ? '서로 신청해서 바로 친구가 됐습니다.' : '친구 신청을 보냈습니다.'); after(); });
  async function friendsView(on) {
    if (C.mode !== 'server') { A.view.innerHTML = '<h1 class="pt">친구</h1><div class="panel empty">친구는 온라인 사이트에서 쓸 수 있습니다.</div>'; return; }
    if (!A.net.me) { A.view.innerHTML = '<h1 class="pt">친구</h1><div class="panel empty"><a href="#login">로그인</a>하면 친구를 추가하고 대화할 수 있습니다.</div>'; return; }
    const at = location.hash, here = () => location.hash === at && document.getElementById('fside');
    if (chatOff) chatOff();
    A.view.innerHTML = `<div class="ghead fhead"><h1 class="pt">친구</h1><button class="btn pri" id="fadd" type="button">친구 추가</button></div><div class="fwrap${on ? ' dm' : ''}"><section class="panel fside" id="fside"><p class="muted" style="padding:16px">불러오는 중…</p></section><section class="panel fchat" id="fchat">${on ? '' : '<div class="empty">왼쪽에서 친구를 고르면 대화가 열립니다.</div>'}</section></div>`;
    const side = document.getElementById('fside');
    const paint = () => { if (!FR || !here()) return false; const h = fSide(on); if (side._h !== h) { side.innerHTML = h; side._h = h; } return true; };
    const draw = async () => {
      try { await loadFriends(); } catch (e) { if (here() && !FR) side.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return false; }
      return paint();
    };
    document.getElementById('fadd').addEventListener('click', () => askFriend(draw));
    side.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-fy],[data-fn],[data-fc]'); if (!b) return; b.disabled = true; const x = b.dataset;
      try { if (x.fc) await G('friend_remove', { h: x.fc }); else await G('friend_answer', { h: x.fy || x.fn, yes: !!x.fy }); if (x.fy) A.toast(`${x.fy}님과 친구가 됐습니다.`); await draw(); } catch (er) { A.toast(er.message); b.disabled = false; }
    });
    const find = () => FR && FR.friends.find((x) => x.handle.toLowerCase() === (on || '').toLowerCase());
    if (await knownFriends()) { if (!paint()) return; if (!on || find()) draw(); else if (!(await draw())) return; } else if (!(await draw())) return;
    if (!on) return;
    const box = document.getElementById('fchat'), f = find();
    if (!f) { box.innerHTML = `<div class="empty">${esc(on)}님과는 아직 친구가 아닙니다. <a href="#friends">친구 목록</a></div>`; return; }
    box.innerHTML = `<div class="fbar"><a class="fback" href="#friends" aria-label="친구 목록으로">←</a><a class="fn" href="#u/${encodeURIComponent(f.handle)}">${esc(f.handle)}</a><button class="linkbtn" type="button" id="fdel">친구 끊기</button></div><div class="gchat" id="gchat"></div>`;
    A.armDelete(document.getElementById('fdel'), async () => { try { await G('friend_remove', { h: f.handle }); A.toast('친구를 끊었습니다.'); location.hash = '#friends'; } catch (e) { A.toast(e.message); } });
    const T = dmT(f.handle), old = await A.net.cached('chat-' + T.key); if (!here()) return;
    let sum = '', tm = 0;
    const mark = () => { drawBadge(); paint(); const k = String(lastRead(T.key)); if (k !== sum) { if (sum) { clearTimeout(tm); tm = setTimeout(() => { if (here()) draw(); }, 600); } sum = k; } };
    chatPane(document.getElementById('gchat'), T, old, mark);
  }
  views.friends = () => friendsView('');
  views.dm = (h) => friendsView(h);
  /* 다른 회원 프로필의 친구 버튼 */
  async function friendButton(el, h) {
    if (!A.net.me || A.net.me.handle === h) return;
    const w = document.createElement('div'); w.className = 'row'; w.style.marginLeft = 'auto'; el.appendChild(w);
    const draw = () => {
      const st = FR.friends.some((x) => x.handle === h) ? 'ok' : FR.asked.includes(h) ? 'got' : FR.sent.includes(h) ? 'sent' : '';
      w.innerHTML = st === 'ok' ? `<a class="btn sm" href="#dm/${encodeURIComponent(h)}">대화하기</a>` : st === 'sent' ? '<span class="small">친구 신청을 보냈습니다</span>' : `<button class="btn sm" type="button">${st === 'got' ? '친구 신청 받기' : '친구 추가'}</button>`;
      const b = w.querySelector('button'); if (b) b.addEventListener('click', async () => { b.disabled = true; try { await G('friend_ask', { h }); await loadFriends(); draw(); } catch (e) { A.toast(e.message); b.disabled = false; } });
    };
    try { await loadFriends(); draw(); } catch (e) { w.remove(); }
  }

  views.group = async (id, again0) => {
    if (needServer()) return;
    const gid = +id, here = () => location.hash === '#group-' + id;
    if (!A.view.querySelector(`[data-group="${id}"]`)) A.view.innerHTML = '<p class="muted">불러오는 중…</p>';
    /* 지난번 화면을 먼저 보이고, 새로 받은 것이 다르면 다시 그린다. 채팅을 쓰는 중이면 그대로 둔다 */
    const gk = 'group-' + id, old = again0 === true ? null : await A.net.cached(gk);
    if (!here()) return;
    if (old) groupPage(id, old);
    let D; try { D = await Promise.all([G('group_view', { g: gid }), A.net.ranking(), G('group_mission_list', { g: gid })]); } catch (e) { if (here() && !old) A.view.innerHTML = `<div class="panel empty">${esc(e.message)} <a href="#groups">그룹 목록</a></div>`; return; }
    A.net.keep(gk, D);
    if (!here() || (old && JSON.stringify(old) === JSON.stringify(D))) return;
    const ta = A.view.querySelector('.csend textarea'); if (old && ta && (ta.value.trim() || document.activeElement === ta)) return;
    if (old && document.querySelector('dialog[open]')) return;
    groupPage(id, D);
  };
  async function groupPage(id, [g, all, ms]) {
    const gid = +id, here = () => location.hash === '#group-' + id;
    if (!here()) return;
    if (!g) { A.view.innerHTML = '<div class="panel empty">없는 그룹이거나 볼 수 없는 그룹입니다. <a href="#groups">그룹 목록</a></div>'; return; }
    const hs = new Set(g.members.map((m) => m.handle)), rows = A.rankRows(all.filter((u) => hs.has(u.handle))), own = g.is_owner || C.admin;
    const list = ms ? ms.missions : [], live = list.filter((m) => m.due >= Date.now()), past = list.filter((m) => m.due < Date.now()).reverse();
    const cards = (a) => a.map((m) => missionCard(m, ms.solved, own)).join('');
    A.view.innerHTML = `<div data-group="${id}"><p class="small"><a href="#groups">← 그룹 목록</a></p>
      <div class="ghead"><div><h1 class="pt">${esc(g.name)}</h1><p class="sub">${g.descr ? esc(g.descr) + '<br>' : ''}<span class="small">${g.members.length}명 · 그룹장 ${esc(g.owner)}${g.is_open ? '' : ' · 초대 전용'}</span></p></div>
      <div class="row">${!g.joined && g.is_open && C.canWrite ? '<button class="btn pri" id="gin">가입하기</button>' : ''}${own ? '<button class="btn" id="gset">그룹 설정</button>' : ''}${g.joined && !g.is_owner ? '<button class="btn del" id="gout">탈퇴</button>' : ''}</div></div>
      <div class="cols"><div class="gmain">${g.joined ? `<div class="gtabs" role="tablist" aria-label="그룹"><button type="button" role="tab" id="gt-m" data-t="m" aria-controls="gmis">미션${live.length ? ` <small>${live.length}</small>` : ''}</button><button type="button" role="tab" id="gt-c" data-t="c" aria-controls="gchat">채팅 <b class="gun" hidden></b></button></div>` : ''}
      <section class="panel" id="gmis"><div class="ph"><h2>미션</h2>${own ? '<button class="btn sm pri" id="mnew">미션 만들기</button>' : ''}</div>
        ${!ms ? '<div class="empty">그룹에 가입하면 미션을 볼 수 있습니다.</div>' : live.length ? cards(live) : `<div class="empty">진행 중인 미션이 없습니다.${own ? ' 문제를 정해 첫 미션을 만들어 보세요.' : ''}</div>`}
        ${past.length ? `<details class="mpast"><summary>지난 미션 ${past.length}개</summary>${cards(past)}</details>` : ''}</section>${g.joined ? '<section class="panel gchat" id="gchat" role="tabpanel" aria-labelledby="gt-c" hidden></section>' : ''}</div>
      <aside class="side">${g.code ? `<div class="panel gcode"><span class="small muted">초대 코드</span><b>${esc(g.code)}</b><button class="btn sm" id="gcp">복사</button></div>` : ''}
        <div class="panel"><div class="ph"><h2>그룹 랭킹</h2></div><table class="mini"><tbody>${rows.map((x, i) => `<tr class="${A.net.me && A.net.me.handle === x.h ? 'mine' : ''}"><td>${i + 1}</td><td><a href="#u/${encodeURIComponent(x.h)}">${esc(x.h)}</a></td><td>${x.chip}</td><td>${x.r.total.toLocaleString()}</td></tr>`).join('')}</tbody></table></div></aside></div></div>`;
    const again = () => views.group(id, true);
    const on = (k, fn, arm) => { const b = document.getElementById(k); if (!b) return; const run = async () => { try { await fn(); } catch (e) { A.toast(e.message); } }; if (arm) A.armDelete(b, run); else b.addEventListener('click', run); };
    on('gin', async () => { await G('group_join', { g: gid }); A.toast('가입했습니다.'); again(); });
    on('gout', async () => { await G('group_leave', { g: gid }); A.toast('탈퇴했습니다.'); location.hash = '#groups'; }, true);
    on('gcp', async () => { try { await navigator.clipboard.writeText(g.code); } catch (e) { throw new Error('복사하지 못했습니다. 코드를 직접 적어 주세요.'); } A.toast('초대 코드를 복사했습니다.'); });
    on('mnew', () => missionForm(gid, null, () => { A.toast('미션을 만들었습니다.'); again(); }));
    A.view.querySelectorAll('[data-me]').forEach((b) => b.addEventListener('click', () => missionForm(gid, list.find((m) => m.id === +b.dataset.me), () => { A.toast('저장했습니다.'); again(); })));
    A.view.querySelectorAll('[data-md]').forEach((b) => A.armDelete(b, async () => { try { await G('group_mission_delete', { g: gid, m: +b.dataset.md }); again(); } catch (e) { A.toast(e.message); } }));
    on('gset', () => modal('그룹 설정', `${gForm(g)}<div class="gmem"><span class="small muted">멤버</span>${g.members.map((m) => `<div><span>${esc(m.handle)}</span>${m.handle === g.owner ? '<span class="small muted">그룹장</span>' : `<button class="btn sm del" type="button" data-gk="${esc(m.handle)}">내보내기</button>`}</div>`).join('')}</div>
      <div class="row"><button class="btn sm" type="button" data-gn>초대 코드 바꾸기</button><button class="btn sm del" type="button" data-gd>그룹 삭제</button></div>`, '저장', async (d) => { await G('group_save', Object.assign({ g: gid }, gVal(d))); A.toast('저장했습니다.'); again(); }, (d, err) => {
      const act = async (fn) => { try { await fn(); } catch (e) { err.textContent = e.message; } };
      d.querySelectorAll('[data-gk]').forEach((b) => A.armDelete(b, () => act(async () => { await G('group_kick', { g: gid, h: b.dataset.gk }); b.closest('div').remove(); again(); })));
      A.armDelete(d.querySelector('[data-gn]'), () => act(async () => { await G('group_new_code', { g: gid }); d.close(); A.toast('코드를 바꿨습니다. 예전 코드로는 가입할 수 없습니다.'); again(); }));
      A.armDelete(d.querySelector('[data-gd]'), () => act(async () => { await G('group_delete', { g: gid }); A.toast('그룹을 지웠습니다.'); location.hash = '#groups'; }));
    }));
    if (g.joined) {
      const cb = document.getElementById('gchat'), un = A.view.querySelector('.gun'); let ch = null;
      const tab = (t) => { gTab[id] = t; document.getElementById('gmis').hidden = t === 'c'; cb.hidden = t !== 'c'; A.view.querySelectorAll('.gtabs button').forEach((b) => b.setAttribute('aria-selected', b.dataset.t === t)); if (t === 'c' && ch) ch.show(); };
      A.view.querySelectorAll('.gtabs button').forEach((b) => b.addEventListener('click', () => { tab(b.dataset.t); if (b.dataset.t === 'c') b.parentNode.scrollIntoView({ block: 'start' }); }));
      tab(gTab[id] || 'm');
      const f = await A.net.cached('chat-' + gid); if (!document.body.contains(cb)) return;
      ch = chatPane(cb, groupT(gid, g.is_owner), f, (n) => { un.hidden = !n; un.textContent = n >= 50 ? '50+' : n; });
    }
  }

  return {
    views,
    shareProblem, friendButton,
    init(api) { A = api; if (api.online) { serverInit(); watchFriends(); } else { localInit(); connect(); } },
    userChanged() { if (C.mode === 'server') { serverUser(); rerender(); if (A.net.me) loadFriends().catch(() => {}); else { FR = null; drawBadge(); } } },
    noticePanelHtml,
    problemAside,
    banner: (p) => contestBanner(p),
    title: (p) => (liveContestOf(p) ? strip(p.title) : p.title),
    onSubmit(p, s) { contestSubmit(p, s); },
    isAdmin: () => C.admin,
    arena: applyArena,
    inArena: () => !!arenaContest(),
  };
})();
