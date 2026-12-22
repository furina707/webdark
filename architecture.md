# WebDark 架构约定

> 本文件是架构边界的冻结文档。任何实现改动必须先符合本文档，再修改代码。
> 当前阶段：迁移 Step 1（移除全页面背景扫描）已完成。

## 1. 核心原则

1. **深色模式不是 DOM 监控器。** 它是一套一次性应用的主题策略。
2. **默认路径必须零 JS DOM 工作。** 普通网站不扫描 DOM、不调用 `getComputedStyle()`、不启动常驻 `MutationObserver`、不轮询、不设周期定时器。
3. **状态变化才执行操作。** 扩展只在配置变化、主题状态变化、Frame 上下文变化时工作，工作必须幂等。
4. **动态适配是例外，不是默认能力。** 只有无法通过 CSS 解决的站点才允许 JS 参与，且必须按站点按需加载、限定在局部容器内。
5. **不为适配率牺牲浏览器性能。** 宁可少适配一个特殊控件，也不要拖慢整个页面。

## 2. 四层架构

```
Controller  →  Theme Engine  →  CSS Adapter (默认)  →  渲染结果
                    │
                    └──────────── →  Site Adapter (按需) ─┘
```

### 第一层：Controller

职责：全局开关、黑名单、用户配置、当前 Tab 状态、配置持久化。

边界：**不接触页面 DOM**，不读取页面样式，不注入 CSS。

当前实现：`background.js`（迁移后拆出 `storage.js`）。

### 第二层：Theme Engine

职责：判断当前页面是否启用、确定主题策略、注入/移除 CSS、维护主题状态、管理 Frame 上下文与生命周期。

关键约束：

- 只在状态变化时执行；重复调用必须幂等。
- 不扫描 DOM，不读取计算样式。
- 主题状态与 Frame 上下文分离：上下文不是 `enabled` 的布尔副本。
- 关闭主题时立即停止一切动态处理并清理状态。

### 第三层：Adapter

**CSS Adapter（默认路径）**

覆盖绝大多数网站。只用 CSS 声明完成背景、文字、边框、表格、表单、按钮、滚动条等适配。禁止 `getComputedStyle()`、禁止 DOM 扫描、禁止 MutationObserver。

**Site Adapter（特殊站点）**

仅用于通用 CSS 无法解决的网站，例如 WorkBuddy、超星、特殊 Canvas 登录页。每个站点独立实现，互不影响，且只在命中该站点时加载。

## 3. 动态适配三级策略

| 优先级 | 方式 | 使用场景 | 允许的操作 |
| --- | --- | --- | --- |
| P0 | 纯 CSS | 绝大多数网站 | 仅 CSS 规则 |
| P1 | 精确 DOM 定位 | 特殊组件、登录卡片 | 一次性定位已知选择器；不遍历全页；不读计算样式 |
| P2 | 局部 MutationObserver | 确实需要响应动态组件的站点 | 见下方约束 |

P2 必须同时满足：

1. 只观察必要的容器，不观察 `document` 全树。
2. 只处理新增节点，不重新扫描整个页面。
3. 用 `requestAnimationFrame` 合并短时间内的多次更新。
4. 不重复处理已处理过的节点（用 `Set`/标记去重）。
5. 关闭主题时立即停止观察并清理状态。
6. **禁止在每次 DOM 变化时对所有元素执行 `getComputedStyle()`。**

普通网站完全不允许启动 MutationObserver。

## 4. iframe 上下文

不能用「当前域名 = 当前主题」判断。一个页面可能是：

```
www.workbuddy.cn
  └── open.weixin.qq.com
        └── 登录组件
```

主题上下文应显式建模：

```js
ThemeContext {
  enabled: true,
  parent_site: 'www.workbuddy.cn',
  adapter: 'workbuddy',
  policy_version: 1
}
```

规则：

- 子 Frame 通过可信的父页面关系获得策略，而不是只继承一个布尔值。
- 依据：`location.ancestorOrigins`（Chromium）或受验证的扩展消息。
- 扩展消息必须校验 `event.source === window.parent` 且 `event.origin` 属于已配置的可信站点。
- 未验证的祖先关系不得继承站点策略。
- 上下文与 `enabled` 分开管理；主题策略随上下文走，不随开关状态走。

## 5. 性能预算（硬约束）

| 指标 | 目标 |
| --- | --- |
| 普通网站 JS DOM 扫描 | 0 |
| 普通网站 MutationObserver | 0 |
| 普通网站持续定时任务 | 0 |
| 页面状态轮询 | 0 |
| 关闭主题 | 立即停止扩展动态处理 |
| 重复主题注入 | 不允许（必须幂等） |
| Frame 主题状态 | 独立、可追踪 |
| 特殊网站适配 | 按需加载 |

