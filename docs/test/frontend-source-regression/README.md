# 前端源代码侧回归测试规范（frontend bot 通用方法）

**版本**: v1.0  
**适用对象**: frontend bot（前端开发与源码回归 agent），以及所有需要保证“全局品牌/资源变更不漏改源文件”的前端项目  
**适用技术栈**: React / Vue / Angular / Svelte / 原生 HTML-MPA / 微前端（扫描器零依赖，Node ≥ 18 即可运行）  
**典型场景**: 更换品牌 Logo、替换 favicon、更换品牌首字占位、全局图标库换源、统一水印/品牌外链替换

---

## 一、定位：源码侧回归与功能回归的分工

品牌类变更最常见的失败不是“改错了”，而是**“改了一部分，漏了一部分”**。要保证一个不漏，首先必须把两种测试职责切开，不能揉在一个检查脚本里：

| 维度 | **frontend bot：源码侧回归（本规范）** | **test bot：功能回归（黑盒）** |
|---|---|---|
| 回答的问题 | **当前这份源码里，有没有该改的源文件漏改了？** | **部署运行后，用户在页面上看到的效果对不对？** |
| 检查对象 | 源码文件引用关系、组件渲染输出、源图片/ICO 二进制 | 浏览器实际渲染出的像素、位置、交互、线上响应 |
| 检查时机 | 开发/修改后、合并前，**在对应代码分支的工作区里** | 部署完成后，对着**运行环境** |
| 运行载体 | `pnpm test` / `npm test` / 纯 Node CLI（不依赖浏览器与 Docker） | Playwright / 浏览器实测 / 线上 HTTP 请求 |
| 绝对不做的事 | **不读 `dist/build`、不比线上 HTTP、不管 Docker 挂载与浏览器缓存** | **不读 `src/` 源文件名单、不用“src 与 dist 文件一致”当功能判据、不绑定 `?v=` 等实现细节** |

> **为什么必须切开**：如果源码检查拿“A 分支源码”去比“B 环境构建出来的 dist”，在跨分支开发或并行开发时会产生大量假失败；反过来功能测试去 grep 源码文件，又会因实现重构而误报。切开之后，两边各自只对自己的事实来源负责。

---

## 二、为什么换 Logo 总会漏？（漏改的 7 个藏匿通道）

在管理系统（Admin 后台、SaaS 控制台）里，Logo 很少只写在一个地方。排查漏改前，必须按下面 **7 类通道**逐一盘点：

1. **多布局壳（Layout Shell）分叉**
   - 前台布局、后台管理端布局（Admin 常独立用一套 layout）、登录/注册/找回密码布局、404/403/错误页布局、启动加载页（Splash）、邀请/分享落地页。
   - **典型事故**：改了共享的 `<Brand>` 组件，但某个壳没有复用它（本次 plugNmeet 的 `PortalRail` 就是独立写死的「会」方块）。
2. **多通道资源引用**
   - 模板属性 `<img src="...">`；构建期导入 `import logo from '@/assets/logo.svg'` / `require('...')`；CSS/SCSS/LESS 的 `background-image: url(...)`；HTML `<link rel="icon">`、`<link rel="apple-touch-icon">`；PWA `manifest.json` 的 icons。
3. **非图片载体**
   - 内联 `<svg>` 手绘品牌图形、图标字体 glyph（`<i class="iconfont icon-logo">`）、Base64 内嵌字符串、Canvas 绘制、**写死的品牌首字/名称方块**（如蓝底白字「会」字 `div`）。
4. **配置、环境变量与后端下发覆盖**
   - 运行时全局配置（`window.xxxConfig.logoUrl` / `customLogo`）、构建环境变量（`VITE_LOGO_URL`、`REACT_APP_LOGO`、`APP_LOGO`、`.env.*`）、后端接口/数据库系统设置里的“外观 Logo”字段。
   - **典型事故**：代码全换了，但后端数据库里存着旧 logo URL，前端渲染时被配置覆盖。
5. **同名/近似名的多副本资源文件**
   - `src/assets/logo.png`、`public/logo.png`、`static/logo.png`、旧 `logo-old.svg`、`logo_new.png` 同时存在。改了 `src` 里那份，而某个页面直接引了 `public` 那份。
6. **非页面模板中的品牌元素**
   - 邮件 HTML 模板、打印样式与打印页抬头、社交分享 `og:image`、登录页背景图、Electron/客户端“关于”页图标。
