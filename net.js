/* MOJ 서버 연결 (Supabase). config.js에 주소와 공개 키가 있으면 온라인으로, 없으면 이 기기에만 저장하는 방식으로 돈다. */
window.MOJNet = (() => {
  const cfg = window.MOJ_CONFIG || {};
  const online = !!(cfg.url && cfg.key && window.supabase && window.supabase.createClient);
  const sb = online ? window.supabase.createClient(cfg.url, cfg.key, { auth: { persistSession: true, autoRefreshToken: true } }) : null;
  const HANDLE = /^[A-Za-z0-9_]{3,20}$/;
  /* 로그인은 아이디로 한다. Supabase 인증에는 이메일 꼴이 필요해서 아이디를 이메일 모양으로 바꿔 쓴다 (실제로 메일을 보내지 않음) */
  const emailOf = (h) => h.toLowerCase() + '@' + (cfg.loginDomain || location.hostname);
  const N = { online, sb, user: null, me: null };
  const isAdmin = () => !!(N.me && (N.me.is_admin || N.me.is_super));
  N.isAdmin = isAdmin;
  N.isSuper = () => !!(N.me && N.me.is_super);

  function fail(error, fallback) {
    const m = (error && (error.message || error.msg)) || '';
    if (/Invalid login credentials/i.test(m)) return '아이디 또는 비밀번호가 맞지 않습니다.';
    if (/already registered|already exists|duplicate|Database error saving new user/i.test(m)) return '이미 있는 아이디입니다.';
    if (/Password should be|weak/i.test(m)) return '비밀번호는 6자 이상이어야 합니다.';
    if (/rate limit|too many/i.test(m)) return '요청이 너무 많습니다. 잠시 뒤 다시 해 주세요.';
    if (/Failed to fetch|NetworkError|network/i.test(m)) return '서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.';
    return m && /[가-힣]/.test(m) ? m : fallback || '서버에서 처리하지 못했습니다.';
  }
  N.fail = fail;
  async function must(q, msg) { const { data, error } = await q; if (error) throw new Error(fail(error, msg)); return data; }

  async function loadMe() {
    if (!N.user) { N.me = null; return; }
    const { data, error } = await sb.from('profiles').select('*').eq('id', N.user.id).maybeSingle();
    if (!error || !N.me || N.me.id !== N.user.id) N.me = data || null;
  }
  N.init = async () => {
    if (!online) return;
    const { data } = await sb.auth.getSession();
    N.user = (data && data.session && data.session.user) || null;
    await loadMe();
    remember();
  };
  /* 마지막으로 로그인한 사람: 다음에 열 때 서버를 기다리지 않고 그 사람의 화면부터 그린다 (권한은 언제나 서버가 정한다) */
  function remember() { try { if (N.user && N.me) localStorage.setItem('moj-last', JSON.stringify({ uid: N.user.id, me: N.me })); else if (!N.user) localStorage.removeItem('moj-last'); } catch (e) { /* 저장 불가 */ } }

  N.signUp = async (handle, pw) => {
    if (!HANDLE.test(handle)) throw new Error('아이디는 영문, 숫자, 밑줄(_)로 3~20자입니다.');
    if (pw.length < 6) throw new Error('비밀번호는 6자 이상이어야 합니다.');
    const { data: same } = await sb.from('profiles').select('id').ilike('handle', handle.replace(/_/g, '\\_')).limit(1);
    if (same && same.length) throw new Error('이미 있는 아이디입니다.');
    const { data, error } = await sb.auth.signUp({ email: emailOf(handle), password: pw, options: { data: { handle } } });
    if (error) throw new Error(fail(error, '가입하지 못했습니다.'));
    if (!data.session) throw new Error('가입은 되었지만 바로 로그인되지 않았습니다. 관리자가 Supabase의 이메일 확인(Confirm email)을 꺼야 합니다.');
    N.user = data.user; await loadMe(); remember();
  };
  N.signIn = async (handle, pw) => {
    const { data, error } = await sb.auth.signInWithPassword({ email: emailOf(handle.trim()), password: pw });
    if (error) throw new Error(fail(error, '로그인하지 못했습니다.'));
    N.user = data.user; await loadMe(); remember();
  };
  N.signOut = async () => {
    const id = N.user && N.user.id;
    await sb.auth.signOut(); N.user = null; N.me = null; remember();
    if (id) await cwipe(id); /* 같이 쓰는 컴퓨터에 내 기록과 대화를 남기지 않는다 */
  };
  N.changePassword = async (pw) => {
    if (pw.length < 6) throw new Error('비밀번호는 6자 이상이어야 합니다.');
    const { error } = await sb.auth.updateUser({ password: pw });
    if (error) throw new Error(fail(error, '비밀번호를 바꾸지 못했습니다.'));
  };

  /* 1000줄씩 나눠 받는다. hint(예상 줄 수)가 있으면 여러 쪽을 한꺼번에 요청한다 */
  async function all(table, cols, order, hint, where) {
    const page = (from) => { let q = sb.from(table).select(cols); if (where) q = where(q); if (order) q = q.order(order, { ascending: true }); return must(q.range(from, from + 999), '목록을 불러오지 못했습니다.'); };
    const n = Math.floor((hint || 0) / 1000) + 1, out = [];
    const first = await Promise.all(Array.from({ length: n }, (_, i) => page(i * 1000)));
    for (const rows of first) { out.push(...rows); if (rows.length < 1000) return out; }
    for (let from = n * 1000; ; from += 1000) { const rows = await page(from); out.push(...rows); if (rows.length < 1000) return out; }
  }

  /* 화면이 쓰는 저장소 모양으로 서버 데이터를 모은다 */
  /* 문제 캐시: 브라우저(IndexedDB)에 받아 둔 문제는 다시 받지 않고, 바뀐 문제만 새로 받는다 */
  const IDB = { db: null };
  function idb() {
    if (IDB.db) return IDB.db;
    IDB.db = new Promise((res) => {
      try {
        const r = indexedDB.open('moj-cache', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('kv');
        r.onsuccess = () => res(r.result);
        r.onerror = () => res(null);
      } catch (e) { res(null); }
    });
    return IDB.db;
  }
  async function cget(k) { const d = await idb(); if (!d) return null; return new Promise((res) => { try { const q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); } catch (e) { res(null); } }); }
  async function cput(k, v) { const d = await idb(); if (!d) return; try { d.transaction('kv', 'readwrite').objectStore('kv').put(v, k); } catch (e) { /* 저장 못 해도 괜찮다 */ } }
  async function cwipe(uid) { const d = await idb(); if (!d) return; try { const o = d.transaction('kv', 'readwrite').objectStore('kv'), q = o.getAllKeys(); q.onsuccess = () => q.result.forEach((k) => { if (String(k).includes(uid)) o.delete(k); }); await new Promise((r) => { o.transaction.oncomplete = r; o.transaction.onerror = r; }); } catch (e) { /* 다음에 덮어쓴다 */ } }
  const mem = new Map(), mkey = (k) => k + '|' + (N.user ? N.user.id : '');
  N.cached = async (k) => { const x = mkey(k); if (mem.has(x)) return mem.get(x); const v = await cget('v:' + x); if (v != null && !mem.has(x)) mem.set(x, v); return v; };
  N.cachedNow = (k) => mem.get(mkey(k));
  N.keep = (k, v) => { const x = mkey(k); mem.set(x, v); cput('v:' + x, v); };
  /* 지난번 값을 바로 그리고, 새 값이 다르면 다시 그린다 */
  N.fast = async (k, get, draw) => {
    const old = await N.cached(k); if (old != null) draw(old, true);
    let v; try { v = await get(); } catch (e) { if (old == null) throw e; return; }
    if (old == null || JSON.stringify(v) !== JSON.stringify(old)) { N.keep(k, v); draw(v, false); }
  };
  async function byIds(table, cols, ids) {
    const out = [];
    const parts = []; for (let i = 0; i < ids.length; i += 200) parts.push(ids.slice(i, i + 200));
    for (const rows of await Promise.all(parts.map((c) => must(sb.from(table).select(cols).in('id', c), '목록을 불러오지 못했습니다.')))) out.push(...rows);
    return out;
  }
  async function cachedProblems(withSecrets, hint) {
    const skey = withSecrets ? 'sec2:' + N.user.id : '';
    const [list, cache, scache] = await Promise.all([all('problems', 'id,updated_at', 'id', hint), cget('problems'), skey ? cget(skey) : null]);
    const old = (cache && cache.rows) || {}, oldSec = scache || {};
    const need = new Set(list.filter((r) => !old[r.id] || old[r.id].u !== r.updated_at).map((r) => r.id));
    const [fresh, freshSec] = await Promise.all([
      need.size ? byIds('problems', 'id,data,status,author,note,created_at,updated_at', [...need]) : [],
      withSecrets ? secretRows(list, need, oldSec) : [],
    ]);
    const rows = {}, sec = {};
    list.forEach((r) => { if (!need.has(r.id)) rows[r.id] = old[r.id]; });
    fresh.forEach((r) => (rows[r.id] = { u: r.updated_at, r: { id: r.id, data: r.data, status: r.status, author: r.author, note: r.note, created_at: r.created_at } }));
    if (withSecrets) { if (isAdmin()) list.forEach((r) => { if (oldSec[r.id] && !need.has(r.id)) sec[r.id] = oldSec[r.id]; }); freshSec.forEach((x) => (sec[x.id] = x)); }
    if (need.size || Object.keys(old).length !== list.length) cput('problems', { rows });
    const secN = isAdmin() ? freshSec.length : Math.abs(freshSec.length - Object.keys(oldSec).length);
    if (skey && (freshSec.length || secN || need.size)) cput(skey, sec);
    return { probs: list.map((r) => rows[r.id] && rows[r.id].r).filter(Boolean), secrets: Object.values(sec), moved: need.size + secN };
  }
  /* 정답·해설: 볼 수 있는 것만 서버가 준다. 관리자는 바뀐 것만 다시 받는다 */
  async function secretRows(list, need, oldSec) {
if (!isAdmin()) return all('problem_secrets', 'id,answers,solution', 'id'); /* 회원에게는 자기가 만든 문제 것만 온다 */
    const ids = list.filter((r) => need.has(r.id) || !oldSec[r.id]).map((r) => r.id);
    return ids.length ? byIds('problem_secrets', 'id,answers,solution', ids) : [];
  }

  /* 서버에서 받은 줄을 화면이 쓰는 저장소 모양으로 바꾼다 */
  function build(raw) {
    const sec = new Map((raw.secrets || []).map((s) => [s.id, s]));
    const ps = raw.probs.map((r) => {
      const p = Object.assign({}, r.data, { id: r.id, status: r.status, author: r.author, note: r.note, created: Date.parse(r.created_at) });
      const s = sec.get(r.id); if (s) merge(p, s);
      return p;
    });
    const d = {
      v: 1, online: true,
      problems: ps.filter((p) => p.status === 'approved'),
      hidden: ps.filter((p) => p.status !== 'approved'),
      books: raw.books.map((b) => ({ id: b.id, title: b.title, desc: b.descr, pids: b.pids || [] })),
      subs: [], votes: {}, nextPid: 0, nextSid: 0, nextBid: 0,
      stats: new Map((raw.stats || []).map((s) => [s.pid, { tries: +s.tries, acs: +s.acs, solvers: +s.solvers }])),
      profile: { name: '손님' },
    };
    const me = raw.me;
    if (me) {
      d.subs = raw.subs.map((s) => ({ id: s.id, pid: s.pid, ans: s.answer, v: s.verdict, at: Date.parse(s.created_at) }));
      if (me.is_super) { const ac = new Set(d.subs.filter((x) => x.v === 'AC').map((x) => x.pid)); d.problems.forEach((p) => { if (!ac.has(p.id)) d.subs.push({ id: -p.id, pid: p.id, ans: { auto: true }, v: 'AC', at: 0 }); }); }
      raw.votes.forEach((v) => (d.votes[v.pid] = { lv: v.lv, units: v.units || [], note: v.note || '', at: Date.parse(v.at) }));
      d.profile = { name: me.handle, bio: me.bio, bg: me.bg, accent: me.accent, badge: me.badge, avatar: me.avatar || '', banner: me.banner || '' };
    }
    return d;
  }

  /* 이 브라우저에 남아 있는 지난번 화면 자료. 없으면 null */
  N.peek = async () => {
    let last = null; try { last = JSON.parse(localStorage.getItem('moj-last') || 'null'); } catch (e) { /* 없음 */ }
    const uid = (last && last.uid) || '';
    const [c, sec, snap] = await Promise.all([cget('problems'), uid ? cget('sec2:' + uid) : null, cget('snap:' + uid)]);
    if (!c || !c.rows || !snap || !snap.ids || !snap.ids.length) return null;
    const probs = snap.ids.map((id) => c.rows[id] && c.rows[id].r).filter(Boolean);
    if (probs.length < snap.ids.length * 0.9) return null;
    if (uid) { N.user = { id: uid }; N.me = last.me; }
    return build({ probs, secrets: Object.values(sec || {}), books: snap.books, stats: snap.stats, subs: snap.subs || [], votes: snap.votes || [], me: uid ? last.me : null });
  };
  /* 처음 온 브라우저: 사이트에 함께 올려 둔 문제 묶음(정답 없음)으로 먼저 그린다 */
  N.base = async () => { const r = await fetch('base.json'); if (!r.ok) throw new Error('base'); const b = await r.json(); return build({ probs: b.problems.map((x) => ({ id: x.id, data: x, status: 'approved', author: null, note: '', created_at: b.at })), books: b.books, stats: [], me: null }); };

  /* 서버에서 새로 받는다. 지난번과 똑같으면 d.same이 참이다 */
  const DAYMS = 864e5;
  N.load = async () => {
    const uid = N.user ? N.user.id : '', me = N.me, snap = (await cget('snap:' + uid)) || {};
    const inc = me && snap.subs && snap.subs.length && Date.now() - (snap.full || 0) < DAYMS; /* 하루 안이면 새 제출만 받는다 */
    const top = inc ? snap.top || 0 : 0;
    if (me && me.is_super && Date.now() - (snap.claim || 0) > DAYMS) { snap.claim = Date.now(); Promise.resolve(sb.rpc('claim_all_ac')).catch(() => {}); }
    const SUB = 'id,pid,answer,verdict,created_at';
    const [{ probs, secrets, moved }, books, stats, subs, votes] = await Promise.all([
      cachedProblems(!!N.user, snap.ids && snap.ids.length),
      all('books', 'id,title,descr,pids', 'id'),
      must(sb.rpc('problem_stats'), '통계를 불러오지 못했습니다.').catch((e) => { if (snap.stats) return snap.stats; throw e; }),
      me ? all('submissions', SUB, 'id', inc ? 0 : snap.subs && snap.subs.length, (q) => (inc ? q.eq('user_id', uid).gt('id', top) : q.eq('user_id', uid))) : [],
      me ? all('votes', 'pid,lv,units,note,at', 'pid', 0, (q) => q.eq('user_id', uid)) : [],
    ]);
    const mySubs = inc ? snap.subs.filter((s) => s.id <= top).concat(subs) : subs, ids = probs.map((r) => r.id);
    const next = { ids, books, stats, subs: mySubs, votes, me, full: inc ? snap.full : Date.now(), claim: snap.claim, top: mySubs.reduce((m, s) => Math.max(m, s.id), 0) };
    const sig = (x) => JSON.stringify([x.ids, x.books, x.stats, x.subs, x.votes, x.me]);
    const same = !moved && !!snap.ids && sig(next) === sig(snap);
    if (!same || !inc) cput('snap:' + uid, next);
    const d = build({ probs, secrets, books, stats, subs: mySubs, votes, me }); d.same = same; d.uid = uid;
    return d;
  };
  function merge(p, s) {
    if (p.type === 'multi') { const pa = (s.answers && s.answers.parts) || []; p.parts = (p.parts || []).map((x, i) => Object.assign({}, x, { answers: pa[i] || [] })); }
    else p.answers = (s.answers && s.answers.answers) || [];
    p.solution = s.solution || '';
    p.hasSecret = true;
  }
  N.merge = merge;

  /* 방금 낸 제출을 지난번 자료에 더해 둔다: 바로 다시 열어도 푼 것으로 보인다 (다음 접속 때 서버 기록으로 바뀐다) */
  N.note = async (s) => { const k = 'snap:' + (N.user ? N.user.id : ''), x = await cget(k); if (x && x.subs) { x.subs.push({ id: s.id, pid: s.pid, answer: s.ans, verdict: s.v, created_at: new Date(s.at).toISOString() }); cput(k, x); } };
  N.submit = async (pid, answer) => {
    /* 글자로 그냥 친 영어 낱말(divergent 등)은 서버 채점기가 읽는 꼴로 바꿔 보낸다 */
    const word = (x) => { const w = String(x).replace(/\\?\s|\\[,;:!]/g, '').toLowerCase(); return /^(divergent|diverges|diverge|none|dne)$/.test(w) ? `\\text{${w}}` : x; };
    answer = Array.isArray(answer) ? answer.map(word) : typeof answer === 'string' ? word(answer) : answer;
    const { data, error } = await sb.functions.invoke('judge', { body: { pid, answer } });
    if (error) {
      let msg = '';
      try { const b = await error.context.json(); msg = b && b.error; } catch (e) { /* 본문 없음 */ }
      throw new Error(msg || fail(error, '채점 서버에 연결하지 못했습니다.'));
    }
    return data;
  };
  N.solution = async (pid) => { const rows = await must(sb.rpc('get_solution', { pid }), '해설을 불러오지 못했습니다.'); return rows && rows[0]; };
  N.vote = async (pid, v) => must(sb.from('votes').upsert({ user_id: N.user.id, pid, lv: v.lv, units: v.units, note: v.note, at: new Date().toISOString() }), '의견을 저장하지 못했습니다.');
  N.saveProfile = async (f) => must(sb.from('profiles').update(f).eq('id', N.user.id), '프로필을 저장하지 못했습니다.');
  N.status = async (lim, pid) => must(sb.rpc('status_feed', { lim: lim || 100, only_pid: pid || null }), '채점 현황을 불러오지 못했습니다.');
  N.ranking = async () => must(sb.rpc('ranking'), '랭킹을 불러오지 못했습니다.');
  N.userPage = async (h) => { const r = await must(sb.rpc('user_page', { h }), '회원 정보를 불러오지 못했습니다.'); return r && r[0]; };

  /* 문제 저장: 관리자는 바로 공개, 회원은 승인 대기로 낸다 */
  function split(p) {
    const pub = JSON.parse(JSON.stringify(p));
    ['answers', 'solution', 'sample', 'bank', 'created', 'status', 'author', 'note', 'hasSecret', 'live'].forEach((k) => delete pub[k]);
    let s;
    if (p.type === 'multi') { s = { parts: p.parts.map((x) => x.answers) }; pub.parts = pub.parts.map((x) => { const y = Object.assign({}, x); delete y.answers; return y; }); }
    else s = { answers: p.answers };
    return { pub, s, sol: p.solution || '' };
  }
  N.saveProblem = async (p, isNew) => {
    const { pub, s, sol } = split(p);
    if (isAdmin()) {
      await must(sb.from('problems').upsert({ id: p.id, data: pub, status: 'approved', updated_at: new Date().toISOString() }), '문제를 저장하지 못했습니다.');
      await must(sb.from('problem_secrets').upsert({ id: p.id, answers: s, solution: sol }), '정답을 저장하지 못했습니다.');
      return p.id;
    }
    if (!isNew) throw new Error('이미 있는 문제는 관리자만 고칠 수 있습니다.');
    return must(sb.rpc('propose_problem', { d: pub, s, sol }), '문제를 내지 못했습니다.');
  };
  N.setLevel = async (id, lv, rubric) => {
    const rows = await must(sb.from('problems').select('data').eq('id', id), '문제를 불러오지 못했습니다.');
    if (!rows.length) throw new Error('문제가 없습니다.');
    const data = Object.assign({}, rows[0].data, { lv }, rubric ? { rubric } : {});
    await must(sb.from('problems').update({ data, updated_at: new Date().toISOString() }).eq('id', id), '난이도를 바꾸지 못했습니다.');
  };
  N.applyPack = async (pack, log) => {
    const chunk = (a, k) => { const r = []; for (let i = 0; i < a.length; i += k) r.push(a.slice(i, i + k)); return r; };
    const canon = (v) => Array.isArray(v) ? '[' + v.map(canon).join(',') + ']' : v && typeof v === 'object' ? '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}' : JSON.stringify(v);
    const fetchAll = async (t, cols) => { const out = []; for (let o = 0; ; o += 1000) { const r = await sb.from(t).select(cols).order('id').range(o, o + 999); if (r.error) return null; out.push(...r.data); if (r.data.length < 1000) break; } return out; };
    log('서버의 기존 문제와 비교하는 중');
    const oldP = await fetchAll('problems', 'id,data,status'), oldS = await fetchAll('problem_secrets', 'id,answers,solution');
    const pm = new Map((oldP || []).map((r) => [r.id, canon(r.data) + '|' + r.status]));
    /* 이미 있는 문제의 난이도(레벨·채점표)는 서버 값을 지킨다. 묶음이 일부러 바꾸려는 것만 setLevels에 적는다 */
    const setLv = new Set(pack.setLevels || []); let kept = 0;
    const om = new Map((oldP || []).map((r) => [r.id, r.data || {}]));
    pack = Object.assign({}, pack, { problems: pack.problems.map((p) => {
      const o = om.get(p.id); if (!o || o.lv == null || setLv.has(p.id)) return p;
      if (o.lv !== p.data.lv) kept++;
      const data = Object.assign({}, p.data, { lv: o.lv }); if (o.rubric) data.rubric = o.rubric; else delete data.rubric;
      return Object.assign({}, p, { data });
    }) });
    if (kept) log(`서버에서 바꾼 난이도 ${kept}개는 그대로 둡니다`);
    const sm = new Map((oldS || []).map((r) => [r.id, canon(r.answers) + '|' + (r.solution || '')]));
    const probs = oldP ? pack.problems.filter((p) => pm.get(p.id) !== canon(p.data) + '|' + p.status) : pack.problems;
    const secs = oldS ? pack.secrets.filter((s) => sm.get(s.id) !== canon(s.answers) + '|' + (s.solution || '')) : pack.secrets;
    /* 해설만 바뀐 문제도 고친 시각을 새로 적어야 저장해 둔 옛 해설을 버린다 */
    const have = new Set(probs.map((p) => p.id)), onlySol = new Set(secs.map((x) => x.id).filter((id) => !have.has(id)));
    log(`바뀐 문제 ${probs.length}개, 바뀐 정답·해설 ${secs.length}개 (전체 ${pack.problems.length}개 중)`);
    for (const c of chunk(probs.map((p) => Object.assign({}, p, { updated_at: new Date().toISOString() })), 100)) { await must(sb.from('problems').upsert(c), '문제를 올리지 못했습니다.'); log('문제 ' + c[c.length - 1].id + '번까지'); }
    if (pack.hiddenProblems && pack.hiddenProblems.length) { await must(sb.from('problems').upsert(pack.hiddenProblems.map((p) => Object.assign({}, p, { updated_at: new Date().toISOString() }))), '대회 문제를 올리지 못했습니다.'); log('대회 문제 ' + pack.hiddenProblems.length + '개 (시작 전 비공개)'); }
    for (const c of chunk(secs, 100)) await must(sb.from('problem_secrets').upsert(c), '정답을 올리지 못했습니다.');
    log('정답 저장');
    for (const c of chunk(pack.problems.filter((p) => onlySol.has(p.id)).map((p) => Object.assign({}, p, { updated_at: new Date().toISOString() })), 100)) await must(sb.from('problems').upsert(c), '해설이 바뀐 문제를 표시하지 못했습니다.');
    for (const c of chunk(pack.deleteProblems || [], 150)) { await must(sb.from('problems').delete().in('id', c), '문제를 지우지 못했습니다.'); log('빠진 문제 ' + c.length + '개 정리'); }
    const keep = pack.books.map((b) => b.id);
    await must(sb.from('books').delete().not('id', 'in', '(' + keep.join(',') + ')'), '문제집을 정리하지 못했습니다.');
    await must(sb.from('books').upsert(pack.books), '문제집을 올리지 못했습니다.');
    log('문제집 저장');
    if (pack.contests && pack.contests.length) { await must(sb.from('contests').upsert(pack.contests), '대회를 올리지 못했습니다.'); await must(sb.from('contest_secret').upsert(pack.contestSecret || []), '대회 문제 목록을 올리지 못했습니다.'); log('대회 ' + pack.contests.length + '개 저장'); }
    if (N.isSuper()) { try { await sb.rpc('claim_all_ac'); log('관리자 전체 정답 처리'); } catch (e) {} }
  };
  N.deleteProblem = async (id) => must(sb.from('problems').delete().eq('id', id), '문제를 지우지 못했습니다.');
  N.review = async (pid, approve, lv, why) => must(sb.rpc('review_problem', { pid, approve, lv: lv || 0, why: why || '' }), '처리하지 못했습니다.');
  N.saveBook = async (b) => must(sb.from('books').upsert({ id: b.id, title: b.title, descr: b.desc || '', pids: b.pids }), '문제집을 저장하지 못했습니다.');
  N.deleteBook = async (id) => must(sb.from('books').delete().eq('id', id), '문제집을 지우지 못했습니다.');
  N.admins = async () => must(sb.from('profiles').select('handle,is_admin,is_super').or('is_admin.eq.true,is_super.eq.true'), '관리자 목록을 불러오지 못했습니다.');
  N.setAdmin = async (h, flag) => must(sb.rpc('set_admin', { target: h, flag }), '관리자를 바꾸지 못했습니다.');

  /* 공지·게시판·대회: {id, data, uid, at} 행 */
  N.rows = async (t) => (await must(sb.from(t).select('id,data,uid,at').order('at', { ascending: false }).limit(1000), '불러오지 못했습니다.'))
    .map((r) => Object.assign({}, r.data, { id: r.id, uid: r.uid, at: (r.data && r.data.at) || Date.parse(r.at) }));
  N.put = async (t, id, body, isNew) => {
    const data = Object.assign({}, body); delete data.id; delete data.uid;
    if (isNew) return must(sb.from(t).insert({ id, data }), '저장하지 못했습니다.');
    return must(sb.from(t).update({ data }).eq('id', id), '저장하지 못했습니다.');
  };
  N.del = async (t, id) => must(sb.from(t).delete().eq('id', id), '지우지 못했습니다.');
  N.contestBoard = async (cid) => must(sb.rpc('contest_board', { cid }), '순위표를 불러오지 못했습니다.');

  /* 대회: 문제 목록(시작 전엔 관리자만), 문제 비공개, 공지·질문 */
  N.group = async (fn, args) => {
    const { data, error } = await sb.rpc(fn, args || {});
    if (error && (error.code === 'PGRST202' || /Could not find the function/i.test(error.message || ''))) throw new Error(isAdmin() ? '서버에 이 기능이 아직 설치되지 않았습니다. 마지막으로 받은 SQL 파일을 Supabase SQL Editor에서 실행해 주세요.' : '이 기능을 준비하고 있습니다. 잠시 뒤 다시 와 주세요.');
    if (error) throw new Error(fail(error, '요청을 처리하지 못했습니다.' + (isAdmin() && error.message ? ' (' + error.message + ')' : '')));
    return data;
  };
  /* 채팅 실시간: 읽기 권한이 있는 줄만 서버가 보내 준다 */
  N.chatWatch = (table, filter, cb, state) => { const ch = sb.channel(table + '-' + Date.now() + Math.random()).on('postgres_changes', Object.assign({ event: '*', schema: 'public', table }, filter ? { filter } : {}), cb).subscribe((st) => { if (state) state(st === 'SUBSCRIBED'); }); return () => sb.removeChannel(ch); };
  /* 회원 번호 ↔ 아이디 (채팅에서 새 글이 오면 다시 묻지 않고 바로 이름을 붙인다) */
  const names = new Map();
  N.nameOf = async (id) => { if (N.user && N.me && id === N.user.id) return N.me.handle; if (!names.has(id)) { const { data } = await sb.from('profiles').select('id,handle').eq('id', id).maybeSingle(); if (!data) return ''; names.set(id, data.handle); } return names.get(id); };
  N.uidOf = async (h) => { for (const [k, v] of names) if (v === h) return k; const { data } = await sb.from('profiles').select('id,handle').eq('handle', h).maybeSingle(); if (!data) return ''; names.set(data.id, data.handle); return data.id; };
  N.entries = async () => { const r = await sb.from('contest_entries').select('cid,uid'); return r.error ? null : r.data || []; };
  N.enter = async (cid) => must(sb.from('contest_entries').insert({ cid }), '대회에 입장하지 못했습니다.');
  N.contestPids = async () => {
    const r = await sb.from('contest_secret').select('id,pids,start_at');
    if (r.error) return {};
    const o = {}; (r.data || []).forEach((x) => (o[x.id] = x.pids || [])); return o;
  };
  N.setContestPids = async (id, pids, start) => must(sb.from('contest_secret').upsert({ id, pids, start_at: new Date(start).toISOString() }), '대회 문제를 저장하지 못했습니다.');
  N.hideProblems = async (pids, until) => { if (pids.length) await must(sb.from('problems').update({ hidden_until: until ? new Date(until).toISOString() : null }).in('id', pids), '문제 공개 시각을 바꾸지 못했습니다.'); };
  N.cqa = async (cid) => (await must(sb.from('cqa').select('id,data,uid,at').eq('cid', cid).order('at'), '공지와 질문을 불러오지 못했습니다.'))
    .map((r) => Object.assign({}, r.data, { id: r.id, uid: r.uid, at: Date.parse(r.at) }));
  N.cqaPut = async (cid, id, data, isNew) => isNew ? must(sb.from('cqa').insert({ id, cid, data }), '올리지 못했습니다.') : must(sb.from('cqa').update({ data }).eq('id', id), '저장하지 못했습니다.');
  N.cqaDel = async (id) => must(sb.from('cqa').delete().eq('id', id), '지우지 못했습니다.');
  N.watch = (t, cb) => sb.channel('moj-' + t).on('postgres_changes', { event: '*', schema: 'public', table: t }, cb).subscribe();
  /* 다른 탭에서 로그인·로그아웃한 경우. 콜백 안에서 바로 서버를 부르면 멈출 수 있어 한 박자 미룬다 */
  N.onAuth = (cb) => sb.auth.onAuthStateChange((ev, session) => {
    if (ev !== 'SIGNED_OUT' && ev !== 'SIGNED_IN') return;
    const uid = session && session.user ? session.user.id : null;
    if (!N.ready || (uid === (N.user ? N.user.id : null) && (uid === null || N.me))) return; /* 이미 반영됨 */
    setTimeout(async () => { N.user = session ? session.user : null; await loadMe(); remember(); cb(ev); }, 0);
  });

  return N;
})();
