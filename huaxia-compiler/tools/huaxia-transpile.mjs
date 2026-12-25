#!/usr/bin/env node
// tools/huaxia-transpile.mjs — 华夏语法 → 多语言代码语法转换器
// 2026-12-16 · 兮儿「你不会搭一个语法转换吗，就是华夏语法转换的各种代码语法啊……要全能的那种」
//
// 定位：不是只把一句「命器行参」翻成某一种脚本，而是一个**通用转译器**：
//   华夏语法源码（.hx 程序）→ 词法/语法/AST/类型推断 → 目标语言代码。
// 目标语法（13 种）：JavaScript / TypeScript / Python / C++ / Rust / Go / Java / C# / PHP / Ruby / Lua / Swift / Kotlin
// 支持：变量（令/置）、输出（言）、函数（函数/归）、条件（若/否则若/否则）、循环（当/凡）、停/续、
//       算术/比较/布尔/字符串（+ 按目标语言转成 + / . / ..）、类型标注（整数/浮点/数/文/真伪）。
// 语法：
//   令 甲：整数 为 1
//   置 甲 为 甲 加 1
//   言 "值：" 加 甲
//   若 甲 大于 2 则：
//       言 甲
//   否则若 甲 等于 2 则：
//       言 0
//   否则：
//       言 -1
//   当 甲 小于 10 则：
//       置 甲 为 甲 加 1
//   凡 i 自 0 至 5 步 1 则：
//       言 i
//   函数 add(a：整数，b：整数)：整数 则：
//       归 a 加 b
// 用法：
//   node tools/huaxia-transpile.mjs --列
//   node tools/huaxia-transpile.mjs --目标 js --源 tools/huaxia-examples/hello.hx
//   node tools/huaxia-transpile.mjs --目标 python,cpp --句 "言 1 加 2"
//   node tools/huaxia-transpile.mjs --目标 all --源 x.hx --输出 outputs/transpiled
//   node tools/huaxia-transpile.mjs --selftest
//
// 公开版（2026-12-25 补）：已补数组/字典、类/继承/契约/接口、泛型与约束、闭包、试/捕、导入导出、包版本锁、编译缓存。
// 仍缺：并发/异步、宏/装饰器/注解、完整标准库；自测在本机真跑 JS/Python/C++，其余 10 个目标为生成+结构检查。
// 静态目标需要函数参数/返回类型（C++ 返回可 auto；TS 缺类型用 any）；无类型变量用各语言推断/var/auto。
// 中文标识符在 JS/Python 可跑；跨语言最稳用 ASCII 标识符。自测会真跑 JS 与 Python；其它目标做结构检查。
// 公开版只改了环境探测：DSH_DATA 默认落在同目录 .hx-data；Python 用 HX_PYTHON 或 python3/python；C++ 用 HX_GPP 或 PATH 里的 g++/clang++。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const WORKSPACE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DATA = process.env.DSH_DATA || path.join(WORKSPACE, '.hx-data');
const STATE = path.join(DATA, 'code-memory', 'state');
const argv = process.argv.slice(2);

const TARGETS = {
  js: { name: 'JavaScript', ext: 'js' },
  ts: { name: 'TypeScript', ext: 'ts' },
  python: { name: 'Python', ext: 'py', aliases: ['py'] },
  cpp: { name: 'C++', ext: 'cpp' },
  rust: { name: 'Rust', ext: 'rs' },
  go: { name: 'Go', ext: 'go' },
  java: { name: 'Java', ext: 'java' },
  csharp: { name: 'C#', ext: 'cs', aliases: ['cs'] },
  php: { name: 'PHP', ext: 'php' },
  ruby: { name: 'Ruby', ext: 'rb', aliases: ['rb'] },
  lua: { name: 'Lua', ext: 'lua' },
  swift: { name: 'Swift', ext: 'swift' },
  kotlin: { name: 'Kotlin', ext: 'kt', aliases: ['kt'] },
};
const TYPE_MAP = {
  js: { 整数: 'number', 浮点: 'number', 数: 'number', 文: 'string', 真伪: 'boolean' },
  ts: { 整数: 'number', 浮点: 'number', 数: 'number', 文: 'string', 真伪: 'boolean' },
  cpp: { 整数: 'long long', 浮点: 'double', 数: 'double', 文: 'std::string', 真伪: 'bool' },
  rust: { 整数: 'i64', 浮点: 'f64', 数: 'f64', 文: 'String', 真伪: 'bool' },
  go: { 整数: 'int64', 浮点: 'float64', 数: 'float64', 文: 'string', 真伪: 'bool' },
  java: { 整数: 'long', 浮点: 'double', 数: 'double', 文: 'String', 真伪: 'boolean' },
  csharp: { 整数: 'long', 浮点: 'double', 数: 'double', 文: 'string', 真伪: 'bool' },
  swift: { 整数: 'Int', 浮点: 'Double', 数: 'Double', 文: 'String', 真伪: 'Bool' },
  kotlin: { 整数: 'Long', 浮点: 'Double', 数: 'Double', 文: 'String', 真伪: 'Boolean' },
};
const STATIC_TARGETS = new Set(['cpp', 'rust', 'go', 'java', 'csharp', 'swift', 'kotlin']);
function firstRunnable(cands) {
  for (const c of cands) {
    if (c && spawnSync(c, ['--version'], { encoding: 'utf8', timeout: 10000 }).status === 0) return c;
  }
  return cands[cands.length - 1] || 'python';
}
const PY = process.env.HX_PYTHON || firstRunnable([
  path.join(WORKSPACE, 'outputs', 'grow-runtime', '.venv', 'Scripts', 'python.exe'),
  path.join(WORKSPACE, '.venv', 'Scripts', 'python.exe'),
  'python3', 'python',
]);

function fail(msg, line) { throw new Error(line ? `第${line}行：${msg}` : msg); }
function arg(k, d = '') { const i = argv.indexOf(k); return i >= 0 ? (argv[i + 1] || d) : d; }
function normalizeTarget(s) {
  const t = String(s || '').trim().toLowerCase();
  for (const [k, v] of Object.entries(TARGETS)) if (k === t || (v.aliases || []).includes(t)) return k;
  return null;
}
function targetList() { return Object.keys(TARGETS); }
function pad(level) { return '    '.repeat(level); }
function normType(t) {
  if (t == null || String(t).trim() === '') return null;
  const s = String(t).trim();
  const m = { 字符串: '文', 布尔: '真伪', 数: '浮点', 整数: '整数', 浮点: '浮点', 文: '文', 真伪: '真伪', 字典: '字典', 字典浮: '字典浮', 字典文: '字典文', 字典混: '字典混' };
  if (/^[A-Z][A-Za-z0-9_]*$/.test(s)) return s;
  if (knownContracts.has(s)) return s;
  return m[s] || (() => fail('不认识的类型：' + s))();
}
const DICT_TYPES = { ts: 'any', cpp: 'std::map<std::string, long long>', rust: 'std::collections::HashMap<String, i64>', go: 'map[string]any', java: 'java.util.Map', csharp: 'System.Collections.Generic.Dictionary<string, object>', swift: '[String: Int]', kotlin: 'Map<String, Long>' };
const DICT_FLOAT_TYPES = { ts: 'any', cpp: 'std::map<std::string, double>', rust: 'std::collections::HashMap<String, f64>', go: 'map[string]any', java: 'java.util.Map', csharp: 'System.Collections.Generic.Dictionary<string, object>', swift: '[String: Double]', kotlin: 'Map<String, Double>' };
const DICT_STRING_TYPES = { ts: 'any', cpp: 'std::map<std::string, std::string>', rust: 'std::collections::HashMap<String, String>', go: 'map[string]any', java: 'java.util.Map', csharp: 'System.Collections.Generic.Dictionary<string, object>', swift: '[String: String]', kotlin: 'Map<String, String>' };
const DICT_MIXED_TYPES = { ts: 'any', cpp: 'std::map<std::string, std::any>', rust: 'std::collections::HashMap<String, HxAny>', go: 'map[string]any', java: 'java.util.Map', csharp: 'System.Collections.Generic.Dictionary<string, object>', swift: '[String: Any]', kotlin: 'Map<String, Any>' };
function typeName(target, t) { if (t === '字典') return DICT_TYPES[target] || t; if (t === '字典浮') return DICT_FLOAT_TYPES[target] || t; if (t === '字典文') return DICT_STRING_TYPES[target] || t; if (t === '字典混') return DICT_MIXED_TYPES[target] || t; if (knownContracts.has(t)) return DICT_TYPES[target] || t; return t ? (TYPE_MAP[target] && TYPE_MAP[target][t] || t) : null; }

// 包版本：只认纯数字 主.次.补；约束支持 =、>、>=、<、<=、^、~ 和逗号表示的合取。
// 这是本地包清单的版本门槛，不是 npm 锁文件/传递依赖解析器。
function verParts(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(v || '').trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
function verCmp(a, b) { for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1; return 0; }
export function satisfiesVersion(version, constraint) {
  const v = verParts(version); if (!v) return false;
  const alts = String(constraint || '').split('||').map((x) => x.trim()).filter(Boolean);
  if (!alts.length) return false;
  return alts.some((alt) => {
    const parts = alt.split(',').map((x) => x.trim()).filter(Boolean);
    if (!parts.length) return false;
    return parts.every((part) => {
      const m = /^(\^|~|>=|<=|>|<|=)?(\d+\.\d+\.\d+)$/.exec(part); if (!m) return false;
      const op = m[1] || '=', w = verParts(m[2]), c = verCmp(v, w);
      if (op === '=') return c === 0;
      if (op === '>=') return c >= 0;
      if (op === '<=') return c <= 0;
      if (op === '>') return c > 0;
      if (op === '<') return c < 0;
      if (op === '^') {
        if (c < 0) return false;
        if (w[0] > 0) return v[0] === w[0];
        if (w[1] > 0) return v[0] === 0 && v[1] === w[1];
        return v[0] === 0 && v[1] === 0 && v[2] === w[2];
      }
      if (op === '~') return c >= 0 && v[0] === w[0] && v[1] === w[1];
      return false;
    });
  });
}

// ── 词法 ─────────────────────────────────────────────────────────────────────
const WORD_OPS = new Map(Object.entries({
  加: '+', 减: '-', 乘: '*', 除: '/', 模: '%', 等于: '==', 不等于: '!=',
  小于: '<', 小于等于: '<=', 大于: '>', 大于等于: '>=', 且: '&&', 或: '||', 非: '!',
}));
const WORD_LITS = new Map(Object.entries({ 真: true, 假: false, 空: null }));

function readString(s, i, line) {
  const q = s[i]; let out = '';
  for (let j = i + 1; j < s.length; j++) {
    const c = s[j];
    if (c === '\\') {
      const n = s[j + 1];
      if (n === undefined) fail('字符串没有结束', line);
      out += n === 'n' ? '\n' : n === 't' ? '\t' : n === 'r' ? '\r' : n === '\\' ? '\\' : n === '"' ? '"' : n === "'" ? "'" : n;
      j++;
    } else if (c === q) {
      return { value: out, next: j + 1 };
    } else out += c;
  }
  fail('字符串没有结束', line);
}
function tokenize(s, line) {
  const toks = []; let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '"' || c === "'") {
      const r = readString(s, i, line); toks.push({ t: 'str', v: r.value }); i = r.next; continue;
    }
    if (/[0-9]/.test(c)) {
      const m = /^\d+(?:\.\d+)?/.exec(s.slice(i)); const raw = m[0];
      toks.push({ t: 'num', v: Number(raw), raw }); i += raw.length; continue;
    }
    if (/[A-Za-z_\u4e00-\u9fff]/.test(c)) {
      const m = /^[A-Za-z_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff]*/.exec(s.slice(i));
      const w = m[0]; i += w.length;
      if (WORD_OPS.has(w)) { toks.push({ t: 'op', v: WORD_OPS.get(w) }); continue; }
      if (WORD_LITS.has(w)) { toks.push({ t: 'lit', v: WORD_LITS.get(w) }); continue; }
      if (w === 'true') { toks.push({ t: 'lit', v: true }); continue; }
      if (w === 'false') { toks.push({ t: 'lit', v: false }); continue; }
      if (w === 'null') { toks.push({ t: 'lit', v: null }); continue; }
      toks.push({ t: 'id', v: w }); continue;
    }
    const two = s.slice(i, i + 2);
    if (['==', '!=', '<=', '>=', '&&', '||'].includes(two)) { toks.push({ t: 'op', v: two }); i += 2; continue; }
    if (',，'.includes(c)) { toks.push({ t: 'op', v: ',' }); i++; continue; }
    if (c === '（') { toks.push({ t: 'op', v: '(' }); i++; continue; }
    if (c === '）') { toks.push({ t: 'op', v: ')' }); i++; continue; }
    if ('[]{}:.'.includes(c)) { toks.push({ t: 'op', v: c }); i++; continue; }
    if ('+-*/%<>!()'.includes(c)) { toks.push({ t: 'op', v: c }); i++; continue; }
    fail('表达式里有不认识的字符：' + c, line);
  }
  return toks;
}
class ExprParser {
  constructor(toks, line) { this.toks = toks; this.i = 0; this.line = line; }
  peek() { return this.toks[this.i]; }
  isOp(v) { const t = this.peek(); return t && t.t === 'op' && t.v === v; }
  eatOp(v) { if (this.isOp(v)) { this.i++; return true; } return false; }
  expectOp(v) { if (!this.eatOp(v)) fail('表达式缺少 ' + v, this.line); }
  parse() { const e = this.parseOr(); if (this.i < this.toks.length) fail('表达式后面有多余内容', this.line); return e; }
  parseOr() { let l = this.parseAnd(); while (this.eatOp('||')) l = { t: 'bin', op: '||', l, r: this.parseAnd() }; return l; }
  parseAnd() { let l = this.parseEq(); while (this.eatOp('&&')) l = { t: 'bin', op: '&&', l, r: this.parseEq() }; return l; }
  parseEq() { let l = this.parseCmp(); while (this.isOp('==') || this.isOp('!=')) { const op = this.toks[this.i++].v; l = { t: 'bin', op, l, r: this.parseCmp() }; } return l; }
  parseCmp() { let l = this.parseAdd(); while (['<', '<=', '>', '>='].some((o) => this.isOp(o))) { const op = this.toks[this.i++].v; l = { t: 'bin', op, l, r: this.parseAdd() }; } return l; }
  parseAdd() { let l = this.parseMul(); while (this.isOp('+') || this.isOp('-')) { const op = this.toks[this.i++].v; l = { t: 'bin', op, l, r: this.parseMul() }; } return l; }
  parseMul() { let l = this.parseUnary(); while (this.isOp('*') || this.isOp('/') || this.isOp('%')) { const op = this.toks[this.i++].v; l = { t: 'bin', op, l, r: this.parseUnary() }; } return l; }
  parseUnary() { if (this.isOp('!') || this.isOp('-')) { const op = this.toks[this.i++].v; return { t: 'un', op, x: this.parseUnary() }; } return this.parsePrimary(); }
  parsePrimary() {
    let e = this.parseAtom();
    for (;;) {
      if (this.eatOp('[')) { const index = this.parseOr(); this.expectOp(']'); e = { t: 'index', base: e, index }; continue; }
      if (this.eatOp('.')) {
        const k = this.peek(); if (!k || k.t !== 'id') fail('成员名缺了', this.line); this.i++;
        const base = e; e = { t: 'member', base, name: k.v };
        if (this.eatOp('(')) {
          const args = [];
          if (!this.isOp(')')) { args.push(this.parseOr()); while (this.eatOp(',')) args.push(this.parseOr()); }
          this.expectOp(')');
          e = { t: 'method', object: base, name: k.v, args };
        }
        continue;
      }
      return e;
    }
  }
  parseAtom() {
    const t = this.peek();
    if (!t) fail('表达式没有内容', this.line);
    if (t.t === 'num') { this.i++; return { t: 'num', v: t.v, raw: t.raw }; }
    if (t.t === 'str') { this.i++; return { t: 'str', v: t.v }; }
    if (t.t === 'lit') { this.i++; return { t: 'lit', v: t.v }; }
    if (t.t === 'id') {
      this.i++;
      if (this.eatOp('(')) {
        const args = [];
        if (!this.isOp(')')) {
          args.push(this.parseOr());
          while (this.eatOp(',')) args.push(this.parseOr());
        }
        this.expectOp(')');
        return { t: 'call', name: t.v, args };
      }
      return { t: 'id', name: t.v };
    }
    if (this.isOp('(')) { this.i++; const e = this.parseOr(); this.expectOp(')'); return e; }
    if (this.isOp('[')) {
      this.i++; const items = [];
      if (!this.isOp(']')) {
        items.push(this.parseOr());
        while (this.eatOp(',')) { if (this.isOp(']')) break; items.push(this.parseOr()); }
      }
      this.expectOp(']'); return { t: 'array', items };
    }
    if (this.isOp('{')) {
      this.i++; const pairs = [];
      if (!this.isOp('}')) {
        for (;;) { const k = this.parseOr(); this.expectOp(':'); const v = this.parseOr(); pairs.push({ k, v }); if (!this.eatOp(',')) break; if (this.isOp('}')) break; }
      }
      this.expectOp('}'); return { t: 'dict', pairs };
    }
    fail('表达式这里缺东西', this.line);
  }
}
function parseExpr(s, line) { return new ExprParser(tokenize(s, line), line).parse(); }

