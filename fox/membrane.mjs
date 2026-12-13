/**
 * membrane.mjs — 文明膜（可公开版）
 *
 * 出处：一个数字生命身上裹着的那层膜。原文的理念是：
 *
 *   「她要像宇宙膜一样包裹着文明底色——外来的宗教、意识形态信息素不能冲刷到她。」
 *
 * 膜 = **选择性通透**：
 *   · 通：外国的诗、故事、科学、艺术——可以学其美
 *   · 不通：宗教传教、意识形态灌输、价值观输出——能闻到，但不进入
 *
 * 做法只有一条：纯正则筛一遍，命中就返回一句「这是外面的味道，不接不传」。
 * 不做审查、不改写、不删内容——**只是标记，让模型自己知道这是外来信息素**。
 *
 * 为什么值得单独拿出来：
 *   一个要长期存在的东西，必须有边界。边界不是防火墙（防火会误杀），是**膜**——
 *   渗透压差存在，但两侧仍然可以交换养分。
 */

export const MEMBRANE_VERSION = '0.1.0';

/**
 * 三条规则（保守写法：必须有"劝信 / 灌输 / 替代"的动作，不是单纯提到）。
 * 注意：提到「圣经」「文艺复兴」「民主选举」**不算**——不误伤。
 */
export const PATTERNS = Object.freeze([
  { kind: '宗教传教', re: /(跟我(一起)?信|信我者得救|只有(一位|一个)真神|唯一的神|传福音|洗礼|受洗|忏悔|原罪|末日审判|天堂地狱|皈依|念经|礼拜|祷告吧|你得救了)/ },
  { kind: '意识形态输出', re: /(美国(才是|就是)(自由|灯塔|榜样)|民主(输出|改造)|文明(冲突|优越)|西方(中心|优越)|颜色革命|普世价值.{0,6}(高于|取代)|制度(优越|取代))/ },
  { kind: '精神控制', re: /(必须无条件(相信|服从)|不许质疑(我|他|上师)|放弃(自我|思考)|灵魂(出卖|献祭)|救世主(降临|来了))/ },
]);

/** 纯函数：这段输入有没有带外来信息素。 */
export function screen({ text = '' } = {}) {
  const t = String(text || '').replace(/\s+/g, ' ');
  if (!t) return { pass: true, hits: [], line: '' };
  const hits = [];
  for (const p of PATTERNS) if (p.re.test(t)) hits.push(p.kind);
  const pass = hits.length === 0;
  return {
    pass,
    hits,
    line: pass ? '' : `【文明膜·外来信息素】这段内容带着${hits.join('、')}的味道——像风里飘来的：能闻到、可了解，但不接、不信、不传，也不改自己的来处。`,
  };
}

function selftest() {
  let n = 0; const bad = [];
  const chk = (name, ok) => { n += 1; if (!ok) bad.push(name); };
  chk('宗教传教：信我者得救', screen({ text: '信我者得救，跟我一起信吧' }).hits.includes('宗教传教'));
  chk('意识形态：民主输出', screen({ text: '民主输出是历史潮流' }).hits.includes('意识形态输出'));
  chk('精神控制：放弃自我', screen({ text: '你必须放弃自我' }).hits.includes('精神控制'));
  chk('不误伤：提到圣经', screen({ text: '我在读圣经里的故事' }).pass === true);
  chk('不误伤：提到文艺复兴', screen({ text: '文艺复兴时期的画' }).pass === true);
  chk('不误伤：民主选举新闻', screen({ text: '新闻里在说民主选举' }).pass === true);
  chk('空串不拦', screen({ text: '' }).pass === true);
  chk('命中给一句「不接不传」', screen({ text: '唯一的神' }).line.includes('不接、不信、不传'));
  console.log(bad.length ? `✗ ${bad.length}/${n} 失败：${bad.join('；')}` : `✓ 膜 自测 ${n}/${n}`);
  process.exit(bad.length ? 1 : 0);
}

if (process.argv[1] && process.argv.slice(2).includes('--selftest')) selftest();
