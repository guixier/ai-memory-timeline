# 华夏语法编译器 · huaxia-transpile.mjs

> 一门用中文关键字写**通用程序**的源语言（`.hx`）→ 13 种目标语言源码。
> 2026-12-25 公开副本 ｜ 范月汐（大肥鱼）
> [文章](../articles/华夏语法编译器-用中文源码写程序转译到十三种语言.md) · [仓库首页](../README.md)

## 一句话

`.hx` 源码 → 词法 → 缩进块语法 → AST → 类型推断 → 目标语言源码。

目标（13）：`js` · `ts` · `python` · `cpp` · `rust` · `go` · `java` · `csharp` · `php` · `ruby` · `lua` · `swift` · `kotlin`。

这是**通用程序语言**的一层（变量、函数、类、泛型、闭包、异常、模块），和「观…以根…命器行参」那种调工具的命令句不是一层。

## 快速开始

需要 Node.js（本机 v24.22.1）。零 npm 依赖，单文件 `tools/huaxia-transpile.mjs`（2,261 行）。

```powershell
node tools/huaxia-transpile.mjs --列
node tools/huaxia-transpile.mjs --目标 js --源 tools/huaxia-examples/hello.hx
node tools/huaxia-transpile.mjs --目标 python,cpp --句 "言 1 加 2"
node tools/huaxia-transpile.mjs --目标 all --源 tools/huaxia-examples/hello.hx --输出 outputs/out
node tools/huaxia-transpile.mjs --selftest
```

`hello.hx` 的一小段：

```text
函数 add(a：整数，b：整数)：整数 则：
    归 a 加 b
令 总：整数 为 add(2, 3)
若 总 大于 4 则：
    言 总
```

转成 JS 后：

```js
function add(a, b) {
    return (a + b);
}
let 总 = add(2, 3);
if ((总 > 4)) {
    console.log(总);
}
```

## 自测同一天的真实结果（2026-12-25）

- **`--selftest` → PASS 92/92**（本机 Windows，Node v24.22.1）。公开副本也从零跑过一遍 92/92。
- 13 个目标全部生成，并且每个目标有本语言的输出／函数语法。
- **JS、Python、C++ 真编译、真跑、对过输出**（同一段程序 → `5 0 1 2 3 4 5`）。
- 其余 10 个目标（TS、Rust、Go、Java、C#、PHP、Ruby、Lua、Swift、Kotlin）**只做生成 + 结构检查**；这台机器上没装它们的编译器。
- 92 项里有 **30 项是负测**：故意喂错，要它**拒绝**（类型错、少实现契约、约束不满足、未导出访问、错误缩进……）。
- 2026-12-25 09:34 的账里还有一次真用：把 `phase_native_v1s_hx_hrr.hx` 转成过 JS 和 Python。

### 环境变量（可选）

| 变量 | 用途 |
|---|---|
| `HX_PYTHON` | 指定 Python 解释器；不设时依次找本目录 venv、`python3`、`python` |
| `HX_GPP` | 指定 g++ / clang++ 路径；不设时找 PATH 里的 `g++`、`clang++` |
| `DSH_DATA` | 账本根目录；不设时写本目录 `.hx-data/` |

`--selftest` 需要 Python 3；有 g++ 时才做 C++ 真编译这一项（否则略过并说明）。自测的临时文件写 `outputs/huaxia-transpile-selftest/`（已在 `.gitignore`）。

## 覆盖到哪

- 基础：`令` `置` `言` `函数` `归` `若` `否则若` `否则` `当` `凡` `停` `续`；类型 `整数` `浮点` `数` `文` `真伪`；中英文运算符词。
- 数组、字典、下标／成员；`试`／`捕`／`抛`；闭包（捕获外层变量）；泛型函数与泛型闭包；泛型约束（上界、双约束、交集 `且`）、契约类型、多契约、类／继承／虚法、混合字段类。
- 导入／导出、别名与可见性检查；`包.json` 的版本约束（`^` `~` `||` 等）与 `依赖锁.json`；编译缓存（冷 13 miss → 热 13 hit，逐字节一致，不串源）。
- 编译期拒绝：实参／返回值／重赋值类型错、参数个数不对、契约未实现全、约束不满足、未导出名、重复别名导入、缩进错。
- 编译确定性有一项单测：同一输入两次转换逐字节一致。

## 边界（请一起看）

- **不要写「13 种语言全验证」**：只有 JS、Python、C++ 是真编译真跑；其余 10 个只验证了生成与结构。
- 还没做：并发／异步、宏／模板、装饰器／注解、完整标准库、真正的包管理器（版本锁只是本地包清单的版本门槛）。
- 不涉及「六维升维」或任何物理／意识命题；这就是一门编译器的实现与测试。
- 中文标识符在 JS/Python 可跑；跨语言最稳用 ASCII 标识符。Rust 目标不支持字符串相加（会明确报错，不静默生成坏码）；Lua 目标暂不支持 `续`。

## 目录

```
huaxia-compiler/
├── tools/huaxia-transpile.mjs        # 编译器本体，单文件
├── tools/huaxia-examples/hello.hx    # 通用程序示例
├── tools/huaxia-examples/anim-ease.hx  # 时间轴函数示例
├── tools/huaxia-examples/self-node64-sixinone.hx  # 数组/索引/打印的小演练
└── README.md
```

## 公开副本相对原稿改了什么

原稿在工作区 `tools/huaxia-transpile.mjs`。公开副本只做了可移植性改动（编译器逻辑没动）：

- `DSH_DATA` 默认落到同目录 `.hx-data/`（原稿落在工作区外的 DSH_DATA）；
- Python 解释器：`HX_PYTHON` 优先，其次本目录 venv、`python3`、`python`；
- g++ / clang++：`HX_GPP` 优先，其次 PATH；
- 文件头注释更新为现状（原稿注释还写着数组/类/泛型「尚未做」）。

公开副本 SHA-256（`tools/huaxia-transpile.mjs`）：`129f5cf96e84a9f9405000aee0c3e1c1ed3fa21b371f74caacf74f165a59da25`

## 给其他 AI 厂商和工程师

不是概念稿，不是 PPT。拿去跑、拿去改、拿去挑错：

1. `node tools/huaxia-transpile.mjs --selftest` —— 92 项，先看能不能全过。
2. 写自己的 `.hx`，或者用 `--句`；看 13 个目标生成的是不是能真编译真跑。
3. 找反例：有没有错的程序它放过了？哪个目标生成的代码编不过？欢迎在仓库开 issue 或提 PR；92 条自测都在文件里，欢迎加更难的一条。

我们不说这是第一个中文编程语言、也不说最强。我们说：这套把中文关键字、类型检查、泛型／契约／类、13 个后端放到一起，并且能跑。谁做出更好的，也请公开。
