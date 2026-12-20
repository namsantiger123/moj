// @ts-nocheck
/* MOJ 채점 서버. Supabase → Edge Functions → judge 로 붙여 넣는다. 앞부분은 수식 채점기(judge.js) 그대로다. */
const module = { exports: {} as any };
/*
 * Mathmatics Online Judge 채점 엔진 (DOM 비의존, 브라우저·Node 공용)
 *
 * 답안은 MathLive 입력칸이 내놓는 LaTeX 문자열로 받는다. 손으로 친 평문(x^2+1, sqrt(2))도 받는다.
 *
 * 답 유형 (problem.type)
 *   value     값 하나            3\sqrt{2}, \frac{7}{12}, 2+3i, \infty, \text{발산}
 *   expr      식                 변수에 값을 여러 번 넣어 비교
 *   form      정리된 꼴          값이 같고, 항·인수 순서를 무시한 모양까지 정답과 같아야 함
 *   set       해 여러 개·집합    순서 무시 (x=1, 3 / \{1,3\} / x=1 또는 x=3)
 *   tuple     순서쌍·벡터        순서대로 비교 ((2,-1))
 *   interval  구간·부등식의 해   (-1,3]∪[5,∞) / -1<x\le 3 / x<-1 또는 x>3
 *   equation  방정식(도형)       양변을 옮긴 식이 상수배까지 같은지 (x^2+y^2=4 = 2x^2+2y^2-8=0)
 *   matrix    행렬               성분별 비교
 *   multi     소문항 여러 칸     parts 배열, 칸마다 위 유형 중 하나
 */
