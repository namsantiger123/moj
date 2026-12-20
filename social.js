/* MOJ 공유 기능: 공지, 게시판, 대회, 타임어택, 실시간 문제 추가.
   공유 저장소(db)에 연결되면 여러 사람이 같은 글과 대회를 보고, 연결되지 않으면 이 기기에만 저장한다. */
window.MOJExt = (() => {
  let A = null; /* app.js가 넘겨주는 도구 */
  const views = {};
  const LKEY = 'moj-social-v1';
  const COLS = ['notices', 'posts', 'replies', 'contests', 'cres', 'live'];
  const C = { mode: 'local', db: null, uid: 'local', admin: true, canWrite: true, data: {}, loaded: false };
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
    try { C.data[col] = await A.net.rows(col); } catch (e) { /* 다음에 다시 */ }
    changed(col);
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
    C.admin = N.isAdmin();
    C.canWrite = !!N.me;
  }
  async function serverInit() {
    C.mode = 'server';
    COLS.forEach((c) => (C.data[c] = []));
    serverUser();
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
      C.admin = !!(own || ed);
      const cw = user ? await user.can('data.write') : null;
      C.canWrite = cw !== false;
    } catch (e) { C.admin = false; }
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
    return list.length ? `<div class="scroll"><table class="stack"><thead><tr><th>분류</th><th>제목</th><th>문제</th><th>쓴 사람</th><th>댓글</th><th>시간</th></tr></thead><tbody>${list.map((x) => `<tr><td><span class="kind k${esc(x.kind)}">${KINDS[x.kind] || '자유'}</span></td><td><a href="#post-${esc(x.id)}">${esc(x.title)}</a>${x.solved ? ' <span class="chip">해결</span>' : ''}</td><td>${x.pid ? `<a href="#p-${+x.pid}">${+x.pid}</a>` : '<span class="muted">–</span>'}</td><td>${esc(x.nick)}</td><td>${rc[x.id] || 0}</td><td class="small muted">${ago(x.at)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">글이 없습니다.</div>';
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
  const cstate = (c, now = Date.now()) => (now < c.start ? 'soon' : now < c.end ? 'run' : 'done');
  const CS = { soon: '예정', run: '진행 중', done: '종료' };
  const LET = (i) => String.fromCharCode(65 + i);
  const dur = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? h + ':' : '') + String(m).padStart(2, '0') + ':' + String(x).padStart(2, '0'); };
  const toLocalInput = (t) => { const d = new Date(t - new Date(t).getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };
  views.contests = () => {
    freshen('contests');
    const cs = C.data.contests.slice().sort((a, b) => b.start - a.start);
    A.view.innerHTML = `<h1 class="pt">대회</h1><p class="sub">정해진 시간 안에 문제를 풀고 맞힌 수와 패널티로 순위를 겨룹니다. 패널티는 맞힌 시각(분)과 그 전에 틀린 횟수 × 20분의 합입니다.</p>${syncNote()}
      ${C.admin ? `<details class="panel" style="margin-bottom:20px"><summary><b>대회 만들기</b></summary><div class="ed" style="margin-top:14px">
        <label class="f">대회 이름<input type="text" id="ct" maxlength="60"></label><label class="f">설명<textarea id="cd" style="min-height:80px"></textarea></label>
        <div class="two"><label class="f">시작<input type="datetime-local" id="cs" value="${toLocalInput(Date.now() + 3600000)}"></label><label class="f">진행 시간 (분)<input type="number" id="cm" value="120" min="5"></label></div>
        <label class="f">문제 번호 (쉼표로 구분, 순서대로 A, B, C…)<input type="text" id="cp" placeholder="예: 2504, 6015, 2520"></label>
        <div class="row"><button class="btn pri" id="cgo">대회 만들기</button></div></div></details>` : ''}
      <div class="grid">${cs.length ? cs.map((c) => { const st = cstate(c); return `<a class="panel crow" href="#contest-${esc(c.id)}"><span class="cst ${st}">${CS[st]}</span><b>${esc(c.title)}</b><span class="small muted">${A.fmtTime(c.start)} · ${Math.round((c.end - c.start) / 60000)}분 · ${(c.pids || []).length}문제</span></a>`; }).join('') : '<div class="panel empty">열린 대회가 없습니다.</div>'}</div>`;
    const go = document.getElementById('cgo');
    if (go) go.addEventListener('click', async () => {
      const title = document.getElementById('ct').value.trim();
      const start = new Date(document.getElementById('cs').value).getTime();
      const mins = +document.getElementById('cm').value;
      const pids = document.getElementById('cp').value.split(/[,\s]+/).map((v) => +v).filter((v) => v && A.byId(v));
      if (!title || !start || !(mins > 0) || !pids.length) { A.toast('이름, 시작 시각, 시간, 있는 문제 번호를 모두 넣어 주세요.'); return; }
      const id = newId();
      if (await put('contests', id, { title, desc: document.getElementById('cd').value.trim(), start, end: start + mins * 60000, pids, at: Date.now() })) location.hash = '#contest-' + id;
    });
  };
  function boardRows(c, rows) {
    rows.sort((a, b) => b.solved - a.solved || a.pen - b.pen);
    return rows.length ? `<div class="scroll"><table class="sb"><thead><tr><th>순위</th><th>이름</th><th>맞힘</th><th>패널티</th>${c.pids.map((_, i) => `<th>${LET(i)}</th>`).join('')}</tr></thead><tbody>${rows.map((r, i) => `<tr class="${r.me ? 'mine' : ''}"><td>${i + 1}</td><td>${esc(r.nick)}</td><td><b>${r.solved}</b></td><td>${r.pen}</td>${r.cells.map((x) => `<td class="${x.ac != null ? 'ok' : x.wa ? 'no' : ''}">${x.ac != null ? `+${x.wa || ''}<br><small>${Math.floor(x.ac / 60000)}</small>` : x.wa ? `-${x.wa}` : ''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '<div class="empty">아직 제출이 없습니다.</div>';
  }
  function serverBoard(c) {
    A.net.contestBoard(c.id).then((rs) => {
      const by = {};
      rs.forEach((r) => { (by[r.handle] = by[r.handle] || {})[r.pid] = { ac: r.ac_ms == null ? null : +r.ac_ms, wa: r.wa }; });
      const rows = Object.entries(by).map(([h, e]) => {
        let solved = 0, pen = 0;
        const cells = c.pids.map((pid) => { const x = e[pid] || {}; if (x.ac != null) { solved++; pen += Math.floor(x.ac / 60000) + 20 * (x.wa || 0); } return x; });
        return { nick: h, me: A.net.me && A.net.me.handle === h, solved, pen, cells };
      });
      const el = document.getElementById('cboard'); if (el) el.innerHTML = boardRows(c, rows);
    }).catch((e) => { const el = document.getElementById('cboard'); if (el) el.textContent = e.message; });
    return '<div id="cboard"><p class="muted small">불러오는 중…</p></div>';
  }
  function board(c) {
    if (C.mode === 'server') return serverBoard(c);
    const rows = C.data.cres.map((r) => {
      const e = (r.c || {})[c.id] || {};
      let solved = 0, pen = 0;
      const cells = c.pids.map((pid) => { const x = e[pid] || {}; if (x.ac != null) { solved++; pen += Math.floor(x.ac / 60000) + 20 * (x.wa || 0); } return x; });
      return { nick: r.nick || '익명', me: r.id === C.uid, solved, pen, cells };
    }).filter((r) => r.cells.some((x) => x.ac != null || x.wa));
    rows.sort((a, b) => b.solved - a.solved || a.pen - b.pen);
    return rows.length ? `<div class="scroll"><table class="sb"><thead><tr><th>순위</th><th>이름</th><th>맞힘</th><th>패널티</th>${c.pids.map((_, i) => `<th>${LET(i)}</th>`).join('')}</tr></thead><tbody>${rows.map((r, i) => `<tr class="${r.me ? 'mine' : ''}"><td>${i + 1}</td><td>${esc(r.nick)}</td><td><b>${r.solved}</b></td><td>${r.pen}</td>${r.cells.map((x) => `<td class="${x.ac != null ? 'ok' : x.wa ? 'no' : ''}">${x.ac != null ? `+${x.wa || ''}<br><small>${Math.floor(x.ac / 60000)}</small>` : x.wa ? `-${x.wa}` : ''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '<div class="empty">아직 제출이 없습니다.</div>';
  }
  let tick = 0;
  views.contest = (id) => {
    clearInterval(tick);
    freshen('contests');
    const c = C.data.contests.find((x) => x.id === String(id));
    if (!c) { A.view.innerHTML = `<div class="panel empty">${C.loaded ? '없는 대회입니다.' : '대회를 불러오는 중입니다.'} <a href="#contests">대회 목록</a></div>`; return; }
    const st = cstate(c);
    const showP = st !== 'soon' || C.admin;
    let myE = ((C.data.cres.find((r) => r.id === C.uid) || {}).c || {})[c.id] || {};
    if (C.mode === 'server') {
      myE = {};
      A.db().subs.filter((x) => x.at >= c.start && x.at < c.end && c.pids.includes(x.pid)).forEach((x) => { const e = (myE[x.pid] = myE[x.pid] || {}); if (e.ac != null) return; if (x.v === 'AC') e.ac = x.at - c.start; else e.wa = (e.wa || 0) + 1; });
    }
    A.view.innerHTML = `<p class="small"><a href="#contests">← 대회 목록</a></p>
      <section class="panel chead"><div><span class="cst ${st}">${CS[st]}</span><h1 class="ptitle">${esc(c.title)}</h1><p class="small muted">${A.fmtTime(c.start)} ~ ${A.fmtTime(c.end)}</p>${c.desc ? `<div class="stmt">${A.renderStmt(c.desc)}</div>` : ''}</div>
        <div class="clock"><span class="small muted" id="clab">${st === 'soon' ? '시작까지' : st === 'run' ? '남은 시간' : '대회가 끝났습니다'}</span><b id="cclk">${st === 'done' ? '' : dur((st === 'soon' ? c.start : c.end) - Date.now())}</b></div></section>
      <div class="cols" style="margin-top:20px"><section class="panel"><div class="ph"><h2>문제</h2>${st === 'run' ? '<span class="small muted">여기서 들어간 문제의 제출이 대회 기록에 들어갑니다</span>' : ''}</div>
        ${showP ? `<table><tbody>${c.pids.map((pid, i) => { const p = A.byId(pid); const x = myE[pid] || {}; return `<tr><td class="n"><b>${LET(i)}</b></td><td>${p ? A.badge(p.lv) : ''}</td><td><a href="#p-${pid}" data-cp="${pid}">${p ? esc(p.title) : pid + '번'}</a></td><td class="small">${x.ac != null ? '<span class="st AC">맞힘</span>' : x.wa ? `<span class="st WA">${x.wa}번 틀림</span>` : ''}</td></tr>`; }).join('')}</tbody></table>` : '<div class="empty">대회가 시작되면 문제가 공개됩니다.</div>'}
      </section><aside class="panel"><div class="ph"><h2>순위표</h2></div>${board(c)}</aside></div>`;
    A.view.querySelectorAll('[data-cp]').forEach((a) => a.addEventListener('click', () => { if (cstate(c) === 'run') sessionStorage.setItem('moj-contest', c.id); else sessionStorage.removeItem('moj-contest'); }));
    if (st !== 'done') tick = setInterval(() => {
      const el = document.getElementById('cclk'); if (!el) { clearInterval(tick); return; }
      const s2 = cstate(c);
      if (s2 !== st) { clearInterval(tick); A.route(true); return; }
      el.textContent = dur((s2 === 'soon' ? c.start : c.end) - Date.now());
    }, 1000);
  };
  function contestBanner(p) {
    const cid = sessionStorage.getItem('moj-contest');
    const c = cid && C.data.contests.find((x) => x.id === cid);
    if (!c || cstate(c) !== 'run' || !c.pids.includes(p.id)) return '';
    return `<a class="cbanner" href="#contest-${esc(c.id)}">대회 진행 중 · ${esc(c.title)} · ${LET(c.pids.indexOf(p.id))}번 · 남은 시간 ${dur(c.end - Date.now())}</a>`;
  }
  async function contestSubmit(p, s) {
    if (C.mode === 'server') return; /* 서버가 제출 시각으로 직접 센다 */
    const cid = sessionStorage.getItem('moj-contest');
    const c = cid && C.data.contests.find((x) => x.id === cid);
    if (!c || cstate(c, s.at) !== 'run' || !c.pids.includes(p.id) || !C.uid) return;
    const cur = C.data.cres.find((r) => r.id === C.uid);
    const body = cur ? JSON.parse(JSON.stringify((({ id, ...rest }) => rest)(cur))) : { c: {} };
    body.nick = nick(); body.c = body.c || {}; body.c[c.id] = body.c[c.id] || {};
    const e = body.c[c.id][p.id] = body.c[c.id][p.id] || {};
    if (e.ac != null) return;
    if (s.v === 'AC') e.ac = s.at - c.start; else if (s.v === 'WA') e.wa = (e.wa || 0) + 1; else return;
    await put('cres', C.uid, body);
  }

  /* ── 타임어택 ── */
  const TKEY = 'moj-ta-v1';
  const tload = () => { try { return JSON.parse(localStorage.getItem(TKEY)) || { hist: [] }; } catch (e) { return { hist: [] }; } };
  const tsave = (d) => { try { localStorage.setItem(TKEY, JSON.stringify(d)); } catch (e) { /* 저장 불가 */ } };
  function taFinish(d) {
    const r = d.run; if (!r) return;
    const solved = Object.keys(r.solved).length;
    const xp = r.pids.reduce((s, id) => s + (r.solved[id] ? A.M.levelOf((A.byId(id) || { lv: 1 }).lv).xp : 0), 0);
    d.hist.unshift({ at: r.start, n: r.pids.length, mins: r.mins, lo: r.lo, hi: r.hi, solved, xp, used: Math.min(Date.now(), r.start + r.mins * 60000) - r.start });
    d.hist = d.hist.slice(0, 30); d.last = d.hist[0]; d.run = null; tsave(d);
  }
  let ttick = 0;
  views.ta = () => {
    clearInterval(ttick);
    const d = tload();
    if (d.run && Date.now() >= d.run.start + d.run.mins * 60000) taFinish(d);
    const M = A.M;
    if (d.run) {
      const r = d.run;
      A.view.innerHTML = `<h1 class="pt">타임어택</h1><section class="panel chead"><div><p class="sub" style="margin:0">${r.pids.length}문제 · ${r.mins}분 · ${Object.keys(r.solved).length}문제 맞힘</p></div><div class="clock"><span class="small muted">남은 시간</span><b id="tclk">${dur(r.start + r.mins * 60000 - Date.now())}</b></div></section>
        <section class="panel" style="margin-top:20px"><table><tbody>${r.pids.map((pid, i) => { const p = A.byId(pid); return `<tr><td class="n"><b>${i + 1}</b></td><td>${p ? A.badge(p.lv) : ''}</td><td><a href="#p-${pid}">${p ? esc(p.title) : pid}</a></td><td>${r.solved[pid] ? `<span class="st AC">${dur(r.solved[pid] - r.start)}</span>` : ''}</td></tr>`; }).join('')}</tbody></table>
        <div class="row" style="margin-top:14px"><button class="btn" id="tstop">지금 끝내기</button></div></section>`;
      A.armDelete(document.getElementById('tstop'), () => { taFinish(d); views.ta(); });
      ttick = setInterval(() => { const el = document.getElementById('tclk'); if (!el) { clearInterval(ttick); return; } const left = r.start + r.mins * 60000 - Date.now(); if (left <= 0) { clearInterval(ttick); views.ta(); return; } el.textContent = dur(left); }, 1000);
      return;
    }
    const subjOpts = M.SUBJECTS.map((s) => `<option>${esc(s.subject)}</option>`).join('');
    const lvOpts = (sel) => M.LEVELS.map((L) => `<option value="${L.lv}" ${L.lv === sel ? 'selected' : ''}>${esc(L.label)}</option>`).join('');
    A.view.innerHTML = `<h1 class="pt">타임어택</h1><p class="sub">고른 범위에서 문제를 뽑아 제한 시간 안에 최대한 많이 맞힙니다. 시간 안에 맞힌 문제만 기록됩니다.</p>
      ${d.last ? `<section class="panel tares" style="margin-bottom:20px"><div class="ph"><h2>지난 기록</h2></div><p class="big"><b>${d.last.solved}</b> / ${d.last.n} 문제 · ${d.last.xp} XP · ${dur(d.last.used)}</p></section>` : ''}
      <div class="cols"><section class="panel ed"><div class="two"><label class="f">부터<select id="tlo">${lvOpts(6)}</select></label><label class="f">까지<select id="thi">${lvOpts(12)}</select></label></div>
        <label class="f">과목<select id="tsub"><option value="">모든 과목</option>${subjOpts}</select></label>
        <div class="two"><label class="f">문제 수<select id="tn"><option>3</option><option selected>5</option><option>8</option><option>10</option></select></label><label class="f">제한 시간<select id="tm"><option value="10">10분</option><option value="20">20분</option><option value="30" selected>30분</option><option value="60">60분</option></select></label></div>
        <label class="row small"><input type="checkbox" id="tun" checked> 아직 안 맞힌 문제만</label>
        <div class="row"><button class="btn pri" id="tgo">시작</button></div><p class="small muted" id="tmsg" style="margin:0"></p></section>
        <aside class="panel"><div class="ph"><h2>기록</h2></div>${d.hist.length ? `<table><tbody>${d.hist.slice(0, 10).map((h) => `<tr><td class="small muted">${A.fmtTime(h.at).slice(5)}</td><td>${A.badge(h.lo)}~${A.badge(h.hi)}</td><td><b>${h.solved}</b>/${h.n}</td><td class="small">${h.mins}분</td></tr>`).join('')}</tbody></table>` : '<p class="small muted">아직 기록이 없습니다.</p>'}</aside></div>`;
    document.getElementById('tgo').addEventListener('click', () => {
      let lo = +document.getElementById('tlo').value, hi = +document.getElementById('thi').value; if (lo > hi) [lo, hi] = [hi, lo];
      const sub = document.getElementById('tsub').value, n = +document.getElementById('tn').value;
      const solved = A.solvedSet();
      let pool = A.db().problems.filter((p) => p.lv >= lo && p.lv <= hi && (!sub || p.subject === sub) && (!document.getElementById('tun').checked || !solved.has(p.id)));
      if (pool.length < n) { document.getElementById('tmsg').textContent = `이 범위에는 문제가 ${pool.length}개뿐입니다. 범위를 넓히거나 문제 수를 줄여 주세요.`; return; }
      pool = pool.sort(() => Math.random() - 0.5).slice(0, n).sort((a, b) => a.lv - b.lv);
      d.run = { pids: pool.map((p) => p.id), start: Date.now(), mins: +document.getElementById('tm').value, lo, hi, solved: {} };
      tsave(d); views.ta();
    });
  };
  function taSubmit(p, s) {
    const d = tload(); const r = d.run;
    if (!r || s.v !== 'AC' || !r.pids.includes(p.id) || r.solved[p.id] || s.at > r.start + r.mins * 60000) return;
    r.solved[p.id] = s.at; tsave(d);
    if (Object.keys(r.solved).length === r.pids.length) { taFinish(d); A.toast('타임어택의 모든 문제를 맞혔습니다.'); }
  }
  function taBanner(p) {
    const r = tload().run;
    if (!r || !r.pids.includes(p.id) || Date.now() > r.start + r.mins * 60000) return '';
    return `<a class="cbanner ta" href="#ta">타임어택 · ${Object.keys(r.solved).length}/${r.pids.length} 맞힘 · 남은 시간 ${dur(r.start + r.mins * 60000 - Date.now())}</a>`;
  }

  return {
    views,
    init(api) { A = api; if (api.online) serverInit(); else { localInit(); connect(); } },
    userChanged() { if (C.mode === 'server') { serverUser(); rerender(); } },
    noticePanelHtml,
    problemAside,
    banner: (p) => contestBanner(p) + taBanner(p),
    onSubmit(p, s) { contestSubmit(p, s); taSubmit(p, s); },
    isAdmin: () => C.admin,
  };
})();