7. **边界混淆（误伤与漏判同时发生）**
   - 把功能图标（如“快速会议”的闪电按钮图标、导航菜单齿轮）误当成 Logo 要求替换，或反过来把只是长得像品牌图标的装饰占位漏掉。

---

## 三、核心方法论：TRACE 五步法

一套可跨项目复用的闭环方法：**T**ouchpoints（触点盘点）→ **R**oute（统一收口）→ **A**udit（白名单与资产审计）→ **C**ontract tests（契约固化）→ **E**dge separation（边界切分）。

### T — Touchpoints：触点盘点（先列地图，再动手）

不要一上来就全局替换。先产出**两张表**（可写进变更说明或提交描述）：

**表 1：页面触点表（按用户能看到的界面位置枚举）**
用下面的**通用页面排查清单**逐项打勾，标明“有 / 无 / 不适用”，不适用必须写原因：

- [ ] 登录页 / 注册页 / 找回密码页 / 验证码页左上角或居中 Logo
- [ ] 主工作台顶部栏 / 侧边栏 Logo
- [ ] 独立管理后台（Admin）顶部栏 / 侧边栏 Logo（重点检查是否复用前台壳）
- [ ] 个人工作台 / 首页独立导航栏或首页入口小图标（**本次 `PortalRail` 就藏在这类独立小图标里**）
- [ ] 启动页 / 加载过渡页 / 无权限 403 / 404 / 维护页 / 空状态引导页
- [ ] 弹窗标题栏 / 抽屉标题栏 / 邀请与分享弹窗里出现的品牌图标
- [ ] 浏览器标签页 `favicon`、`apple-touch-icon`、`manifest.json` 图标、`og:image`
- [ ] 打印模板 / 导出文件抬头 / 邮件模板中的品牌图
- [ ] 微前端子应用或 iframe 内嵌页面自己的头部

**表 2：代码引用触点表（按资源与符号枚举）**
用与框架无关的全仓搜索找线索，把所有命中点归类：

| 搜索目标（正则线索） | 要找什么 |
|---|---|
| 现有资源文件名（如 `logo\.(png\|svg\|ico)`、`favicon`） | 直接引用路径、import、CSS `url()`、HTML `<link>` 的所有文件 |
| `rel=["'](shortcut )?icon["']`、`apple-touch-icon`、`manifest` | HTML 头部图标声明、PWA 配置 |
| `background(-image)?\s*:.*url\(` | 写在 CSS 里的背景 Logo（CSS 扫描极易被只查 JSX/HTML 的脚本漏掉） |
| `logoUrl\|brandLogo\|customLogo\|LOGO_URL` | 配置注入与运行时下发读取点 |
| `window\..*Config\|import\.meta\.env\.\w*LOGO\|process\.env\.\w*LOGO` | 运行时/构建期环境覆盖入口 |
| 品牌首字/名称容器（如 `bg-primary.*rounded` 且含短文本、`>首字</(div\|a\|span)>`） | 用纯文字或色块冒充 Logo 的硬编码占位 |

**孤儿与多副本检查（必做）**：
列出 `assets/`、`public/`、`static/` 下所有名字含 `logo` / `brand` / `favicon` 的文件，标注每个文件“被哪些源码引用”。对**没有任何引用的孤儿品牌旧文件**：直接删除（防后人误用），或在文档中明确标记保留原因。不允许留着“一半引用旧文件、一半引用新文件”的灰色状态。

---

### R — Route：统一收口（Single Source of Truth）

漏改的长期解药是让“以后想漏改都难”，而不是每次靠人记得多改几个地方：

1. **默认品牌资产引用收敛到唯一模块**
   - 例如一个 `brandAssets.ts`（导出 `brandLogoUrl(surface, theme)` / `getBrandAsset()`）或一个 `<BrandLogo />` 组件。
   - 浅/深色 Logo、带不带缓存戳、默认路径拼接等规则只写在这一个地方。
2. **外部配置覆盖逻辑也只能住在统一入口内部**
   - `customLogo`、后端下发的 `logoUrl`、环境变量都只能在 `brandAssets` / `useBrandLogo` 内部做“有覆盖用覆盖，无覆盖用默认品牌图”的判断。
   - 业务页面只允许拿统一入口的结果，不允许自己再读一遍 `window.config.logo` 或环境变量。