(function (g) {
  'use strict';

  class InputError extends Error {}
  const fail = (msg) => { throw new InputError(msg); };

  /* ───────────────────────── 복소수 ───────────────────────── */
  const C = (re, im = 0) => [re, im];
  const cadd = (a, b) => [a[0] + b[0], a[1] + b[1]];
  const csub = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const cmul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
  function cdiv(a, b) {
    const d = b[0] * b[0] + b[1] * b[1];
    if (d === 0) return [NaN, NaN];
    return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d];
  }
  const cabs = (a) => Math.hypot(a[0], a[1]);
  const isReal = (a, eps = 1e-12) => Math.abs(a[1]) <= eps * Math.max(1, Math.abs(a[0]));
  function clog(a) { return [Math.log(cabs(a)), Math.atan2(a[1], a[0])]; }
  function cexp(a) { const r = Math.exp(a[0]); return [r * Math.cos(a[1]), r * Math.sin(a[1])]; }
  function cpow(a, b) {
    if (b[1] === 0 && Number.isInteger(b[0]) && Math.abs(b[0]) <= 64) {
      let n = Math.abs(b[0]), r = C(1), x = a;
      while (n) { if (n & 1) r = cmul(r, x); x = cmul(x, x); n >>= 1; }
      return b[0] < 0 ? cdiv(C(1), r) : r;
    }
    if (a[1] === 0 && b[1] === 0) {
      if (a[0] > 0) return C(Math.pow(a[0], b[0]));
      if (a[0] === 0) return b[0] > 0 ? C(0) : C(NaN, NaN);
      /* 음수의 유리수 거듭제곱: 홀수 분모면 실수 거듭제곱근 (∛(-8) = -2) */
      const q = oddDenominator(b[0]);
      if (q) return C(-Math.pow(-a[0], b[0]) * (q.sign));
    }
    if (a[0] === 0 && a[1] === 0) return C(0);
    return cexp(cmul(b, clog(a)));
  }
  /* p/q (q 홀수)이면 (-1)^p 부호를 돌려준다 */
  function oddDenominator(x) {
    for (let q = 3; q <= 15; q += 2) {
      const p = Math.round(x * q);
      if (Math.abs(p / q - x) < 1e-12) return { sign: p % 2 === 0 ? -1 : 1 };
    }
    return null;
  }
  function csqrt(a) {
    if (a[1] === 0) return a[0] >= 0 ? C(Math.sqrt(a[0])) : C(0, Math.sqrt(-a[0]));
    const r = cabs(a), re = Math.sqrt((r + a[0]) / 2), im = Math.sign(a[1]) * Math.sqrt((r - a[0]) / 2);
    return [re, im];
  }
  /* 실수 전용 함수: 허수부가 있으면 정의하지 않는다 */
  const realOnly = (f) => (a) => (isReal(a) ? C(f(a[0])) : C(NaN, NaN));

  /* 감마 함수 (Lanczos) — 계승 n! = Γ(n+1) */
  const LG = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
    -176.61503916999185, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  function gamma(x) {
    if (x < 0.5) return Math.PI / (Math.sin(Math.PI * x) * gamma(1 - x));
    x -= 1;
    let a = LG[0];
    const t = x + 7.5;
    for (let i = 1; i < 9; i++) a += LG[i] / (x + i);
    return Math.sqrt(2 * Math.PI) * Math.pow(t, x + 0.5) * Math.exp(-t) * a;
  }
  function factorial(x) {
    if (Number.isInteger(x)) {
      if (x < 0) return NaN;
      let r = 1;
      for (let i = 2; i <= x; i++) r *= i;
      return r;
    }
    return gamma(x + 1);
  }
  function binom(n, k) {
    if (Number.isInteger(n) && Number.isInteger(k)) {
      if (k < 0 || k > n) return 0;
      let r = 1;
      for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
      return Math.round(r);
    }
    return factorial(n) / (factorial(k) * factorial(n - k));
  }

  const FN = {
    sin: realOnly(Math.sin), cos: realOnly(Math.cos), tan: realOnly(Math.tan),
    sec: realOnly((x) => 1 / Math.cos(x)), csc: realOnly((x) => 1 / Math.sin(x)), cot: realOnly((x) => 1 / Math.tan(x)),
    arcsin: realOnly(Math.asin), arccos: realOnly(Math.acos), arctan: realOnly(Math.atan),
    sinh: realOnly(Math.sinh), cosh: realOnly(Math.cosh), tanh: realOnly(Math.tanh), coth: realOnly((v) => 1 / Math.tanh(v)), sech: realOnly((v) => 1 / Math.cosh(v)), csch: realOnly((v) => 1 / Math.sinh(v)),
    ln: realOnly((x) => (x > 0 ? Math.log(x) : NaN)),
    log: realOnly((x) => (x > 0 ? Math.log10(x) : NaN)),
    exp: (a) => cexp(a),
    sqrt: (a) => csqrt(a),
    abs: (a) => C(cabs(a)),
    floor: realOnly(Math.floor), ceil: realOnly(Math.ceil),
    sgn: realOnly(Math.sign),
  };
  const FN_ALIAS = { arsinh: 'sinh', operatornamesgn: 'sgn', lg: 'log', tg: 'tan' };

  /* ───────────────────────── LaTeX → 토큰 ───────────────────────── */
  /*
   * 토큰: {t:'num',v} {t:'var',v} {t:'const',v:'pi'|'e'|'i'|'inf'} {t:'fn',v,base?}
   *       {t:'op',v:'+ − * / ^ ! = < > ≤ ≥ ≠ ∪'} {t:'('} {t:')'} {t:'['} {t:']'} {t:'{'} {t:'}'} {t:','} {t:';'}
   *       {t:'text',v} {t:'empty'} {t:'reals'} {t:'mat', rows:[[tokens]]}
   */
  const GREEK = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'varepsilon', 'zeta', 'eta', 'theta', 'vartheta', 'iota', 'kappa',
    'lambda', 'mu', 'nu', 'xi', 'rho', 'sigma', 'tau', 'upsilon', 'phi', 'varphi', 'chi', 'psi', 'omega',
    'Gamma', 'Delta', 'Theta', 'Lambda', 'Xi', 'Sigma', 'Phi', 'Psi', 'Omega'];
  const GREEK_CH = { α: 'alpha', β: 'beta', γ: 'gamma', δ: 'delta', θ: 'theta', λ: 'lambda', μ: 'mu', σ: 'sigma', φ: 'phi', ω: 'omega', ε: 'epsilon' };
  const IGNORE = new Set(['left', 'right', 'bigl', 'bigr', 'Bigl', 'Bigr', 'big', 'Big', 'displaystyle', 'textstyle',
    ',', ';', ':', '!', ' ', 'quad', 'qquad', 'enspace', 'thinspace', 'medspace', 'thickspace', 'limits', 'nolimits', 'mathrm', 'mathit', 'mathbf', 'boldsymbol', 'mathsf']);
  const OPS = {
    cdot: '*', times: '*', ast: '*', div: '/', le: '≤', leq: '≤', leqslant: '≤', ge: '≥', geq: '≥', geqslant: '≥',
    lt: '<', gt: '>', ne: '≠', neq: '≠', cup: '∪', setminus: '\\', mid: '|', vert: '|', lvert: '|', rvert: '|',
  };
  const WORD_FN = new Set(['sin', 'cos', 'tan', 'sec', 'csc', 'cot', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'coth', 'sech', 'csch', 'ln', 'log', 'exp', 'lg', 'tg']);

  function tokenize(src) {
    const s = String(src == null ? '' : src)
      .replace(/\\exponentialE(?![a-zA-Z])/g, 'e').replace(/\\imaginaryI(?![a-zA-Z])/g, 'i').replace(/\\differentialD(?![a-zA-Z])/g, 'd').replace(/[−–—]/g, '-').replace(/×|·|⋅/g, '\\cdot ').replace(/÷/g, '\\div ')
      .replace(/≤/g, '\\le ').replace(/≥/g, '\\ge ').replace(/≠/g, '\\ne ').replace(/∞/g, '\\infty ').replace(/π/g, '\\pi ')
      .replace(/√/g, '\\sqrt ').replace(/∪/g, '\\cup ').replace(/∅/g, '\\emptyset ').replace(/ℝ/g, '\\mathbb{R}')
      .replace(/[αβγδθλμσφωε]/g, (c) => '\\' + GREEK_CH[c] + ' ');
    let i = 0;
    const out = [];

    function readGroup() {
      while (s[i] === ' ') i++;
      if (s[i] === '{') {
        let d = 0, j = i;
        for (; j < s.length; j++) {
          if (s[j] === '\\') { j++; continue; }
          if (s[j] === '{') d++;
          else if (s[j] === '}' && --d === 0) break;
        }
        if (j >= s.length) fail('중괄호가 닫히지 않았습니다.');
        const inner = s.slice(i + 1, j);
        i = j + 1;
        return inner;
      }
      if (s[i] === '\\') {
        const m = s.slice(i).match(/^\\([A-Za-z]+|.)/);
        i += m[0].length;
        return m[0];
      }
      if (i >= s.length) fail('식이 끝나지 않았습니다.');
      return s[i++];
    }
    function readBracket() {
      let d = 0, j = i;
      for (; j < s.length; j++) {
        if (s[j] === '[') d++;
        else if (s[j] === ']' && --d === 0) break;
      }
      const inner = s.slice(i + 1, j);
      i = j + 1;
      return inner;
    }
    const sub = (txt) => tokenize(txt);
    const wrap = (toks) => [{ t: '(' }].concat(toks, [{ t: ')' }]);
    const plain = (txt) => txt.replace(/[{}\\\s]/g, '').replace(/^(mathrm|text)/, '');

    while (i < s.length) {
      const c = s[i];
      if (/\s/.test(c)) { i++; continue; }
      if (/[0-9.]/.test(c)) {
        const m = s.slice(i).match(/^(\d+\.?\d*|\.\d+)/);
        if (!m) fail(`'${c}'를 해석할 수 없습니다.`);
        out.push({ t: 'num', v: parseFloat(m[0]) });
        i += m[0].length;
        continue;
      }
      if (/[A-Za-z]/.test(c)) {
        /* 평문 함수 이름(sin, sqrt, pi …)은 한 단어로, 나머지 글자는 한 글자씩 변수 */
        const w = s.slice(i).match(/^(arcsin|arccos|arctan|sinh|cosh|tanh|coth|sech|csch|sqrt|sin|cos|tan|sec|csc|cot|exp|log|ln|abs|pi|inf)(?![a-z])/);
        if (w) {
          i += w[0].length;
          if (w[0] === 'pi') out.push({ t: 'const', v: 'pi' });
          else if (w[0] === 'inf') out.push({ t: 'const', v: 'inf' });
          else out.push({ t: 'fn', v: w[0] });
          continue;
        }
        out.push({ t: 'var', v: c });
        i++;
        continue;
      }
      if (c === '\\') {
        const m = s.slice(i).match(/^\\([A-Za-z]+|.)/);
        if (!m) fail('잘못된 명령어입니다.');
        const cmd = m[1];
        i += m[0].length;
        if (cmd === '{' || cmd === 'lbrace') { out.push({ t: '{' }); continue; }
        if (cmd === '}' || cmd === 'rbrace') { out.push({ t: '}' }); continue; }
        if (cmd === 'lbrack') { out.push({ t: '[' }); continue; }
        if (cmd === 'rbrack') { out.push({ t: ']' }); continue; }
        if (cmd === 'lparen') { out.push({ t: '(' }); continue; }
        if (cmd === 'rparen') { out.push({ t: ')' }); continue; }
        if (IGNORE.has(cmd)) {
          if (cmd === 'mathrm' || cmd === 'mathit' || cmd === 'mathbf' || cmd === 'boldsymbol' || cmd === 'mathsf') {
            const inner = readGroup();
            if (inner === 'e') out.push({ t: 'const', v: 'e' });
            else out.push(...sub(inner));
          }
          continue;
        }
        if (cmd === 'placeholder') { readGroup(); fail('비어 있는 칸이 있습니다.'); }
        if (cmd === 'sum' || cmd === 'prod') {
          /* 유한 합·곱: \sum_{k=1}^{10} (식) 을 항을 모두 풀어 쓴 식으로 바꾼다 */
          let lo = null, hi = null;
          for (let r = 0; r < 2; r++) {
            while (s[i] === ' ') i++;
            if (s[i] === '\\' && /^\\(limits|nolimits)/.test(s.slice(i))) { i += s.slice(i).match(/^\\[a-z]+/)[0].length; r--; continue; }
            if (s[i] === '_') { i++; lo = readGroup(); } else if (s[i] === '^') { i++; hi = readGroup(); }
          }
          const sym = cmd === 'sum' ? 'Σ' : 'Π';
          if (lo == null || hi == null) fail(`${sym}에는 아래끝(k=1)과 위끝을 모두 적어 주세요.`);
          const eq = lo.indexOf('=');
          if (eq < 0) fail(`${sym}의 아래끝은 k=1처럼 적어 주세요.`);
          const idx = plain(lo.slice(0, eq));
          const bound = (txt) => {
            let v;
            try { v = evaluate(parseTokens(tokenize(txt)), {}); } catch (e) { v = null; }
            if (!v || Math.abs(v[1]) > 1e-9 || Math.abs(v[0] - Math.round(v[0])) > 1e-9) fail(`${sym}의 범위는 정수로 적어 주세요.`);
            return Math.round(v[0]);
          };
          const a = bound(lo.slice(eq + 1)), b = bound(hi);
          if (b - a > 5000) fail(`${sym}의 항이 너무 많습니다.`);
          /* 더할 식: 바깥 수준의 +, -, 쉼표, 부등호, 닫는 괄호 앞까지 */
          let j = i, d = 0;
          while (j < s.length && s[j] === ' ') j++;
          if (s[j] === '+' || s[j] === '-') j++;
          for (; j < s.length; j++) {
            const ch = s[j];
            if (ch === '\\') {
              const mm = s.slice(j).match(/^\\([A-Za-z]+|.)/);
              if (d === 0 && mm && /^(right|rbrace|rbrack|rparen|le|leq|ge|geq|ne|neq|lt|gt|pm|mp|sum|prod)$/.test(mm[1]) && j > i) break;
              j += mm ? mm[0].length - 1 : 0;
              continue;
            }
            if (ch === '{' || ch === '(' || ch === '[') d++;
            else if (ch === '}' || ch === ')' || ch === ']') { if (d === 0) break; d--; }
            else if (d === 0 && '+-,;=<>'.includes(ch)) break;
          }
          const body = s.slice(i, j);
          i = j;
          if (!body.trim()) fail(`${sym} 뒤에 식이 없습니다.`);
          const bt = sub(body);
          const terms = [];
          for (let k = a; k <= b; k++) terms.push(wrap(bt.map((t) => (t.t === 'var' && t.v === idx ? { t: 'num', v: k } : t))));
          if (!terms.length) { out.push({ t: 'num', v: cmd === 'sum' ? 0 : 1 }); continue; }
          out.push({ t: '(' });
          terms.forEach((tt, n) => { if (n) out.push({ t: 'op', v: cmd === 'sum' ? '+' : '*' }); out.push(...tt); });
          out.push({ t: ')' });
          continue;
        }
        if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac' || cmd === 'cfrac') {
          const a = readGroup(), b = readGroup();
          out.push({ t: '(' }, ...wrap(sub(a)), { t: 'op', v: '/' }, ...wrap(sub(b)), { t: ')' });
          continue;
        }
        if (cmd === 'binom' || cmd === 'dbinom' || cmd === 'tbinom') {
          const a = readGroup(), b = readGroup();
          out.push({ t: 'fn', v: 'binom' }, { t: '(' }, ...sub(a), { t: ',' }, ...sub(b), { t: ')' });
          continue;
        }
        if (cmd === 'sqrt') {
          while (s[i] === ' ') i++;
          if (s[i] === '[') {
            const n = readBracket(), a = readGroup();
            out.push({ t: 'fn', v: 'root' }, { t: '(' }, ...sub(n), { t: ',' }, ...sub(a), { t: ')' });
          } else {
            const a = readGroup();
            out.push({ t: 'fn', v: 'sqrt' }, ...wrap(sub(a)));
          }
          continue;
        }
        if (cmd === 'pi') { out.push({ t: 'const', v: 'pi' }); continue; }
        if (cmd === 'infty' || cmd === 'infin') { out.push({ t: 'const', v: 'inf' }); continue; }
        if (cmd === 'exponentialE') { out.push({ t: 'const', v: 'e' }); continue; }
        if (cmd === 'imaginaryI') { out.push({ t: 'const', v: 'i' }); continue; }
        if (cmd === 'emptyset' || cmd === 'varnothing') { out.push({ t: 'empty' }); continue; }
        if (cmd === 'mathbb') { const a = plain(readGroup()); if (a === 'R') { out.push({ t: 'reals' }); continue; } out.push({ t: 'var', v: 'ℝ' + a }); continue; }
        if (cmd === 'text' || cmd === 'textrm' || cmd === 'mbox' || cmd === 'textit' || cmd === 'textbf') {
          const a = readGroup().trim();
          if (a) out.push({ t: 'text', v: a });
          continue;
        }
        if (cmd === 'operatorname') {
          const a = plain(readGroup());
          const f = FN_ALIAS[a] || a;
          if (FN[f]) out.push({ t: 'fn', v: f });
          else fail(`알 수 없는 함수 '${a}'`);
          continue;
        }
        if (cmd === 'circ' || cmd === 'degree') { out.push({ t: 'deg' }); continue; }
        if (WORD_FN.has(cmd)) { out.push({ t: 'fn', v: FN_ALIAS[cmd] || cmd }); continue; }
        if (cmd === 'lfloor') { out.push({ t: 'fn', v: 'floor' }, { t: '(' }); continue; }
        if (cmd === 'rfloor') { out.push({ t: ')' }); continue; }
        if (cmd === 'lceil') { out.push({ t: 'fn', v: 'ceil' }, { t: '(' }); continue; }
        if (cmd === 'rceil') { out.push({ t: ')' }); continue; }
        if (cmd === 'lor' || cmd === 'vee') { out.push({ t: 'text', v: '또는' }); continue; }
        if (cmd === 'land' || cmd === 'wedge') { out.push({ t: 'text', v: 'and' }); continue; }
        if (OPS[cmd]) { out.push({ t: 'op', v: OPS[cmd] }); continue; }
        if (GREEK.includes(cmd)) { out.push({ t: 'var', v: cmd }); continue; }
        if (cmd === 'begin') {
          const env = plain(readGroup());
          const endTag = '\\end{' + env + '}';
          const j = s.indexOf(endTag, i);
          if (j < 0) fail('행렬이 닫히지 않았습니다.');
          const body = s.slice(i, j);
          i = j + endTag.length;
          if (/matrix|array/.test(env)) {
            const rows = body.replace(/^\{[^}]*\}/, '').split(/\\\\/).map((r) => r.trim()).filter(Boolean)
              .map((r) => r.split('&').map((cell) => sub(cell)));
            out.push({ t: 'mat', rows });
            continue;
          }
          fail(`'${env}' 환경은 쓸 수 없습니다.`);
        }
        if (cmd === 'pm' || cmd === 'mp') fail('± 대신 답을 각각 쉼표로 나눠 적으세요.');
        if (cmd === 'in' || cmd === 'colon') { out.push({ t: 'op', v: ':' }); continue; }
        fail(`'\\${cmd}'는 쓸 수 없는 기호입니다.`);
      }
      if (c === '^') {
        i++;
        const a = readGroup();
        if (/^\\circ$/.test(a.trim()) || a.trim() === '\\circ') { out.push({ t: 'deg' }); continue; }
        out.push({ t: 'op', v: '^' }, ...wrap(sub(a)));
        continue;
      }
      if (c === '_') {
        i++;
        const a = readGroup();
        const last = out[out.length - 1];
        if (last && last.t === 'fn' && last.v === 'log') { last.base = sub(a); continue; }
        if (last && last.t === 'var') { last.v += '_' + plain(a); continue; }
        fail('아래첨자는 변수나 log 뒤에만 쓸 수 있습니다.');
      }
      if (c === '{') { /* 묶음 중괄호 */
        const a = readGroup();
        out.push(...wrap(sub(a)));
        continue;
      }
      if (c === '}') fail('여는 중괄호가 없습니다.');
      if ('+-*/!=<>'.includes(c)) { out.push({ t: 'op', v: c }); i++; continue; }
      if (c === '(' || c === ')' || c === '[' || c === ']' || c === ',' || c === ';') { out.push({ t: c }); i++; continue; }
      if (c === '|') { out.push({ t: 'op', v: '|' }); i++; continue; }
      if (c === "'") { out.push({ t: 'op', v: "'" }); i++; continue; }
      if (/[가-힣]/.test(c)) {
        const m = s.slice(i).match(/^[가-힣]+/);
        out.push({ t: 'text', v: m[0] });
        i += m[0].length;
        continue;
      }
      fail(`'${c}'는 쓸 수 없는 기호입니다.`);
    }
    return out;
  }

  /* ───────────────────────── 파서 ───────────────────────── */
  /*
   * AST: {k:'num',v} {k:'var',v} {k:'const',v} {k:'add',a:[...]} {k:'mul',a:[...]} {k:'neg',x}
   *      {k:'div',n,d} {k:'pow',b,e} {k:'fn',f,x,base?} {k:'fact',x} {k:'tuple',a:[...]} {k:'mat',rows}
   */
  function parseTokens(toks) {
    let p = 0;
    const peek = () => toks[p];
    const isOp = (v) => peek() && peek().t === 'op' && peek().v === v;
    const eat = (t) => { if (!peek() || peek().t !== t) fail(t === ')' ? '괄호가 닫히지 않았습니다.' : `'${t}'가 필요합니다.`); p++; };
    const startsPrimary = (k) => k && (k.t === 'num' || k.t === 'var' || k.t === 'const' || k.t === 'fn' || k.t === '(' || k.t === '[' || k.t === 'mat' || (k.t === 'op' && k.v === '|'));

    function expr() {
      const terms = [product()];
      while (isOp('+') || isOp('-')) {
        const op = peek().v; p++;
        const r = product();
        terms.push(op === '+' ? r : { k: 'neg', x: r });
      }
      return terms.length === 1 ? terms[0] : { k: 'add', a: terms };
    }
    function product() {
      let first = unary();
      const fs = [first];
      for (;;) {
        if (isOp('*')) { p++; fs.push(unary()); continue; }
        if (isOp('/')) { p++; const d = unary(); const n = fs.length === 1 ? fs.pop() : { k: 'mul', a: fs.splice(0) }; fs.push({ k: 'div', n, d }); continue; }
        if (startsPrimary(peek())) {
          /* 절댓값 막대가 닫는 자리면 곱하지 않는다 */
          if (peek().t === 'op' && peek().v === '|' && absDepth > 0) break;
          fs.push(power());
          continue;
        }
        break;
      }
      return fs.length === 1 ? fs[0] : { k: 'mul', a: fs };
    }
    function unary() {
      if (isOp('-')) { p++; return { k: 'neg', x: unary() }; }
      if (isOp('+')) { p++; return unary(); }
      return power();
    }
    function power() {
      const b = postfix();
      if (isOp('^')) { p++; return { k: 'pow', b, e: unary() }; }
      return b;
    }
    function postfix() {
      let x = primary();
      for (;;) {
        if (isOp('!')) { p++; x = { k: 'fact', x }; continue; }
        if (peek() && peek().t === 'deg') { p++; x = { k: 'mul', a: [x, { k: 'div', n: { k: 'const', v: 'pi' }, d: { k: 'num', v: 180 } }] }; continue; }
        break;
      }
      return x;
    }
    let absDepth = 0;
    function primary() {
      const t = peek();
      if (!t) fail('식이 끝나지 않았습니다.');
      if (t.t === 'num') { p++; return { k: 'num', v: t.v }; }
      if (t.t === 'var') { p++; return { k: 'var', v: t.v }; }
      if (t.t === 'const') { p++; return { k: 'const', v: t.v }; }
      if (t.t === 'mat') { p++; return { k: 'mat', rows: t.rows.map((r) => r.map((cell) => parseTokens(cell))) }; }
      if (t.t === 'op' && t.v === '|') {
        p++; absDepth++;
        const x = expr();
        absDepth--;
        if (!isOp('|')) fail('절댓값 기호가 닫히지 않았습니다.');
        p++;
        return { k: 'fn', f: 'abs', x };
      }
      if (t.t === '(') {
        p++;
        const items = [expr()];
        while (peek() && peek().t === ',') { p++; items.push(expr()); }
        eat(')');
        return items.length === 1 ? items[0] : { k: 'tuple', a: items };
      }
      if (t.t === '[') { /* 우리나라 교과서의 가우스 기호 [x] = x 이하의 최대 정수 */
        p++;
        const x = expr();
        if (!peek() || peek().t !== ']') fail('대괄호가 닫히지 않았습니다.');
        p++;
        return { k: 'fn', f: 'floor', x };
      }
      if (t.t === 'fn') {
        p++;
        let ex = null;
        if (isOp('^')) { p++; ex = postfix(); }
        let x;
        if (t.v === 'root' || t.v === 'binom') {
          eat('(');
          const a = expr(); eat(','); const b = expr(); eat(')');
          const node = { k: 'fn', f: t.v, x: b, n: a };
          return ex ? { k: 'pow', b: node, e: ex } : node;
        }
        if (peek() && peek().t === '(') x = primary();
        else {
          /* sin 2x 처럼 괄호 없는 인수: 곱셈으로 이어진 부분까지 */
          const fs = [power()];
          while (peek() && (peek().t === 'num' || peek().t === 'var' || peek().t === 'const')) fs.push(power());
          x = fs.length === 1 ? fs[0] : { k: 'mul', a: fs };
        }
        const node = { k: 'fn', f: t.v, x };
        if (t.base) node.base = parseTokens(t.base);
        return ex ? { k: 'pow', b: node, e: ex } : node;
      }
      if (t.t === 'op') fail(`'${t.v}' 앞에 식이 필요합니다.`);
      if (t.t === 'text') fail(`'${t.v}'는 식 안에 쓸 수 없습니다.`);
      fail('식을 해석할 수 없습니다.');
    }
    if (!toks.length) fail('답을 입력하세요.');
    const tree = expr();
    if (p < toks.length) {
      const t = toks[p];
      fail(`'${t.v != null ? t.v : t.t}' 위치에서 식을 해석할 수 없습니다.`);
    }
    return tree;
  }

  /* ───────────────────────── 계산 ───────────────────────── */
  const CONST = { pi: C(Math.PI), e: C(Math.E), i: C(0, 1), inf: C(Infinity) };

  function evaluate(n, env) {
    switch (n.k) {
      case 'num': return C(n.v);
      case 'const': return CONST[n.v];
      case 'var': {
        if (env && n.v in env) return env[n.v];
        if (n.v === 'e' ) return CONST.e;
        if (n.v === 'i') return CONST.i;
        return C(NaN, NaN);
      }
      case 'add': return n.a.reduce((s, x) => cadd(s, evaluate(x, env)), C(0));
      case 'mul': return n.a.reduce((s, x) => cmul(s, evaluate(x, env)), C(1));
      case 'neg': { const v = evaluate(n.x, env); return [-v[0], -v[1]]; }
      case 'div': return cdiv(evaluate(n.n, env), evaluate(n.d, env));
      case 'pow': return cpow(evaluate(n.b, env), evaluate(n.e, env));
      case 'fact': { const v = evaluate(n.x, env); return isReal(v) ? C(factorial(v[0])) : C(NaN, NaN); }
      case 'fn': {
        const x = evaluate(n.x, env);
        if (n.f === 'root') {
          const k = evaluate(n.n, env);
          return cpow(x, cdiv(C(1), k));
        }
        if (n.f === 'binom') {
          const a = evaluate(n.n, env);
          return isReal(a) && isReal(x) ? C(binom(a[0], x[0])) : C(NaN, NaN);
        }
        if (n.f === 'log' && n.base) {
          const b = evaluate(n.base, env);
          if (!isReal(b) || !isReal(x) || b[0] <= 0 || b[0] === 1 || x[0] <= 0) return C(NaN, NaN);
          return C(Math.log(x[0]) / Math.log(b[0]));
        }
        const f = FN[n.f];
        if (!f) return C(NaN, NaN);
        return f(x);
      }
      default: return C(NaN, NaN);
    }
  }

  /* 식에 들어 있는 변수 이름들 (e, i는 상수로 본다. vars에 적으면 변수) */
  function varsOf(n, declared, out = new Set()) {
    if (!n) return out;
    if (n.k === 'var') {
      if (!((n.v === 'e' || n.v === 'i') && !(declared || []).includes(n.v))) out.add(n.v);
    }
    for (const key of ['x', 'n', 'd', 'b', 'e', 'base']) if (n[key] && typeof n[key] === 'object') varsOf(n[key], declared, out);
    if (n.a) n.a.forEach((x) => varsOf(x, declared, out));
    return out;
  }

  /* ───────────────────────── 비교 도구 ───────────────────────── */
  function close(a, b, cfg) {
    const rel = cfg && cfg.relTol != null ? cfg.relTol : 1e-9;
    const abs = cfg && cfg.absTol != null ? cfg.absTol : 1e-9;
    if (!Number.isFinite(a[0]) || !Number.isFinite(b[0])) {
      return a[0] === b[0] && Math.abs(a[1] - b[1]) <= abs; /* ±∞ */
    }
    const d = cabs(csub(a, b));
    return d <= Math.max(abs, rel * Math.max(cabs(a), cabs(b))) + 8 * Number.EPSILON * Math.max(cabs(a), cabs(b));
  }
  const bad = (v) => !Number.isFinite(v[0]) || !Number.isFinite(v[1]) || Number.isNaN(v[0]);

  /* 결정적 난수 (같은 문제는 늘 같은 점에서 비교) */
  function rng(seed) {
    let x = seed >>> 0 || 0x9e3779b9;
    return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return ((x >>> 0) % 1e9) / 1e9; };
  }

  /* 두 식이 같은 함수인지: 여러 점에 대입. ints: 정수로 넣을 변수 */
  function sameFunction(a, b, cfg) {
    cfg = cfg || {};
    const declared = cfg.vars || [];
    const vs = [...new Set([...varsOf(a, declared), ...varsOf(b, declared)])];
    if (!vs.length) {
      const x = evaluate(a, {}), y = evaluate(b, {});
      if (bad(x) || bad(y)) return Number.isNaN(x[0]) && Number.isNaN(y[0]) ? false : close(x, y, cfg);
      return close(x, y, cfg);
    }
    const ints = new Set(cfg.intVars || []);
    const R = rng(12345);
    const ranges = [[0.2, 3], [-3, 3], [1, 9]];
    let good = 0;
    for (const [lo, hi] of ranges) {
      for (let k = 0; k < 14; k++) {
        const env = {};
        vs.forEach((v) => {
          env[v] = ints.has(v) ? C(1 + Math.floor(R() * 9)) : C(lo + (hi - lo) * R());
        });
        const x = evaluate(a, env), y = evaluate(b, env);
        const bx = bad(x), by = bad(y);
        if (bx && by) continue;
        if (bx !== by) {
          /* 한쪽만 정의되지 않으면 정의역이 다른 식이다 (단, 같은 범위의 다른 점에서도 확인) */
          return false;
        }
        if (!close(x, y, { relTol: cfg.relTol != null ? cfg.relTol : 1e-7, absTol: cfg.absTol != null ? cfg.absTol : 1e-9 })) return false;
        good++;
      }
    }
    return good >= 6;
  }

  /* ───────────────────────── 모양(정리된 꼴) ───────────────────────── */
  /* 덧셈·곱셈의 순서를 무시한 정규 문자열 */
  function shape(n) {
    switch (n.k) {
      case 'num': return String(+n.v.toPrecision(12));
      case 'var': return n.v;
      case 'const': return '#' + n.v;
      case 'neg': {
        const x = shape(n.x);
        return n.x.k === 'num' ? '-' + x : 'neg(' + x + ')';
      }
      case 'add': return 'add(' + n.a.map(shape).sort().join(',') + ')';
      case 'mul': {
        /* 수 계수는 하나로 모은다: 2·x·3 = 6x */
        let coef = 1;
        const rest = [];
        for (const x of flatMul(n)) {
          if (x.k === 'num') coef *= x.v;
          else rest.push(shape(x));
        }
        rest.sort();
        if (coef !== 1) rest.unshift(String(+coef.toPrecision(12)));
        return rest.length === 1 ? rest[0] : 'mul(' + rest.join(',') + ')';
      }
      case 'div': return 'div(' + shape(n.n) + ',' + shape(n.d) + ')';
      case 'pow': return 'pow(' + shape(n.b) + ',' + shape(n.e) + ')';
      case 'fact': return 'fact(' + shape(n.x) + ')';
      case 'fn': return n.f + (n.base ? '_' + shape(n.base) : '') + (n.n ? '[' + shape(n.n) + ']' : '') + '(' + shape(n.x) + ')';
      case 'tuple': return 'tuple(' + n.a.map(shape).join(',') + ')';
      default: return '?';
    }
  }
  function flatMul(n) {
    return n.k === 'mul' ? n.a.flatMap(flatMul) : [n];
  }

  /* ───────────────────────── 답 해석 공통 ───────────────────────── */
  const OR_WORDS = new Set(['또는', 'or', '혹은']);
  const AND_WORDS = new Set(['그리고', 'and']);

  /* 깊이 0에서 구분자로 나눈다 */
  function splitTop(toks, isSep) {
    const parts = [[]];
    let d = 0;
    for (const t of toks) {
      if (t.t === '(' || t.t === '[' || t.t === '{') d++;
      if (t.t === ')' || t.t === ']' || t.t === '}') d--;
      if (d === 0 && isSep(t)) { parts.push([]); continue; }
      parts[parts.length - 1].push(t);
    }
    return parts;
  }
  const isComma = (t) => t.t === ',' || t.t === ';';
  const isOr = (t) => (t.t === 'text' && OR_WORDS.has(t.v.trim())) || (t.t === 'op' && t.v === '∪');

  /* "x = 3" → 3 (왼쪽이 변수 하나면 떼어 낸다) */
  function stripVarEq(toks) {
    if (toks.length >= 3 && toks[0].t === 'var' && toks[1].t === 'op' && toks[1].v === '=') return toks.slice(2);
    return toks;
  }

  /* 특수 답: 무한대, 발산, 없음 */
  const SPECIAL = {
    '발산': 'DIV', 'divergent': 'DIV', 'diverges': 'DIV', 'diverge': 'DIV',
    '없음': 'NONE', '없다': 'NONE', '해없음': 'NONE', '존재하지않음': 'NONE', '존재하지않는다': 'NONE', 'none': 'NONE', 'dne': 'NONE',
    '불능': 'NONE', '부정': 'INDET', '모든실수': 'ALL', '실수전체': 'ALL', '실수전체의집합': 'ALL', '무수히많다': 'INDET', '해가무수히많다': 'INDET',
  };
  function specialOf(toks) {
    if (toks.length === 1 && toks[0].t === 'text') {
      const w = toks[0].v.replace(/\s+/g, '').toLowerCase();
      if (SPECIAL[w]) return SPECIAL[w];
      fail(`'${toks[0].v}'는 답으로 알아볼 수 없는 말입니다.`);
    }
    if (toks.length === 1 && toks[0].t === 'empty') return 'NONE';
    return null;
  }

  /* ───────────────────────── 유형별 채점 ───────────────────────── */
  function prep(input) {
    const toks = tokenize(input);
    if (!toks.length) fail('답을 입력하세요.');
    return toks;
  }

  function parseValueLike(input, allowVarEq = true) {
    let toks = prep(input);
    if (allowVarEq) toks = stripVarEq(toks);
    const sp = specialOf(toks);
    if (sp) return { special: sp };
    return { ast: parseTokens(toks) };
  }

  function gradeValue(input, problem) {
    const cfg = problem.value || {};
    const sub = parseValueLike(input);
    if (!sub.special) {
      const vs = varsOf(sub.ast, cfg.vars);
      if (vs.size) return { verdict: 'FORMAT', message: `값으로 답하세요. 문자 ${[...vs].join(', ')}가 남아 있습니다.` };
    }
    const ok = problem.answers.some((a) => {
      const ans = parseValueLike(a);
      if (ans.special || sub.special) return ans.special === sub.special;
      return close(evaluate(sub.ast, {}), evaluate(ans.ast, {}), cfg);
    });
    return { verdict: ok ? 'AC' : 'WA' };
  }

  function gradeExpr(input, problem) {
    const cfg = problem.expr || {};
    let toks = prep(input);
    /* "f(x) = …", "y = …" 꼴이면 오른쪽만 */
    const eq = toks.findIndex((t) => t.t === 'op' && t.v === '=');
    if (eq >= 0) toks = toks.slice(eq + 1);
    const sub = parseTokens(toks);
    const ok = problem.answers.some((a) => {
      let at = prep(a);
      const e2 = at.findIndex((t) => t.t === 'op' && t.v === '=');
      if (e2 >= 0) at = at.slice(e2 + 1);
      return sameFunction(sub, parseTokens(at), cfg);
    });
    return { verdict: ok ? 'AC' : 'WA' };
  }

  function gradeForm(input, problem) {
    const cfg = problem.form || problem.expr || {};
    let toks = prep(input);
    const eq = toks.findIndex((t) => t.t === 'op' && t.v === '=');
    if (eq >= 0) toks = toks.slice(eq + 1);
    const sub = parseTokens(toks);
    let valueOk = false;
    for (const a of problem.answers) {
      let at = prep(a);
      const e2 = at.findIndex((t) => t.t === 'op' && t.v === '=');
      if (e2 >= 0) at = at.slice(e2 + 1);
      const ans = parseTokens(at);
      if (!sameFunction(sub, ans, cfg)) continue;
      valueOk = true;
      if (shape(sub) === shape(ans)) return { verdict: 'AC' };
    }
    if (valueOk) return { verdict: 'FORM', message: '값은 맞지만 문제에서 요구한 꼴로 정리되지 않았습니다.' };
    return { verdict: 'WA' };
  }

  /* 원소 목록: "x=1, 3" / "\{1,3\}" / "x=1 또는 x=3" / "1, 3" */
  function parseList(input) {
    let toks = prep(input);
    if (toks.length === 1 && toks[0].t === 'empty') return [];
    const sp = toks.length === 1 && toks[0].t === 'text' ? specialOf(toks) : null;
    if (sp) return sp === 'NONE' ? [] : { special: sp };
    if (toks[0].t === '{' && toks[toks.length - 1].t === '}') toks = toks.slice(1, -1);
    const parts = splitTop(toks, (t) => isComma(t) || isOr(t) || (t.t === 'text' && AND_WORDS.has(t.v.trim())));
    return parts.map((pt) => {
      const q = stripVarEq(pt);
      if (!q.length) fail('비어 있는 원소가 있습니다 (쉼표 위치를 확인하세요).');
      return parseTokens(q);
    });
  }

  function matchUnordered(xs, ys, cfg) {
    if (xs.length !== ys.length) return false;
    const used = new Array(ys.length).fill(false);
    for (const x of xs) {
      const j = ys.findIndex((y, k) => !used[k] && sameFunction(x, y, cfg));
      if (j < 0) return false;
      used[j] = true;
    }
    return true;
  }

  function gradeSet(input, problem) {
    const cfg = problem.set || {};
    const sub = parseList(input);
    if (sub.special) return { verdict: problem.answers.some((a) => { const x = parseList(a); return x.special === sub.special; }) ? 'AC' : 'WA' };
    /* 같은 원소를 두 번 적었으면 하나로 (중근을 따로 세는 문제는 multiset 옵션) */
    const uniq = cfg.multiset ? sub : sub.filter((x, i) => sub.findIndex((y) => sameFunction(x, y, cfg)) === i);
    const ok = problem.answers.some((a) => {
      const ans = parseList(a);
      if (ans.special) return false;
      return matchUnordered(uniq, ans, cfg);
    });
    return { verdict: ok ? 'AC' : 'WA' };
  }

  function parseTuple(input) {
    let toks = prep(input);
    /* "P(2, -1)"처럼 앞에 점 이름이 붙으면 뗀다 */
    if (toks.length > 2 && toks[0].t === 'var' && toks[1].t === '(') toks = toks.slice(1);
    const ast = parseTokens(toks);
    if (ast.k !== 'tuple') fail('순서쌍은 (a, b) 꼴로 입력하세요.');
    return ast.a;
  }
  function gradeTuple(input, problem) {
    const cfg = problem.tuple || {};
    const sub = parseTuple(input);
    const ok = problem.answers.some((a) => {
      const ans = parseTuple(a);
      return ans.length === sub.length && ans.every((x, i) => sameFunction(sub[i], x, cfg));
    });
    return { verdict: ok ? 'AC' : 'WA' };
  }

  function parseMatrix(input) {
    const toks = prep(input);
    const ast = parseTokens(toks);
    if (ast.k !== 'mat') fail('행렬 버튼으로 행렬을 입력하세요.');
    return ast.rows;
  }
  function gradeMatrix(input, problem) {
    const cfg = problem.matrix || {};
    const sub = parseMatrix(input);
    const ok = problem.answers.some((a) => {
      const ans = parseMatrix(a);
      return ans.length === sub.length && ans.every((r, i) => r.length === sub[i].length && r.every((x, j) => sameFunction(sub[i][j], x, cfg)));
    });
    return { verdict: ok ? 'AC' : 'WA' };
  }

  /* 방정식: 양변을 옮긴 식이 0이 아닌 상수배까지 같은지 */
  function parseEquation(input) {
    const toks = prep(input);
    const eqs = toks.reduce((a, t, i) => (t.t === 'op' && t.v === '=' ? a.concat(i) : a), []);
    if (eqs.length !== 1) fail('등호(=)가 하나 있는 방정식으로 입력하세요.');
    const L = parseTokens(toks.slice(0, eqs[0])), R = parseTokens(toks.slice(eqs[0] + 1));
    return { k: 'add', a: [L, { k: 'neg', x: R }] };
  }
  function proportional(f, gx, cfg) {
    const vs = [...new Set([...varsOf(f, cfg.vars), ...varsOf(gx, cfg.vars)])];
    const R = rng(777);
    let ratio = null, n = 0;
    for (let k = 0; k < 40 && n < 10; k++) {
      const env = {};
      vs.forEach((v) => { env[v] = C(-3 + 6 * R()); });
      const a = evaluate(f, env), b = evaluate(gx, env);
      if (bad(a) || bad(b)) continue;
      if (cabs(b) < 1e-9) { if (cabs(a) > 1e-7 * Math.max(1, cabs(b))) return false; continue; }
      const r = cdiv(a, b);
      if (!ratio) { if (cabs(r) < 1e-12) return false; ratio = r; }
      else if (!close(r, ratio, { relTol: 1e-7, absTol: 1e-9 })) return false;
      n++;
    }
    return n >= 5;
  }
  function gradeEquation(input, problem) {
    const cfg = problem.equation || {};
    const sub = parseEquation(input);
    const ok = problem.answers.some((a) => proportional(sub, parseEquation(a), cfg));
    return { verdict: ok ? 'AC' : 'WA' };
  }

  /* ── 구간 ──
   * 정규형: [{lo, hi, loC, hiC}] (lo, hi는 실수, ±Infinity 허용), 정렬·병합한 뒤 비교
   */
  function num(ast) {
    const v = evaluate(ast, {});
    if (!isReal(v) || Number.isNaN(v[0])) fail('구간의 끝은 실수여야 합니다.');
    return v[0];
  }
  function parseIntervalPiece(toks) {
    if (!toks.length) fail('비어 있는 부분이 있습니다.');
    if (toks.length === 1 && toks[0].t === 'reals') return [{ lo: -Infinity, hi: Infinity, loC: false, hiC: false }];
    if (toks.length === 1 && toks[0].t === 'empty') return [];
    /* 구간 표기 (a, b], [a, b) … */
    const o = toks[0].t, cl = toks[toks.length - 1].t;
    if ((o === '(' || o === '[') && (cl === ')' || cl === ']')) {
      const inner = toks.slice(1, -1);
      const parts = splitTop(inner, isComma);
      if (parts.length === 2) {
        const lo = num(parseTokens(parts[0])), hi = num(parseTokens(parts[1]));
        return [{ lo, hi, loC: o === '[' && Number.isFinite(lo), hiC: cl === ']' && Number.isFinite(hi) }];
      }
    }
    /* 원소 하나짜리 집합 {a} */
    if (o === '{' && cl === '}') {
      return splitTop(toks.slice(1, -1), isComma).map((pt) => { const v = num(parseTokens(pt)); return { lo: v, hi: v, loC: true, hiC: true }; });
    }
    /* 부등식 a < x ≤ b, x > 3, x ≠ 2, x는 모든 실수 */
    const REL = new Set(['<', '>', '≤', '≥', '≠', '=']);
    const segs = [[]], rels = [];
    let d = 0;
    for (const t of toks) {
      if (t.t === '(' || t.t === '[') d++;
      if (t.t === ')' || t.t === ']') d--;
      if (d === 0 && t.t === 'op' && REL.has(t.v)) { rels.push(t.v); segs.push([]); continue; }
      segs[segs.length - 1].push(t);
    }
    if (!rels.length) {
      if (toks.some((t) => t.t === 'text' && /모든실수|실수전체/.test(t.v.replace(/\s/g, '')))) return [{ lo: -Infinity, hi: Infinity, loC: false, hiC: false }];
      fail('구간 (a, b] 또는 부등식 a < x ≤ b 꼴로 입력하세요.');
    }
    const isVar = (sg) => sg.length === 1 && sg[0].t === 'var';
    const vi = segs.findIndex(isVar);
    if (vi < 0) fail('부등식에 변수가 하나 있어야 합니다.');
    let lo = -Infinity, hi = Infinity, loC = false, hiC = false;
    const apply = (rel, val, varOnLeft) => {
      /* varOnLeft: x rel val */
      let r = rel;
      if (!varOnLeft) r = { '<': '>', '>': '<', '≤': '≥', '≥': '≤', '≠': '≠', '=': '=' }[rel];
      if (r === '<' || r === '≤') { if (val < hi || (val === hi && r === '<')) { hi = val; hiC = r === '≤'; } }
      else if (r === '>' || r === '≥') { if (val > lo || (val === lo && r === '>')) { lo = val; loC = r === '≥'; } }
      else if (r === '=') { lo = hi = val; loC = hiC = true; }
      else if (r === '≠') return 'ne';
      return null;
    };
    if (rels.length === 1 && rels[0] === '≠') {
      const val = num(parseTokens(segs[1 - vi]));
      return [{ lo: -Infinity, hi: val, loC: false, hiC: false }, { lo: val, hi: Infinity, loC: false, hiC: false }];
    }
    for (let k = 0; k < rels.length; k++) {
      const left = segs[k], right = segs[k + 1];
      if (k === vi) apply(rels[k], num(parseTokens(right)), true);
      else if (k + 1 === vi) apply(rels[k], num(parseTokens(left)), false);
      else fail('부등식의 모양을 해석할 수 없습니다.');
    }
    if (lo > hi || (lo === hi && !(loC && hiC))) return [];
    return [{ lo, hi, loC, hiC }];
  }
  function normIntervals(list) {
    const xs = list.filter((x) => x.lo < x.hi || (x.lo === x.hi && x.loC && x.hiC)).sort((a, b) => a.lo - b.lo || (b.loC - a.loC));
    const out = [];
    for (const x of xs) {
      const last = out[out.length - 1];
      if (last && (x.lo < last.hi || (x.lo === last.hi && (last.hiC || x.loC)))) {
        if (x.hi > last.hi || (x.hi === last.hi && x.hiC)) { last.hi = x.hi; last.hiC = x.hiC || (x.hi === last.hi && last.hiC); }
        if (x.lo === last.lo) last.loC = last.loC || x.loC;
      } else out.push({ ...x });
    }
    return out;
  }
  function parseIntervals(input) {
    const toks = prep(input);
    if (toks.length === 1 && toks[0].t === 'text') {
      const sp = specialOf(toks);
      if (sp === 'NONE') return [];
      if (sp === 'INDET' || sp === 'ALL') return [{ lo: -Infinity, hi: Infinity, loC: false, hiC: false }];
    }
    const pieces = splitTop(toks, (t) => isOr(t));
    /* "x<-1, x>3"처럼 쉼표로 나눈 부등식도 받는다 (구간 표기 안의 쉼표는 깊이가 있어 안전) */
    const all = pieces.flatMap((pc) => splitTop(pc, (t) => t.t === ',' && pc.some((u) => u.t === 'op' && '<>≤≥≠'.includes(u.v))));
    return normIntervals(all.flatMap(parseIntervalPiece));
  }
  function sameIntervals(a, b) {
    const eq = (x, y) => (x === y) || (Number.isFinite(x) && Number.isFinite(y) && Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(x)));
    return a.length === b.length && a.every((x, i) => eq(x.lo, b[i].lo) && eq(x.hi, b[i].hi) && x.loC === b[i].loC && x.hiC === b[i].hiC);
  }
  function gradeInterval(input, problem) {
    const sub = parseIntervals(input);
    const ok = problem.answers.some((a) => sameIntervals(sub, parseIntervals(a)));
    return { verdict: ok ? 'AC' : 'WA' };
  }

  /* ── 소문항 ── */
  function gradeMulti(inputs, problem) {
    const parts = problem.parts || [];
    const arr = Array.isArray(inputs) ? inputs : [];
    const results = parts.map((part, i) => {
      const v = arr[i] == null ? '' : String(arr[i]).trim();
      if (!v) return { verdict: 'WA', message: '답을 입력하지 않음' };
      return grade(v, part);
    });
    const ok = results.filter((r) => r.verdict === 'AC').length;
    if (ok === parts.length) return { verdict: 'AC', parts: results };
    return { verdict: 'WA', parts: results, message: `소문항 ${parts.length}개 중 ${ok}개 맞음` };
  }

  const TYPES = {
    value: { name: '값', hint: '예: 3\\sqrt{2}, \\frac{7}{12}, 2+3i', fn: gradeValue },
    expr: { name: '식', hint: '예: x^2+2x+1', fn: gradeExpr },
    form: { name: '정리된 꼴', hint: '예: (x+1)^2 — 값과 모양이 모두 같아야 정답', fn: gradeForm },
    set: { name: '해·집합', hint: '예: x=1, 3 또는 \\{1, 3\\}', fn: gradeSet },
    tuple: { name: '순서쌍', hint: '예: (2, -1)', fn: gradeTuple },
    interval: { name: '구간·부등식', hint: '예: (-1, 3] 또는 -1<x\\le 3', fn: gradeInterval },
    equation: { name: '방정식', hint: '예: x^2+y^2=4', fn: gradeEquation },
    matrix: { name: '행렬', hint: '행렬 버튼으로 입력', fn: gradeMatrix },
    multi: { name: '소문항', hint: '칸마다 따로 채점', fn: gradeMulti },
  };

  function grade(input, problem) {
    const t = TYPES[problem.type] || TYPES.value;
    try {
      return t.fn(input, problem);
    } catch (e) {
      if (e instanceof InputError) return { verdict: 'FORMAT', message: e.message };
      throw e;
    }
  }

  /* 출제할 때 정답 칸이 해석되는지 미리 확인 */
  function checkAnswer(ans, problem) {
    try {
      const r = grade(ans, problem.type === 'multi' ? problem : Object.assign({}, problem, { answers: [ans] }));
      if (r.verdict === 'FORMAT') return r.message;
      if (r.verdict !== 'AC' && problem.type !== 'multi') return '정답끼리 비교가 맞지 않습니다.';
      return null;
    } catch (e) { return e.message; }
  }

  const api = { InputError, tokenize, parseTokens, evaluate, sameFunction, shape, parseIntervals, grade, checkAnswer, TYPES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.MathJudge = api;
})(this);
const MathJudge = module.exports;