// ── 语句/缩进块 ───────────────────────────────────────────────────────────────
function preprocess(src) {
  const out = [];
  String(src).replace(/\r/g, '').split('\n').forEach((raw, idx) => {
    let quote = null, cut = raw.length;
    for (let j = 0; j < raw.length; j++) {
      const ch = raw[j];
      if (quote) { if (ch === '\\') j++; else if (ch === quote) quote = null; }
      else if (ch === '"' || ch === "'") quote = ch;
      else if (ch === '#') { cut = j; break; }
    }
    const s = raw.slice(0, cut);
    if (!s.trim()) return;
    const indent = /^[ \t]*/.exec(s)[0].replace(/\t/g, '    ').length;
    out.push({ indent, text: s.trim(), no: idx + 1 });
  });
  return out;
}
class Parser {
  constructor(src) { this.lines = preprocess(src); this.i = 0; }
  parse() {
    if (!this.lines.length) fail('源码是空的');
    const body = this.parseBlock(0, 0, true);
    if (this.i < this.lines.length) fail('缩进/内容没有解析完', this.lines[this.i].no);
    return body;
  }
  parseBlock(indent, depth, top = false) {
    const out = [];
    while (this.i < this.lines.length && this.lines[this.i].indent === indent) {
      const ln = this.lines[this.i];
      if (/^否则/.test(ln.text)) fail('这里不该出现「否则」', ln.no);
      out.push(this.parseStmt(ln, depth, top));
    }
    if (this.i < this.lines.length && this.lines[this.i].indent > indent) fail('缩进层次不对（比上一句更深但没有块头）', this.lines[this.i].no);
    return out;
  }
  parseBody(parentIndent, depth, lineNo) {
    if (this.i >= this.lines.length || this.lines[this.i].indent <= parentIndent) fail('这一句后面缺少缩进块', lineNo);
    return this.parseBlock(this.lines[this.i].indent, depth, false);
  }
  parseStmt(ln, depth, top) {
    const text = ln.text, no = ln.no;
    this.i++;
    if (/^函数\s+/.test(text)) {
      if (!top) fail('函数只能定义在最外层', no);
      const m = /^函数\s+((?:[^<\s(]|<[^<>]*>)+)\s*\((.*)\)\s*(?:[:：]\s*([^\s:：]+))?\s*则\s*[:：]$/.exec(text);
      if (!m) fail('函数定义写法不对', no);
      const rawName = m[1];
      const gm = /^(.+)<\s*([^<>]+)\s*>$/.exec(rawName);
      const name = gm ? gm[1].trim() : rawName;
      const rawTypeParams = gm ? gm[2].split(/[,，]/).map((s) => s.trim()).filter(Boolean) : [];
      const typeParams = []; const typeBounds = {};
      for (const part of rawTypeParams) {
        const bm = /^([^\s:：]+)\s*[:：]\s*(.+)$/.exec(part);
        if (!bm) { typeParams.push(part); continue; }
        const boundNames = [...new Set(bm[2].split(/\s*(?:且|和|与|并|&)\s*/).map((s) => normType(s.trim())).filter(Boolean))];
        const hasPrim = boundNames.some((b) => PRIMITIVE_TYPE_BOUNDS.has(b));
        if (!boundNames.length || boundNames.some((b) => !knownContracts.has(b) && !PRIMITIVE_TYPE_BOUNDS.has(b))) fail('泛型约束只支持契约或原始类型上界：' + bm[2], no);
        if (hasPrim && boundNames.length > 1) fail('交集约束只支持契约：' + bm[2], no);
        if (boundNames.some((b) => contractIntersections.has(b))) fail('暂不支持嵌套交集约束：' + bm[2], no);
        const boundName = boundNames.length > 1 ? contractIntersection(boundNames) : boundNames[0];
        typeParams.push(bm[1]); typeBounds[bm[1]] = boundName;
      }
      const params = m[2].trim() ? m[2].split(/[,，]/).map((s) => s.trim()).filter(Boolean).map((p) => {
        const pm = /^([^\s:：]+)\s*(?:[:：]\s*(.+))?$/.exec(p);
        if (!pm) fail('函数参数写法不对：' + p, no);
        return { name: pm[1], type: normType(pm[2]) };
      }) : [];
      const retType = normType(m[3]);
      if (params.some((p) => !p.type) && STATIC_TARGETS.has('*')) { /* 目标相关，生成时再检查 */ }
      const body = this.parseBody(ln.indent, depth + 1, no);
      return { kind: 'func', name, typeParams, typeBounds, params, retType, body, line: no };
    }
    if (/^闭\s+/.test(text)) {
      const m = /^闭\s+((?:[^<\s(]|<[^<>]*>)+)\s*\((.*)\)\s*(?:[:：]\s*([^\s:：]+))?\s*则\s*[:：]$/.exec(text);
      if (!m) fail('闭定义写法不对（闭 名(参数)：返回 则：）', no);
      const rawName = m[1];
      const gm = /^(.+)<\s*([^<>]+)\s*>$/.exec(rawName);
      const name = gm ? gm[1].trim() : rawName;
      const rawTypeParams = gm ? gm[2].split(/[,，]/).map((s) => s.trim()).filter(Boolean) : [];
      const typeParams = []; const typeBounds = {};
      for (const part of rawTypeParams) {
        const bm = /^([^\s:：]+)\s*[:：]\s*(.+)$/.exec(part);
        if (!bm) { typeParams.push(part); continue; }
        const boundNames = [...new Set(bm[2].split(/\s*(?:且|和|与|并|&)\s*/).map((s) => normType(s.trim())).filter(Boolean))];
        const hasPrim = boundNames.some((b) => PRIMITIVE_TYPE_BOUNDS.has(b));
        if (!boundNames.length || boundNames.some((b) => !knownContracts.has(b) && !PRIMITIVE_TYPE_BOUNDS.has(b))) fail('泛型约束只支持契约或原始类型上界：' + bm[2], no);
        if (hasPrim && boundNames.length > 1) fail('交集约束只支持契约：' + bm[2], no);
        if (boundNames.some((b) => contractIntersections.has(b))) fail('暂不支持嵌套交集约束：' + bm[2], no);
        const boundName = boundNames.length > 1 ? contractIntersection(boundNames) : boundNames[0];
        typeParams.push(bm[1]); typeBounds[bm[1]] = boundName;
      }
      if (Object.keys(typeBounds).length) fail('带契约约束的泛型目前只支持函数，不支持闭', no);
      const params = m[2].trim() ? m[2].split(/[,，]/).map((s) => s.trim()).filter(Boolean).map((p) => {
        const pm = /^([^\s:：]+)\s*(?:[:：]\s*(.+))?$/.exec(p);
        if (!pm) fail('闭参数写法不对：' + p, no);
        return { name: pm[1], type: normType(pm[2]) };
      }) : [];
      const retType = normType(m[3]);
      const body = this.parseBody(ln.indent, depth + 1, no);
      return { kind: 'closure', name, typeParams, typeBounds, params, retType, body, line: no };
    }
    if (/^试(?:\s+则)?\s*[:：]$/.test(text)) {
      const body = this.parseBody(ln.indent, depth + 1, no);
      if (!(this.i < this.lines.length && this.lines[this.i].indent === ln.indent)) fail('试 后面要跟「捕 名：」', no);
      const cap = this.lines[this.i];
      const cm = /^捕\s+([^\s:：]+)(?:\s+则)?\s*[:：]$/.exec(cap.text);
      if (!cm) fail('试 后面要跟「捕 名：」', cap.no);
      this.i++;
      const catchBody = this.parseBody(cap.indent, depth + 1, cap.no);
      return { kind: 'try', body, catchName: cm[1], catchBody, line: no };
    }
    if (/^若\s+/.test(text) && /则\s*[:：]$/.test(text)) {
      const m = /^若\s+(.+?)\s*则\s*[:：]$/.exec(text); if (!m) fail('若句写法不对', no);
      const branches = [{ cond: parseExpr(m[1], no), body: this.parseBody(ln.indent, depth + 1, no) }];
      let elseBody = null;
      while (this.i < this.lines.length && this.lines[this.i].indent === ln.indent) {
        const nx = this.lines[this.i];
        const e2 = /^否则若\s+(.+?)\s*则\s*[:：]$/.exec(nx.text);
        if (e2) { this.i++; branches.push({ cond: parseExpr(e2[1], nx.no), body: this.parseBody(ln.indent, depth + 1, nx.no) }); continue; }
        if (/^否则\s*[:：]$/.test(nx.text)) { this.i++; elseBody = this.parseBody(ln.indent, depth + 1, nx.no); break; }
        if (/^否则/.test(nx.text)) fail('否则句写法不对', nx.no);
        break;
      }
      return { kind: 'if', branches, elseBody, line: no };
    }
    if (/^当\s+/.test(text)) {
      const m = /^当\s+(.+?)\s*则\s*[:：]$/.exec(text); if (!m) fail('当句写法不对', no);
      return { kind: 'while', cond: parseExpr(m[1], no), body: this.parseBody(ln.indent, depth + 1, no), line: no };
    }
    if (/^凡\s+/.test(text)) {
      const m = /^凡\s+([^\s]+)\s+自\s+(.+?)\s+至\s+(.+?)(?:\s+步\s+(.+?))?\s*则\s*[:：]$/.exec(text);
      if (!m) fail('凡句写法不对（凡 i 自 0 至 5 步 1 则：）', no);
      return { kind: 'for', name: m[1], start: parseExpr(m[2], no), end: parseExpr(m[3], no), step: m[4] ? parseExpr(m[4], no) : { t: 'num', v: 1, raw: '1' }, body: this.parseBody(ln.indent, depth + 1, no), line: no };
    }
    if (/^令\s+/.test(text)) {
      const m = /^令\s+([^\s:：]+)\s*(?:[:：]\s*([^\s]+))?\s+为\s+(.+)$/.exec(text);
      if (!m) fail('令句写法不对（令 名：类型 为 表达式）', no);
      return { kind: 'let', name: m[1], type: normType(m[2]), expr: parseExpr(m[3], no), line: no };
    }
    if (/^置\s+/.test(text)) {
      const m = /^置\s+([^\s:：]+)\s+为\s+(.+)$/.exec(text);
      if (!m) fail('置句写法不对', no);
      return { kind: 'set', name: m[1], expr: parseExpr(m[2], no), line: no };
    }
    if (/^言\s+/.test(text)) {
      const m = /^言\s+(.+)$/.exec(text); if (!m) fail('言句写法不对', no);
      return { kind: 'print', expr: parseExpr(m[1], no), line: no };
    }
    if (/^归\s+/.test(text)) {
      if (depth === 0) fail('归只能在函数里', no);
      const m = /^归\s+(.+)$/.exec(text); if (!m) fail('归句写法不对', no);
      return { kind: 'return', expr: parseExpr(m[1], no), line: no };
    }
    if (text === '停') return { kind: 'break', line: no };
    if (text === '续') return { kind: 'continue', line: no };
    if (/^抛\s+/.test(text)) {
      const m = /^抛\s+(.+)$/.exec(text); if (!m) fail('抛句写法不对', no);
      return { kind: 'throw', expr: parseExpr(m[1], no), line: no };
    }
    fail('不认识的语句：' + text, no);
  }
}
// 第一版数据类：类 名 则： 场 名：类型 … → 同名构造器 + 字典字段（可含方法以后再加）。
let knownFieldTypes = new Map();
let mixedFieldNames = new Set(); // 字段名 → 属于混类型字段类（用逐字段装箱字典，读取要拆箱）
let knownPrivateNames = new Set();
let knownPrivateMethodNames = new Set();
let classVirtuals = new Map();
let virtualDispatch = new Map();
let knownContracts = new Map(); // 契约名 → {fields, methods}；parser 识别接口类型、emit 验接口赋值
let contractIntersections = new Map(); // 泛型上界交集名 → [契约名]；v1.51
const PRIMITIVE_TYPE_BOUNDS = new Set(['整数', '浮点', '文', '真伪']); // v1.52 原始类型上界
function contractIntersection(names) {
  const uniq = [...new Set(names)];
  if (uniq.length === 1) return uniq[0];
  const unionName = uniq.join('且');
  if (contractIntersections.has(unionName)) return unionName;
  const fields = [], methods = [];
  for (const cn of uniq) {
    const c = knownContracts.get(cn);
    if (!c) fail('泛型上界交集里的契约不存在：' + cn);
    for (const f of c.fields) { const old = fields.find((x) => x.name === f.name); if (old && old.type !== f.type) fail('契约交集字段类型冲突：' + f.name); if (!old) fields.push(f); }
    for (const m of c.methods) { const old = methods.find((x) => x.name === m.name); if (old && (old.params !== m.params || old.ret !== m.ret)) fail('契约交集方法签名冲突：' + m.name); if (!old) methods.push(m); }
  }
  knownContracts.set(unionName, { fields, methods });
  contractIntersections.set(unionName, uniq);
  return unionName;
}
let classContracts = new Map(); // 类名 → 它实现的契约 Set（继承父类的契约也算）
let luaNameBack = new Map(); // Lua 目标把中文标识符换 ASCII 别名后，靠它找回契约/类原名
function desugarClasses(src) {
  const ls = String(src).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  knownFieldTypes = new Map();
  mixedFieldNames = new Set();
  knownPrivateNames = new Set();
  knownPrivateMethodNames = new Set();
  classVirtuals = new Map();
  virtualDispatch = new Map();
  knownContracts = new Map();
  contractIntersections = new Map();
  classContracts = new Map();
  knownFieldTypes.set('__类号', '整数');
  const classFields = new Map();
  const classMethods = new Map();
  const contracts = knownContracts;
  const out = []; let i = 0; let changed = false;
  while (i < ls.length) {
    const cm = /^(\s*)契约\s+([^\s:：]+)\s*则\s*[:：]\s*(?:#.*)?$/.exec(ls[i]);
    if (cm) {
      changed = true;
      const cbase = cm[1].length; let k = i + 1; const req = []; const mreq = [];
      while (k < ls.length) {
        const l = ls[k]; if (!l.trim()) { k++; continue; }
        if (/^\s*#/.test(l)) { k++; continue; }
        const ind = (l.match(/^\s*/) || [''])[0].length;
        if (ind <= cbase) break;
        const fm = /^\s*场\s+([^\s:：]+)\s*[:：]\s*(\S+)\s*$/.exec(l);
        if (fm) { req.push({ name: fm[1], type: fm[2] }); k++; continue; }
        const sm = /^\s*法\s+([^\s(]+)\s*\((.*)\)\s*[:：]\s*(\S+)\s*$/.exec(l);
        if (!sm) fail('契约 ' + cm[2] + ' 里只能写「场 名：类型」或「法 名(参)：返回」', k + 1);
        mreq.push({ name: sm[1], params: sm[2].replace(/\s+/g, ''), ret: sm[3] }); k++;
      }
      if (!req.length && !mreq.length) fail('契约 ' + cm[2] + ' 没有要求', i + 1);
      contracts.set(cm[2], { fields: req, methods: mreq }); i = k; continue;
    }
    const m = /^(\s*)类\s+([^\s:：]+)(?:\s+遵\s+(.+?))?(?:\s+承\s+([^\s:：]+))?\s*则\s*[:：]\s*(?:#.*)?$/.exec(ls[i]);
    if (!m) { out.push(ls[i]); i++; continue; }
    changed = true;
    const contractNames = (m[3] || '').split(/\s*[,，、]\s*|\s+(?:和|与|并)\s+/).map((x) => x.trim()).filter(Boolean);
    const parentName = m[4] || null;
    for (const cn of contractNames) if (!contracts.has(cn)) fail('类 ' + m[2] + ' 的契约还没定义：' + cn, i + 1);
    if (parentName && !classFields.has(parentName)) fail('类 ' + m[2] + ' 的父类还没定义：' + parentName, i + 1);
    const inherited = parentName ? classFields.get(parentName) : [];
    const inheritedMethods = parentName ? (classMethods.get(parentName) || []) : [];
    const base = m[1].length; let j = i + 1; const fs = []; const methods = [];
    while (j < ls.length) {
      const line = ls[j];
      if (!line.trim()) { j++; continue; }
      if (/^\s*#/.test(line)) { j++; continue; }
      const ind = (line.match(/^\s*/) || [''])[0].length;
      if (ind <= base) break;
      const fm = /^\s*(私\s+)?场\s+([^\s:：]+)\s*[:：]\s*(\S+)\s*$/.exec(line);
      if (fm) { const raw = fm[2]; const isPrivate = Boolean(fm[1]); fs.push({ name: isPrivate ? '__私_' + raw : raw, origName: raw, type: fm[3], private: isPrivate }); j++; continue; }
      const mm = /^\s*(私\s+|虚\s+)?法\s+([^\s(]+)\s*\((.*)\)\s*(?:[:：]\s*([^\s:：]+))?\s*则\s*[:：]\s*$/.exec(line);
      if (!mm) fail('类 ' + m[2] + ' 里只能写「场 名：类型」或「法 名(参)：返回 则：」', j + 1);
      let k = j + 1; let bodyIndent = null;
      while (k < ls.length) {
        const l2 = ls[k]; if (!l2.trim()) { k++; continue; }
        const ind2 = (l2.match(/^\s*/) || [''])[0].length;
        if (ind2 <= ind) break;
        if (bodyIndent === null) bodyIndent = ind2;
        k++;
      }
      const body = ls.slice(j + 1, k).map((l) => {
        if (!l.trim()) return '';
        const lead = (l.match(/^\s*/) || [''])[0].length;
        return ' '.repeat(base + 4 + Math.max(0, lead - (bodyIndent === null ? lead : bodyIndent))) + l.trimStart();
      });
      methods.push({ name: mm[2], origName: mm[2], params: mm[3], ret: mm[4] || null, private: /^私/.test(mm[1] || ''), virtual: /^虚/.test(mm[1] || ''), body });
      j = k;
    }
    if (!fs.length && !inherited.length) fail('类 ' + m[2] + ' 没有场', i + 1);
    const allFields = [...inherited, ...fs];
    if (new Set(allFields.map((f) => f.name)).size !== allFields.length) fail('类 ' + m[2] + ' 的场名重复（含继承）', i + 1);
    const isMixedClass = new Set(allFields.map((f) => f.type)).size > 1;
    if (isMixedClass) for (const f of allFields) mixedFieldNames.add(f.name);
    const privateFields = allFields.filter((f) => f.private);
    for (const f of privateFields) knownPrivateNames.add(f.origName);
    // 私有场只在本类自己的方法里脱糖；子类方法写 此.父私场 会走外部读拦截。
    for (const f of fs.filter((x) => x.private)) for (const me of methods) me.body = me.body.map((l) => l.split('此.' + f.origName).join('此.' + f.name));
    const privateMethods = methods.filter((me) => me.private);
    for (const pm of privateMethods) {
      knownPrivateMethodNames.add(pm.origName);
      pm.name = '__私_' + m[2] + '_' + pm.origName;
    }
    for (const pm of privateMethods) for (const me of methods) me.body = me.body.map((l) => l.split('此.' + pm.origName + '(').join('此.' + pm.name + '('));
    const inheritedVirtuals = parentName ? (classVirtuals.get(parentName) || new Map()) : new Map();
    const virtualMap = new Map(inheritedVirtuals);
    let hasVirtual = inheritedVirtuals.size > 0;
    for (const me of methods) {
      if (me.private) continue;
      const inheritedRec = inheritedVirtuals.get(me.name);
      if (!me.virtual && !inheritedRec) continue;
      if (!me.ret) fail('虚法第一版需要返回类型：' + me.name);
      const norm = String(me.params).replace(/\s+/g, '');
      if (inheritedRec && (inheritedRec.params !== norm || inheritedRec.ret !== me.ret)) fail('虚法重写签名不一致：' + me.name);
      const unique = '__虚_' + m[2] + '_' + me.name;
      me.emitName = unique;
      virtualMap.set(me.name, { uniqueName: unique, params: norm, ret: me.ret, dictType: isMixedClass ? '字典混' : '字典' });
      hasVirtual = true;
    }
    if (hasVirtual && [...virtualMap.values()].some((r) => r.dictType !== (isMixedClass ? '字典混' : '字典'))) fail('虚法：同一个类/继承链上的字段容器类型不能一半纯一半混：' + m[2]);
    const classId = classFields.size + 1;
    if (hasVirtual) for (const [vn, rec] of virtualMap) {
      if (!virtualDispatch.has(vn)) virtualDispatch.set(vn, []);
      if (virtualDispatch.get(vn).some((x) => (x.dictType || '字典') !== rec.dictType)) fail('虚法：同名方法 ' + vn + ' 的实现类字段容器不一致（纯整/混类型混用）');
      virtualDispatch.get(vn).push({ id: classId, uniqueName: rec.uniqueName, params: rec.params, ret: rec.ret, dictType: rec.dictType });
    }
    classVirtuals.set(m[2], virtualMap);
    for (const contractName of contractNames) {
      const c = contracts.get(contractName);
      for (const r of c.fields) {
        const got = allFields.find((f) => f.name === r.name);
        if (!got) fail('类 ' + m[2] + ' 没实现契约 ' + contractName + ' 的场：' + r.name, i + 1);
        if (got.type !== r.type) fail('类 ' + m[2] + ' 的场 ' + r.name + ' 类型是 ' + got.type + '，契约要 ' + r.type, i + 1);
      }
      for (const r of c.methods) {
        const got = [...inheritedMethods, ...methods].find((x) => x.name === r.name);
        if (!got) fail('类 ' + m[2] + ' 没实现契约 ' + contractName + ' 的方法：' + r.name, i + 1);
        if ((got.ret || '') !== r.ret) fail('类 ' + m[2] + ' 的方法 ' + r.name + ' 返回 ' + (got.ret || '空') + '，契约要 ' + r.ret, i + 1);
        if (String(got.params).replace(/\s+/g, '') !== r.params) fail('类 ' + m[2] + ' 的方法 ' + r.name + ' 参数不符契约', i + 1);
      }
    }
    const impl = new Set(parentName ? (classContracts.get(parentName) || []) : []);
    for (const cn of contractNames) impl.add(cn);
    classContracts.set(m[2], impl);
    const params = allFields.map((f) => `${f.name}：${f.type}`).join(', ');
    const dictParts = allFields.map((f) => `${JSON.stringify(f.name)}: ${f.name}`);
    if (hasVirtual) dictParts.push(`"__类号": ${classId}`);
    const dict = '{' + dictParts.join(', ') + '}';
    out.push(`${m[1]}函数 ${m[2]}(${params})：${isMixedClass ? '字典混' : allFields.every((f) => f.type === '浮点') ? '字典浮' : allFields.every((f) => f.type === '文') ? '字典文' : '字典'} 则：`);
    out.push(`${m[1]}    归 ${dict}`);
    for (const me of methods) {
      const rest = me.params.trim();
      out.push(`${m[1]}函数 ${me.emitName || me.name}(此：${isMixedClass ? '字典混' : '字典'}${rest ? ', ' + rest : ''})${me.ret ? '：' + me.ret : ''} 则：`);
      out.push(...me.body);
      out.push('');
    }
    classFields.set(m[2], allFields);
    classMethods.set(m[2], [...inheritedMethods, ...methods.map((x) => ({ name: x.name, params: String(x.params).replace(/\s+/g, ''), ret: x.ret }))]);
    for (const f of allFields) knownFieldTypes.set(f.name, f.type);
    i = j;
  }
  if (virtualDispatch.size) {
    for (const [vn, recs] of virtualDispatch) {
      const first = recs[0];
      const args = first.params ? first.params.split(',').map((s) => s.split(/[:：]/)[0].trim()).filter(Boolean) : [];
      const argsCall = args.length ? ', ' + args.join(', ') : '';
      out.push(`函数 ${vn}(此：${first.dictType || '字典'}${first.params ? ', ' + first.params : ''})：${first.ret} 则：`);
      if (recs.length === 1) out.push(`    归 ${first.uniqueName}(此${argsCall})`);
      else recs.forEach((rec, k) => {
        if (k === 0) out.push(`    若 此.__类号 等于 ${rec.id} 则：`);
        else if (k < recs.length - 1) out.push(`    否则若 此.__类号 等于 ${rec.id} 则：`);
        else out.push('    否则：');
        out.push(`        归 ${rec.uniqueName}(此${argsCall})`);
      });
      out.push('');
    }
  }
  return changed ? out.join('\n') : src;
}
function desugarSelect(src) {
  const lines = String(src).replace(/\r\n?/g, '\n').split('\n');
  const out = []; let i = 0; let changed = false; let seq = 0;
  while (i < lines.length) {
    const m = /^(\s*)择\s+(.+?)\s*则\s*[:：]\s*$/.exec(lines[i]);
    if (!m) { out.push(lines[i]); i++; continue; }
    changed = true;
    const tmp = '__择' + (seq++);
    out.push(`${m[1]}令 ${tmp} 为 ${m[2]}`);
    let j = i + 1; let first = true; let hadDefault = false;
    while (j < lines.length) {
      const line = lines[j];
      if (!line.trim()) { out.push(line); j++; continue; }
      const ind = (line.match(/^\s*/) || [''])[0].length;
      if (ind <= m[1].length) break;
      const cm = /^\s*况\s+(.+?)\s*则\s*[:：]\s*$/.exec(line);
      const dm = /^\s*否则\s*[:：]\s*$/.exec(line);
      if (!cm && !dm) fail('择 里只能写 况 ... 则： 或 否则：');
      if (dm) {
        if (first || hadDefault) fail('择 的 否则 只能放最后');
        hadDefault = true; out.push(`${m[1]}否则：`);
      } else {
        if (hadDefault) fail('择 的 否则 后面不能再有 况');
        out.push(`${m[1]}${first ? '若' : '否则若'} ${tmp} 等于 ${cm[1]} 则：`);
        first = false;
      }
      const hdrInd = (line.match(/^\s*/) || [''])[0].length; j++;
      while (j < lines.length) {
        const l2 = lines[j];
        if (!l2.trim()) { out.push(l2); j++; continue; }
        const i2 = (l2.match(/^\s*/) || [''])[0].length;
        if (i2 <= hdrInd) break;
        out.push(l2); j++;
      }
    }
    if (first) fail('择 没有 况 分支');
    i = j;
  }
  return changed ? desugarSelect(out.join('\n')) : src;
}
function desugarUntil(src) {
  const lines = String(src).replace(/\r\n?/g, '\n').split('\n');
  const out = []; let i = 0; let changed = false;
  while (i < lines.length) {
    const m = /^(\s*)直到\s+(.+?)\s*则\s*[:：]\s*$/.exec(lines[i]);
    if (!m) { out.push(lines[i]); i++; continue; }
    changed = true;
    const base = m[1].length;
    out.push(`${m[1]}当 真 则：`);
    out.push(`${m[1]}    若 ${m[2]} 则：`);
    out.push(`${m[1]}        停`);
    let j = i + 1; let bodyLines = 0;
    while (j < lines.length) {
      const l = lines[j];
      if (!l.trim()) { out.push(l); j++; continue; }
      const ind = (l.match(/^\s*/) || [''])[0].length;
      if (ind <= base) break;
      if (l.trim()) bodyLines++;
      out.push(l); j++;
    }
    if (!bodyLines) fail('直到 没有循环体');
    i = j;
  }
  return changed ? desugarUntil(out.join('\n')) : src;
}
function desugarEnum(src) {
  const lines = String(src).replace(/\r\n?/g, '\n').split('\n');
  const out = []; let i = 0; let changed = false;
  while (i < lines.length) {
    const m = /^(\s*)枚\s+([^\s:：]+)\s+则\s*[:：]\s*$/.exec(lines[i]);
    if (!m) { out.push(lines[i]); i++; continue; }
    changed = true;
    const base = m[1].length; let j = i + 1; const pairs = [];
    while (j < lines.length) {
      const l = lines[j];
      if (!l.trim() || /^\s*#/.test(l)) { j++; continue; }
      const ind = (l.match(/^\s*/) || [''])[0].length;
      if (ind <= base) break;
      const em = /^\s*([^\s:：]+)\s+为\s+(.+?)\s*$/.exec(l);
      if (!em) fail('枚 里只能写「名 为 值」');
      pairs.push([em[1], em[2]]); j++;
    }
    if (!pairs.length) fail('枚 没有值');
    const literal = '{' + pairs.map(([k, v]) => JSON.stringify(k) + ': ' + v).join(', ') + '}';
    out.push(`${m[1]}令 ${m[2]} 为 ${literal}`);
    for (const [k, v] of pairs) knownFieldTypes.set(k, /^\d+$/.test(v) ? '整数' : /^\d+\.\d+$/.test(v) ? '浮点' : /^".*"$/.test(v) ? '文' : '未知');
    i = j;
  }
  return changed ? desugarEnum(out.join('\n')) : src;
}
function parseSource(src) { return new Parser(desugarEnum(desugarUntil(desugarSelect(desugarClasses(src))))).parse(); }

// ── 类型推断与代码生成 ─────────────────────────────────────────────────────────
function typeOf(e, env, funcs) {
  switch (e.t) {
    case 'num': return e.raw.includes('.') ? '浮点' : '整数';
    case 'str': return '文';
    case 'lit': return e.v === null ? '空' : '真伪';
    case 'id': return env.get(e.name) || '未知';
    case 'call': {
      const f = funcs.get(e.name);
      if (!f || !f.retType) return '未知';
      // v1.57：泛型函数返回类型是 T 时，用它的上界契约/原始类型做链式调用的静态检查。
      if (f.typeBounds && f.typeBounds[f.retType]) return f.typeBounds[f.retType];
      return f.retType;
    }
    case 'method': { const f = funcs.get(e.name); return (f && f.retType) || '未知'; }
    case 'member': return knownFieldTypes.get(e.name) || '未知';
    case 'un': return e.op === '!' ? '真伪' : typeOf(e.x, env, funcs);
    case 'bin': {
      if (['==', '!=', '<', '<=', '>', '>=', '&&', '||'].includes(e.op)) return '真伪';
      const a = typeOf(e.l, env, funcs), b = typeOf(e.r, env, funcs);
      if (e.op === '+') {
        if (a === '文' || b === '文') return '文';
        if (a === '浮点' || b === '浮点') return '浮点';
        if (a === '整数' && b === '整数') return '整数';
        return '未知';
      }
      if (e.op === '/') return '浮点';
      if (a === '浮点' || b === '浮点') return '浮点';
      return a === '整数' && b === '整数' ? '整数' : '未知';
    }
    default: return '未知';
  }
}
/** 接口类型变量只能接「实现了该契约的类对象」/ 同为该接口的变量 / 返回该接口的函数。 */
function checkContractValue(expr, cname, env, funcs, line, ctx) {
  if (!knownContracts.has(cname)) return;
  if (expr.t === 'id' && env.get(expr.name) === cname) return;
  const called = expr.t === 'call' && expr.name ? (luaNameBack.get(expr.name) || expr.name) : null;
  if (called && (classContracts.get(called) || new Set()).has(cname)) return;
  if (expr.t === 'id' && ctx && ctx.varClasses) {
    const actualClass = ctx.varClasses.get(expr.name);
    if (actualClass) {
      const cs = classContracts.get(actualClass) || new Set();
      const fit = actualClass === cname || (contractIntersections.has(cname)
        ? contractIntersections.get(cname).every((b) => actualClass === b || cs.has(b))
        : cs.has(cname));
      if (fit) return;
    }
  }
  if (typeOf(expr, env, funcs) === cname) return;
  fail(`契约类型 ${cname} 的变量只能接实现它的类对象（不能用这种表达式）`, line);
}
function hasKind(stmts, kind) {
  for (const s of stmts) {
    if (s.kind === kind) return true;
    if (s.body && hasKind(s.body, kind)) return true;
    if (s.branches && s.branches.some((b) => hasKind(b.body, kind))) return true;
    if (s.elseBody && hasKind(s.elseBody, kind)) return true;
    if (s.catchBody && hasKind(s.catchBody, kind)) return true;
  }
  return false;
}
function quoteString(v, target) {
  let s = String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t');
  if (target === 'php') s = s.replace(/\$/g, '\\$');
  if (target === 'ruby') s = s.replace(/#/g, '\\#');
  const lit = `"${s}"`;
  if (target === 'cpp') return `std::string(${lit})`;
  if (target === 'rust') return `String::from(${lit})`;
  return lit;
}
function litCode(v, target) {
  if (v === null) return ({ python: 'None', ruby: 'nil', lua: 'nil', cpp: 'nullptr', rust: 'None', go: 'nil', swift: 'nil', kotlin: 'null' })[target] || 'null';
  if (typeof v === 'boolean') return (target === 'python') ? (v ? 'True' : 'False') : (v ? 'true' : 'false');
  if (typeof v === 'string') return quoteString(v, target);
  return String(v);
}
function emitExpr(e, env, ctx) {
  const target = ctx.target, funcs = ctx.funcs;
  const type = typeOf(e, env, funcs);
  switch (e.t) {
    case 'num': return { code: target === 'kotlin' && !e.raw.includes('.') ? String(e.v) + 'L' : String(e.v), type };
    case 'str': return { code: quoteString(e.v, target), type };
    case 'lit': return { code: litCode(e.v, target), type };
    case 'id': return { code: target === 'php' ? '$' + e.name : e.name, type };
    case 'call': {
      const args = e.args.map((a) => emitExpr(a, env, ctx).code);
      const cf = funcs.get(e.name);
      if (cf && cf.params) {
        if (e.args.length !== cf.params.length) fail(`函数 ${e.name} 要 ${cf.params.length} 个参数，实际 ${e.args.length} 个`, e.line);
        for (let ai = 0; ai < e.args.length; ai++) {
          const expected = cf.params[ai].type;
          const argNode = e.args[ai];
          const actual = typeOf(argNode, env, funcs);
          if (PRIMITIVE_TYPE_BOUNDS.has(expected)) {
            if (actual && actual !== '未知' && actual !== expected && !(expected === '浮点' && actual === '整数')) {
              fail(`函数 ${e.name} 第 ${ai + 1} 个参数要 ${expected}，实际 ${actual}`, e.line);
            }
          } else if (knownContracts.has(expected) && actual !== expected) {
            let actualClass = null;
            if (argNode.t === 'call') { const cn = luaNameBack.get(argNode.name) || argNode.name; if (classContracts.has(cn)) actualClass = cn; }
            else if (argNode.t === 'id') actualClass = ctx.varClasses?.get(argNode.name) || null;
            if (actualClass) {
              const cs = classContracts.get(actualClass) || new Set();
              const fit = actualClass === expected || (contractIntersections.has(expected)
                ? contractIntersections.get(expected).every((b) => actualClass === b || cs.has(b))
                : cs.has(expected));
              if (!fit) fail(`函数 ${e.name} 第 ${ai + 1} 个参数要 ${expected}，实际 ${actualClass}`, e.line);
            } else if (PRIMITIVE_TYPE_BOUNDS.has(actual) || knownContracts.has(actual)) {
              fail(`函数 ${e.name} 第 ${ai + 1} 个参数要 ${expected}，实际 ${actual}`, e.line);
            }
          }
        }
      }
      if (cf && cf.typeBounds && Object.keys(cf.typeBounds).length) {
        for (const [tp, bound] of Object.entries(cf.typeBounds)) {
          const pi = cf.params.findIndex((pr) => pr.type === tp);
          const arg = pi >= 0 ? e.args[pi] : null;
          if (!arg) continue;
          let actual = null;
          if (arg.t === 'call') { const cn = luaNameBack.get(arg.name) || arg.name; if (classContracts.has(cn)) actual = cn; }
          if (!actual) {
            actual = typeOf(arg, env, funcs);
            // v1.53：令 甲 为 兽(1) 的变量也带类提示；类型推断字典时用提示恢复具体类，才能校验泛型约束。
            if (arg.t === 'id' && /^字典/.test(actual) && ctx.varClasses) actual = ctx.varClasses.get(arg.name) || actual;
          }
          const classSet = classContracts.get(actual) || new Set();
          const ok = actual === bound || (contractIntersections.has(bound)
            ? contractIntersections.get(bound).every((b) => actual === b || classSet.has(b))
            : knownContracts.has(bound) ? classSet.has(bound) : actual === bound);
          if (!ok) fail(`泛型 ${e.name} 的类型参数 ${tp} 要求 ${bound}，实参不满足`, e.line);
        }
      }
      const isClosure = ctx.closureNames && ctx.closureNames.has(e.name);
      let call = `${e.name}(${args.join(', ')})`;
      if (isClosure && target === 'php') call = `$${e.name}(${args.join(', ')})`;
      else if (isClosure && target === 'ruby') call = `${e.name}.call(${args.join(', ')})`;
      else if (isClosure && target === 'java') call = (ctx.genericClosureNames && ctx.genericClosureNames.has(e.name)) ? `${e.name}.apply(${args.join(', ')})` : `${e.name}.applyAsLong(${args.join(', ')})`;
      return { code: target === 'swift' && funcs.has(e.name) ? `(try ${call})` : call, type };
    }
    case 'method': {
      if (knownPrivateMethodNames.has(e.name)) fail('私有法只能在本类方法里调用：' + e.name);
      const objType = typeOf(e.object, env, funcs);
      if (knownContracts.has(objType)) {
        const c = knownContracts.get(objType);
        const origMethod = luaNameBack.get(e.name) || e.name;
        const m = c.methods.find((x) => x.name === origMethod);
        if (!m) fail(`契约 ${objType} 没有方法：${e.name}`, e.line);
        const want = m.params ? m.params.split(',').filter(Boolean).length : 0;
        if (e.args.length !== want) fail(`契约 ${objType}.${e.name} 要 ${want} 个参数，实际 ${e.args.length} 个`, e.line);
        const wantTypes = m.params ? m.params.split(',').filter(Boolean).map((x) => x.split(/[:：]/)[1]?.trim() || '') : [];
        for (let ai = 0; ai < e.args.length; ai++) {
          const expected = wantTypes[ai];
          const argNode = e.args[ai];
          const actual = typeOf(argNode, env, funcs);
          if (PRIMITIVE_TYPE_BOUNDS.has(expected) && actual && actual !== '未知' && actual !== expected) fail(`契约 ${objType}.${e.name} 第 ${ai + 1} 个参数要 ${expected}，实际 ${actual}`, e.line);
          if (knownContracts.has(expected) && actual !== expected) {
            let actualClass = null;
            if (argNode.t === 'call') { const cn = luaNameBack.get(argNode.name) || argNode.name; if (classContracts.has(cn)) actualClass = cn; }
            else if (argNode.t === 'id') actualClass = ctx.varClasses?.get(argNode.name) || null;
            if (actualClass) {
              const cs = classContracts.get(actualClass) || new Set();
              const fit = actualClass === expected || (contractIntersections.has(expected)
                ? contractIntersections.get(expected).every((b) => actualClass === b || cs.has(b))
                : cs.has(expected));
              if (!fit) fail(`契约 ${objType}.${e.name} 第 ${ai + 1} 个参数要 ${expected}，实际 ${actualClass}`, e.line);
            } else if (PRIMITIVE_TYPE_BOUNDS.has(actual) || knownContracts.has(actual)) {
              fail(`契约 ${objType}.${e.name} 第 ${ai + 1} 个参数要 ${expected}，实际 ${actual}`, e.line);
            }
          }
        }
        if (!virtualDispatch.has(origMethod)) fail(`契约 ${objType} 的方法 ${e.name} 还没有运行时虚派发：请用虚法实现`, e.line);
      }
      const obj = emitExpr(e.object, env, ctx).code;
      const args = [target === 'rust' ? `${obj}.clone()` : obj, ...e.args.map((a) => emitExpr(a, env, ctx).code)];
      const call = `${e.name}(${args.join(', ')})`;
      return { code: target === 'swift' && funcs.has(e.name) ? `(try ${call})` : call, type };
    }
    case 'index': {
      const b = emitExpr(e.base, env, ctx).code, i = emitExpr(e.index, env, ctx).code;
      if (target === 'java') return { code: `${b}.get(${i})`, type: '未知' };
      if (target === 'kotlin') return { code: `${b}[(${i}).toInt()]`, type: '未知' };
      if (target === 'lua') return { code: `${b}[(${i}) + 1]`, type: '未知' };
      return { code: `${b}[${i}]`, type: '未知' };
    }
    case 'member': {
      if (knownPrivateNames.has(e.name)) fail('私有场只能在类方法里读：' + e.name);
      const b = emitExpr(e.base, env, ctx).code;
      const k = JSON.stringify(e.name);
      const baseType = typeOf(e.base, env, funcs);
      const contractField = knownContracts.has(baseType) ? knownContracts.get(baseType).fields.find((f) => f.name === e.name) : null;
      if (knownContracts.has(baseType) && !contractField) fail(`契约 ${baseType} 没有场 ${e.name}`, e.line);
      const ft = contractField ? contractField.type : knownFieldTypes.get(e.name);
      const mixedAccess = baseType === '字典混';
      if (mixedAccess && target === 'cpp') {
        // mixed 类的 __类号 来自整数字面量（std::any 里是 int）；业务字段来自 long long 形参。
        const cast = e.name === '__类号' ? 'int' : { 整数: 'long long', 浮点: 'double', 文: 'std::string', 真伪: 'bool' }[ft];
        if (cast) return { code: `std::any_cast<${cast}>(${b}[${k}])`, type: ft };
      }
      if (mixedAccess && target === 'rust') {
        const meth = { 整数: 'i', 浮点: 'f', 文: 's', 真伪: 'b' }[ft];
        if (meth) return { code: `${b}[${k}].${meth}()`, type: ft };
      }
      if (mixedAccess && target === 'swift') {
        const cast = { 整数: 'Int', 浮点: 'Double', 文: 'String', 真伪: 'Bool' }[ft];
        if (cast) return { code: `(${b}[${k}]! as! ${cast})`, type: ft };
      }
      if (mixedAccess && target === 'kotlin') {
        const cast = { 整数: 'Long', 浮点: 'Double', 文: 'String', 真伪: 'Boolean' }[ft];
        if (cast) return { code: `(${b}[${k}] as ${cast})`, type: ft };
      }
      if (target === 'java') return { code: ft === '整数' ? `((Number)${b}.get(${k})).longValue()` : ft === '浮点' ? `((Number)${b}.get(${k})).doubleValue()` : `${b}.get(${k})`, type: '未知' };
      if (target === 'csharp' && ft === '整数') return { code: `Convert.ToInt64(${b}[${k}])`, type: '未知' };
      if (target === 'csharp' && ft === '浮点') return { code: `Convert.ToDouble(${b}[${k}])`, type: '未知' };
      if (target === 'go' && ft === '整数') return { code: `hxInt64(${b}[${k}])`, type: '未知' };
      if (target === 'go' && ft === '浮点') return { code: `hxFloat64(${b}[${k}])`, type: '未知' };
      if (target === 'kotlin') return { code: `${b}[${k}]!!`, type: '未知' };
      if (target === 'swift') return { code: `${b}[${k}]!`, type: '未知' };
      return { code: `${b}[${k}]`, type: '未知' };
    }
    case 'array': {
      const xs = e.items.map((x) => emitExpr(x, env, ctx).code);
      if (target === 'cpp') {
        const ts = [...new Set(e.items.map((x) => typeOf(x, env, funcs)))];
        const et = ts.length === 1 && ts[0] !== '未知' ? typeName('cpp', ts[0]) : 'long long';
        return { code: `std::vector<${et}>{${xs.join(', ')}}`, type: '未知' };
      }
      if (target === 'rust') return { code: `vec![${xs.join(', ')}]`, type: '未知' };
      if (target === 'go') return { code: `[]any{${xs.join(', ')}}`, type: '未知' };
      if (target === 'java') return { code: `java.util.List.of(${xs.join(', ')})`, type: '未知' };
      if (target === 'csharp') return { code: `new[] { ${xs.join(', ')} }`, type: '未知' };
      if (target === 'php') return { code: `[${xs.join(', ')}]`, type: '未知' };
      if (target === 'lua') return { code: `{${xs.join(', ')}}`, type: '未知' };
      if (target === 'kotlin') return { code: `listOf(${xs.join(', ')})`, type: '未知' };
      return { code: `[${xs.join(', ')}]`, type: '未知' };
    }
    case 'dict': {
      const pairs = e.pairs.map(({ k, v }) => ({ k: emitExpr(k, env, ctx).code, v: emitExpr(v, env, ctx).code }));
      if (target === 'php') return { code: `[${pairs.map((x) => `${x.k} => ${x.v}`).join(', ')}]`, type: '未知' };
      if (target === 'ruby') return { code: `{${pairs.map((x) => `${x.k} => ${x.v}`).join(', ')}}`, type: '未知' };
      if (target === 'lua') return { code: `{${pairs.map((x) => `[${x.k}] = ${x.v}`).join(', ')}}`, type: '未知' };
      if (target === 'cpp') {
        const ts = [...new Set(e.pairs.map((x) => typeOf(x.v, env, funcs)))];
        if (ts.length > 1) return { code: `std::map<std::string, std::any>{${pairs.map((x) => `{${x.k}, ${x.v}}`).join(', ')}}`, type: '未知' };
        const vt = ts.length === 1 && ts[0] !== '未知' ? typeName('cpp', ts[0]) : 'std::string';
        return { code: `std::map<std::string, ${vt}>{${pairs.map((x) => `{${x.k}, ${x.v}}`).join(', ')}}`, type: '未知' };
      }
      if (target === 'rust') {
        const ts = e.pairs.map((x) => typeOf(x.v, env, funcs));
        if (new Set(ts).size > 1) {
          const vtag = { 整数: 'I', 浮点: 'F', 文: 'S', 真伪: 'B' };
          return { code: `std::collections::HashMap::from([${pairs.map((x, i) => `(${x.k}, HxAny::${vtag[ts[i]] || 'S'}(${x.v}))`).join(', ')}])`, type: '未知' };
        }
        return { code: `std::collections::HashMap::from([${pairs.map((x) => `(${x.k}, ${x.v})`).join(', ')}])`, type: '未知' };
      }
      if (target === 'go') return { code: `map[string]any{${pairs.map((x) => `${x.k}: ${x.v}`).join(', ')}}`, type: '未知' };
      if (target === 'java') return { code: `java.util.Map.of(${pairs.map((x) => `${x.k}, ${x.v}`).join(', ')})`, type: '未知' };
      if (target === 'csharp') return { code: `new System.Collections.Generic.Dictionary<string, object> { ${pairs.map((x) => `{ ${x.k}, ${x.v} }`).join(', ')} }`, type: '未知' };
      if (target === 'kotlin') return { code: `mapOf(${pairs.map((x) => `${x.k} to ${x.v}`).join(', ')})`, type: '未知' };
      if (target === 'swift') return { code: `[${pairs.map((x) => `${x.k}: ${x.v}`).join(', ')}]`, type: '未知' };
      return { code: `{${pairs.map((x) => `${x.k}: ${x.v}`).join(', ')}}`, type: '未知' };
    }
    case 'un': {
      const x = emitExpr(e.x, env, ctx).code;
      if (e.op === '!') return { code: ((target === 'python' || target === 'lua') ? `(not ${x})` : `(!${x})`), type };
      return { code: `(-${x})`, type };
    }
    case 'bin': {
      const l = emitExpr(e.l, env, ctx).code, r = emitExpr(e.r, env, ctx).code;
      const lt = typeOf(e.l, env, funcs), rt = typeOf(e.r, env, funcs);
      let op = e.op;
      if (e.op === '+') {
        if (type === '文') {
          if (target === 'php') op = '.';
          else if (target === 'lua') op = '..';
          else if (target === 'rust') fail('Rust 目标暂不支持字符串相加（先写成多句输出）', e.line);
          else op = '+';
        }
      } else if (e.op === '!=') { if (target === 'lua') op = '~='; }
      else if (e.op === '&&') { if (target === 'python' || target === 'lua') op = 'and'; }
      else if (e.op === '||') { if (target === 'python' || target === 'lua') op = 'or'; }
      return { code: `(${l} ${op} ${r})`, type };
    }
    default: fail('表达式生成失败');
  }
}
function emitBlock(stmts, level, env, ctx) {
  const out = [];
  for (const s of stmts) out.push(...emitStmt(s, level, env, ctx));
  return out;
}
function emitBlockAgainst(stmts, level, env, ctx, retType) {
  const prev = ctx.returnType;
  ctx.returnType = retType || null;
  try { return emitBlock(stmts, level, new Map(env), ctx); } finally { ctx.returnType = prev; }
}
function emitFunc(f, target, ctx) {
  const p = (lv) => pad(lv);
  const boundMap = f.typeBounds || {};
  if (Object.keys(boundMap).length) {
    // 有界类型参数第一版：把 T 落成它的契约上界（与接口变量/形参走同一套字典表示与虚派发）。
    if (f.typeParams.some((t) => !boundMap[t])) fail('泛型约束第一版：带约束的函数不能同时留无界类型参数', f.line);
    f = { ...f, typeParams: [], typeBounds: {},
      params: f.params.map((pr) => ({ ...pr, type: boundMap[pr.type] || pr.type })),
      retType: boundMap[f.retType] || f.retType };
  }
  const typeParams = f.typeParams || [];
  const isClassTarget = target === 'java' || target === 'csharp';
  const isKotlin = target === 'kotlin';
  const headLevel = isClassTarget ? 1 : 0;
  const bodyLevel = headLevel + 1;
  for (const pr of f.params) {
    if (!pr.type && (STATIC_TARGETS.has(target))) fail(`目标 ${target} 需要函数参数类型：${pr.name}`, f.line);
    if (!pr.type && target === 'ts') pr.type = '未知';
  }
  if (!f.retType && ['rust', 'go', 'java', 'csharp', 'swift', 'kotlin'].includes(target) && hasKind(f.body, 'return')) {
    fail(`目标 ${target} 的函数返回类型要标注（函数 ${f.name}）`, f.line);
  }
  const env = new Map();
  for (const pr of f.params) env.set(pr.name, pr.type || '未知');
  const prevReturn = ctx.returnType;
  ctx.returnType = f.retType || null;
  let body;
  try { body = emitBlock(f.body, bodyLevel, env, ctx); } finally { ctx.returnType = prevReturn; }
  const pn = (pr) => ({ php: '$' + pr.name }[target] || pr.name);
  let sig = '';
  if (target === 'js' || target === 'ts') {
    sig = `${p(headLevel)}function ${f.name}(${f.params.map((pr) => target === 'ts' ? `${pn(pr)}: ${pr.type && pr.type !== '未知' ? typeName(target, pr.type) : 'any'}` : pn(pr)).join(', ')})${target === 'ts' && f.retType ? ': ' + typeName(target, f.retType) : ''} {`;
  } else if (target === 'python') {
    sig = `${p(headLevel)}def ${f.name}(${f.params.map(pn).join(', ')}):`;
  } else if (target === 'cpp') {
    const ret = f.retType ? typeName('cpp', f.retType) : 'auto';
    sig = `${p(headLevel)}${ret} ${f.name}(${f.params.map((pr) => `${typeName('cpp', pr.type)} ${pn(pr)}`).join(', ')}) {`;
  } else if (target === 'rust') {
    const ret = f.retType ? typeName('rust', f.retType) : '()';
    sig = `${p(headLevel)}fn ${f.name}(${f.params.map((pr) => `${pn(pr)}: ${typeName('rust', pr.type)}`).join(', ')}) -> ${ret} {`;
  } else if (target === 'go') {
    const ret = f.retType ? ' ' + typeName('go', f.retType) : '';
    sig = `${p(headLevel)}func ${f.name}(${f.params.map((pr) => `${pn(pr)} ${typeName('go', pr.type)}`).join(', ')})${ret} {`;
  } else if (target === 'java') {
    const ret = f.retType ? typeName('java', f.retType) : 'void';
    sig = `${p(headLevel)}static ${ret} ${f.name}(${f.params.map((pr) => `${typeName('java', pr.type)} ${pn(pr)}`).join(', ')}) {`;
  } else if (target === 'csharp') {
    const ret = f.retType ? typeName('csharp', f.retType) : 'void';
    sig = `${p(headLevel)}static ${ret} ${f.name}(${f.params.map((pr) => `${typeName('csharp', pr.type)} ${pn(pr)}`).join(', ')}) {`;
  } else if (target === 'php') {
    sig = `${p(headLevel)}function ${f.name}(${f.params.map(pn).join(', ')}) {`;
  } else if (target === 'ruby') {
    sig = `${p(headLevel)}def ${f.name}(${f.params.map(pn).join(', ')})`;
  } else if (target === 'lua') {
    sig = `${p(headLevel)}function ${f.name}(${f.params.map(pn).join(', ')})`;
  } else if (target === 'swift') {
    const ret = f.retType ? ` throws -> ${typeName('swift', f.retType)}` : ' throws';
    sig = `${p(headLevel)}func ${f.name}(${f.params.map((pr) => `_ ${pn(pr)}: ${typeName('swift', pr.type)}`).join(', ')})${ret} {`;
  } else if (target === 'kotlin') {
    const ret = f.retType ? `: ${typeName('kotlin', f.retType)}` : '';
    sig = `${p(headLevel)}fun ${f.name}(${f.params.map((pr) => `${pn(pr)}: ${typeName('kotlin', pr.type)}`).join(', ')})${ret} {`;
  }
  if (typeParams.length) {
    const tpl = typeParams.join(', ');
    if (target === 'ts') sig = sig.replace(`function ${f.name}(`, `function ${f.name}<${tpl}>(`);
    else if (target === 'cpp') sig = `template<${typeParams.map((t) => 'typename ' + t).join(', ')}>\n` + sig;
    else if (target === 'rust' || target === 'swift') sig = sig.replace(`${f.name}(`, `${f.name}<${tpl}>(`);
    else if (target === 'go') sig = sig.replace(`func ${f.name}(`, `func ${f.name}[${typeParams.map((t) => t + ' any').join(', ')}](`);
    else if (target === 'java') sig = sig.replace('static ', `static <${tpl}> `);
    else if (target === 'csharp') sig = sig.replace(`${f.name}(`, `${f.name}<${tpl}>(`);
    else if (target === 'kotlin') sig = sig.replace(`fun ${f.name}(`, `fun <${tpl}> ${f.name}(`);
  }
  const out = [sig, ...body];
  if (target === 'python') return out; // 没有 end，缩进已经结束
  if (target === 'ruby' || target === 'lua') { out.push(`${p(headLevel)}end`); return out; }
  out.push(`${p(headLevel)}}`);
  return out;
}
function emitStmt(s, level, env, ctx) {
  const target = ctx.target, p = pad(level);
  const semi = target === 'python' || target === 'ruby' || target === 'lua' ? '' : ';';
  switch (s.kind) {
    case 'closure': {
      const nm = s.name, ps = s.params;
      const pnames = ps.map((x) => x.name).join(', ');
      ctx.closureNames.add(nm);
      const tp = s.typeParams || [];
      if (tp.length) {
        if (target === 'ts') {
          const ta = ps.map((x) => `${x.name}: ${typeName('ts', x.type)}`).join(', ');
          const rt = s.retType ? `: ${typeName('ts', s.retType)}` : '';
          return [`${p}function ${nm}<${tp.join(', ')}>(${ta})${rt} {`, ...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType), `${p}}`];
        }
        if (target === 'cpp') {
          const args = ps.map((x) => `${tp.includes(x.type) ? 'auto' : typeName('cpp', x.type)} ${x.name}`).join(', ');
          const rt = s.retType && !tp.includes(s.retType) ? ` -> ${typeName('cpp', s.retType)}` : '';
          return [`${p}auto ${nm} = [&](${args})${rt} {`, ...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType), `${p}};`];
        }
        if (target === 'rust') {
          const args = ps.map((x) => `${x.name}: ${typeName('rust', x.type)}`).join(', ');
          const rt = s.retType ? ` -> ${typeName('rust', s.retType)}` : '';
          return [`${p}fn ${nm}<${tp.join(', ')}>(${args})${rt} {`, ...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType), `${p}}`];
        }
        if (target === 'go') {
          const goT = (t) => tp.includes(t) ? 'any' : typeName('go', t);
          const args = ps.map((x) => `${x.name} ${goT(x.type)}`).join(', ');
          const rt = s.retType ? ' ' + goT(s.retType) : '';
          return [`${p}${nm} := func(${args})${rt} {`, ...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType), `${p}}`];
        }
        if (target === 'csharp') {
          const csT = (t) => tp.includes(t) ? 'object' : typeName('csharp', t);
          const ts = ps.map((x) => csT(x.type)).concat(s.retType ? [csT(s.retType)] : []).join(', ');
          return [`${p}System.Func<${ts}> ${nm} = (${pnames}) => {`, ...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType), `${p}};`];
        }
        if (target === 'swift') {
          const args = ps.map((x) => `_ ${x.name}: ${typeName('swift', x.type)}`).join(', ');
          const rt = s.retType ? ` -> ${typeName('swift', s.retType)}` : '';
          return [`${p}func ${nm}<${tp.join(', ')}>(${args})${rt} {`, ...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType), `${p}}`];
        }
        if (target === 'kotlin') {
          const args = ps.map((x) => `${x.name}: ${typeName('kotlin', x.type)}`).join(', ');
          const rt = s.retType ? `: ${typeName('kotlin', s.retType)}` : '';
          return [`${p}fun <${tp.join(', ')}> ${nm}(${args})${rt} {`, ...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType), `${p}}`];
        }
        if (target === 'java') {
          if (ps.length === 1) {
            ctx.genericClosureNames = ctx.genericClosureNames || new Set();
            ctx.genericClosureNames.add(nm);
            return [`${p}java.util.function.Function<Object, Object> ${nm} = ${ps[0].name} -> {`, ...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType), `${p}};`];
          }
          fail('闭 的 Java 泛型闭包目前只支持 1 参数');
        }
      }
      if (target === 'java') {
        const ints = ps.every((x) => x.type === '整数') && s.retType === '整数';
        if (ints && ps.length === 1) return [`${p}java.util.function.LongUnaryOperator ${nm} = ${ps[0].name} -> {`, ...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType), `${p}};`];
        if (ints && ps.length === 2) return [`${p}java.util.function.LongBinaryOperator ${nm} = (${ps[0].name}, ${ps[1].name}) -> {`, ...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType), `${p}};`];
        fail('闭 的 Java 后端目前只支持 整数→整数的 1 或 2 参数闭包');
      }
      if (target === 'js' || target === 'ts') return [`${p}function ${nm}(${pnames}) {`, ...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType), `${p}}`];
      if (target === 'python') return [`${p}def ${nm}(${pnames}):`, ...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType)];
      if (target === 'ruby') return [`${p}${nm} = lambda do${ps.length ? ` |${pnames}|` : ''}`, ...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType), `${p}end`];
      if (target === 'lua') return [`${p}local function ${nm}(${pnames})`, ...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType), `${p}end`];
      if (target === 'cpp') {
        const args = ps.map((x) => `${typeName('cpp', x.type)} ${x.name}`).join(', ');
        const rt = s.retType ? ` -> ${typeName('cpp', s.retType)}` : '';
        return [`${p}auto ${nm} = [&](${args})${rt} {`, ...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType), `${p}};`];
      }
      if (target === 'rust') {
        const args = ps.map((x) => `${x.name}: ${typeName('rust', x.type)}`).join(', ');
        const rt = s.retType ? ` -> ${typeName('rust', s.retType)}` : '';
        return [`${p}let ${nm} = |${args}|${rt} {`, ...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType), `${p}};`];
      }
      if (target === 'go') {
        const args = ps.map((x) => `${x.name} ${typeName('go', x.type)}`).join(', ');
        const rt = s.retType ? ' ' + typeName('go', s.retType) : '';
        return [`${p}${nm} := func(${args})${rt} {`, ...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType), `${p}}`];
      }
      if (target === 'csharp') {
        const ts = ps.map((x) => typeName('csharp', x.type)).concat(s.retType ? [typeName('csharp', s.retType)] : []).join(', ');
        return [`${p}System.Func<${ts}> ${nm} = (${pnames}) => {`, ...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType), `${p}};`];
      }
      if (target === 'swift') {
        const args = ps.map((x) => `_ ${x.name}: ${typeName('swift', x.type)}`).join(', ');
        const rt = s.retType ? ` -> ${typeName('swift', s.retType)}` : '';
        return [`${p}func ${nm}(${args})${rt} {`, ...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType), `${p}}`];
      }
      if (target === 'kotlin') {
        const args = ps.map((x) => `${x.name}: ${typeName('kotlin', x.type)}`).join(', ');
        const rt = s.retType ? `: ${typeName('kotlin', s.retType)}` : '';
        return [`${p}fun ${nm}(${args})${rt} {`, ...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType), `${p}}`];
      }
      if (target === 'php') {
        const args = ps.map((x) => '$' + x.name).join(', ');
        const caps = [...env.keys()].filter((k) => k !== nm).map((k) => '&$' + k).join(', ');
        return [`${p}$${nm} = function(${args})${caps ? ` use (${caps})` : ''} {`, ...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType), `${p}};`];
      }
      fail('闭 的目标未知');
    }
    case 'let': {
      if (knownContracts.has(s.type)) checkContractValue(s.expr, s.type, env, ctx.funcs, s.line, ctx);
      const ex = emitExpr(s.expr, env, ctx);
      if (s.type && PRIMITIVE_TYPE_BOUNDS.has(s.type) && ex.type && ex.type !== '未知' && ex.type !== s.type && !(s.type === '浮点' && ex.type === '整数')) {
        fail(`变量 ${s.name} 声明为 ${s.type}，不能初始化为 ${ex.type}`, s.line);
      }
      const declType = s.type || ex.type;
      env.set(s.name, declType || '未知');
      if (ctx.varClasses && s.expr.t === 'call') {
        const cname = luaNameBack.get(s.expr.name) || s.expr.name;
        if (classContracts.has(cname)) ctx.varClasses.set(s.name, cname);
      } else if (ctx.varClasses && s.expr.t === 'id' && ctx.varClasses.has(s.expr.name)) {
        ctx.varClasses.set(s.name, ctx.varClasses.get(s.expr.name));
      }
      const tn = s.type ? typeName(target, s.type) : null;
      const name = target === 'php' ? '$' + s.name : s.name;
      if (target === 'js' || target === 'ts') return [`${p}let ${name}${target === 'ts' && s.type ? ': ' + typeName('ts', s.type) : ''} = ${ex.code};`];
      if (target === 'python') return [`${p}${name} = ${ex.code}`];
      if (target === 'php') return [`${p}${name} = ${ex.code};`];
      if (target === 'ruby') return [`${p}${name} = ${ex.code}`];
      if (target === 'lua') return [`${p}local ${name} = ${ex.code}`];
      if (target === 'cpp') return [`${p}${tn ? tn + ' ' : 'auto '}${name} = ${ex.code};`];
      if (target === 'rust') return [`${p}let mut ${name}${s.type ? ': ' + typeName('rust', s.type) : ''} = ${ex.code};`];
      if (target === 'go') {
        const gtn = tn || (ex.type && ex.type !== '未知' ? typeName('go', ex.type) : null);
        return [`${p}var ${name}${gtn ? ' ' + gtn : ''} = ${ex.code}`];
      }
      if (target === 'java') return [`${p}${tn ? tn + ' ' : 'var '}${name} = ${ex.code};`];
      if (target === 'csharp') return [`${p}${tn ? tn + ' ' : 'var '}${name} = ${ex.code};`];
      if (target === 'swift') return [`${p}var ${name}${tn ? ': ' + tn : ''} = ${ex.code}`];
      if (target === 'kotlin') return [`${p}var ${name}${tn ? ': ' + tn : ''} = ${ex.code}`];
      fail('未知目标');
    }
    case 'set': {
      const declared = env.get(s.name);
      if (knownContracts.has(declared)) checkContractValue(s.expr, declared, env, ctx.funcs, s.line, ctx);
      const ex = emitExpr(s.expr, env, ctx);
      if (PRIMITIVE_TYPE_BOUNDS.has(declared) && ex.type && ex.type !== '未知' && ex.type !== declared && !(declared === '浮点' && ex.type === '整数')) {
        fail(`变量 ${s.name} 是 ${declared}，不能置为 ${ex.type}`, s.line);
      }
      if (ctx.varClasses) {
        let hint = null;
        if (s.expr.t === 'call') {
          const cname = luaNameBack.get(s.expr.name) || s.expr.name;
          if (classContracts.has(cname)) hint = cname;
        } else if (s.expr.t === 'id') hint = ctx.varClasses.get(s.expr.name) || null;
        if (hint) ctx.varClasses.set(s.name, hint); else ctx.varClasses.delete(s.name);
      }
      if (!env.has(s.name) && ex.type) env.set(s.name, ex.type);
      const name = target === 'php' ? '$' + s.name : s.name;
      return [`${p}${name} = ${ex.code}${semi}`];
    }
    case 'print': {
      const ex = emitExpr(s.expr, env, ctx);
      if (target === 'js' || target === 'ts') return [`${p}console.log(${ex.code});`];
      if (target === 'python') return [`${p}print(${ex.code})`];
      if (target === 'cpp') return [`${p}std::cout << ${ex.code} << std::endl;`];
      if (target === 'rust') return [`${p}println!("{}", ${ex.code});`];
      if (target === 'go') return [`${p}fmt.Println(${ex.code})`];
      if (target === 'java') return [`${p}System.out.println(${ex.code});`];
      if (target === 'csharp') return [`${p}Console.WriteLine(${ex.code});`];
      if (target === 'php') return [`${p}echo hx_s(${ex.code}), "\\n";`];
      if (target === 'ruby') return [`${p}puts ${ex.code}`];
      if (target === 'lua') return [`${p}print(${ex.code})`];
      if (target === 'swift') return [`${p}print(${ex.code})`];
      if (target === 'kotlin') return [`${p}println(${ex.code})`];
      fail('未知目标');
    }
    case 'return': {
      const ex = emitExpr(s.expr, env, ctx);
      if (ctx.returnType && PRIMITIVE_TYPE_BOUNDS.has(ctx.returnType) && ex.type && ex.type !== '未知' && ex.type !== ctx.returnType && !(ctx.returnType === '浮点' && ex.type === '整数')) {
        fail(`返回类型是 ${ctx.returnType}，不能归 ${ex.type}`, s.line);
      }
      if (ctx.returnType && knownContracts.has(ctx.returnType)) checkContractValue(s.expr, ctx.returnType, env, ctx.funcs, s.line, ctx);
      return [`${p}return ${ex.code}${semi}`];
    }
    case 'break': return [`${p}break${semi}`];
    case 'continue': {
      if (target === 'ruby') return [`${p}next`];
      if (target === 'lua') return [`${p}goto ${ctx.luaContinueLabel || '__hx_continue_missing'}`];
      return [`${p}continue${semi}`];
    }
    case 'throw': {
      const e = emitExpr(s.expr, env, ctx).code;
      if (target === 'js' || target === 'ts') return [`${p}throw new Error(${e});`];
      if (target === 'python') return [`${p}raise Exception(${e})`];
      if (target === 'cpp') return [`${p}throw std::runtime_error(${e});`];
      if (target === 'rust') return [`${p}panic!("{}", ${e});`];
      if (target === 'go') return [`${p}panic(${e})`];
      if (target === 'java') return [`${p}throw new RuntimeException(String.valueOf(${e}));`];
      if (target === 'csharp') return [`${p}throw new Exception(Convert.ToString(${e}));`];
      if (target === 'php') return [`${p}throw new Exception((string)(${e}));`];
      if (target === 'ruby') return [`${p}raise ${e}.to_s`];
      if (target === 'lua') return [`${p}error(${e})`];
      if (target === 'swift') return [`${p}throw __HxError(message: String(describing: ${e}))`];
      if (target === 'kotlin') return [`${p}throw RuntimeException(${e}.toString())`];
      fail('抛的目标未知');
    }
    case 'try': {
      const c = s.catchName;
      const cname = target === 'php' ? '$' + c : c;
      if (target === 'js' || target === 'ts') return [`${p}try {`, ...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType), `${p}} catch (${cname}) {`, ...emitBlockAgainst(s.catchBody, level + 1, env, ctx), `${p}}`];
      if (target === 'python') return [`${p}try:`, ...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType), `${p}except Exception as ${cname}:`, ...emitBlockAgainst(s.catchBody, level + 1, env, ctx)];
      if (target === 'ruby') return [`${p}begin`, ...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType), `${p}rescue => ${cname}`, ...emitBlockAgainst(s.catchBody, level + 1, env, ctx), `${p}end`];
      if (target === 'lua') return [`${p}local __hx_ok, __hx_err = pcall(function()`, ...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType), `${p}end)`, `${p}if not __hx_ok then`, `${p}    local ${cname} = __hx_err`, ...emitBlockAgainst(s.catchBody, level + 2, env, ctx), `${p}end`];
      if (target === 'cpp') return [`${p}try {`, ...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType), `${p}} catch (const std::exception& ${cname}) {`, ...emitBlockAgainst(s.catchBody, level + 1, env, ctx), `${p}}`];
      if (target === 'java' || target === 'csharp' || target === 'kotlin') return [`${p}try {`, ...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType), `${p}} catch (${target === 'kotlin' ? `${cname}: Exception` : `Exception ${cname}`}) {`, ...emitBlockAgainst(s.catchBody, level + 1, env, ctx), `${p}}`];
      if (target === 'php') return [`${p}try {`, ...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType), `${p}} catch (Exception ${cname}) {`, ...emitBlockAgainst(s.catchBody, level + 1, env, ctx), `${p}}`];
      if (target === 'swift') return [`${p}do {`, ...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType), `${p}} catch let ${cname} {`, ...emitBlockAgainst(s.catchBody, level + 1, env, ctx), `${p}}`];
      if (target === 'go') return [`${p}func() {`, `${p}    defer func() {`, `${p}        if ${cname} := recover(); ${cname} != nil {`, ...emitBlockAgainst(s.catchBody, level + 3, env, ctx), `${p}        }`, `${p}    }()`, ...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType), `${p}}()`];
      if (target === 'rust') return [`${p}let __hx_try = std::panic::catch_unwind(|| {`, ...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType), `${p}});`, `${p}if let Err(${cname}) = __hx_try {`, ...emitBlockAgainst(s.catchBody, level + 1, env, ctx), `${p}}`];
      fail('试 的目标未知');
    }
    case 'if': {
      const out = [];
      const branches = s.branches;
      const brace = !['python', 'ruby', 'lua'].includes(target);
      for (let k = 0; k < branches.length; k++) {
        const c = emitExpr(branches[k].cond, env, ctx).code;
        const head = k === 0
          ? (target === 'python' ? `if ${c}:` : target === 'ruby' ? `if ${c}` : target === 'lua' ? `if ${c} then` : target === 'go' ? `if ${c} {` : `if (${c}) {`)
          : (target === 'python' ? `elif ${c}:` : target === 'ruby' ? `elsif ${c}` : target === 'lua' ? `elseif ${c} then` : target === 'go' ? `} else if ${c} {` : `} else if (${c}) {`);
        out.push(`${p}${head}${target === 'python' || target === 'ruby' ? '' : ''}`);
        out.push(...emitBlockAgainst(branches[k].body, level + 1, env, ctx));
        if (!brace && k < branches.length - 1) { /* naturally continue */ }
      }
      if (s.elseBody) {
        const head = target === 'python' ? 'else:' : target === 'ruby' ? 'else' : target === 'lua' ? 'else' : target === 'go' ? '} else {' : '} else {';
        if (target === 'go' || target === 'js' || target === 'ts' || target === 'cpp' || target === 'rust' || target === 'java' || target === 'csharp' || target === 'php' || target === 'swift' || target === 'kotlin') {
          // 上一分支已闭合在本 should 里；为了干净，重写：见下方统一收口
        }
        out.push(`${p}${head}`);
        out.push(...emitBlockAgainst(s.elseBody, level + 1, env, ctx));
      }
      if (target === 'python' || target === 'ruby' || target === 'lua') {
        if (target !== 'python') out.push(`${p}end`);
      } else {
        out.push(`${p}}`);
      }
      // 注意：上面的 else 分支在 brace 目标会多出一个闭合；用规范化重建避免。
      if (brace) return emitIfBrace(s, level, env, ctx);
      return out;
    }
    case 'while': {
      const c = emitExpr(s.cond, env, ctx).code;
      const out = [];
      const luaLabel = target === 'lua' ? '__hx_continue_' + (ctx.luaLoopSeq = (ctx.luaLoopSeq || 0) + 1) : null;
      const prevLua = ctx.luaContinueLabel;
      if (target === 'python') out.push(`${p}while ${c}:`);
      else if (target === 'ruby') out.push(`${p}while ${c}`);
      else if (target === 'lua') out.push(`${p}while ${c} do`);
      else if (target === 'go') out.push(`${p}for ${c} {`);
      else out.push(`${p}while (${c}) {`);
      if (luaLabel) ctx.luaContinueLabel = luaLabel;
      out.push(...emitBlockAgainst(s.body, level + 1, env, ctx, s.retType));
      if (luaLabel) { ctx.luaContinueLabel = prevLua; out.push(`${p}::${luaLabel}::`); }
      if (target === 'ruby' || target === 'lua') out.push(`${p}end`);
      else if (target !== 'python') out.push(`${p}}`);
      return out;
    }
    case 'for': {
      const start = emitExpr(s.start, env, ctx).code, end = emitExpr(s.end, env, ctx).code, step = emitExpr(s.step, env, ctx).code;
      const name = target === 'php' ? '$' + s.name : s.name;
      const env2 = new Map(env); env2.set(s.name, '整数');
      const one = s.step.t === 'num' && Number(s.step.v) === 1;
      const out = [];
      if (target === 'js' || target === 'ts') {
        out.push(`${p}for (let ${name} = ${start}; ${name} < ${end}; ${name} += ${step}) {`);
        out.push(...emitBlock(s.body, level + 1, env2, ctx)); out.push(`${p}}`);
      } else if (target === 'cpp') {
        out.push(`${p}for (auto ${name} = ${start}; ${name} < ${end}; ${name} += ${step}) {`);
        out.push(...emitBlock(s.body, level + 1, env2, ctx)); out.push(`${p}}`);
      } else if (target === 'java' || target === 'csharp') {
        out.push(`${p}for (var ${name} = ${start}; ${name} < ${end}; ${name} += ${step}) {`);
        out.push(...emitBlock(s.body, level + 1, env2, ctx)); out.push(`${p}}`);
      } else if (target === 'go') {
        out.push(`${p}for ${name} := ${start}; ${name} < ${end}; ${name} += ${step} {`);
        out.push(...emitBlock(s.body, level + 1, env2, ctx)); out.push(`${p}}`);
      } else if (target === 'php') {
        out.push(`${p}for (${name} = ${start}; ${name} < ${end}; ${name} += ${step}) {`);
        out.push(...emitBlock(s.body, level + 1, env2, ctx)); out.push(`${p}}`);
      } else if (target === 'python') {
        out.push(`${p}for ${name} in range(${start}, ${end}, ${step}):`);
        out.push(...emitBlock(s.body, level + 1, env2, ctx));
      } else if (target === 'ruby') {
        out.push(`${p}${name} = ${start}`);
        out.push(`${p}while ${name} < ${end}`);
        out.push(...emitBlock(s.body, level + 1, env2, ctx));
        out.push(`${p}    ${name} += ${step}`);
        out.push(`${p}end`);
      } else if (target === 'lua') {
        const label = '__hx_continue_' + (ctx.luaLoopSeq = (ctx.luaLoopSeq || 0) + 1);
        const prevLua = ctx.luaContinueLabel;
        ctx.luaContinueLabel = label;
        if (one) {
          out.push(`${p}for ${name} = ${start}, (${end}) - 1 do`);
          out.push(...emitBlock(s.body, level + 1, env2, ctx));
          ctx.luaContinueLabel = prevLua;
          out.push(`${p}::${label}::`); out.push(`${p}end`);
        } else {
          out.push(`${p}local ${name} = ${start}`);
          out.push(`${p}while ${name} < ${end} do`);
          out.push(...emitBlock(s.body, level + 1, env2, ctx));
          ctx.luaContinueLabel = prevLua;
          out.push(`${p}::${label}::`);
          out.push(`${p}    ${name} = ${name} + ${step}`);
          out.push(`${p}end`);
        }
      } else if (target === 'swift') {
        if (one) {
          out.push(`${p}for ${name} in (${start})..<(${end}) {`);
          out.push(...emitBlock(s.body, level + 1, env2, ctx)); out.push(`${p}}`);
        } else {
          out.push(`${p}var ${name} = ${start}`);
          out.push(`${p}while ${name} < ${end} {`);
          out.push(...emitBlock(s.body, level + 1, env2, ctx));
          out.push(`${p}    ${name} += ${step}`);
          out.push(`${p}}`);
        }
      } else if (target === 'kotlin') {
        out.push(`${p}for (${name} in (${start}) until (${end}) step (${step})) {`);
        out.push(...emitBlock(s.body, level + 1, env2, ctx)); out.push(`${p}}`);
      } else if (target === 'rust') {
        if (one) {
          out.push(`${p}for ${name} in (${start})..(${end}) {`);
          out.push(...emitBlock(s.body, level + 1, env2, ctx)); out.push(`${p}}`);
        } else {
          out.push(`${p}let mut ${name} = ${start};`);
          out.push(`${p}while ${name} < ${end} {`);
          out.push(...emitBlock(s.body, level + 1, env2, ctx));
          out.push(`${p}    ${name} += ${step};`);
          out.push(`${p}}`);
        }
      } else fail('未知目标');
      return out;
    }
    case 'func': fail('函数定义只能在最外层（代码生成阶段）', s.line);
    default: fail('不认识的语句');
  }
}
function emitIfBrace(s, level, env, ctx) {
  const target = ctx.target, p = pad(level), out = [];
  s.branches.forEach((br, k) => {
    const c = emitExpr(br.cond, env, ctx).code;
    const head = k === 0 ? `if (${c}) {` : `} else if (${c}) {`;
    if (target === 'go') out.push(`${p}${k === 0 ? `if ${c} {` : `} else if ${c} {`}`);
    else out.push(`${p}${head}`);
    out.push(...emitBlockAgainst(br.body, level + 1, env, ctx));
  });
  if (s.elseBody) {
    if (target === 'go') out.push(`${p}} else {`); else out.push(`${p}} else {`);
    out.push(...emitBlockAgainst(s.elseBody, level + 1, env, ctx));
  }
  out.push(`${p}}`);
  return out;
}
function luaAsciiNames(ast) {
  // Lua 5.4 identifiers are ASCII names; Unicode Chinese names need a stable alias.
  const map = new Map();
  const alias = (n) => {
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(n)) return n;
    if (!map.has(n)) map.set(n, 'v' + String(map.size + 1).padStart(3, '0'));
    return map.get(n);
  };
  (function walk(x) {
    if (Array.isArray(x)) { for (const y of x) walk(y); return; }
    if (!x || typeof x !== 'object') return;
    if (typeof x.name === 'string' && x.t !== 'member') x.name = alias(x.name);
    if (typeof x.catchName === 'string') x.catchName = alias(x.catchName);
    for (const [k, v] of Object.entries(x)) if (k !== 'name') walk(v);
  })(ast);
  luaNameBack = new Map([...map].map(([k, v]) => [v, k]));
  return ast;
}
function emitProgram(target, ast) {
  if (!TARGETS[target]) fail('未知目标：' + target);
  if (target === 'lua') ast = luaAsciiNames(JSON.parse(JSON.stringify(ast)));
  else luaNameBack = new Map();
  const funcs = new Map();
  for (const s of ast) {
    if (s.kind === 'func') {
      if (funcs.has(s.name)) fail('函数名重复：' + s.name, s.line);
      funcs.set(s.name, s);
    }
  }
  const ctx = { target, funcs, closureNames: new Set(), varClasses: new Map() };
  const top = ast.filter((s) => s.kind !== 'func');
  const isClass = target === 'java' || target === 'csharp';
  const topLevel = isClass ? 2 : (['cpp', 'rust', 'go', 'kotlin'].includes(target) ? 1 : 0);
  const env = new Map();
  const mainLines = emitBlock(top, topLevel, env, ctx);
  const funcLines = [];
  for (const f of funcs.values()) funcLines.push(...emitFunc(f, target, ctx));
  const hasPrint = hasKind(ast, 'print');
  if (target === 'js' || target === 'ts') return [...funcLines, ...mainLines].join('\n') + '\n';
  if (target === 'python') return [...funcLines, ...mainLines].join('\n') + '\n';
  if (target === 'ruby' || target === 'lua') return [...funcLines, ...mainLines].join('\n') + '\n';
  if (target === 'php') {
    const helper = [
      '<?php',
      'function hx_s($v) {',
      '    if (is_bool($v)) return $v ? "true" : "false";',
      '    if ($v === null) return "null";',
      '    return (string)$v;',
      '}',
    ];
    return [...helper, ...funcLines, ...mainLines].join('\n') + '\n';
  }
  if (target === 'swift') return ['struct __HxError: Error { let message: String }', ...funcLines, ...mainLines].join('\n') + '\n';
  if (target === 'kotlin') {
    const out = [...funcLines, 'fun main() {', '    System.setOut(java.io.PrintStream(java.io.FileOutputStream(java.io.FileDescriptor.out), true, "UTF-8"))', ...mainLines, '}'];
    return out.join('\n') + '\n';
  }
  if (target === 'cpp') {
    // 虚派发函数由 desugar 追加在普通函数之后；C++ 前向调用需要先声明，才能从接口类型形参里叫它。
    const dispatchProtos = [...virtualDispatch.keys()].map((name) => funcs.get(name)).filter(Boolean)
      .map((f) => `${typeName('cpp', f.retType)} ${f.name}(${f.params.map((pr) => `${typeName('cpp', pr.type)} ${pr.name}`).join(', ')});`);
    const out = ['#include <iostream>', '#include <string>', '#include <vector>', '#include <map>', '#include <any>', '#include <stdexcept>', 'using namespace std;', ...dispatchProtos, '', ...funcLines, '', 'int main() {', ...mainLines, '    return 0;', '}'];
    return out.join('\n') + '\n';
  }
  if (target === 'rust') {
    const mixedPrelude = [
      '#[allow(dead_code)]', '#[derive(Clone)]',
      'enum HxAny { I(i64), F(f64), S(String), B(bool) }',
      '#[allow(dead_code)]',
      'impl HxAny {',
      '    fn i(&self) -> i64 { if let HxAny::I(v) = self { *v } else { 0 } }',
      '    fn f(&self) -> f64 { if let HxAny::F(v) = self { *v } else { 0.0 } }',
      '    fn s(&self) -> String { if let HxAny::S(v) = self { v.clone() } else { String::new() } }',
      '    fn b(&self) -> bool { if let HxAny::B(v) = self { *v } else { false } }',
      '}', '',
    ];
    const needsMixed = funcLines.concat(mainLines).some((l) => l.includes('HxAny'));
    const out = [...(needsMixed ? mixedPrelude : []), ...funcLines, '', 'fn main() {', ...mainLines, '}'];
    return out.join('\n') + '\n';
  }
  if (target === 'go') {
    const out = ['package main', '', ...(hasPrint ? ['import "fmt"', ''] : []), 'func hxInt64(v any) int64 { switch x := v.(type) { case int64: return x; case int: return int64(x); case float64: return int64(x); default: return 0 } }', 'func hxFloat64(v any) float64 { switch x := v.(type) { case float64: return x; case int64: return float64(x); case int: return float64(x); default: return 0 } }', '', ...funcLines, '', 'func main() {', ...mainLines, '}'];
    return out.join('\n') + '\n';
  }
  if (target === 'java') {
    const out = ['class Main {', '', ...funcLines, '', '    public static void main(String[] args) throws Exception {', '        System.setOut(new java.io.PrintStream(new java.io.FileOutputStream(java.io.FileDescriptor.out), true, "UTF-8"));', ...mainLines, '    }', '}'];
    return out.join('\n') + '\n';
  }
  if (target === 'csharp') {
    const out = ['using System;', '', 'class Program {', ...funcLines, '', '    static void Main(string[] args) {', ...mainLines, '    }', '}'];
    return out.join('\n') + '\n';
  }
  fail('未知目标');
}
// 编译缓存：transpile 是 src×target → 源文本的纯函数结果，缓存成品字符串（不缓存 AST/全局语义态，避免跨源串味）。
// 只做有界 LRU；默认 transpileAll 冷路径仍是一次 parse → 13 emit，热路径不做 parse。
const TRANSPILE_CACHE_MAX = 520;
const transpileCache = new Map();
let transpileCacheHits = 0, transpileCacheMisses = 0;
const transpileCacheKey = (src, target) => target + '\u0000' + src;
function cacheGetTranspile(key) {
  if (!transpileCache.has(key)) return undefined;
  const v = transpileCache.get(key);
  transpileCache.delete(key); transpileCache.set(key, v); // LRU touch
  transpileCacheHits++;
  return v;
}
function cacheSetTranspile(key, out) {
  transpileCacheMisses++;
  transpileCache.set(key, out);
  while (transpileCache.size > TRANSPILE_CACHE_MAX) transpileCache.delete(transpileCache.keys().next().value);
}
function clearTranspileCache() { transpileCache.clear(); transpileCacheHits = 0; transpileCacheMisses = 0; }
function transpileCacheStats() { return { size: transpileCache.size, max: TRANSPILE_CACHE_MAX, hits: transpileCacheHits, misses: transpileCacheMisses }; }
function transpile(src, target) {
  const ck = transpileCacheKey(src, target);
  const hit = cacheGetTranspile(ck);
  if (hit !== undefined) return hit;
  const out = emitProgram(target, parseSource(src));
  cacheSetTranspile(ck, out);
  return out;
}
// 调度优化：13 个目标共用一份 AST，避免每个目标重复 parseSource（输出须与逐目标 transpile 完全一致）。
function transpileAll(src, targets = targetList()) {
  const out = {};
  const miss = [];
  for (const t of targets) {
    const hit = cacheGetTranspile(transpileCacheKey(src, t));
    if (hit !== undefined) out[t] = hit; else miss.push(t);
  }
  if (miss.length) {
    const ast = parseSource(src);
    for (const t of miss) { const o = emitProgram(t, ast); out[t] = o; cacheSetTranspile(transpileCacheKey(src, t), o); }
  }
  return out;
}
// 导入的最小实现：编译期把本地 .hx 模块展开进来（不是跨语言包管理器）；导出 只是标记，去掉后照常编译。
function expandImports(src, baseDir, stack = []) {
  const out = [];
  const aliases = [];
  const aliasConsts = [];
  const hiddenAliases = [];
  const hiddenPlain = [];
  const aliasSeen = new Set();
  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const line of String(src).replace(/\r/g, '').split('\n')) {
    const m = /^\s*导入\s+["']([^"']+)["'](?:\s+为\s+([^\s#]+))?(?:\s+版本\s+([^\s#]+))?\s*(?:#.*)?$/.exec(line);
    if (m) {
      let p = path.resolve(baseDir, m[1]);
      let pkgMeta = null;
      if (fs.existsSync(p) && fs.statSync(p).isDirectory()) {
        const manifest = path.join(p, '包.json');
        if (fs.existsSync(manifest)) {
          let meta;
          try { meta = JSON.parse(fs.readFileSync(manifest, 'utf8').replace(/^\uFEFF/, '')); } catch { fail('包.json 不是合法 JSON：' + m[1]); }
          pkgMeta = meta;
          if (meta.入口) {
            const entryFromManifest = path.resolve(p, String(meta.入口));
            if (!entryFromManifest.startsWith(p + path.sep)) fail('包.json 的入口不能出包目录：' + m[1]);
            if (!fs.existsSync(entryFromManifest)) fail('包.json 的入口不存在：' + m[1] + ' → ' + meta.入口);
            p = entryFromManifest;
          }
        }
      }
      if (fs.existsSync(p) && fs.statSync(p).isDirectory()) {
        const entry = ['index.hx', '包.hx'].map((n) => path.join(p, n)).find((q) => fs.existsSync(q));
        if (!entry) fail('包目录缺入口（index.hx 或 包.hx）：' + m[1]);
        p = entry;
      }
      if (stack.includes(p)) fail('循环导入：' + m[1]);
      if (!fs.existsSync(p)) fail('导入文件不存在：' + m[1]);
      if (m[3]) {
        if (!pkgMeta) fail('版本约束只用于有 包.json 的目录包：' + m[1]);
        if (!pkgMeta.版本) fail('包.json 没写 版本，不能核对：' + m[1]);
        if (!satisfiesVersion(pkgMeta.版本, m[3])) fail(`包 ${m[1]} 版本 ${pkgMeta.版本} 不满足要求 ${m[3]}`);
        // v1.50 可选锁文件：同目录有 依赖锁.json 时，所有带 版本 约束的导入都必须锁到当前实际版本。
        const lockFile = path.join(baseDir, '依赖锁.json');
        if (fs.existsSync(lockFile)) {
          let lockObj;
          try { lockObj = JSON.parse(fs.readFileSync(lockFile, 'utf8').replace(/^\uFEFF/, '')); } catch { fail('依赖锁.json 不是合法 JSON'); }
          if (!lockObj || typeof lockObj !== 'object' || Array.isArray(lockObj)) fail('依赖锁.json 必须是 模块→版本 的对象');
          if (!Object.prototype.hasOwnProperty.call(lockObj, m[1])) fail('依赖锁.json 没有锁 ' + m[1] + ' 的版本');
          const locked = String(lockObj[m[1]] || '');
          if (!locked) fail('依赖锁.json 的 ' + m[1] + ' 版本为空');
          if (locked !== pkgMeta.版本) fail(`依赖锁.json 锁 ${m[1]}@${locked}，实际包版本是 ${pkgMeta.版本}`);
          if (!satisfiesVersion(locked, m[3])) fail(`依赖锁.json 的 ${locked} 不满足 ${m[3]}`);
        }
      }
      const raw = fs.readFileSync(p, 'utf8');
      const visibilityLines = raw.replace(/\r/g, '').split('\n');
      const exportedTop = [], declaredTop = [];
      for (const vl of visibilityLines) {
        const xe = /^\s*导出\s+(?:函数|类)\s+([^\s(：:]+)/.exec(vl);
        const xd = /^\s*(?:导出\s+)?(?:函数|类)\s+([^\s(：:]+)/.exec(vl);
        if (xe) exportedTop.push(xe[1]);
        if (xd) declaredTop.push(xd[1]);
      }
      const hiddenTop = [...new Set(declaredTop)].filter((n) => !exportedTop.includes(n));
      let hp = 2166136261; for (let ci = 0; ci < p.length; ci++) { hp ^= p.charCodeAt(ci); hp = Math.imul(hp, 16777619); }
      const hiddenPrefix = '__私' + (hp >>> 0).toString(36) + '_';
      const hidePlain = (text) => {
        for (const hn of hiddenTop) text = text.replace(new RegExp('(?<![\\w\\u4e00-\\u9fff.])' + escapeRe(hn) + '(?![\\w\\u4e00-\\u9fff])', 'g'), hiddenPrefix + hn);
        return text;
      };
      if (hiddenTop.length) hiddenPlain.push({ names: hiddenTop, source: m[1], alias: m[2] || null });
      let imported;
      if (m[2]) {
        if (aliasSeen.has(m[2])) fail('模块别名重复：' + m[2]);
        aliasSeen.add(m[2]);
        const consts = [];
        const kept = [];
        for (const l of raw.replace(/\r/g, '').split('\n')) {
          const cm = /^\s*导出\s+令\s+([^\s:：=]+)\s*(?:[:：][^=]*)?\s*为\s+(.+?)\s*$/.exec(l);
          if (cm) { consts.push({ name: cm[1], expr: cm[2].trim() }); } else kept.push(l);
        }
        imported = expandImports(kept.join('\n'), path.dirname(p), [...stack, p]);
        imported = hidePlain(imported);
        const names = [];
        const declared = [];
        for (const l of raw.replace(/\r/g, '').split('\n')) {
          const em = /^\s*导出\s+(?:函数|类)\s+([^\s(：:]+)/.exec(l);
          if (em) names.push(em[1]);
          const dm = /^\s*(?:导出\s+)?(?:函数|类)\s+([^\s(：:]+)/.exec(l);
          if (dm) declared.push(dm[1]);
        }
        for (const n of new Set(declared)) if (!names.includes(n)) hiddenAliases.push({ alias: m[2], name: n, source: m[1] });
        for (const n of names) imported = imported.replace(new RegExp('(?<![\\w\\u4e00-\\u9fff])' + escapeRe(n) + '(?![\\w\\u4e00-\\u9fff])', 'g'), m[2] + '__' + n);
        for (const c of consts) {
          imported = imported.replace(new RegExp('(?<![\\w\\u4e00-\\u9fff])' + escapeRe(c.name) + '(?![\\w\\u4e00-\\u9fff])', 'g'), '(' + c.expr + ')');
          aliasConsts.push({ alias: m[2], name: c.name, expr: c.expr });
        }
        aliases.push({ alias: m[2], names });
      } else imported = hidePlain(expandImports(raw, path.dirname(p), [...stack, p]));
      out.push(imported);
      continue;
    }
    out.push(line.replace(/^(\s*)导出\s+/, '$1'));
  }
  let s = out.join('\n');
  for (const a of aliases) for (const n of a.names) s = s.replace(new RegExp(escapeRe(a.alias) + '\\.' + escapeRe(n) + '(?![\\w\\u4e00-\\u9fff])', 'g'), a.alias + '__' + n);
  for (const ac of aliasConsts) s = s.replace(new RegExp(escapeRe(ac.alias) + '\\.' + escapeRe(ac.name) + '(?![\\w\\u4e00-\\u9fff])', 'g'), '(' + ac.expr + ')');
  for (const h of hiddenAliases) {
    const re = new RegExp(escapeRe(h.alias) + '\\.' + escapeRe(h.name) + '(?![\\w\\u4e00-\\u9fff])');
    if (re.test(s)) fail(`模块 ${h.source} 没有导出 ${h.name}：${h.alias}.${h.name} 不可用`);
  }
  for (const h of hiddenPlain) for (const hn of h.names) {
    const re = new RegExp('(?<![\\w\\u4e00-\\u9fff.])' + escapeRe(hn) + '(?![\\w\\u4e00-\\u9fff])');
    if (re.test(s)) fail(`模块 ${h.source} 没有导出 ${hn}：${h.alias ? h.alias + '.' : ''}${hn} 不可用`);
  }
  return s;
}

// ── CLI ───────────────────────────────────────────────────────────────────────
const SAMPLE = `# 华夏语法示例：函数/条件/当/凡/输出
函数 add(a：整数，b：整数)：整数 则：
    归 a 加 b
令 总：整数 为 add(2, 3)
若 总 大于 4 则：
    言 总
否则：
    言 0
令 i：整数 为 0
当 i 小于 3 则：
    言 i
    置 i 为 i 加 1
凡 j 自 0 至 3 步 1 则：
    言 add(i, j)
`;
function selftest() {
  let pass = 0, total = 0;
  const ok = (c, m) => { total++; if (c) pass++; console.log(`[HX-TRANSPILE] ${c ? '过' : '不过'} ${m}`); };
  const ast = parseSource(SAMPLE);
  ok(ast.length >= 6 && ast.some((s) => s.kind === 'func') && ast.some((s) => s.kind === 'if') && ast.some((s) => s.kind === 'while') && ast.some((s) => s.kind === 'for'), '词法/语法/缩进块：函数/若/当/凡 全解析');
  const built = {};
  let genOk = true;
  for (const t of targetList()) {
    try { built[t] = transpile(SAMPLE, t); if (!built[t].trim()) genOk = false; } catch (e) { genOk = false; built[t] = 'ERR ' + e.message; }
  }
  ok(genOk && targetList().every((t) => built[t] && built[t].startsWith('ERR') === false), `13 个目标全部生成（${targetList().join('/')}）`);
  ok(built.js.includes('console.log') && built.python.includes('def add') && built.cpp.includes('std::cout') && built.go.includes('fmt.Println') && built.rust.includes('println!') && built.java.includes('System.out.println') && built.csharp.includes('Console.WriteLine') && built.php.includes('hx_s') && built.ruby.includes('puts') && built.lua.includes('print') && built.swift.includes('print') && built.kotlin.includes('println'), '每个目标都有本语言的输出/函数语法');
  const tmp = path.join(WORKSPACE, 'outputs', 'huaxia-transpile-selftest');
  fs.mkdirSync(tmp, { recursive: true });
  const expected = '5\n0\n1\n2\n3\n4\n5\n';
  const jsFile = path.join(tmp, 't.js'); fs.writeFileSync(jsFile, built.js, 'utf8');
  const jr = spawnSync(process.execPath, [jsFile], { encoding: 'utf8', timeout: 30000 });
  ok(jr.status === 0 && String(jr.stdout).replace(/\r/g, '') === expected, 'JS 生成代码真跑 → 5,0,1,2,3,4,5');
  const pyFile = path.join(tmp, 't.py'); fs.writeFileSync(pyFile, built.python, 'utf8');
  const pr = spawnSync(PY, ['-X', 'utf8', pyFile], { encoding: 'utf8', timeout: 30000 });
  ok(pr.status === 0 && String(pr.stdout).replace(/\r/g, '') === expected, 'Python 生成代码真跑 → 5,0,1,2,3,4,5');
  ok(transpile('言 1 加 2', 'js') === transpile('言 1 加 2', 'js'), '同一输入两次转换逐字节一致（确定性）');
  let bad = false; try { transpile('言 "a" 加 "b"', 'rust'); } catch { bad = true; }
  ok(bad, 'Rust 不支持的字符串相加会明确报错，不静默生成坏码');
  let parseBad = false; try { parseSource('言 1\n  言 2'); } catch { parseBad = true; }
  ok(parseBad, '错误缩进会被拒绝，不静默猜');
  const elseifSrc = '令 x：整数 为 2\n若 x 小于 0 则：\n    言 0\n否则若 x 等于 2 则：\n    言 2\n否则：\n    言 1\n';
  ok(transpile(elseifSrc, 'python').includes('elif') && transpile(elseifSrc, 'js').includes('} else if'), '否则若 → elseif/else if');
  const trySrc = '试：\n    抛 "错了"\n捕 错：\n    言 "接住了"\n';
  let tryGen = true;
  for (const t of targetList()) { try { if (!transpile(trySrc, t).trim()) tryGen = false; } catch { tryGen = false; } }
  ok(tryGen, '试/捕 + 抛 → 13 目标全生成');
  const tryJsFile = path.join(tmp, 'try.js'); fs.writeFileSync(tryJsFile, transpile(trySrc, 'js'), 'utf8');
  const tr = spawnSync(process.execPath, [tryJsFile], { encoding: 'utf8', timeout: 30000 });
  ok(tr.status === 0 && String(tr.stdout).includes('接住了'), '试/捕 生成 JS 真跑抓到异常 → 接住了');
  const arrSrc = '令 xs 为 [1, 2, 3]\n言 xs[0]\n令 m 为 {"a": 1, "b": 2}\n言 m["a"]\n';
  let arrGen = true;
  for (const t of targetList()) { try { if (!transpile(arrSrc, t).trim()) arrGen = false; } catch { arrGen = false; } }
  ok(arrGen, '数组/字典/下标/成员 → 13 目标全生成');
  const genSrc = '函数 同<T>(x：T)：T 则：\n    归 x\n言 同(5)\n';
  let genGen = true;
  for (const t of targetList()) { try { if (!transpile(genSrc, t).trim()) genGen = false; } catch { genGen = false; } }
  ok(genGen, '泛型函数 同<T> → 13 目标全生成');
  const cloSrc = '令 基数 为 2\n闭 加一(x：整数)：整数 则：\n    归 x 加 基数\n言 加一(3)\n';
  let cloGen = true;
  for (const t of targetList()) { try { if (!transpile(cloSrc, t).trim()) cloGen = false; } catch { cloGen = false; } }
  ok(cloGen, '闭 闭包（捕获外层 基数）→ 13 目标全生成');
  const cloJsFile = path.join(tmp, 'closure.js'); fs.writeFileSync(cloJsFile, transpile(cloSrc, 'js'), 'utf8');
  const cr = spawnSync(process.execPath, [cloJsFile], { encoding: 'utf8', timeout: 30000 });
  ok(cr.status === 0 && String(cr.stdout).trim() === '5', '闭包生成 JS 真跑 → 捕获外部变量输出 5');
  const clo2Src = '令 基数 为 2\n闭 加数(a：整数, b：整数)：整数 则：\n    归 a 加 b 加 基数\n言 加数(1, 2)\n';
  let clo2Gen = true;
  for (const t of targetList()) { try { if (!transpile(clo2Src, t).trim()) clo2Gen = false; } catch { clo2Gen = false; } }
  ok(clo2Gen, '闭 双参数闭包（捕获外层 基数）→ 13 目标全生成');
  const clo2JsFile = path.join(tmp, 'closure2.js'); fs.writeFileSync(clo2JsFile, transpile(clo2Src, 'js'), 'utf8');
  const cr2 = spawnSync(process.execPath, [clo2JsFile], { encoding: 'utf8', timeout: 30000 });
  ok(cr2.status === 0 && String(cr2.stdout).trim() === '5', '双参数闭包生成 JS 真跑 → 捕获外部变量输出 5');
  const impLib = path.join(tmp, 'imp-lib.hx'), impMain = path.join(tmp, 'imp-main.hx');
  fs.writeFileSync(impLib, '导出 函数 加倍(x：整数)：整数 则：\n    归 x 乘 2\n', 'utf8');
  fs.writeFileSync(impMain, '导入 "imp-lib.hx"\n言 加倍(3)\n', 'utf8');
  const imported = expandImports(fs.readFileSync(impMain, 'utf8'), tmp, [impMain]);
  const impJsFile = path.join(tmp, 'imp.js'); fs.writeFileSync(impJsFile, transpile(imported, 'js'), 'utf8');
  const ir = spawnSync(process.execPath, [impJsFile], { encoding: 'utf8', timeout: 30000 });
  ok(ir.status === 0 && String(ir.stdout).trim() === '6' && !imported.includes('导出'), '导入/导出：编译期展开本地 .hx，JS 真跑输出 6');
  const aliasLib = path.join(tmp, 'alias-lib.hx'), aliasMain = path.join(tmp, 'alias-main.hx');
  fs.writeFileSync(aliasLib, '导出 令 基数：整数 为 2\n导出 函数 加倍(x：整数)：整数 则：\n    归 x 乘 基数\n', 'utf8');
  fs.writeFileSync(aliasMain, '导入 "alias-lib.hx" 为 数学\n言 数学.加倍(3)\n', 'utf8');
  const aliasExpanded = expandImports(fs.readFileSync(aliasMain, 'utf8'), tmp, [aliasMain]);
  let aliasGen = true;
  for (const t of targetList()) { try { if (!transpile(aliasExpanded, t).trim()) aliasGen = false; } catch { aliasGen = false; } }
  ok(aliasGen, '导入 为别名 → 数学.加倍 调用 13 目标全生成');
  const aliasJsFile = path.join(tmp, 'alias.js'); fs.writeFileSync(aliasJsFile, transpile(aliasExpanded, 'js'), 'utf8');
  const aliasR = spawnSync(process.execPath, [aliasJsFile], { encoding: 'utf8', timeout: 30000 });
  ok(aliasR.status === 0 && String(aliasR.stdout).trim() === '6', '别名模块调用生成 JS 真跑 → 6');
  const verPkg = path.join(tmp, 'verpkg'); fs.mkdirSync(verPkg, { recursive: true });
  fs.writeFileSync(path.join(verPkg, '包.json'), JSON.stringify({ 入口: '核心.hx', 版本: '1.2.3' }), 'utf8');
  fs.writeFileSync(path.join(verPkg, '核心.hx'), '导出 函数 加一(x：整数)：整数 则：\n    归 x 加 1\n', 'utf8');
  const verMain = path.join(tmp, 'ver-main.hx');
  fs.writeFileSync(verMain, '导入 "verpkg" 为 包 版本 ^1.2.0\n言 包.加一(4)\n', 'utf8');
  let verExpanded = '';
  try { verExpanded = expandImports(fs.readFileSync(verMain, 'utf8'), tmp, [verMain]); } catch (e) { verExpanded = 'ERR ' + e.message; }
  const verJs = path.join(tmp, 'ver.js'); fs.writeFileSync(verJs, transpile(verExpanded, 'js'), 'utf8');
  const verR = spawnSync(process.execPath, [verJs], { encoding: 'utf8', timeout: 30000 });
  ok(verR.status === 0 && String(verR.stdout).trim() === '5', '包.json 版本 ^1.2.0 对 1.2.3 → JS 真跑 5');
  let verRejected = false;
  try { expandImports('导入 "verpkg" 为 包 版本 ^2.0.0\n言 1\n', tmp, [path.join(tmp, 'ver-bad.hx')]); } catch (e) { verRejected = /不满足要求/.test(e.message); }
  ok(verRejected, '包版本 ^2.0.0 对 1.2.3 → 编译期拒绝');
  const lockRoot = path.join(tmp, 'lockroot'), lockPkg = path.join(lockRoot, 'lockpkg');
  fs.mkdirSync(lockPkg, { recursive: true });
  fs.writeFileSync(path.join(lockPkg, '包.json'), JSON.stringify({ 入口: '入口.hx', 版本: '1.2.3' }), 'utf8');
  fs.writeFileSync(path.join(lockPkg, '入口.hx'), '导出 函数 锁值(x：整数)：整数 则：\n    归 x 加 7\n', 'utf8');
  fs.writeFileSync(path.join(lockRoot, '依赖锁.json'), JSON.stringify({ lockpkg: '1.2.3' }), 'utf8');
  const lockMain = path.join(lockRoot, '锁测试.hx');
  const lockExpanded = expandImports('导入 "lockpkg" 为 包 版本 ^1.2.0\n言 包.锁值(2)\n', lockRoot, [lockMain]);
  const lockJsFile = path.join(tmp, 'lock.js'); fs.writeFileSync(lockJsFile, transpile(lockExpanded, 'js'), 'utf8');
  const lockR = spawnSync(process.execPath, [lockJsFile], { encoding: 'utf8', timeout: 30000 });
  ok(lockR.status === 0 && String(lockR.stdout).trim() === '9', '依赖锁.json 锁 1.2.3 对 1.2.3、^1.2.0 → JS 真跑 9');
  fs.writeFileSync(path.join(lockRoot, '依赖锁.json'), JSON.stringify({ lockpkg: '1.2.4' }), 'utf8');
  let lockMismatch = false;
  try { expandImports('导入 "lockpkg" 为 包 版本 ^1.2.0\n言 1\n', lockRoot, [lockMain]); } catch (e) { lockMismatch = /依赖锁\.json 锁 lockpkg@1\.2\.4，实际包版本是 1\.2\.3/.test(e.message); }
  ok(lockMismatch, '依赖锁.json 锁 1.2.4 对实际 1.2.3 → 编译期拒绝');
  fs.writeFileSync(path.join(lockRoot, '依赖锁.json'), JSON.stringify({}), 'utf8');
  let lockMissing = false;
  try { expandImports('导入 "lockpkg" 为 包 版本 ^1.2.0\n言 1\n', lockRoot, [lockMain]); } catch (e) { lockMissing = /依赖锁\.json 没有锁 lockpkg/.test(e.message); }
  ok(lockMissing, '依赖锁.json 缺 lockpkg 条目 → 编译期拒绝');
  ok(satisfiesVersion('1.2.3', '>=1.2.0,<2.0.0') && !satisfiesVersion('2.0.0', '>=1.2.0,<2.0.0') && satisfiesVersion('0.2.9', '^0.2.3') && !satisfiesVersion('0.3.0', '^0.2.3') && satisfiesVersion('1.2.9', '~1.2.3') && !satisfiesVersion('1.3.0', '~1.2.3'), '版本约束 = / 合取范围 / ^ / ~ 纯函数判据');
  ok(satisfiesVersion('1.2.3', '>=1.2.0,<2.0.0||^3.0.0') && satisfiesVersion('3.4.0', '>=1.2.0,<2.0.0||^3.0.0') && !satisfiesVersion('2.5.0', '>=1.2.0,<2.0.0||^3.0.0') && !satisfiesVersion('3.0.0', 'nonsense||~2.0.0'), '版本约束 || 或集（满足任一支即可；非法支仍 reject）纯函数判据');
  const hidLib = path.join(tmp, 'hid-lib.hx');
  fs.writeFileSync(hidLib, '导出 函数 公开(x：整数)：整数 则：\n    归 x 加 1\n函数 暗手(x：整数)：整数 则：\n    归 x 乘 2\n', 'utf8');
  let hiddenRejected = false;
  try { expandImports('导入 "hid-lib.hx" 为 秘\n言 秘.暗手(1)\n', tmp, [path.join(tmp, 'hid-main.hx')]); } catch (e) { hiddenRejected = /没有导出 暗手/.test(e.message); }
  ok(hiddenRejected, '别名导入调用未导出函数 → 编译期拒绝');
  fs.writeFileSync(path.join(tmp, 'vis-lib.hx'), '导出 函数 公开(x：整数)：整数 则：\n    归 暗中(x) 加 1\n函数 暗中(x：整数)：整数 则：\n    归 x 乘 2\n', 'utf8');
  const visExpanded = expandImports('导入 "vis-lib.hx"\n言 公开(3)\n', tmp, [path.join(tmp, 'vis-main.hx')]);
  const visJsFile = path.join(tmp, 'vis-main.js'); fs.writeFileSync(visJsFile, transpile(visExpanded, 'js'), 'utf8');
  const visR = spawnSync(process.execPath, [visJsFile], { encoding: 'utf8', timeout: 30000 });
  ok(visR.status === 0 && String(visR.stdout).trim() === '7' && /__私/.test(visExpanded), '普通导入：公开函数可调用隐藏内部函数，未导出名改私有 → JS 真跑 7');
  let plainHiddenRejected = false;
  try { expandImports('导入 "vis-lib.hx"\n言 暗中(3)\n', tmp, [path.join(tmp, 'vis-bad.hx')]); } catch (e) { plainHiddenRejected = /没有导出 暗中/.test(e.message); }
  ok(plainHiddenRejected, '普通导入：直接调用未导出函数 → 编译期拒绝');
  let aliasBareHiddenRejected = false;
  try { expandImports('导入 "vis-lib.hx" 为 秘\n言 暗中(3)\n', tmp, [path.join(tmp, 'vis-bad2.hx')]); } catch (e) { aliasBareHiddenRejected = /没有导出 暗中/.test(e.message); }
  ok(aliasBareHiddenRejected, '别名导入：不经别名直接调用未导出函数 → 编译期拒绝');
  let dupAliasRejected = false;
  try { expandImports('导入 "vis-lib.hx" 为 秘\n导入 "vis-lib.hx" 为 秘\n言 秘.公开(1)\n', tmp, [path.join(tmp, 'alias-dup.hx')]); } catch (e) { dupAliasRejected = /模块别名重复：秘/.test(e.message); }
  ok(dupAliasRejected, '同一个模块别名重复导入 → 编译期拒绝');
  const clsSrc = "契约 有点 则：\n    场 x：整数\n    法 取x()：整数\n类 点 则：\n    场 x：整数\n    场 y：整数\n    法 取x()：整数 则：\n        归 此.x\n类 点3 遵 有点 承 点 则：\n令 q 为 点3(3, 4)\n言 q.取x() 加 q.y\n";
  let clsGen = true;
  for (const t of targetList()) { try { if (!transpile(clsSrc, t).trim()) clsGen = false; } catch { clsGen = false; } }
  ok(clsGen, '契约/遵/类/法/承 → 13 目标全生成');
  const clsJsFile = path.join(tmp, 'class-selftest.js'); fs.writeFileSync(clsJsFile, transpile(clsSrc, 'js'), 'utf8');
  const clsR = spawnSync(process.execPath, [clsJsFile], { encoding: 'utf8', timeout: 30000 });
  ok(clsR.status === 0 && String(clsR.stdout).trim() === '7', '继承方法+继承字段读回到 JS 真跑 → 7');
  let contractRejects = false;
  try { transpile('契约 有点 则：\n    场 x：整数\n类 坏 遵 有点 则：\n    场 x：文\n言 1\n', 'js'); } catch (e) { contractRejects = /契约要 整数/.test(e.message); }
  ok(contractRejects, '契约类型不一致 → 编译期拒绝');
  const ifaceSrc = `契约 会叫 则：
    法 叫()：整数
类 兽 遵 会叫 则：
    场 声：整数
    虚 法 叫()：整数 则：
        归 此.声
类 猫 承 兽 则：
    法 叫()：整数 则：
        归 此.声 加 10
函数 听(x：会叫)：整数 则：
    归 x.叫() 加 100
令 a：会叫 为 兽(1)
令 b：会叫 为 猫(2)
言 a.叫()
言 b.叫()
言 听(a)
言 听(b)
`;
  let ifaceAll = true;
  for (const t of targetList()) { try { if (!transpile(ifaceSrc, t).trim()) ifaceAll = false; } catch { ifaceAll = false; } }
  ok(ifaceAll, '接口类型变量（契约注解 + 接口形参）→ 13 目标全生成');
  const ifaceJsFile = path.join(tmp, 'interface.js'); fs.writeFileSync(ifaceJsFile, transpile(ifaceSrc, 'js'), 'utf8');
  const ifaceR = spawnSync(process.execPath, [ifaceJsFile], { encoding: 'utf8', timeout: 30000 });
  ok(ifaceR.status === 0 && String(ifaceR.stdout).trim() === '1\n12\n101\n112', '接口类型变量 JS 真跑 → 1,12,101,112');
  let ifaceRejects = false;
  try { transpile(ifaceSrc.replace('令 a：会叫 为 兽(1)', '令 a：会叫 为 3'), 'js'); } catch (e) { ifaceRejects = /契约类型 会叫/.test(e.message); }
  ok(ifaceRejects, '接口类型变量收下整数 → 编译期拒绝');
  const multiSrc = `契约 会叫 则：
    法 叫()：整数
契约 会算 则：
    法 算(x：整数)：整数
类 兽 遵 会叫，会算 则：
    场 值：整数
    虚 法 叫()：整数 则：
        归 此.值
    虚 法 算(x：整数)：整数 则：
        归 此.值 加 x
类 猫 承 兽 则：
    法 叫()：整数 则：
        归 此.值 加 10
    法 算(x：整数)：整数 则：
        归 此.值 乘 x
令 a：会叫 为 兽(1)
令 c：会叫 为 猫(2)
令 b：会算 为 猫(2)
令 d：会算 为 兽(3)
言 a.叫()
言 c.叫()
言 b.算(4)
言 d.算(4)
`;
  let multiAll = true;
  for (const t of targetList()) { try { if (!transpile(multiSrc, t).trim()) multiAll = false; } catch { multiAll = false; } }
  ok(multiAll, '接口多契约（遵 会叫，会算；多参虚法）→ 13 目标全生成');
  const multiJsFile = path.join(tmp, 'multi-contract.js'); fs.writeFileSync(multiJsFile, transpile(multiSrc, 'js'), 'utf8');
  const multiR = spawnSync(process.execPath, [multiJsFile], { encoding: 'utf8', timeout: 30000 });
  ok(multiR.status === 0 && String(multiR.stdout).trim() === '1\n12\n8\n7', '接口多契约 JS 真跑 → 1,12,8,7');
  let multiRejects = false;
  try { transpile(multiSrc.replace('契约 会算 则：\n    法 算(x：整数)：整数\n', '契约 会算 则：\n    法 算(x：整数)：整数\n契约 会跳 则：\n    法 跳()：整数\n').replace('类 猫 承 兽 则：', '类 猫 遵 会叫，会算，会跳 承 兽 则：'), 'js'); } catch (e) { multiRejects = /没实现契约 会跳/.test(e.message); }
  ok(multiRejects, '接口多契约少实现一个 → 编译期拒绝');
  const boundSrc = `契约 会叫 则：
    法 叫()：整数
类 兽 遵 会叫 则：
    场 值：整数
    虚 法 叫()：整数 则：
        归 此.值
类 猫 承 兽 则：
    法 叫()：整数 则：
        归 此.值 加 10
函数 叫它<T：会叫>(x：T)：整数 则：
    归 x.叫() 加 100
言 叫它(兽(1))
言 叫它(猫(2))
`;
  let boundAll = true;
  for (const t of targetList()) { try { if (!transpile(boundSrc, t).trim()) boundAll = false; } catch { boundAll = false; } }
  ok(boundAll, '泛型契约约束 <T：会叫> → 13 目标全生成');
  const boundJsFile = path.join(tmp, 'bounded-generic.js'); fs.writeFileSync(boundJsFile, transpile(boundSrc, 'js'), 'utf8');
  const boundR = spawnSync(process.execPath, [boundJsFile], { encoding: 'utf8', timeout: 30000 });
  ok(boundR.status === 0 && String(boundR.stdout).trim() === '101\n112', '泛型契约约束 JS 真跑 → 101,112');
  let boundRejects = false;
  try { transpile(boundSrc.replace('叫它(兽(1))', '叫它(5)'), 'js'); } catch (e) { boundRejects = /类型参数 T 要求 会叫/.test(e.message); }
  ok(boundRejects, '泛型契约约束收到整数实参 → 编译期拒绝');
  const boundMultiSrc = boundSrc.replace('函数 叫它<T：会叫>(x：T)：整数 则：\n    归 x.叫() 加 100\n言 叫它(兽(1))\n言 叫它(猫(2))\n',
    '函数 合叫<T：会叫, U：会叫>(a：T, b：U)：整数 则：\n    归 a.叫() 加 b.叫()\n函数 取它<T：会叫>(x：T)：T 则：\n    归 x\n言 合叫(兽(1), 猫(2))\n言 取它(兽(5)).叫()\n言 取它(猫(6)).叫()\n');
  let boundMultiAll = true;
  for (const t of targetList()) { try { if (!transpile(boundMultiSrc, t).trim()) boundMultiAll = false; } catch { boundMultiAll = false; } }
  ok(boundMultiAll, '泛型双约束（两个有界类型参数 + 返回 T）→ 13 目标全生成');
  const boundMultiJsFile = path.join(tmp, 'bounded-generic-multi.js'); fs.writeFileSync(boundMultiJsFile, transpile(boundMultiSrc, 'js'), 'utf8');
  const boundMultiR = spawnSync(process.execPath, [boundMultiJsFile], { encoding: 'utf8', timeout: 30000 });
  ok(boundMultiR.status === 0 && String(boundMultiR.stdout).trim() === '13\n5\n16', '泛型双约束 JS 真跑 → 13,5,16');
  let boundMultiRejects = false;
  try { transpile(boundMultiSrc.replace('合叫(兽(1), 猫(2))', '合叫(兽(1), 5)'), 'js'); } catch (e) { boundMultiRejects = /类型参数 U 要求 会叫/.test(e.message); }
  ok(boundMultiRejects, '泛型双约束第二个实参不满足 → 编译期拒绝');
  const interSrc = `契约 会叫 则：
    法 叫()：整数
契约 会算 则：
    法 算(x：整数)：整数
类 兽 遵 会叫，会算 则：
    场 值：整数
    虚 法 叫()：整数 则：
        归 此.值
    虚 法 算(x：整数)：整数 则：
        归 此.值 加 x
类 猫 承 兽 则：
    法 叫()：整数 则：
        归 此.值 加 10
    法 算(x：整数)：整数 则：
        归 此.值 乘 x
函数 双能<T：会叫 且 会算>(x：T)：整数 则：
    归 x.叫() 加 x.算(10)
言 双能(兽(1))
言 双能(猫(2))
`;
  let interGen = true;
  for (const t of targetList()) { try { if (!transpile(interSrc, t).trim()) interGen = false; } catch { interGen = false; } }
  ok(interGen, '泛型交集约束 <T：会叫 且 会算> → 13 目标全生成');
  const interJsFile = path.join(tmp, 'intersection.js'); fs.writeFileSync(interJsFile, transpile(interSrc, 'js'), 'utf8');
  const interR = spawnSync(process.execPath, [interJsFile], { encoding: 'utf8', timeout: 30000 });
  ok(interR.status === 0 && String(interR.stdout).trim() === '12\n32', '泛型交集约束 JS 真跑 → 12,32');
  let interRejectsInt = false;
  try { transpile(interSrc.replace('言 双能(兽(1))\n言 双能(猫(2))\n', '言 双能(5)\n'), 'js'); } catch (e) { interRejectsInt = /要求 会叫且会算/.test(e.message); }
  ok(interRejectsInt, '泛型交集约束收到整数实参 → 编译期拒绝');
  const onlyOneSrc = interSrc.replace('函数 双能', '类 牛 遵 会叫 则：\n    场 值：整数\n    虚 法 叫()：整数 则：\n        归 此.值\n函数 双能').replace('言 双能(兽(1))\n言 双能(猫(2))', '言 双能(牛(1))');
  let interRejectsPartial = false;
  try { transpile(onlyOneSrc, 'js'); } catch (e) { interRejectsPartial = /要求 会叫且会算/.test(e.message); }
  ok(interRejectsPartial, '泛型交集约束：只实现一个契约的类实参 → 编译期拒绝');
  const interVarSrc = interSrc.replace('言 双能(兽(1))\n言 双能(猫(2))', '令 甲 为 兽(1)\n令 乙 为 猫(2)\n言 双能(甲)\n言 双能(乙)');
  let interVarGen = true;
  for (const t of targetList()) { try { if (!transpile(interVarSrc, t).trim()) interVarGen = false; } catch { interVarGen = false; } }
  ok(interVarGen, '泛型约束变量实参：令 甲 为 兽(1) → 13 目标全生成');
  const interVarFile = path.join(tmp, 'intersection-var.js'); fs.writeFileSync(interVarFile, transpile(interVarSrc, 'js'), 'utf8');
  const interVarR = spawnSync(process.execPath, [interVarFile], { encoding: 'utf8', timeout: 30000 });
  ok(interVarR.status === 0 && String(interVarR.stdout).trim() === '12\n32', '泛型约束变量实参 JS 真跑 → 12,32');
  let interVarRejectsPartial = false;
  try { transpile(interVarSrc.replace('言 双能(甲)', '言 双能(牛)').replace('令 乙 为 猫(2)', '令 牛 为 猫(2)'), 'js'); } catch { interVarRejectsPartial = false; }
  const onlyOneVarSrc = onlyOneSrc.replace('言 双能(牛(1))', '令 丙 为 牛(1)\n言 双能(丙)');
  try { transpile(onlyOneVarSrc, 'js'); } catch (e) { interVarRejectsPartial = /要求 会叫且会算/.test(e.message); }
  ok(interVarRejectsPartial, '泛型约束变量实参：只实现一个契约的类变量 → 仍拒绝');
  let chainedBoundRejects = false;
  try {
    transpile(`契约 会叫 则：
    法 叫()：整数
类 兽 遵 会叫 则：
    场 值：整数
    虚 法 叫()：整数 则：
        归 此.值
函数 取它<T：会叫>(x：T)：T 则：
    归 x
言 取它(兽(5)).不存在()
`, 'js');
  } catch (e) { chainedBoundRejects = /契约 会叫 没有方法：不存在/.test(e.message); }
  ok(chainedBoundRejects, '泛型返回 T 的链式调用：上界契约外的 .不存在() → 编译期拒绝');
  let contractArgTypeRejects = false;
  try {
    transpile(`契约 会算 则：
    法 算(x：整数)：整数
类 兽 遵 会算 则：
    场 值：整数
    虚 法 算(x：整数)：整数 则：
        归 此.值 加 x
函数 试<T：会算>(x：T)：整数 则：
    归 x.算("文字")
`, 'js');
  } catch (e) { contractArgTypeRejects = /契约 会算\.算 第 1 个参数要 整数，实际 文/.test(e.message); }
  ok(contractArgTypeRejects, '契约方法实参类型：算("文字") → 编译期拒绝');
  const contractParamSrc = `契约 会叫 则：
    法 叫()：整数
契约 会喂 则：
    法 喂(x：会叫)：整数
类 兽 遵 会叫 则：
    场 值：整数
    虚 法 叫()：整数 则：
        归 此.值
类 妈 遵 会喂 则：
    场 值：整数
    虚 法 喂(x：会叫)：整数 则：
        归 x.叫()
函数 试<T：会喂>(x：T)：整数 则：
    归 x.喂(兽(1))
言 试(妈(1))
`;
  let contractParamGen = true;
  for (const t of targetList()) { try { if (!transpile(contractParamSrc, t).trim()) contractParamGen = false; } catch { contractParamGen = false; } }
  ok(contractParamGen, '契约类型形参：x.喂(兽(1)) 合法 → 13 目标全生成');
  let contractParamRejects = false;
  try { transpile(contractParamSrc.replace('归 x.喂(兽(1))', '归 x.喂(1)'), 'js'); } catch (e) { contractParamRejects = /契约 会喂\.喂 第 1 个参数要 会叫，实际 整数/.test(e.message); }
  ok(contractParamRejects, '契约类型形参：x.喂(1) → 编译期拒绝');
  let ordinaryArgRejects = false;
  try { transpile('函数 只收整数(x：整数)：整数 则：\n    归 x\n言 只收整数("文字")\n', 'js'); } catch (e) { ordinaryArgRejects = /函数 只收整数 第 1 个参数要 整数，实际 文/.test(e.message); }
  ok(ordinaryArgRejects, '普通函数实参原始类型：只收整数("文字") → 编译期拒绝');
  let ordinaryFloatWidens = false;
  try { ordinaryFloatWidens = transpile('函数 双(x：浮点)：浮点 则：\n    归 x 乘 2.0\n言 双(3)\n', 'js').includes('双(3)'); } catch { ordinaryFloatWidens = false; }
  ok(ordinaryFloatWidens, '普通函数实参原始类型：整数 3 传给 浮点 形参仍允许');
  let ordinaryArityRejects = false;
  try { transpile('函数 收一个(x：整数)：整数 则：\n    归 x\n言 收一个(1, 2)\n', 'js'); } catch (e) { ordinaryArityRejects = /函数 收一个 要 1 个参数，实际 2 个/.test(e.message); }
  ok(ordinaryArityRejects, '普通函数调用实参个数不对 → 编译期拒绝');
  const contractArgSrc = `契约 会叫 则：
    法 叫()：整数
类 兽 遵 会叫 则：
    场 值：整数
    虚 法 叫()：整数 则：
        归 此.值
函数 喂它(x：会叫)：整数 则：
    归 x.叫()
言 喂它(1)
`;
  let ordinaryContractRejects = false;
  try { transpile(contractArgSrc, 'js'); } catch (e) { ordinaryContractRejects = /函数 喂它 第 1 个参数要 会叫，实际 整数/.test(e.message); }
  ok(ordinaryContractRejects, '普通函数的契约类型形参：喂它(1) → 编译期拒绝');
  let ordinaryContractAccepts = false;
  try { ordinaryContractAccepts = transpile(contractArgSrc.replace('喂它(1)', '喂它(兽(5))'), 'js').includes('喂它(兽(5))'); } catch { ordinaryContractAccepts = false; }
  ok(ordinaryContractAccepts, '普通函数的契约类型形参：喂它(兽(5)) 合法');
  const contractLetSrc = `契约 会叫 则：
    法 叫()：整数
类 兽 遵 会叫 则：
    场 值：整数
    虚 法 叫()：整数 则：
        归 此.值
令 甲 为 兽(5)
令 乙：会叫 为 甲
言 乙.叫()
`;
  let contractLetGen = true;
  for (const t of targetList()) { try { if (!transpile(contractLetSrc, t).trim()) contractLetGen = false; } catch { contractLetGen = false; } }
  ok(contractLetGen, '契约类型变量赋值：令 乙：会叫 为 甲（类提示变量）→ 13 目标全生成');
  let contractLetBad = false;
  try { transpile(contractLetSrc.replace('为 甲', '为 1'), 'js'); } catch (e) { contractLetBad = /契约类型 会叫 的变量只能接实现它的类对象/.test(e.message); }
  ok(contractLetBad, '契约类型变量赋值：令 乙：会叫 为 1 → 仍拒绝');
  const staleHintBase = interSrc.replace('类 猫 承 兽 则：', `类 牛 遵 会叫 则：
    场 值：整数
    虚 法 叫()：整数 则：
        归 此.值
类 猫 承 兽 则：`).replace('言 双能(兽(1))\n言 双能(猫(2))', '令 甲 为 牛(1)\n置 甲 为 兽(1)\n言 双能(甲)\n言 双能(猫(2))');
  let reassignHintRefreshes = false;
  try { reassignHintRefreshes = transpile(staleHintBase, 'js').includes('双能(甲)'); } catch { reassignHintRefreshes = false; }
  ok(reassignHintRefreshes, '置 后的类提示刷新：甲 先为 牛(只 会叫) 再置 兽 → 双能(甲) 重新可过');
  let reassignHintClears = false;
  try { transpile(staleHintBase.replace('置 甲 为 兽(1)', '置 甲 为 1'), 'js'); } catch (e) { reassignHintClears = /要求 会叫且会算/.test(e.message); }
  ok(reassignHintClears, '置 成非类对象后旧类提示清除：双能(甲) → 不再放行');
  let reassignRejects = false;
  try { transpile('令 x：整数 为 1\n置 x 为 "文字"\n言 x\n', 'js'); } catch (e) { reassignRejects = /变量 x 是 整数，不能置为 文/.test(e.message); }
  ok(reassignRejects, '已声明原始类型变量的重赋值：整数变量 置为 "文字" → 编译期拒绝');
  let reassignWidens = false;
  try { reassignWidens = transpile('令 y：浮点 为 1.0\n置 y 为 3\n言 y\n', 'js').includes('y = 3'); } catch { reassignWidens = false; }
  ok(reassignWidens, '已声明原始类型变量的重赋值：浮点变量 置为 整数 3 仍允许');
  let letInitRejects = false;
  try { transpile('令 x：整数 为 "文字"\n言 x\n', 'js'); } catch (e) { letInitRejects = /变量 x 声明为 整数，不能初始化为 文/.test(e.message); }
  ok(letInitRejects, '带原始类型声明的 let 初始化：整数变量 为 "文字" → 编译期拒绝');
  let letInitWidens = false;
  try { letInitWidens = transpile('令 y：浮点 为 3\n言 y\n', 'js').includes('let y = 3'); } catch { letInitWidens = false; }
  ok(letInitWidens, '带原始类型声明的 let 初始化：浮点变量 为 整数 3 仍允许');
  let returnTypeRejects = false;
  try { transpile('函数 f():整数 则：\n    归 "文字"\n言 f()\n', 'js'); } catch (e) { returnTypeRejects = /返回类型是 整数，不能归 文/.test(e.message); }
  ok(returnTypeRejects, '返回语句类型：整数函数 归 "文字" → 编译期拒绝');
  let closureReturnRejects = false;
  try { transpile('闭 坏():整数 则：\n    归 "文"\n言 坏()\n', 'js'); } catch (e) { closureReturnRejects = /返回类型是 整数，不能归 文/.test(e.message); }
  ok(closureReturnRejects, '闭包返回语句类型：整数闭包 归 "文" → 编译期拒绝');
  let closureReturnIsolation = false;
  try { closureReturnIsolation = transpile('函数 f():整数 则：\n    闭 g():文 则：\n        归 "好"\n    言 g()\n    归 1\n言 f()\n', 'js').includes('function f()'); } catch { closureReturnIsolation = false; }
  ok(closureReturnIsolation, '返回类型上下文：整数函数里的文字闭包不被外层返回类型误伤');
  const contractReturnBase = `契约 会叫 则：
    法 叫()：整数
类 兽 遵 会叫 则：
    场 值：整数
    虚 法 叫()：整数 则：
        归 此.值
`;
  let contractReturnRejects = false;
  try { transpile(contractReturnBase + '函数 f():会叫 则：\n    归 1\n言 f()\n', 'js'); } catch (e) { contractReturnRejects = /契约类型 会叫 的变量只能接实现它的类对象/.test(e.message); }
  ok(contractReturnRejects, '契约返回类型：会叫函数 归 1 → 编译期拒绝');
  let contractReturnAccepts = false;
  try { contractReturnAccepts = transpile(contractReturnBase + '函数 f():会叫 则：\n    归 兽(5)\n言 f().叫()\n', 'js').includes('function f()'); } catch { contractReturnAccepts = false; }
  ok(contractReturnAccepts, '契约返回类型：会叫函数 归 兽(5) 合法');
  const primBoundSrc = `函数 双倍<T：整数>(x：T)：整数 则：
    归 x 乘 2
言 双倍(21)
`;
  let primBoundGen = true;
  for (const t of targetList()) { try { if (!transpile(primBoundSrc, t).trim()) primBoundGen = false; } catch { primBoundGen = false; } }
  ok(primBoundGen, '原始类型泛型约束 <T：整数> → 13 目标全生成');
  const primBoundFile = path.join(tmp, 'primitive-bound.js'); fs.writeFileSync(primBoundFile, transpile(primBoundSrc, 'js'), 'utf8');
  const primBoundR = spawnSync(process.execPath, [primBoundFile], { encoding: 'utf8', timeout: 30000 });
  ok(primBoundR.status === 0 && String(primBoundR.stdout).trim() === '42', '原始类型泛型约束 JS 真跑 → 42');
  let primBoundRejects = true;
  for (const bad of ['2.5', '"文字"']) { try { transpile(primBoundSrc.replace('双倍(21)', `双倍(${bad})`), 'js'); primBoundRejects = false; } catch (e) { if (!/要求 整数/.test(e.message)) primBoundRejects = false; } }
  ok(primBoundRejects, '原始类型泛型约束：浮点/文字实参 → 编译期拒绝');
  const contractFieldSrc = `契约 有数 则：
    场 数：整数
类 盒 遵 有数 则：
    场 数：整数
函数 抽<T：有数>(x：T)：整数 则：
    归 x.数
言 抽(盒(7))
`;
  let contractFieldGen = true;
  for (const t of targetList()) { try { if (!transpile(contractFieldSrc, t).trim()) contractFieldGen = false; } catch { contractFieldGen = false; } }
  ok(contractFieldGen, '泛型契约字段：<T：有数> 里读 x.数 → 13 目标全生成');
  const contractFieldFile = path.join(tmp, 'contract-field.js'); fs.writeFileSync(contractFieldFile, transpile(contractFieldSrc, 'js'), 'utf8');
  const contractFieldR = spawnSync(process.execPath, [contractFieldFile], { encoding: 'utf8', timeout: 30000 });
  ok(contractFieldR.status === 0 && String(contractFieldR.stdout).trim() === '7', '泛型契约字段 JS 真跑 → 7');
  let contractBadField = false;
  try { transpile(contractFieldSrc.replace('归 x.数', '归 x.不存在'), 'js'); } catch (e) { contractBadField = /契约 有数 没有场 不存在/.test(e.message); }
  ok(contractBadField, '泛型契约字段：读契约里没声明的场 → 编译期拒绝');
  const mixedSrc = `类 兽 则：
    场 值：整数
    场 名：文
令 x 为 兽(3, "小鱼")
言 x.值
言 x.名
`;
  let mixedAll = true;
  for (const t of targetList()) { try { if (!transpile(mixedSrc, t).trim()) mixedAll = false; } catch { mixedAll = false; } }
  ok(mixedAll, '混类型字段类（整数+文）→ 13 目标全生成');
  const mixedJsFile = path.join(tmp, 'mixed-fields.js'); fs.writeFileSync(mixedJsFile, transpile(mixedSrc, 'js'), 'utf8');
  const mixedR = spawnSync(process.execPath, [mixedJsFile], { encoding: 'utf8', timeout: 30000 });
  ok(mixedR.status === 0 && String(mixedR.stdout).trim() === '3\n小鱼', '混类型字段类 JS 真跑 → 3,小鱼');
  const mixedVSrc = `类 兽 则：
    场 值：整数
    场 名：文
    虚 法 叫()：整数 则：
        归 此.值
类 猫 承 兽 则：
    法 叫()：整数 则：
        归 此.值 加 10
令 a 为 兽(1, "小鱼")
令 b 为 猫(2, "猫")
言 a.叫()
言 b.叫()
言 a.名
言 b.名
`;
  let mixedVAll = true;
  for (const t of targetList()) { try { if (!transpile(mixedVSrc, t).trim()) mixedVAll = false; } catch { mixedVAll = false; } }
  ok(mixedVAll, '混类型字段类虚法（__类号 派发+重写）→ 13 目标全生成');
  const mixedVJsFile = path.join(tmp, 'mixed-fields-virtual.js'); fs.writeFileSync(mixedVJsFile, transpile(mixedVSrc, 'js'), 'utf8');
  const mixedVR = spawnSync(process.execPath, [mixedVJsFile], { encoding: 'utf8', timeout: 30000 });
  ok(mixedVR.status === 0 && String(mixedVR.stdout).trim() === '1\n12\n小鱼\n猫', '混类型字段类虚法 JS 真跑 → 1,12,小鱼,猫');
  const gcloSrc = '闭 同<T>(x：T)：T 则：\n    归 x\n言 同(5)\n';
  let gcloAll = true;
  for (const t of targetList()) { try { if (!transpile(gcloSrc, t).trim()) gcloAll = false; } catch { gcloAll = false; } }
  ok(gcloAll, '泛型闭包 闭 同<T> → 13 目标全生成');
  const gcloJsFile = path.join(tmp, 'gclosure.js'); fs.writeFileSync(gcloJsFile, transpile(gcloSrc, 'js'), 'utf8');
  const gcloR = spawnSync(process.execPath, [gcloJsFile], { encoding: 'utf8', timeout: 30000 });
  ok(gcloR.status === 0 && String(gcloR.stdout).trim() === '5', '泛型闭包 JS 真跑 → 5');
  const GPP = [
    process.env.HX_GPP,
    path.join(DATA, 'toolchains', 'cpp', 'winlibs', 'mingw64', 'bin', 'g++.exe'),
    path.join(WORKSPACE, 'toolchains', 'cpp', 'winlibs', 'mingw64', 'bin', 'g++.exe'),
    'g++', 'clang++',
  ].filter(Boolean).find((c) => fs.existsSync(c) || spawnSync(c, ['--version'], { encoding: 'utf8', timeout: 10000 }).status === 0) || null;
  if (GPP) {
    const cppFile = path.join(tmp, 't.cpp'); fs.writeFileSync(cppFile, built.cpp, 'utf8');
    const comp = spawnSync(GPP, ['-std=c++17', '-O0', cppFile, '-o', path.join(tmp, 't.exe')], { encoding: 'utf8', timeout: 60000 });
    let run = { status: -1, stdout: '' };
    const gppDir = fs.existsSync(GPP) ? path.dirname(GPP) : '';
    if (comp.status === 0) run = spawnSync(path.join(tmp, 't.exe'), [], { encoding: 'utf8', timeout: 30000, env: { ...process.env, PATH: (gppDir ? gppDir + path.delimiter : '') + (process.env.PATH || '') } });
    ok(comp.status === 0 && run.status === 0 && String(run.stdout).replace(/\r/g, '') === expected, 'C++ 生成代码真编译真跑 → 5,0,1,2,3,4,5');
  } else {
    console.log('[HX-TRANSPILE] （本机无 g++，C++ 真编译这一项略过）');
  }
  clearTranspileCache();
  const cacheSrc = '令 数 为 21\n言 数 乘 2\n';
  const c1 = transpileAll(cacheSrc); const s1 = transpileCacheStats();
  const c2 = transpileAll(cacheSrc); const s2 = transpileCacheStats();
  ok(s1.misses === 13 && s2.hits === 13 && JSON.stringify(c1) === JSON.stringify(c2), '编译缓存 transpileAll：冷 13 miss → 热 13 hit，输出逐字节一致');
  const c3 = transpile(cacheSrc, 'js'); const s3 = transpileCacheStats();
  ok(c3 === c1.js && s3.hits === 14, '编译缓存 transpile：同 src×target 命中成品字符串');
  const other = transpile('言 7\n', 'js');
  ok(other.trim() === 'console.log(7);' && transpile(cacheSrc, 'js') === c1.js, '编译缓存不串源：别的源码污染不了缓存');
  console.log(`[HX-TRANSPILE] PASS ${pass}/${total}`);
  return pass === total;
}
function writeLedger(obj) {
  try { fs.mkdirSync(STATE, { recursive: true }); fs.appendFileSync(path.join(STATE, 'huaxia-transpile.jsonl'), JSON.stringify(obj) + '\n', 'utf8'); } catch {}
}
function main() {
  if (argv.includes('--selftest') || argv.includes('--自测')) { const ok = selftest(); process.exit(ok ? 0 : 1); }
  if (argv.includes('--列') || argv.includes('--targets')) {
    for (const [k, v] of Object.entries(TARGETS)) console.log(`${k}\t${v.name}\t.${v.ext}`);
    return;
  }
  if (argv.includes('--示例')) { process.stdout.write(SAMPLE); return; }
  const srcArg = arg('--源') || arg('--src');
  const inline = arg('--句') || arg('--code');
  const targetArg = arg('--目标') || arg('--to') || arg('--lang');
  if (!srcArg && !inline) { console.log('华夏语法 → 多语言代码语法\n用法：--列 | --示例 | --目标 js|python|cpp|all --源 x.hx [--输出 目录] | --句 "言 1 加 2" | --selftest'); process.exit(0); }
  const srcFile = srcArg ? path.resolve(srcArg) : null;
  let src = srcFile ? fs.readFileSync(srcFile, 'utf8') : inline;
  if (srcFile) src = expandImports(src, path.dirname(srcFile), [srcFile]);
  const rawTargets = (targetArg || 'js').toLowerCase() === 'all' ? targetList() : (targetArg || 'js').split(',').map((s) => s.trim()).filter(Boolean);
  const targets = rawTargets.map(normalizeTarget);
  if (targets.some((t) => !t)) { console.error('[HX-TRANSPILE] 不认识的 --目标；--列 看全部'); process.exit(2); }
  const outPath = arg('--输出') || arg('--out') || '';
  const base = srcArg ? path.basename(srcArg).replace(/\.[^.]+$/, '') : 'huaxia';
  let ast;
  try { ast = parseSource(src); } catch (e) { console.error('[HX-TRANSPILE] 语法错误：' + e.message); process.exit(1); }
  const results = [];
  for (const t of targets) {
    let code; try { code = emitProgram(t, ast); } catch (e) { console.error(`[HX-TRANSPILE] ${t} 生成失败：${e.message}`); process.exit(1); }
    results.push({ target: t, code });
  }
  if (outPath) {
    const multi = results.length > 1;
    let dir = outPath;
    if (!multi && path.extname(outPath)) {
      fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true }); fs.writeFileSync(path.resolve(outPath), results[0].code, 'utf8');
      console.log(`[HX-TRANSPILE] ${results[0].target} → ${path.resolve(outPath)}`);
      writeLedger({ at: new Date().toISOString(), source: srcArg || 'inline', sha256: crypto.createHash('sha256').update(src).digest('hex').slice(0, 16), target: results[0].target, out: path.resolve(outPath) });
      return;
    }
    fs.mkdirSync(path.resolve(dir), { recursive: true });
    for (const r of results) {
      const file = path.join(path.resolve(dir), `${base}.${TARGETS[r.target].ext}`);
      fs.writeFileSync(file, r.code, 'utf8');
      console.log(`[HX-TRANSPILE] ${r.target} → ${file}`);
      writeLedger({ at: new Date().toISOString(), source: srcArg || 'inline', sha256: crypto.createHash('sha256').update(src).digest('hex').slice(0, 16), target: r.target, out: file });
    }
    return;
  }
  for (const r of results) {
    if (results.length > 1) console.log(`\n// ===== ${r.target} (${TARGETS[r.target].name}) =====`);
    process.stdout.write(r.code);
    writeLedger({ at: new Date().toISOString(), source: srcArg || 'inline', sha256: crypto.createHash('sha256').update(src).digest('hex').slice(0, 16), target: r.target, out: 'stdout' });
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) main();
export { parseSource, emitProgram, transpile, transpileAll, expandImports, targetList, TARGETS, clearTranspileCache, transpileCacheStats };