3. **品牌占位图形同样收敛**
   - 如果允许“无图时显示首字方块”作为兜底，这个兜底必须写在 `<BrandLogo />` 内部统一控制；**禁止业务页面自行手写品牌首字色块**（否则换 Logo 时它们不会跟着变，本次的「会」方块正是这类残留）。

---

### A — Audit：白名单与资产指纹审计（证明“没有旁路”）

#### 1. 核心思想：为什么用白名单，不用黑名单？

- **黑名单（找旧名字）不可完备**：旧 Logo 可能被改名（`logo_v2.svg`）、换格式（`.png` 变 `.svg`）、内联成 SVG 代码、换成首字方块、从后端字段读出来。你永远不知道漏检了哪种写法。
- **白名单（许可集封闭）可反证无旁路**：规定“**只有这 N 个文件允许引用品牌资源/调用统一入口，其他所有文件出现即违规**”。
  - 只要白名单里的文件都已经被正确改好，那么全仓就不可能有任何未被检查到的旁路漏改。
  - 以后任何人**新写一个文件绕过统一入口**直接引 Logo 图，审计立刻报错并打印文件名。

#### 2. 四类审计规则（本目录通用审计器原生支持）

| 规则类型 | 作用 | 配置字段示例 | 典型用途 |
|---|---|---|---|
| `allowlist`（引用白名单） | 正则命中的文件必须落在 `allowed` 列表内（`allowed` 条目以 `/` 结尾可作目录前缀） | `pattern` + `allowed` | 限制只有统一入口和批准的接入口能引用 `logo.svg` / 调用 `getBrandLogo()` |
| `forbid`（禁用模式） | 任何非排除文件命中即违规 | `pattern`（+ 可选 `exclude`） | 禁止写死品牌首字方块、禁止旧 CDN 外链、禁止旧品牌名文案、禁止旧组件类名残留 |
| `requireInMatch`（必需声明） | 文件路径匹配 `files` 正则的文件，内容**必须**包含 `pattern` | `files` + `pattern` | 所有根目录 `*.html` 必须包含 `<link rel="icon"...>`，防新 HTML 入口漏配 favicon |
| `assetChecks`（资源指纹） | 校验源二进制文件存在、SHA-256 匹配期望值或不在禁用哈希列表、体积下限 | `file` + `sha256` / `notSha256` / `minBytes` | 防止源 PNG 没换、或换了一半（如 dark 漏换）；禁止旧 favicon 回退 |

> **按文件粒度报告**：`allowlist` / `forbid` 每个违规文件报告首个命中片段并打印项目相对路径（POSIX 斜杠），方便精确定位。

#### 3. 白名单治理铁律（最重要的一条纪律）

> **铁律：禁止通过“扩白名单”把失败的测试糊成通过！**

- **正确的白名单生成顺序**：先改完代码 → 跑审计列出“当前还有哪些文件引用品牌资源” → **逐个打开这些文件人工评审确认它们确实都是改对了的接入口** → 把评审后的集合写进 `allowed`。
- 当后续迭代中白名单测试变红时，只有两种合法处理：
  1. **业务代码改错了**（新页面绕过统一入口）→ 改业务代码走统一入口，测试自然变绿，白名单不动；
  2. **确需新增一个接入口**（例如新增了一种特殊载体）→ 必须在提交说明里单独写明“为什么新增白名单条目”，与业务变更清晰对应，frontend bot 不得为了消红自行追加白名单。
- 同理，`<HeaderLogo>` 渲染契约断言里如果断言 `?v=` 或某个具体参数名，等于把实现细节焊死——源码组件测试应断言“组件 `src` 等于统一入口函数输出”（引用同一函数验证契约关系，而非硬编码字符串字面量），硬编码 URL 字符串只放在 `brandAsset` 纯函数自身的单测里。

#### 4. 特殊情况处理

- **CSS 背景图**：确保 `extensions` 包含 `.css/.scss/.less`（工具默认已含），`pattern` 用文件名正则即可同时扫到 `url(...)`。
- **内联 SVG / Base64**：优先禁止品牌 Logo 内联散落（`forbid` 匹配品牌 SVG 特有的 `viewBox` + 特征 path 前缀，或禁止在业务组件中写多行 `<svg>` 品牌图）；Base64 默认禁止出现在非白名单文件（`forbid` 匹配 `data:image/(png|svg\+xml);base64` 且设品牌资源白名单），统一由资产模块管理。
- **多尺寸 ICO / 多帧图**：不能只用文件大小判断，配 `notSha256: [旧ICO哈希]` 拒旧，必要时在项目 vitest 里补帧结构断言（参考本仓 `brandSourceAudit.test.ts`）。