/* ───────── 채점 서버 (Supabase Edge Function) ─────────
   브라우저에서 {pid, answer}를 받아 숨겨진 정답으로 채점하고 제출 기록을 남긴다. */
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return reply({ error: 'POST만 받습니다' }, 405);
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SECRET_KEY'))!, { auth: { persistSession: false } });
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: ud } = await sb.auth.getUser(token);
  const user = ud && ud.user;
  if (!user) return reply({ error: '로그인이 필요합니다' }, 401);

  let body: { pid?: number; answer?: unknown };
  try { body = await req.json(); } catch { return reply({ error: '요청 형식이 잘못되었습니다' }, 400); }
  const pid = Number(body.pid);
  const answer = body.answer;
  const okAnswer = (v: unknown) => typeof v === 'string' && v.length <= 2000;
  if (!Number.isInteger(pid) || !(okAnswer(answer) || (Array.isArray(answer) && answer.length <= 20 && answer.every(okAnswer)))) return reply({ error: '답 형식이 잘못되었습니다' }, 400);

  /* 같은 회원은 2초에 한 번만 */
  const { data: last } = await sb.from('submissions').select('created_at').eq('user_id', user.id).order('id', { ascending: false }).limit(1);
  if (last && last[0] && Date.now() - new Date(last[0].created_at).getTime() < 2000) return reply({ error: '너무 빨리 제출했습니다. 잠시 뒤 다시 내 주세요' }, 429);

  const [{ data: prob }, { data: sec }, { data: prof }] = await Promise.all([
    sb.from('problems').select('data,status,author').eq('id', pid).maybeSingle(),
    sb.from('problem_secrets').select('answers').eq('id', pid).maybeSingle(),
    sb.from('profiles').select('is_admin,is_super').eq('id', user.id).maybeSingle(),
  ]);
  const admin = !!(prof && (prof.is_admin || prof.is_super));
  if (!prob || !sec || (prob.status !== 'approved' && prob.author !== user.id && !admin)) return reply({ error: '없는 문제입니다' }, 404);

  const spec = JSON.parse(JSON.stringify(prob.data));
  if (spec.type === 'multi') {
    const pa = (sec.answers && sec.answers.parts) || [];
    spec.parts = (spec.parts || []).map((p: Record<string, unknown>, i: number) => ({ ...p, answers: pa[i] || [] }));
  } else spec.answers = (sec.answers && sec.answers.answers) || [];
  if (spec.opt) { spec[spec.type] = { ...spec.opt }; if (spec.type === 'form') spec.expr = { ...spec.opt }; }

  let r: { verdict: string; message?: string; parts?: { verdict: string; message?: string }[] };
  try { r = MathJudge.grade(answer, spec); } catch (e) { r = { verdict: 'FORMAT', message: '채점 중 문제가 생겼습니다' }; console.error(e); }
  const detail = { message: r.message || '', parts: r.parts ? r.parts.map((x) => ({ verdict: x.verdict, message: x.message || '' })) : null };
  const { data: row, error } = await sb.from('submissions').insert({ user_id: user.id, pid, answer, verdict: r.verdict, detail }).select('id,created_at').single();
  if (error) return reply({ error: '기록하지 못했습니다' }, 500);
  return reply({ id: row.id, at: new Date(row.created_at).getTime(), verdict: r.verdict, message: detail.message, parts: detail.parts });
});