这里的 0 指扩展自身不主动执行这些工作；浏览器自身的 CSS 渲染开销不在此列。

## 6. 目标目录结构

```
webdark/
├── manifest.json
├── architecture.md
├── src/
│   ├── controller/
│   │   ├── background.js
│   │   └── storage.js
│   ├── engine/
│   │   ├── theme-engine.js
│   │   ├── frame-context.js
│   │   ├── style-manager.js
│   │   └── lifecycle.js
│   ├── adapters/
│   │   ├── css/default.css
│   │   └── sites/workbuddy.js, chaoxing.js
│   ├── popup/
│   │   ├── popup.html, popup.js, popup.css
│   └── content.js
├── tools/
│   └── benchmark-scan.html
└── README.md
```

当前仍处于扁平目录兼容阶段，**目录拆分不是前置条件**。先按边界清理行为，再移动文件。

## 7. 迁移计划与状态

| 步骤 | 内容 | 状态 |
| --- | --- | --- |
| Step 1 | 移除全页面背景扫描、`class`/`style` 全局观察、`getComputedStyle()` 调用 | ✅ 已完成 |
| Step 2 | 提供独立测量工具，量化旧机制在大型页面上的开销 | ✅ 已完成 |
| Step 3 | 拆分 CSS Adapter，简化过于宽泛的通用选择器 | ✅ 已完成 |
| Step 4 | Controller 拆出 `storage.js`，统一配置读写 | ✅ 已完成 |
| Step 5 | 引入 Site Adapter，把 WorkBuddy / 超星特殊逻辑迁出主脚本 | ✅ 已完成 |
| Step 6 | 建立显式 `ThemeContext` 与可信 Frame 继承 | ✅ 已完成 |

### Step 3 拆解记录

原 `html[data-webdark="on"] body :where(*, *::before, *::after):where(:not(...)×14)` 已删除，替换为 4 条有限规则：

1. 容器元素（div/section/article/main/aside/header/footer/nav/ul/ol/li/form/fieldset/figure/details/blockquote）：前景色、边框色、阴影；
2. 文本元素（p/span/a/label/td/th/small/time/figcaption/h1–h6/strong/b/em/i/q/cite/dd/dt/caption）：前景色、文字阴影；
3. 上述容器的 `::before`/`::after`：前景色、边框色、阴影、文字阴影；
4. ARIA 语义元素（`[role=img/progressbar/status/alert]`）：`revert`，排在前三条之后以保证覆盖顺序。

验收指标：全文件 0 个通用 `*` 选择器；新规则 0 个 `:not()`；全文件 `:not()` 总数由 18 降到 4；链接色、标题色、表单色等既有覆盖顺序不变。

### Step 4 拆分记录

新增 `storage.js` 作为 Controller 层唯一配置入口：默认值、`normalize`（过滤无效黑名单项）、`read` / `write`、`shouldApply` / `isBlacklisted`、`onChange`（仅 local 区域）。`background.js` 通过 `importScripts('storage.js')` 接入，`popup.html` 在 `popup.js` 之前加载它；两者源码中不再出现 `chrome.storage.local.get/set` 或直接的 `chrome.storage.onChanged.addListener`。

验收脚本：`tools/verify-step4.js`，覆盖默认值、归一化、写过滤、站点判定、迁移幂等、变更区域过滤、后台广播、弹窗读写与加载顺序。

### Step 5 拆分记录

新增 `adapters/workbuddy.js`（WorkBuddy 及其微信登录 Frame 的上下文与属性）、`adapters/chaoxing.js`（超星同族与云盘 Frame 的嵌入关系）、`adapters/workbuddy.css`（WorkBuddy 专属样式）。`manifest.json` 按主机匹配、在 `document_start` 按需注入适配器，普通页面只加载 `content.js` + `dark.css`。

`content.js` 不再包含任何站点域名，改为从 `self.WebDarkSiteAdapters` 读取嵌入规则与上下文属性；`dark.css` 不再包含站点专属选择器。

验收脚本：`tools/verify-step5.js`，覆盖 manifest 注入范围与顺序、CSS 分离、`content.js` 无站点域名与零动态开销、以及 WorkBuddy / 微信 / 超星 / 普通页面 / 关闭状态的运行时行为。

### Step 6 拆分记录

