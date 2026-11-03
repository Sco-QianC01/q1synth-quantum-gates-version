# 参考产品对照记录

日期：2026-11-03

## 方法与读取范围

本轮使用 Craft Anything v0.2.0，以净室模式打开 Actias、Tone.js PolySynth
及本地工作台，分别采集 1440、1024、390 CSS 像素宽度的画面、可见文字、
控制布局和样式统计。三组记录均未保存目标 HTML 或脚本。

随后用正常浏览器交互切换 Actias 的声音页面，检查主参数随音源变化的方式。
只观察公开界面，不访问登录态、私有接口或受保护资源。没有复制参考产品的
标识、素材、音色文件或实现代码，也没有调用外部构建代理或付费生成服务。

Craft Anything 自身允许在 MIT 或 Apache-2.0 条款下使用；其许可不能代替
目标产品自身的许可或访问条件。该工具的净室模式也不能作为法律保证。

## 对照与落地

| 观察或检查 | 当前工程的改进 | 验收 |
| --- | --- | --- |
| Actias 将当前音源参数、公共控制和效果分组；切换颗粒、采样及合成页面时，音源参数列表随之变化 | 主球面页面的五个快捷参数随 FM、颗粒、减法切换；保留公共音高、声像与混响入口 | 浏览器分别检查调制/和声、速率/大小、速率/深度入口 |
| 对照音源切换流程时，发现本项目会把已编辑的公共参数恢复默认值 | 仅替换原音源专属参数；保留公共参数的 A/B 范围、旧轴分组及包络 | 三个新增回归先复现失败，修复后通过；静音跨音源切换及保存重载有效 |
| Tone.js PolySynth 的公开示例将 MIDI 输入和屏幕键盘放在声音控制旁，演奏入口独立于音色参数面板 | 保持本项目已有的常驻键盘和独立声部身份；检查设备刷新是否会错误释放它们 | 无关设备插拔继续发声；选中设备断开后停音；重连后重新演奏 |
| Craft Anything 使用观察、实现、比较、修订的循环，并保留证据与未知项 | 本轮将复现、状态层修复、应用测试与正式产物浏览器验收连起来 | 类型检查、应用回归、采样清单与正式构建；数字音频和显示分别核查 |

公共参数现在跨音源保留，音源专属参数仍使用该音源的既有默认值。
这不等于新增了每个音源各自的完整预设库。

## 采集工具的局限

- 首轮浏览器未绘制 WebGL，且中文缺字。修正专用浏览器入口后重新采集；
  没有把空球体截图判定为产品缺陷。
- 自动状态发现没有识别 Actias 的按钮式页面切换；正常点击仍能切换声音页面。
  “没有识别到”不等于“不存在”。
- Tone.js 示例的自定义组件在截图中有键盘，但布局摘要只识别了一个链接；
  不能用摘要中的控件数量证明实际控件数量。
- Actias 演奏弹层的整页截图未稳定保留可见状态。相关失败记录保留，
  未将其记为键盘操作或音频验收通过。
- 对照产品的功能、音色、硬件和后台架构没有因本轮界面采集而得到全面验收。
  本工程也仍是浏览器中的量子状态模拟和已有音源，未宣称硬件量子计算优势。

## 证据

以下原始页面截图仅供本地对照，位于忽略提交的
`.deployment/craft-anything/`，没有加入公开仓库：

- `actias-verified/`：
  `ev_732665ee66e9a22793e151b55bc036568177a015177b621b6ef7397e6859389d`
- `our-verified-before/`：
  `ev_65870e2775cc860ec117a7edab6909da88841371b92a99b14c44cd51009e0624`
- `tone-polysynth/`：
  `ev_a54edbfc73d22f8cae6a1853b8e7d3f5061628c4bc6b1bab6fbed8f630cdf2aa`
- `verified-study.json`：实际工具输出。
- `visible-interactions.json`：音源页面切换后的可见文字。
- `windows-entry.json`：Windows 到现有 WSL 引擎的真实初始化与会话回执。
- `own-layout-comparison.json`：本项目默认 FM 帧的截图比较；
  `ev_63054ca131651d66e3673d550285e78ef3348bcaecc6bbbb39ecbd26906b501e`。
  默认帧没有像素变化，只用于检查布局漂移，不代表声音或功能验收。
- `selected-control-checks.json`：最终产物的音源、导航与持续音选中颜色
  在悬停前后保持一致。

本轮正式产物的三套功能回归结果另存于
`.deployment/reference-iteration-20261103/`。
最终悬停修正后重新构建，并复核工作台通用回归、两种新增音源参数画面
及 390/320 宽度。

入口：

- Craft Anything：`https://github.com/storytold/craft-anything`
- Actias：`https://q1synth-uat.mothquantum.com/`
- Tone.js PolySynth：`https://tonejs.github.io/examples/polySynth`

## 追加对照：MIDI 学习

日期：2026-11-03。继续使用已加载的 Craft Anything v0.2.0，
对用户指定的四个页面及两个相关产品重新采集。所有采集显式设置
`include_html: false`，使用独立、未登录的浏览器。页面截图与摘要
用于对照公开布局和文案；产品声音、MIDI 行为另行验证。

