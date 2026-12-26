# 舞萌DX 2027 · 收藏品

一份参考 [SaltNet 收藏品页面](https://salt.realtvop.top/#/collections) 风格重做的全量收藏品图鉴。页面使用 MDUI 2 / Material 3 的视觉体系：56px 顶栏、Material 3 底部分类导航栏、筛选搜索栏、MDUI 卡片网格与全屏移动端详情弹窗。站点只有一个藏品主页，已完全去除旧版侧边导航与独立应用底栏，仅保留内容级收藏品分类底栏，内容全宽显示。所有 **7,056 条**收藏品数据完整收录，**收藏品说明信息直接展示原表原文，不再翻译**；收藏夹、关于页面、详情原始数据区均不提供。

![收藏品页面 · 浅色](preview/collections-light.webp)

## 快速启动

需要本机已安装 Node.js，无需安装任何 npm 依赖。

- 双击工作区根目录的 `启动图鉴.bat`，或双击 `site/start.bat`。
- 也可以在工作区运行：

  ```bash
  node site/server.mjs --open
  ```

- 默认地址为 `http://127.0.0.1:4173/`。若 4173 端口已被占用，脚本会自动尝试下一个端口。
- 也可使用 `cd site && python -m http.server 4173`，然后访问 `http://127.0.0.1:4173/`。

> 请通过本地 HTTP 服务器访问，不要直接双击 `index.html`。浏览器会拦截 `file://` 页面读取 `data/meta.json` 与 `data/categories/*.json`。

## GitHub Pages 部署

站点是纯静态页面，所有运行时资源（`styles.css`、`app.js`、图片、数据、字体）都使用相对路径，路由使用 hash（`#/collections`、`#/item/{category}/{id}`），因此可以直接部署到 GitHub Pages 的**项目子路径** `https://<用户名>.github.io/<仓库名>/`，无需 Node 服务、重写规则或 `404.html`。

工作区已准备好可直接上传的 **`docs/`** 目录：

- **只上传网站**：把 `docs/` 内的全部内容（包含隐藏文件 `.nojekyll`）上传到 GitHub 仓库根目录，然后在仓库 `Settings → Pages` 选择 `Deploy from a branch → main → / (root)`。
- **推送整个工作区**：根目录 `.gitignore` 已排除 `Texture2D/`、`Sprite/` 等体积很大的游戏解包目录；推送后在 Pages 设置中选择 `main` 分支的 `/docs` 目录。
- **更新部署目录**：修改 `site/` 后运行 `python site/tools/prepare_pages.py`，脚本会重新生成 `docs/`（仅包含运行所需的 `index.html`、`styles.css`、`app.js`、`assets/`、`data/`、`vendor/`、`.nojekyll`，另外附带 `preview/` 与适用于 GitHub 仓库首页的 `README.md`）。
- `site/.nojekyll` 与 `docs/.nojekyll` 用于关闭 GitHub Pages 的 Jekyll 处理；`server.mjs`、`start.bat`、`tools/`、`site/README.md` 和重复的 `site/derakkuma.png` 不会进入部署目录。

上传后的仓库首页说明见 [GitHub Pages README](<C:/Users/24551/Saved Games/SDGB 1.60 assets/docs/README.md>)。

## 风格与参考站对应关系

参考站 (SaltNet) 使用 MDUI 2 与主题色 `#8E92E1`；本项目按其收藏品页面的布局与组件重新实现，并将主题色替换为 `#ff699d` 粉色系：

| 参考站 (SaltNet collections) | 本项目 |
| --- | --- |
| 56px 顶栏，Logo + 标题 + 圆形图标按钮 | 全宽固定 56px `.app-bar`：品牌 Logo（`assets/derakkuma.png`，36px 圆形图标，favicon 同步使用）+ `舞萌DX 收藏品查询` / `By 雨月丶Amatsuki` + 主题按钮；顶栏与页面同宽，左右内边距和内容区对齐，移动端 Logo 32px；≤600px 时副标题可自动换行，窄屏手机（含 340px、320px）不再隐藏副标题；页面向下滚动时顶栏收起、筛选栏随之上移让出空间，向上滚动立即展开，回到顶部或切换分类/路由时自动展开 |
| 桌面左侧 80px Navigation Rail / 竖屏底部 Navigation Bar | 单页站点不设侧边栏与旧版独立应用底栏；只保留 56px 顶栏、筛选栏、卡片内容网格与 Material 3 收藏品分类底栏，内容全宽铺开 |
| 固定在 56–104px 的分类栏 | 改为固定在页面底部的 Material 3 Navigation Bar（桌面 76px、≤600px 64px + `safe-area-inset-bottom`）：surface-container 背景，六类入口均分整行，图标在上文字在下；当前项图标带 48×28px、14px 圆角的 secondary-container 胶囊激活指示器；每项带 Material 图标（称号 `title`、头像 `face`、姓名框 `badge`、背景 `image`、旅行伙伴 `groups`、搭档 `auto_awesome`），图标来自生成的目录 metadata；六类入口在桌面与窄屏手机均完整显示、不横向滚动；支持点击与方向键切换 |
| 固定在 104–168px 的筛选栏：`mdui-select` + 描边搜索框 | 筛选栏改固定在顶栏下方的 56–120px：Material Design 自定义下拉菜单（选中项勾选、分隔线、圆角浮层、键盘导航）+ 带浮动标签和清除按钮的搜索框 |
| `auto-fill, minmax(300px, 1fr)` 卡片网格，16px 间距 | 桌面 1440px 为 4 列；平板 2 列；≤480px 单列 |
| `mdui-card` outlined / filled 两种形态 | 统一使用 outlined 卡片，无收藏按钮 |
| 称号 `CollectionTitle`：`title-color-wrapper` 胶囊徽章、`title-color-indicator` 圆角底色、`h3.title-name`；头像/伙伴/角色 `icon-layout`；姓名框/背景 `plate-frame-layout` | 与参考站一致的 Normal / Bronze / Silver / Gold / Rainbow 徽章配色与 120px 最小宽度；称号过长时在徽章内自动横向滚动往返，不再用省略号截断 |
| 窄屏 `mdui-dialog[fullscreen]`，顶栏 + 140px 主图 + 信息行 + 获取条件 | 桌面 808px 圆角 MDUI Dialog；≤640px 全屏，主图与信息列纵向排列 |
| Toast / Snackbar | 底部 `#snackbar` 使用 `popover="manual"` 进入浏览器 top layer（同时保留 `z-index: 1000` 降级），复制编号等提示在详情弹窗与遮罩之上始终可见；支持 `safe-area-inset-bottom` |
| Material Icons + Roboto + 本地 SEGA 圆体/MO-UD ShinGo（子集化 WOFF2）；浅色 `#fff8fa` / 深色 `#1d1216` | 字体与图标已本地化在 `vendor/fonts/`，无外部 CDN 请求；显示行自动按日语/中文选择字体 |

主题色板以 `#ff699d` 为依据，重新配置了 Material 3 的 primary / secondary / tertiary / surface-container / outline 等角色：浅色背景 `#fff8fa`、深色背景 `#1d1216`，主色 `#ff699d`、浅色次级容器 `#ff9dbb`，深色模式使用对应的浅粉/玫红角色；`meta[name="theme-color"]` 随深浅主题同步为 `#fff8fa` / `#1d1216`。默认跟随系统深浅色，右上角可手动切换并记住选择。

### 更多截图

![收藏品页面 · 深色](preview/collections-dark.webp)

![Material Design 筛选菜单 · 浅色](preview/filter-menu-light.webp)

![背景分类 · 浅色](preview/frames-light.webp)

![头像详情弹窗 · 浅色](preview/detail-light.webp)

![移动端藏品页 · 浅色](preview/mobile-collections-light.webp)

## 不翻译收藏品说明信息

这是本次改版的核心规则，已在数据、卡片、搜索与详情中统一执行：

- 构建脚本 `tools/build_catalog.py` 不再生成中文说明，`cond` 字段与 `condRaw` 完全相同（7,056 条全部逐一校验）。
- **称号卡片**的主文案使用 `condRaw`，例如：
  - `title000001`：`はじめから所持`
  - `title000002`：`每次游戏将从所有收藏中随机设置！`（原表即为中文）
  - `title000011`：`maimai でらっくすをプレイ`
- **头像 / 姓名框 / 背景 / 旅行伙伴卡片**的描述使用 `genreRaw` 原文，例如 `デフォルト`、`はじまりのちほー`、`オリジナルちほー`。
- **搭档卡片**按参考站结构不显示描述，只显示名称与编号。
- **详情弹窗**的「获取说明」直接显示 `condRaw`，保留换行与所有原始字符，例如：
  - `乙姫のスタンプを10個集める`
  - `しゅわしゅわちほー complete`
  - `ずんだもんのスタンプを5個集める`
  - `　[でらっくす]/全難易度/ALL PERFECT`（称号 258147，前导全角空格为原表字符）
- **搜索索引**同样只包含原文；旧版翻译后的句子（例如「在『しゅわしゅわ区域』获得」）不再存在。
- 只有筛选下拉菜单里的分类标签使用官方 `collectionGenre/*.xml` 的 `genreName` 中文名（如「成绩」），以便与游戏中文版分类保持一致；这不是对收藏品说明的翻译。
- 卡片和弹窗中出现的「获取说明」「暂无获取说明」「默认收录」等文字是界面标签，不是对收藏品内容的改写。

## 收录范围

| 类别 | 数据文件 | 收录数量 | 分类 / 区域数 | 版本数 | 美术资源 |
| --- | --- | ---: | ---: | ---: | --- |
| 称号 | `title/*/Title.xml` | 3,644 | 13 | 14 | 文字型收藏，按稀有度色彩设计展示 |
| 头像 | `icon/*/Icon.xml` | 1,289 | 191 | 14 | 1,289 张 `UI_Icon`（128 × 128） |
| 姓名框 | `plate/*/Plate.xml` | 462 | 6 | 14 | 462 张 `UI_Plate`（720 × 116） |
| 背景 | `frame/*/Frame.xml` | 439 | 7 | 12 | 439 张 `UI_Frame`（1080 × 452） |
| 旅行伙伴 | `chara/*/Chara.xml` | 1,195 | 186 | — | 1,194 张 `UI_Chara`（512 × 512） |
| 搭档 | `partner/*/Partner.xml` | 27 | 1 | 13 | 27 张 `UI_Partner` 图标 + 25 张 `UI_PartnerResult` 全身立绘 |
| **合计** | | **7,056** | | **14 个全局版本** | **3,436 张图片，约 109 MB** |

所有 7,056 条 XML 记录都保留在目录中，包括默认、随机选择与停用条目，没有按稀有度、版权或可用性过滤数据。

## 功能

- **藏品页（默认路由 `#/collections`）**：
  - 顶部固定 56px App Bar，不设侧边栏；收藏品类别使用页面底部的 Material 3 分类导航栏；搜索使用主页筛选栏中的搜索框（也支持 `/` 快捷键）；
  - Material 3 底部分类栏（六类收藏品）：固定在页面底部，与页面同宽，桌面 76px、移动端 64px（另加 `safe-area-inset-bottom`）；每个入口为图标在上、文字在下，当前项图标带 48×28px、14px 圆角胶囊激活指示器，图标由目录 metadata 提供；桌面端与移动端六类入口均分整行、完整显示且不横向滚动；支持点击与方向键切换；内容区底部已预留底栏与安全区空间；
- 显示字体规则：含日语假名（平假名/片假名/半角片假名）→ 使用本地 `vendor/fonts/SEGA_MARUGOTHICDB.woff2`；不含假名但含中文汉字（即使混有拉丁字母、数字或符号，例如标题栏「舞萌DX 收藏品查询」与副标题「By 雨月丶Amatsuki」）→ 使用本地 `vendor/fonts/MO-UDShinGoSCGb4-Reg.woff2`；既不含假名也不含汉字的纯数字、拉丁字母或符号行（如 `#1`、`ID: 3`、`Ver 1.00`、`niconico＆VOCALOID™`）→ 使用 SEGA 圆体；空白行不标记字体。前端按显示文本块自动分类为 `data-font="jp"`（SEGA 圆体）/ `data-font="cn"`（MO-UD ShinGo），并通过 `MutationObserver` 在动态渲染、筛选、弹窗和加载更多后自动更新；底栏中文标签整行 → MO-UD ShinGo，Material 图标保持自己的图标字体；不改变游戏数据原文；
- 字体兼容与子集化：原始 `SEGA_MARUGOTHICDB.ttf` 已用 fontTools 重新保存以修复 `post` 表多余字节，使其可被 Chromium/Edge 的 OTS 校验加载；该源文件（3.9 MB）与 `MO-UDShinGoSCGb4-Reg.otf`（7.5 MB）现保存在 `tools/font-source/` 仅供重建。`tools/build_fonts.py` 从目录数据与 UI 源码收集站点实际用到的约 1,950 个字符，用 fontTools 子集化并压成 WOFF2：`SEGA_MARUGOTHICDB.woff2` 约 302 KB、`MO-UDShinGoSCGb4-Reg.woff2` 约 364 KB（体积降至约 7.6% / 4.7%），字形、名称、字重不变；源字体本来没有的字符仍与之前一样回退到系统字体。数据更新引入新字符后重新运行脚本即可补齐。
  - 固定在顶部的筛选栏：Material Design 自定义下拉菜单包含 `所有` 和当前类别的官方分类，分类严格按游戏 `CollectionGenre` 表的 **id 升序**排列（不再按数量排序）；点击按钮展开带圆角、阴影和选中勾选标记的菜单；搜索框支持名称、分类、编号、版本及原文说明的即时检索；
  - 参考站样式的卡片网格：标题型 `title-content`、方图横排 `icon-layout`、全宽图片 `plate-frame-layout`；
  - 称号使用参考站 `CollectionTitle` 彩色胶囊徽章：`title-color-wrapper` > `title-color-indicator` + `h3.title-name`，底色与阴影按 Normal / Bronze / Silver / Gold / Rainbow 区分；超长名称在徽章内自动横向往返滚动，悬停或触摸时暂停并支持手动横向滚动，`prefers-reduced-motion` 下仅保留手动滚动；
  - 每批 24 件的自动加载（进入底部哨兵时自动追加）与「点击加载」备用入口；
  - 卡片统一为 outlined 样式，无收藏按钮；标题型与图片型卡片均通过整张卡片打开详情。
- **收藏品详情弹窗**：
  - 桌面为 808px 圆角 MDUI Dialog，移动端为全屏 Dialog；
  - 顶栏仅保留左侧标题与右上角关闭按钮；上一件/下一件按钮位于右下角底栏，内容滚动时保持固定可见；
  - 主图区域 + 编号（卡片与详情显示为 `#1`、`#101` 等不补零的数字 ID；点击复制纯数字 ID，例如 `1`，不带 `#`）、类型与类型 ID、原文分类、版本、状态信息行；类型行显示 `ID: N` 徽章，映射为称号 `2`、头像 `3`、姓名框 `1`、背景 `11`、旅行伙伴 `9`、搭档 `10`；
  - 「获取说明」显示 `condRaw` 原文；不显示原始数据折叠区、JSON、源文件名或内部字段名；
  - **搭档语音试听**：搭档详情新增「搭档语音」区块，不展示语音列表，只提供「随机播放搭档语音」与停止按钮，与游戏逻辑一致地从该搭档语音库（`Voice_Partner_{id}` ACB`）中随机播放一条（不与上一条重复）；关闭弹窗或切换条目时自动停止。进入搭档小屋（`partnerRoomEntryVoice`）与亲密度提升（`intimateUpVoice01~03`）随机多段的语音各段都参与随机；
  - **版权联动搭档立绘**：`ずんだもん`、`超てんちゃん` 在游戏内没有专属结算立绘（`UI_PartnerResult` 为でらっくま占位图），详情改用其导航角色（`naviChara`）的整身贴图，并以较高纵向比例显示；
  - 详情支持深链 `#/item/{category}/{id}`，关闭后回到原来的筛选/搜索/滚动位置。
- **已移除的页面**：不提供收藏夹与关于页面；旧地址 `#/favorites`、`#/about` 以及旧版 `filter=fav` 参数都会自动清理并回到藏品页。
- **快捷键**：`/` 聚焦搜索；分类标签支持 `←` `→` `Home` `End`；筛选菜单支持 `↑` `↓` `Home` `End` `Enter` `Space` `Esc`、Tab 与点击外部关闭；Dialog 支持 `Esc` 与点击遮罩关闭。
- **可访问性与动效**：原生 `<dialog>` 焦点管理、ARIA 标签、焦点样式、`prefers-reduced-motion`、MDUI 风格 Ripple。

## 目录结构

```text
site/
├── index.html                 页面骨架
├── styles.css                 MDUI / Material 3 风格样式
├── app.js                     路由、列表、搜索、筛选、弹窗、主题
├── server.mjs                 零依赖本地静态服务器
├── start.bat                  启动并打开浏览器
├── .nojekyll                  关闭 GitHub Pages 的 Jekyll 处理
├── derakkuma.png              用户提供的网站图标原图
├── README.md
├── data/
│   ├── catalog.json           全量收藏品目录（约 2.8 MB，供自测与外部工具使用，页面运行时不加载）
│   ├── meta.json              运行时的轻量元数据（分类、版本、计数）
│   └── categories/*.json      按类别拆分的运行时数据（title/icon/plate/frame/chara/partner）
├── assets/                    3,436 张 WebP 图片（约 109 MB）
│   ├── derakkuma.png          顶栏品牌 Logo 与 favicon 共用图标
│   ├── icons/                 头像
│   ├── plates/                姓名框
│   ├── frames/                背景
│   ├── chara/                 旅行伙伴
│   ├── partners/              搭档图标
│   ├── partners-full/         搭档全身立绘（版权搭档为导航角色整身贴图）
│   └── partner-voice/         搭档语音 MP3（27 位搭档，2,403 段，约 26 MB）
├── vendor/fonts/              Roboto、Material Icons、子集化 WOFF2 的 SEGA_MARUGOTHICDB 与 MO-UDShinGoSCGb4-Reg
├── preview/                   本说明使用的 6 张截图
└── tools/
    ├── build_catalog.py       从游戏 XML 与 AB(AssetBundle) 重建目录和图片（支持 A001/A005 更新包），并索引已解码的搭档语音
    ├── build_voices.py        从 SoundData 的 Voice_Partner ACB/AWB 解码搭档语音为 MP3
    ├── cri_utf.py             CRIWARE @UTF（ACB）表解析：语音名 → AWB 波形
    ├── build_hca.bat          用 MSVC 编译 tools/hca/hca2wav.exe（vgmstream clHCA 解码器）
    ├── hca/                   clHCA 解码器源码（来自 vgmstream）与 hca2wav 驱动
    ├── build_fonts.py         按实际用字子集化两个 CJK 显示字体并输出 WOFF2
    ├── font-source/           原始 SEGA 圆体 TTF 与 MO-UD ShinGo OTF（仅构建用，不部署）
    ├── requirements-build.txt 构建依赖（Pillow、UnityPy、fonttools[woff]）
    ├── prepare_pages.py       生成可直接上传的 GitHub Pages 目录（工作区 docs/）
    └── selftest.html          真实浏览器内的功能/响应式自测
```

## 数据与美术处理

- **数据来源**：`C:\Users\24551\Saved Games\SDGB\SDGB1.60\Package\Sinmai_Data\StreamingAssets` 下的 `A000` 以及后续更新包（如 `A001`、`A005`）中的六类 XML 与 `collectionGenre`。脚本会按 `A000 → A001 → A005 → …` 升序叠加：后包的 XML、分类文件与 AB 资源会按相对路径或条目 ID 覆盖前包，新条目直接加入。显示名称、版本、稀有度、分类原文、获取说明全部按原字段读取。称号详情中的稀有度直接显示原表 `rareType`（如 `Gold`），不再使用中文标签映射。
- **分类中文名与顺序**：仅用于筛选下拉菜单和界面标签，读取 `collectionGenre/*.xml` 的 `genreName` 与 `name/id`。每个分类的 `id` 写入目录 `meta.categories[].genres[].id`，并严格按 `id` 升序生成下拉菜单；旅行伙伴表内有 8 个写法略有差异的日文区域名（如 `BLACK ROSEちほー` 与 `BLACKROSEちほー`、`Project DIVAちほー2` 等），构建时通过去空白归一化匹配官方中文分类。
- **美术来源（直接读取游戏 `.ab`）**：构建脚本通过 UnityPy 读取各更新包的 `AssetBundleImages/**/*.ab`（UnityFS），解码其中的 Texture2D 后直接写成保留透明通道的 WebP，不再需要工作区 `Sprite/` 中预先解包的 PNG：
  - `icon/ui_icon_{id:06d}.ab` 的 `UI_Icon_{id:06d}` → `assets/icons/{id}.webp`（头像）
  - `nameplate/ui_plate_{id:06d}.ab` 的 `UI_Plate_{id:06d}` → `assets/plates/{id}.webp`（姓名框）
  - `frame/ui_frame_{id:06d}.ab` 的 `UI_Frame_{id:06d}` → `assets/frames/{id}.webp`（背景）
  - `chara/ui_chara_{id:06d}.ab` 的 `UI_Chara_{id:06d}` → `assets/chara/{id}.webp`（旅行伙伴）
  - `partner/ui_partner_{id:06d}.ab` 的 `UI_Partner_{id:06d}` → `assets/partners/{id}.webp`（搭档图标）
  - `partner/ui_partnerresult_{id:06d}.ab` 的 `UI_PartnerResult_{id:06d}` → `assets/partners-full/{id}.webp`（搭档全身立绘）
  - 版权联动搭档（`isCopyright=true`，27 ずんだもん / 33 超てんちゃん）的 `UI_PartnerResult` 是占位图，改读 `navichara/sprite/parts/ui_navichara_{naviChara}/` 中的整身贴图 → `assets/partners-full/{id}.webp`
- **搭档语音来源**：`StreamingAssets/A000/SoundData/Voice_Partner_{id:06d}.acb + .awb`（CRIWARE ACB + AFS2 波形库，HCA 以 cipher 56 加密，密钥 `7F4551499DF55E68`）。`build_voices.py` 用 `tools/hca/hca2wav.exe`（vgmstream 的 clHCA 解码器，见 `build_hca.bat`）把每条 HCA 解为 WAV，再由 ffmpeg 转为 48 kHz 单声道 48 kbps MP3 写入 `assets/partner-voice/{id}/`；语音名取自 ACB 的 `CueNameTable`，经 `Cue → Sequence → Track → TrackEvent → Synth → Waveform → StreamAwbId` 追溯到 AWB 中的波形。`build_catalog.py` 只索引磁盘上已存在的 MP3（`voices[].files`），没有解码也不会影响目录构建（`--no-voices` 可跳过）。
- **语音过滤**：解码后自动丢弃峰值低于 -60 dBFS 的静音片段（各搭档普遍静音的 `VO_000082/083/103/104/109/112/190–199/206/209/210/243` 等）；搭档 17/22/26/27/29/33/34 只带有复用其他角色录音的占位语音，构建时按 `build_voices.py` 中的 `PLACEHOLDER_RANGES`（80–88、103、104、109、113、151–153、155、157–159、187、188、190–206、209、210、222、243–245、253、254）整段排除，搭档 33 另排除 `VO_000265`（`PLACEHOLDER_EXTRA`），搭档 22/26/27/33/34 另排除 `VO_000133`（含 -1/-2）与 `VO_000246–248`，规则可随版本更新调整。
- 更新包覆盖示例：若 `StreamingAssets/A005/AssetBundleImages/icon/ui_icon_000001.ab` 存在，会覆盖 `A000` 中的同编号包；`A005/icon/icon999901/Icon.xml` 这类新条目会追加到目录并按其编号寻找相同编号的 `.ab`。`site/tools/.art-cache.json` 记录每个输出图对应的 AB 路径、大小、mtime 与解码管线版本，更新包替换 AB 后只重新转换受影响的图片；本地缓存已加入 `.gitignore`。
- 网站目录自包含，离线亦可浏览；发布到 GitHub Pages 时使用的 `docs/` 不包含构建脚本与缓存文件。
- **称号**：游戏中只有文字，没有位图。卡片与详情主图使用参考站的 `CollectionTitle` 胶囊徽章（`title-color-wrapper`、`title-color-indicator`、`h3.title-name`，最小宽度 120px、圆角 30px、16px/500 字重）；超长称号不使用省略号，而是在徽章内自动往返滚动，悬停/触摸暂停并允许手动滚动，`prefers-reduced-motion` 下仅保留手动滚动。
- **称号 258147**：原表名称为一个全角空格（`U+3000`），卡片与详情弹窗均按原样显示该字符，不替换为占位名称；获取说明同样保留原文中的前导全角空格，不在界面中裁切或改写。
- **停用旅行伙伴**：`chara559999`「希望钥匙」原表 `disable=true`，资源包没有对应立绘，以占位图保留；获取说明为空时显示「暂无获取说明」。
- **版权联动搭档**：`partner000027`「ずんだもん」与 `partner000033`「超てんちゃん」原资源包没有专属全身立绘（`UI_PartnerResult` 为默认角色占位图），因此卡片与弹窗使用正确的 `UI_Partner` 图标，并给出界面提示。

## 本地验证

1. **数据与图片校验（Python）**：
   - 六类计数与 7,056 总数一致，每类编号唯一；
   - 7,056 条记录全部满足 `cond === condRaw`；
   - 3,436 条图片引用全部存在且可被 Pillow 读取，尺寸为 128×128 / 720×116 / 1080×452 / 512×512。
   - 全量图片已改为从 `A000/AssetBundleImages` 的 3,451 个 `.ab` 中解码转换：3,436 个输出全部成功且无缺失 AB；再次构建可命中 3,436 条缓存。
   - 已用临时 `A001`、`A005` 更新包验证：后包 XML 覆盖前包、新条目追加、AB 覆盖与新增 AB 转换均生效，随后已恢复到正式 `A000` 构建结果。
2. **真实浏览器自测（Microsoft Edge 159，`site/tools/selftest.html`）**：
   - 启动服务器后打开 `http://127.0.0.1:4173/tools/selftest.html`；
   - 在 1440×900 桌面视口与 390×844 移动视口中通过真实 DOM 交互验证：布局尺寸、字体、四列/单列网格、六个标签切换、Material Design 筛选菜单的展开/选中/勾选/键盘导航/Esc/点击外部关闭与视口适配、原文搜索、旧翻译不可检索、自动/点击加载更多、MDUI 卡片结构、详情弹窗、原文说明一致性、主题切换与横向溢出；
   - 同时验证：详情弹窗关闭按钮位于右上角、上一件/下一件按钮固定在右下角底栏（桌面与移动端均验证）；本地日语 `SEGA_MARUGOTHICDB` 与中文 `MO-UDShinGoSCGb4-Reg` 字体加载成功；含假名的标题说明行自动标记 `data-font="jp"` 并使用 SEGA 圆体；含中文且无假名的行（称号、底栏中文标签、含 `DX` 的标题栏「舞萌DX 收藏品查询」及副标题「By 雨月丶Amatsuki」）标记 `data-font="cn"` 并使用 MO-UD ShinGo；纯数字与符号行（`#1`）和纯拉丁符号分类名（`niconico＆VOCALOID™`）标记 `data-font="jp"` 并使用 SEGA 圆体；底栏整体、按钮与标签均为 `data-font="cn"` 并使用 MO-UD ShinGo，底栏 Material 图标保持 Material Icons；网页主题色为 `#ff699d` 粉色系（`--theme-seed`、`--md-primary`、`--md-secondary-container` 与 `theme-color` 同步验证）；分类栏改为固定在视口底部的 Material 3 底栏（桌面 76px、移动端 64px），筛选栏移至顶栏下方 56px；当前项图标带 48×28px、14px 圆角胶囊激活指示器，移动端六类入口均分整行、完整显示且内容区已预留底栏空间，不再横向滚动；页面下滑时顶栏收起且筛选栏上移而底栏保持固定，上滑时顶栏展开并恢复原位，回到顶部保持展开且不引入横向溢出；收藏品详情显示类型 ID（示例头像为 `ID: 3`），六类 metadata 的 `typeId` 映射为称号 2 / 头像 3 / 姓名框 1 / 背景 11 / 旅行伙伴 9 / 搭档 10；收藏品显示与复制使用不补零的数字 ID（`#1` / 复制 `1`）且不带井号；所有分类的 `genres[].id` 均存在且严格升序，筛选菜单顺序与目录 metadata 一致；移动端 340px 窄屏仍完整显示顶栏副标题且无横向溢出；详情弹窗打开时底部 toast（`popover="manual"` 且 `:popover-open`）保持可见并处于 top layer；六个分类入口均显示对应 Material 图标；重新生成目录后保留 XML 原始名称与说明空白、分类图标 metadata 正确且 7,056 条 `cond === condRaw`；顶栏品牌区加载 `assets/derakkuma.png` Logo 并显示站点标题、桌面与移动端顶栏均与页面内容等宽且贴齐左右边缘；浏览器标签图标为 `assets/derakkuma.png`；称号卡片与详情使用参考站 `CollectionTitle` 的标准类名、120px 徽章尺寸、圆角 30px、16px/500 字体与配色，最长称号在卡片和详情中可实际横向滚动且没有省略截断；已移除 `RARE_LABELS`、`RARE_KEYS` 与旧称号横幅；页面在桌面和移动端都没有侧边栏或旧版独立应用底栏；称号 258147 的卡片和详情标题均按原样显示全角空格且没有额外占位说明；无收藏按钮与收藏/关于入口；访问 `#/favorites` 和 `#/about` 会回到藏品页；旧 `filter=fav` 参数被清理；桌面与移动端详情均不显示原始数据区或 JSON；
   - 结果：**122 项通过，0 项失败**，无未捕获脚本错误。
   - 注：若浏览器装有 Dark Reader 等强制深色扩展，扩展可能改写页面配色；验证时使用无扩展的 InPrivate 窗口，截图亦在无扩展环境中生成。

## 重新生成数据

最省事的方式是双击工作区根目录的 `update_data.bat`：它会依次检查依赖、编译 HCA 解码器（如缺失）、重建目录与图片、重新子集化显示字体、解码搭档语音、再把语音索引写回目录，最后打开站点预览。可附加参数：`update_data.bat <StreamingAssets 路径>`、`--force`（忽略缓存全部重新解码）、`--no-open`（不打开浏览器）。

先安装构建依赖（UnityPy 用于直接解码游戏 `.ab`，Pillow 用于写入 WebP，fontTools 用于子集化字体）：

```bash
python -m pip install -r site/tools/requirements-build.txt
```

若游戏或更新包有更新，可在工作区运行：

```bash
python site/tools/build_catalog.py                  # 读取 A000 与所有自动发现的 A### 更新包；图片增量转换
python site/tools/build_catalog.py --force-images   # 清空已生成的 WebP 并从 AB 全部重新解码
python site/tools/build_catalog.py --skip-images    # 只重建 data/catalog.json 及运行时拆分数据（不需要 UnityPy）
python site/tools/build_fonts.py                    # 按当前用字重新子集化两个 CJK 字体为 WOFF2（需要 fonttools[woff]）
site\tools\build_hca.bat                            # 首次：编译 HCA 解码器（需要 MSVC Build Tools）
python site/tools/build_voices.py                   # 解码搭档语音（需要 hca2wav.exe 与 ffmpeg）；--partners 27 33 可只处理部分搭档
```

脚本默认读取：

- 根目录：`C:\Users\24551\Saved Games\SDGB\SDGB1.60\Package\Sinmai_Data\StreamingAssets`
- 自动发现的更新包：同目录下所有 `A###` 文件夹（按名称升序：`A000, A001, A002, A005, …`）
- 每个包的 XML 位于 `{title,icon,plate,frame,chara,partner}/*/*.xml` 与 `collectionGenre/*/*.xml`；图片位于 `AssetBundleImages/**/*.ab`

常用参数：

- `--data-root <StreamingAssets 路径>`（别名 `--streaming-assets`）：指定含 `A000`/`A001`/`A005` 的根目录。
- `--a000 <路径>`：兼容旧参数，可传 `A000` 目录或整个 `StreamingAssets` 目录；同级 `A###` 更新包仍会自动叠加。
- `--packs A000 A001 A005 ...`：显式指定参与叠加的包目录，按从低到高的优先级排列（覆盖自动发现）。
- `--force-images`、`--skip-images`、`--workers N`（默认最多 6 线程；UnityPy 解码与 WebP 写出均在受控线程池内完成）。
- `--sprite` 已移除：图片转换不再使用 `Sprite/` 预解包 PNG。

更新包覆盖规则：

- XML：先收集每个包内匹配的 XML，后包中相同相对路径（同名条目）覆盖前包；只存在于前包或新包中的条目都会保留。
- AB：按文件名前缀与数字 ID 建立索引（如 `ui_icon` + `1`），后包覆盖前包；即使文件放在 `AssetBundleImages` 下的不同子目录也能按编号覆盖。目录里额外存在但没有对应条目的 AB 会被忽略。
- 非标题类解析按目录名中的数字 ID 进行；新增条目只需在更新包中放置符合游戏结构的 XML 与对应 `.ab` 即可。

生成脚本已与当前单页站点同步：

- 名称 `name`、获取说明 `normText`（写入 `cond` / `condRaw`）与原始分类 `genreRaw` 均保留 XML 原值，**不翻译、不裁剪首尾空白**；例如 title 308589 的说明前导全角空格、title 358543 名称中的前导全角空格、plate 409504/409505 的尾部全角空格都会原样保留。
- 六类分类图标与收藏品类型 ID 由 `CATEGORY_META` 输出到 `meta.categories[].icon` / `meta.categories[].typeId`（称号 2、头像 3、姓名框 1、背景 11、旅行伙伴 9、搭档 10），前端底栏与详情图标/类型徽章直接使用该 metadata。
- 目录 metadata 只保留当前站点需要的字段（`title`、`sourceVersion`、`generatedAt`、`total`、`categoryOrder`、`categories`、`versions`、`notes`），不再输出旧首页的 `showcase` 等无用字段。
- 已用新的 AB 构建流程全量生成并验证：7,056 条记录、六类数量不变，全部 `cond === condRaw`；3,436 张输出图全部成功来自 AB 解码（缓存 3,436 条），仅 5 条原本被裁剪的原始空白恢复为 XML 原值。
- **运行时数据拆分**：`build_catalog.py` 除完整 `data/catalog.json` 外，还输出 `data/meta.json` 与 `data/categories/{title,icon,plate,frame,chara,partner}.json`。拆分文件省略前端不读取的冗余字段（`cond` 与 `condRaw` 相同的重复值、构建辅助字段 `vrank` / `sourceDir`），完整目录仍保留全部字段供自测与外部工具使用。
- **字体子集化**：`build_fonts.py` 需要 `fonttools[woff]`（fontTools + brotli）；若依赖缺失会保留现有 WOFF2 并给出提示。新增文本出现生僻新字符时，重新运行该脚本即可。

## 加载性能优化

- **字体瘦身（最大收益）**：首屏原先要下载 3.9 MB 的 SEGA 圆体 TTF + 7.5 MB 的 MO-UD ShinGo OTF，共约 11.4 MB。现在只保留站点实际用到的字形并转为 WOFF2：302 KB + 364 KB，合计约 666 KB（减少约 94%），字形与显示规则不变；`index.html` 预加载这两个字体与 Material Icons，文字更早出现。
- **按类别懒加载目录**：浏览器先取 `data/meta.json`（约 4 KB，brotli 压缩后）和当前类别的 `data/categories/<类别>.json`，渲染完成后的空闲时间再依次预取其余类别。首屏（称号）只下载约 83 KB（brotli）/108 KB（gzip），而不再等待整份 2.9 MB 的 `catalog.json`（gzip 约 267 KB）；切换到其他类别或打开深链时若尚未预取完成，会复用同一个加载 Promise，不会重复请求。
- **本地预览服务器**：`server.mjs` 对 HTML/CSS/JS/JSON 启用 brotli（优先）与 gzip 压缩并缓存结果，文本资源带 ETag，重复访问命中 `304 Not Modified`；图片、字体、语音设置 `Cache-Control: public, max-age=86400`。GitHub Pages 本身会自动 gzip，字体子集与数据拆分同样生效。
- **首屏流量估算**：HTML/CSS/JS（约 23 KB br/gzip）+ 字体（约 791 KB，含 Material Icons）+ 元数据与称号数据（约 87 KB br）+ Logo ≈ **1.0 MB**；优化前仅字体与完整目录就约 12 MB（未计图片）。

## 说明

本项目为非官方粉丝图鉴，视觉布局参考 SaltNet 的收藏品页面；《舞萌DX》及相关角色、图片、数据版权归 SEGA 与各权利人所有。Roboto 与 Material Icons 字体按 Apache 2.0 许可使用。