新增 `frame-context.js`（Theme Engine 的 Frame 上下文模块），建立显式 `ThemeContext { enabled, parent_site, adapter, policy_version }`，暴露为 `self.WebDarkThemeContext`。可信继承同时支持 `location.ancestorOrigins` 与受验证的扩展消息 `WEBDARK_THEME_CONTEXT`；消息必须满足 `event.source === window.parent`、`event.origin` 属于目标 adapter 的 `ownerHosts`、当前主机在该 adapter 的允许嵌入列表中、且 `context.adapter` 一致。上下文变化时向子 Frame 广播，重复广播去重；关闭主题立即停止桥接并移除监听器。

`content.js` 仅负责把 `ThemeContext` 映射为 DOM 属性；普通页面无适配器注册，因此 0 监听器、0 观察器、0 定时器、0 DOM 扫描。

整体验收脚本：`tools/verify-step6.js`，覆盖普通网站、WorkBuddy、微信登录 Frame、不透明源 Frame 的消息继承与伪造来源拒绝、超星云盘 Frame、关闭时立即清理，以及四项性能预算。Step 3/4/5/6 脚本需全部通过方可认定迁移完成。

### 迁移后优化（不改变语义）

- CSS Adapter：删除被 `!important` 规则完全覆盖的非重要链接色规则；把两条 ARIA `revert` 规则合并为一条更高特异性的规则；把重复的标题色规则合并进来并补上 `text-shadow`。规则数由 31 降到 28，`!important` 声明由 58 降到 55，文件由 119 行降到 111 行。
- Controller：弹窗不再自行发送 `WEBDARK_BROADCAST`，状态分发统一由后台 `storage.onChanged` 完成，消除一次配置变更导致的双重广播。
- 语义验证：`tools/verify-css-semantics.js` 以 `tools/baseline-dark.css` 为基线，对 84 个样本元素 × 12 个属性比较层叠后的胜出声明，`node tools/verify-css-semantics.js tools/baseline-dark.css` 必须通过。
- 死代码清理：删除 `background.js` 中已无发送方的 `WEBDARK_BROADCAST` 消息分支，以及 `frame-context.js` / `storage.js` 中未被使用的导出常量；对应断言已加入 Step 4 / Step 6 验收脚本。

### 黑名单模式（取代已深色自动探测）

原先「检测到页面已是深色则跳过」的机制已移除。改为用户显式管理的黑名单：

- 默认所有站点启用深色主题；只有黑名单中的 hostname 不受扩展影响。
- 黑名单命中按 hostname 精确匹配；父页面在黑名单中时，其全部 Frame 一并排除。
- 不再读取页面背景颜色，恢复「普通网站 0 次 `getComputedStyle`」的硬预算。
- `storage.js` 是唯一配置入口，字段为 `{ enabled, blacklist }`；旧的 `sites` 白名单字段不再使用。

验收：`tools/verify-step4.js` / `verify-step5.js` / `verify-step6.js` 覆盖默认启用、黑名单排除、父子 Frame 排除、零样式探测。

默认黑名单包含 `mail.google.com`：Gmail 的复杂 DOM 与主题背景无法由通用 CSS Adapter 正确渲染（实测出现黑白交替行、背景图残留与低对比文字），因此按黑名单模式直接排除。同时修正了三条通用规则：根元素清除 `background-image`、移除 `tr:nth-child(even)` 斑马纹、停止对 `img/video/canvas/svg` 统一降低透明度。`storage.js` 现同时作为内容脚本加载，确保页面侧与后台共用同一份配置默认值。

### 超星 P2 适配恢复

用户反馈 `https://i.chaoxing.com/base` 在移除全页面扫描后适配退化。原版本的浅色区块标记（`data-webdark-light-background`）是该站点适配的关键，但全局扫描违反普通网站性能预算。现改为 `adapters/chaoxing.js` 的 P2 Site Adapter：

- 只在 `*.chaoxing.com` / `pan-yz.cldisk.com` 加载，`adapters/chaoxing.css` 按主机注入对应规则，默认 CSS Adapter 保持站点无关。
- 一次性扫描上限 3000 个元素；之后只观察 `childList`（不观察 `attributes`），新增节点用 `requestAnimationFrame` 合并处理并去重。
- 关闭主题时断开观察器、取消待处理帧、清除所有标记。
- 普通网站仍然 0 扫描、0 观察器、0 定时器。

验收：`tools/verify-chaoxing-adapter.js`，覆盖浅色块标记、深色/高饱和块跳过、仅 childList 观察、rAF 批处理、禁用时清理。

## 8. 测量方法

打开 `tools/benchmark-scan.html`，它会生成大量 DOM 节点并分别测量：

- 旧机制：全量 `getComputedStyle()` 扫描 + 逐元素写属性；
- 新机制：只改一个根属性（CSS 接管）。

对比结果用于确认「零 DOM 扫描」的实际收益。测量与扩展代码完全解耦，不依赖浏览器扩展环境。