---

### C — Contract tests：把审计固化成测试门禁

源码审计必须能被一条标准测试命令触发，不能只存在文档里让 bot“看着办”。

本目录提供零依赖工具 `brand-source-audit.mjs`（CLI + 可导入库二合一），项目只需维护一份自己的 `*.brand-audit.json` 配置。三种接入方式任选其一（推荐方式 A）：

#### 方式 A：接入项目 `package.json` 测试脚本（任何框架通用，零测试框架依赖）

```json
{
  "scripts": {
    "test:source-brand": "node scripts/source-audit/brand-source-audit.mjs --config scripts/source-audit/brand-audit.json",
    "pretest": "npm run test:source-brand"
  }
}
```

这样无论是 `pnpm test` 还是 `npm test`，都会在单测前先跑源码白名单审计（不想挂 `pretest` 就显式并列到 `test` 命令里）。

#### 方式 B：接入 Vitest / Jest / `node:test`（可以和其他渲染契约测试放一起）

工具导出纯函数 `runAudit(config, rootDir)`，返回 `{ ok, checkedFiles, checkedAssets, violations }`。在测试文件中：

```ts
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest'; // Jest 同理
import { runAudit } from '../../../scripts/source-audit/brand-source-audit.mjs';

const config = JSON.parse(readFileSync('scripts/source-audit/brand-audit.json', 'utf8'));

describe('品牌资源源码白名单审计', () => {
  it('src 下无旁路引用、无残留占位、源资源已更新', () => {
    const result = runAudit(config, process.cwd()); // cwd 为项目根目录
    expect(result.violations).toEqual([]); // 失败时直接打印所有违规文件与原因
  });
});
```

**同时建议加两条测试层加固**（思想同本仓 `brandSourceAudit.test.ts`）：
1. **合成变异测试**：构造一份带“假的新违规文件”的临时目录喂给 `runAudit`，断言它**确实能检出违规**（证明测试没写错成正则永不命中）。
2. **组件渲染契约断言**：用真实渲染验证统一入口组件输出，而不是只看文件源码字符串。

#### 各框架组件渲染断言示例（针对统一入口 `<BrandLogo>` / 壳组件）

| 技术栈 | 渲染方式 | 最小断言思路（用 `renderTo...` 输出 HTML 字符串，无需 DOM 环境） |
|---|---|---|
| React | `import { renderToStaticMarkup } from 'react-dom/server'` | `expect(renderToStaticMarkup(<HeaderLogo/>)).toContain(brandLogoUrl(...))`（store/config 外部边界用最小 mock） |
| Vue 3 | `import { renderToString } from '@vue/server-renderer'` + `createSSRApp` | `const html = await renderToString(createSSRApp(BrandLogo))`，断言 `html` 包含期望的 `src` |
| Angular | `TestBed` + `fixture.nativeElement.innerHTML`（需 TestBed 环境） | 检查 `<img>` 的 `src` 属性等于 `brandAssetService.logoUrl()` 输出 |
| 纯 HTML / 多页 MPA | 无需框架渲染，直接用审计器 `requireInMatch` / `allowlist` 规则扫 HTML 与 JS | 检查每个入口 HTML 的 `<link>` / `<img>` 指向统一品牌资源 |

---

### E — Edge separation：边界切分与移交清单

**源码侧回归坚决不管的事**（交给 test bot 功能回归）：
- `dist/`、`build/` 产物内容、Docker 挂载路径与卷同步、线上 HTTP 缓存头；
- 浏览器本地图片缓存（前端可以用缓存戳规避，但“是否带缓存戳、叫什么参数名”是实现细节）；
- 运行环境里**外部配置中心、数据库已存值**当前是什么值（例如数据库里已经保存了旧 logo URL）。

**对于“后端/配置下发 Logo”的双边配合规则**：
- **frontend bot（源码侧）负责**：测试 `brandAssets` / `useBrandLogo` 的**读取逻辑正确**——模拟“有配置下发时优先用下发值、未配置或配置非法 URL 时用默认新品牌图”两条分支都符合预期。
- **test bot（功能侧）负责**：在真实环境核对**实际下发的配置值本身**已经是新 Logo（若数据库/后台设置里还是旧值，属于运行配置未更新，应由 test bot 报出，而不是让源码审计背锅）。