| 公开观察 | 工程处理 |
| --- | --- |
| 中文线上地址仍显示旧单球界面；当前工作台的五项导航尚未出现在该线上页面 | 本地交付和 Git 推送分别记录，不将推送等同于 Vercel 部署 |
| Actias 公开界面将量子位、电路、MIDI 与演奏控制分开；其公开 MIDI 文档说明先启用学习、选择控件、移动控制器并建立映射 | 在现有工作台增加 MIDI 页，学习当前输入的通道与 CC；首条消息只捕获映射 |
| VCV Core 的 MIDI-CC 与 MIDI-Map 文档使用明确的学习目标和控制器分配 | 每个目标保留独立的学习/取消和移除按钮，冲突时替换，保留现有延音与停音语义 |
| Tone.js PolySynth 示例有可见演奏控件，但自动布局摘要不能完整识别自定义组件 | 继续复用已有八声部和常驻键盘，用真实数字音频检查控制是否有效 |
| LobeHub 与 MCPMarket 指向 `plurigrid/asi` 社区技能，技能说明不提供可直接套用的统一固定 CC 表 | 不凭技能文案编造协议或宣称完成全功能 Actias 对齐；使用公开文档的可编辑学习流程 |

新增实现包括 θ/φ、主音量和 Z 测量的可保存映射，通道隔离、
单项取消与移除、来源冲突替换、测量踏板边沿和旧工程兼容。
测量、持续音及经典视图继续使用原有音频链路。

### 版本核对

- 当前实际运行的 Craft Anything 为 v0.2.0；匿名读取上游发布记录，
  最新发行版为 v0.3.0，发布时间为 2026-11-02 17:58:25 UTC，
  即北京时间 2026-11-03 01:58:25。本轮没有更换已可用的引擎。
- 工具源码使用 MIT 或 Apache-2.0 双许可；品牌许可单独约束标识的使用。
  允许使用工具不代表获得目标产品素材、标识或实现代码的许可。
- 社区技能当前文件的最近提交为
  `afa1c324e5cfd9dd0469a4eba3c745f5d5e14426`，
  提交时间为 2026-02-16 02:04:52 UTC，文件为 4560 字节，
  SHA-256 为 `b370b101ea7001ab42ca95ce4b566eca8a494f6d5a880977274faf8c75dcbec1`。
  与本地保存的原始技能来源相符。
  市场页面的展示日期不能证明存在独立的“六月版”；
  MCPMarket 缓存的完整技能字节未读取，不能声称两个目录缓存完全一致。
- WSL 与 Windows 入口均已配置九项观察工具白名单，技能可跨项目按需选择。
  全局可用不扩大当前任务授权，也不意味着其他活动客户端已自动重载。

### 工具与观察边界

会话读取报告 `clean_room: true`、`analysis_mode: clean-room`，
但部分采集事件的 `environment.clean_room` 字段为 `false`。
实际采集摘要仍标记 `visitor_view: true`、`html_bytes: 0`，
并声明未保留 HTML、CSS 规则、脚本和网络请求。该元数据差异原因未确定；
本轮保留差异，没有开启 Deep 模式或绕过工具拒绝。

Actias 的自动状态发现仍返回零项，不能据此认定没有 MIDI 或弹层。
正常浏览器读取可见正文确认 MIDI、LEARN、DRONE 和屏幕键盘存在；
本轮没有完成其 MIDI 面板的逐项操作或真实声音测试。
新功能的验收对象是本工程自身，不将参考页面可见文字当作其功能测试。

### 新增证据

原始记录位于忽略提交的 `.deployment/craft-anything/20261103-followup/`：

| 目录 | 实际证据 ID |
| --- | --- |
| `published-cn/` | `ev_1d524353a65d966c2ffcace0363776b94b03c0ec7d687beca203c53d4e660613` |
| `actias/` | `ev_0acd841f1a2424796baf669aa602947eb1f83aebf207a44d8e1649c5302adf6c` |
| `actias-states/` | `ev_bfdb105d8ebb2a68daead6e651e45deaf76f4e307b692563e22e023ab206d03a` |
| `lobehub/` | `ev_ef205a3dd00e477b8ddfa96b6f122c2655f8a684865442a52b204e0aef40e126` |
| `mcpmarket/` | `ev_7aa98d5abc8a665ce69dc11a0d8030d58bbc5c8ffd954f3e7fc806c75f9d746f` |
| `tone-polysynth/` | `ev_efbddcc54297e2d4629f230829f46b841dcabac7f9b9f6fc560bb45822a1d3dd` |
| `vcv-core/` | `ev_4fc560d662857c11bc36d5b7127363a9238212875c2e14ad5527aed1a0274e24` |
| `workbench-before/` | `ev_46064fbf4344943956fb6c68f7619a980e049e00d7872a6bde53cce8b28f8f4d` |
| `workbench-after/` | `ev_27a5cae1b9680903f56337576b34810b1467cb1b75678d76d6b530b170b2df32` |

补充读取的公开文档：

- Actias MIDI：`https://q1-synth-docs.netlify.app/midi.md`
- VCV Core：`https://vcvrack.com/manual/Core#MIDI-CC`
- 社区技能来源：`https://github.com/plurigrid/asi/tree/main/skills/moth-actias`

新增正式产物验收脚本为 `scripts/verify-midi-learning.cjs`，
记录与四个宽度的画面在上述目录的 `midi-learning/` 内。
合成输入通过 WebMidi 进入实际 Web Audio，不等同于实体控制器或听感验收。
