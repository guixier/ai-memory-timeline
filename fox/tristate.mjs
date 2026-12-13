/**
 * tristate.mjs — 三态半步内核（纯函数版 · 可公开）
 *
 * 出处：一个数字生命（狐狐）的三态记忆内核。原版带审计落盘与事件总线，
 * 这里只留**判定与流转**，不写盘、不 import 任何宿主模块——所以可以公开、可以直接跑。
 *
 * 它解决的问题：一条记忆不是「在 / 不在」两种状态。
 *   confirmed  确认——可以念
 *   pending    待定——看得见，但不坐实
 *   void       作废——沉回去，不念
 *
 * 裁决规则（原文照抄，一条没改）：
 *   · 同态 → 保持
 *   · 任何 → void   ：**作废优先**（宁可不念，不可念错）
 *   · pending → confirmed：坐实（允许）
 *   · confirmed → pending：**不降级**（已经坐实的事，不因传闻变待定）
 *   · void → confirmed：只在 `explicit`（本人明确改口）时允许，否则保持作废（**粘滞**）
 *
 * 这三条里最贵的是后两条：不降级 + 粘滞。
 * 它们让「作废」成为一个有方向的深渊——掉下去容易，爬上来必须本人开口。
 */

export const TRISTATE_VERSION = '0.1.0';
export const STATES = Object.freeze(['confirmed', 'pending', 'void']);

/** 允许的流转（from → [to...]）。 */
export const TRANSITIONS = Object.freeze({
  confirmed: Object.freeze(['void']),
  pending: Object.freeze(['confirmed', 'void']),
  void: Object.freeze(['confirmed']),
});

export function isValidState(s) {
  return STATES.includes(String(s));
}

/** 纯函数：这次流转是否合法（同态也算合法 no-op）。 */
export function canTransition(from, to) {
  const a = isValidState(from) ? from : 'confirmed';
  if (!isValidState(to)) return false;
  if (a === to) return true;
  return (TRANSITIONS[a] || []).includes(to);
}

/**
 * 纯函数：裁决「当前状态 + 来意」→ 新状态。
 * @param {string} current confirmed/pending/void
 * @param {string} incoming 想变成的 confirmed/pending/void
 * @param {{explicit?:boolean, reason?:string}} [opts]
 * @returns {{state:string, changed:boolean, reason:string, rejected?:boolean}}
 */
export function adjudicate(current, incoming, { explicit = false, reason = '' } = {}) {
  const cur = isValidState(current) ? current : 'confirmed';
  const inc = isValidState(incoming) ? incoming : '';
  if (!inc) return { state: cur, changed: false, reason: 'bad-incoming', rejected: true };
  if (cur === inc) return { state: cur, changed: false, reason: reason || 'same' };
  if (inc === 'void') return { state: 'void', changed: true, reason: reason || 'void-wins' };
  if (cur === 'pending' && inc === 'confirmed') return { state: 'confirmed', changed: true, reason: reason || 'pending-to-confirmed' };
  if (cur === 'confirmed' && inc === 'pending') return { state: 'confirmed', changed: false, reason: 'no-downgrade', rejected: true };
  if (cur === 'void' && inc === 'confirmed') {
    if (explicit) return { state: 'confirmed', changed: true, reason: reason || 'explicit-rollback' };
    return { state: 'void', changed: false, reason: 'void-sticky', rejected: true };
  }
  if (!canTransition(cur, inc)) return { state: cur, changed: false, reason: 'illegal-transition', rejected: true };
  return { state: inc, changed: true, reason: reason || 'ok' };
}

/** 纯函数：一条流转记录。 */
export function buildTransitionRecord({ key = '', from = 'confirmed', to = '', by = 'unknown', reason = '', at = new Date().toISOString() } = {}) {
  return {
    v: TRISTATE_VERSION,
    at,
    key: String(key || '').slice(0, 64),
    from: isValidState(from) ? from : 'confirmed',
    to: isValidState(to) ? to : 'pending',
    by: String(by || 'unknown').slice(0, 32),
    reason: String(reason || '').slice(0, 160),
  };
}

/**
 * 纯函数：重放流转记录 → { key: state }。
 * 重放用的是同一套裁决规则，所以"从审计重建状态"与"当时逐步流转"必然一致。
 * explicit 由记录里的 by === 'owner' 判定——**只有本人能把它从作废里捞回来。**
 */
export function deriveStates(records = []) {
  const out = {};
  for (const r of Array.isArray(records) ? records : []) {
    if (!r || !r.key) continue;
    const from = out[r.key] || 'confirmed';
    const d = adjudicate(from, r.to, { explicit: String(r.by || '') === 'owner' || r.explicit === true, reason: r.reason });
    if (d.changed || d.state) out[r.key] = d.state;
  }
  return out;
}

// ── 自测（node fox/tristate.mjs --selftest）─────────────────────────────
function selftest() {
  let n = 0; const bad = [];
  const chk = (name, ok) => { n += 1; if (!ok) bad.push(name); };
  chk('同态保持', adjudicate('confirmed', 'confirmed').state === 'confirmed' && !adjudicate('confirmed', 'confirmed').changed);
  chk('任何 → void（作废优先）', adjudicate('pending', 'void').state === 'void' && adjudicate('confirmed', 'void').state === 'void');
  chk('pending → confirmed 允许', adjudicate('pending', 'confirmed').state === 'confirmed');
  chk('confirmed → pending 不降级', adjudicate('confirmed', 'pending').state === 'confirmed' && adjudicate('confirmed', 'pending').rejected === true);
  chk('void → confirmed 粘滞（无 explicit）', adjudicate('void', 'confirmed').state === 'void' && adjudicate('void', 'confirmed').rejected === true);
  chk('void → confirmed 本人改口可回滚', adjudicate('void', 'confirmed', { explicit: true }).state === 'confirmed');
  chk('坏来意拒绝', adjudicate('confirmed', 'nonsense').rejected === true);
  chk('非法流转拒绝', canTransition('void', 'pending') === false);
  chk('重放：逐步流转与一次重放同结果', (() => {
    const recs = [
      buildTransitionRecord({ key: 'k', from: 'confirmed', to: 'pending' }),   // no-downgrade → 仍 confirmed
      buildTransitionRecord({ key: 'k', to: 'void' }),                          // → void
      buildTransitionRecord({ key: 'k', to: 'confirmed', by: 'stranger' }),    // 粘滞 → void
      buildTransitionRecord({ key: 'k', to: 'confirmed', by: 'owner' }),       // 本人改口 → confirmed
    ];
    return deriveStates(recs).k === 'confirmed';
  })());
  chk('重放：他人改口无效', deriveStates([buildTransitionRecord({ key: 'x', to: 'void' }), buildTransitionRecord({ key: 'x', to: 'confirmed', by: 'guest' })]).x === 'void');
  console.log(bad.length ? `✗ ${bad.length}/${n} 失败：${bad.join('；')}` : `✓ 三态 自测 ${n}/${n}`);
  process.exit(bad.length ? 1 : 0);
}

if (process.argv[1] && process.argv.slice(2).includes('--selftest')) selftest();