---

## 四、品牌 Logo 与功能图标的判别准则（防误伤）

白名单和禁用规则最容易犯的错是“把不该换的功能图标也逼成 Logo”。审计前用 **三问判别法**给每个触点分类：

1. **去掉它，用户还认得出这是同一个产品品牌吗？**（左上角品牌标、登录页大标、favicon → 品牌；导航栏“首页/消息/设置”小图标 → 功能图标）
2. **换一个业务功能名称，这个图标含义会变吗？**（「快速会议」配闪电，改叫「一键开会」还是闪电 → 功能图标，换 Logo 不应碰它）
3. **它是不是只是借用了品牌色块容器来装饰文字/菜单？**（像「会」字首字方块，本质是“品牌占位”→ 应归入品牌 Logo 组件统一处理，而不是散在各处）

| 元素 | 分类 | 源码审计策略 |
|---|---|---|
| 页面左上/顶部 Logo、登录页主标、品牌首字方块兜底 | 品牌身份 | 强制走统一入口；禁止手写首字方块（`forbid`） |
| favicon、`apple-touch-icon`、manifest 图标 | 品牌身份 | `assetChecks` 校验源文件哈希 + `requireInMatch` 校验 HTML 声明 |
| 菜单导航图标（会议/历史/设置）、功能操作图标（闪电/加号） | 功能语义 | 加入“防误改”保护断言（保持原图标集，不纳入品牌替换白名单压力） |

---

## 五、frontend bot 标准作业流程（SOP）

当 frontend bot 接到“更换 Logo / 品牌图标 / 全局图片资源”指令时，按以下顺序执行：

- [ ] **1. 确认边界与范围**：确认替换对象（仅深色/浅色/全部？favicon 是否包含？功能图标明确不动），确认当前代码工作区/分支（**源码审计只在自己的分支工作区做，不去比部署目录**）。
- [ ] **2. 按 T 步盘点**：完成本规范第二、三章的「页面触点表」+「代码引用触点表」，列出 `assets/public/static` 下所有候选多副本文件及孤儿文件。
- [ ] **3. 按 R 步收口与替换**：替换源图文件（核对二进制尺寸/透明背景/深浅色），让业务接入口统一走 `brandAsset` / `<BrandLogo>`，清除手写首字方块与直引旧路径，清理孤儿旧资源文件。
- [ ] **4. 写组件与纯函数契约测试**：测 `brandAsset` 纯函数规则；渲染主要壳组件（React/Vue SSR 渲染即可）断言其输出引用统一入口结果。
- [ ] **5. 按 A 步建立白名单配置**：用本目录 `brand-source-audit.mjs` 配置规则。先让规则跑一遍看还有哪些文件命中品牌引用，逐个评审改对后写入 `allowed`。
- [ ] **6. 接入 C 步并跑全量测试**：把审计挂进项目测试命令（CLI `pretest` 或 vitest 用例），跑全量测试 + typecheck，确认全绿。**严禁为了全绿私自扩白名单或放宽正则**。
- [ ] **7. 移交与汇报**：交付报告必须包含：① 改了哪些品牌源文件与组件源文件清单；② 触点表勾选结果（哪些不适用及原因）；③ 白名单文件清单与引用了多少个源文件做扫描；④ 测试通过证据；⑤ 明确列出需要 test bot 在运行环境验证的项（特别是外部配置中心/数据库下发的 logo、浏览器缓存场景）。

---

## 六、典型漏改案例库（用真实教训固化规则）

| 案例模式 | 事故成因 | TRACE 拦截点 |
|---|---|---|
| 只改了共享 `<Brand>`，漏了首页侧栏另一个写死的色块 | 未做全仓“硬编码占位”排查，且该入口没复用组件 | **R**（禁止业务侧写首字块）+ **A**（`forbid` 扫描 `>会</(div\|a\|span)>`） |
| 只换了浅色 `logo-light.png`，忘了深色 `logo-dark.png`（或反之） | 多主题资产成对存在，只改了一张 | **T**（按深浅主题列资产）+ **A**（`assetChecks` 分别校验两个文件哈希） |
| `src/assets` 和 `public` 各有一份 `logo.png`，改了没被引用的那份 | 同名多副本，白名单只管新路径，旧路径仍被某个页面引用 | **T**（多副本归属表）+ **A**（对所有候选文件名做 `allowlist` 而非只查一个文件名） |
| 新加了一个注册页/活动页 HTML，忘了配新 favicon | 新增入口 HTML 复制时漏了 `<link rel="icon">` | **A**（`requireInMatch` 匹配所有根级 `*.html` 强制要求声明） |
| 源码全改对了，但页面仍显示旧图 | 浏览器同名图片启发式缓存 / 数据库 `customLogo` 覆盖 / `dist` 未重新构建 | **E**（明确不属于源码回归结论，移交 test bot 做功能黑盒与运行配置核对；前端侧用统一 URL 函数集中加版本戳） |
| 测试 bot 与前端 bot 互相报假错 | 拿 A 分支源码 `src` 去比 B 环境构建的 `dist` | **E**（边界铁律：源码审计永不读 `dist` 或线上 HTTP） |

---

## 七、配套文件与使用说明（本目录即插即用包）

本目录 `docs/test/frontend-source-regression/` 下文件自包含，**整目录复制到任何项目即可使用**（也可以迁移到团队公共脚本库或知识库）：

| 文件 | 用途 |
|---|---|
| `README.md` | 本方法规范正文 |
| `brand-source-audit.mjs` | 通用零依赖审计器（Node ≥18 ESM），支持 CLI 与 `runAudit` 库导入，扫描 `.ts/.tsx/.js/.jsx/.vue/.svelte/.html/.css/.scss/.less`（可配置） |
| `brand-audit.example.json` | 通用配置模板（改项目路径、正则和哈希即可用于新项目） |
| `plugNmeet.brand-audit.json` | 当前 plugNmeet 项目的真实可用配置实例（演示 4 类规则 + 3 个资源文件联合审计） |

### 配置文件字段速查

顶层字段：
- `roots`：要扫描的源码目录（相对 `--root`），默认 `["src"]`。
- `extensions`：参与扫描的文件后缀，默认覆盖 TS/JS/Vue/Svelte/HTML/主流 CSS 预处理器。
- `excludeDirs`：额外排除的目录名/路径（默认已排除 `node_modules`、`dist`、`build`、`.next`、`__tests__`、`__mocks__`、`.git`、`coverage` 等，所以测试文件里的断言字符串不会触发误报）。
- `rules`：审计规则数组（元素含 `type`、`name`、`pattern`，按类型加 `allowed` / `exclude` / `files` / `flags`）。
  - `allowed` 与 `exclude` 中条目为**相对 `--root` 的 POSIX 路径**（正斜杠）；以 `/` 结尾表示目录前缀（如 `"src/layouts/"`），否则精确匹配文件路径。
- `assetChecks`：二进制文件检查数组，每项含 `file`（相对 `--root`），可选 `sha256`（期望值，大小写不敏感）、`notSha256`（禁用哈希数组）、`minBytes`（最小字节数）。

### CLI 运行

```bash
# 方式 1：在目标项目根目录运行（--root 省略时默认当前工作目录）
node brand-source-audit.mjs --config brand-audit.json

# 方式 2：指定项目根目录与机器可读 JSON 输出（供 CI / bot 解析）
node brand-source-audit.mjs --config plugNmeet.brand-audit.json --root D:/path/to/project --json
```

退出码：`0` = 全部通过；`1` = 存在违规或资源未更新；`2` = 参数缺失。

### 已实测验证（交付前证据）

1. **通用引擎合成自测**：构造含 5 类违规（非白名单引用 PNG、`forbid` 命中、`requireInMatch` 漏声明、资源 SHA 不匹配、资源文件不存在）及非法正则的样本，全部被准确检出且无漏报，通过库导入 `runAudit` 返回结构化结果。
2. **真实项目跨分支验证**（配置 `plugNmeet.brand-audit.json`）：
   - 对含全部 Logo 修改的分支源码根运行：扫描 **538** 个源码文件、3 个资源文件，4 条规则 + 3 项资源检查**全部 PASS**（退出码 `0`）。
   - 对未合并后续修改的主工作区源码根运行：精确报出 `src/portal/ui.tsx` 与 `src/portal/components/PortalRail.tsx` 两处「会」方块及旧 `favicon.ico` 哈希（退出码 `1`），验证其能准确发现“源文件漏改/未合并”。
