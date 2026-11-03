# 交互实现依据与读取范围

核对日期：2026-11-02

## 产品与实现

| 对象 | 本轮实际读取 | 落地决策 |
| --- | --- | --- |
| Actias/Q1Synth 官方文档 | `measuring.md`、`qubits.md`、`parameters.md` 与目录 | 测量期间声音与球体连续变化；参数范围使用两端值；最多六位 |
| `moth-quantum/actias-backend` | main 提交 `bf61d111ddba525cba7c87c196212701029eddce`，2026-02-12；量子位、测量、键盘、声音及控制源文件 | 重新运行配置电路后联合抽样；先显示结果，再按选项复位到 \|0>；持续音保持已弹奏音符 |
| Three.js r128 | 官方 `examples/jsm/controls/TrackballControls.js` 与项目安装版本 | 使用现有轨迹球实现空间旋转；保留本项目渲染器与固定观察相机 |
| `quantastica/quantum-circuit` 0.9.251 | 项目锁定版本及现有联合态接口 | 局部旋转作为电路输出后的 U3 操作，保持约化态与联合概率一致 |
| `iccmr-quantum/q1synth` | 公开 README | 核对项目沿革与量子状态到声音的控制结构，不以介绍文字代替音频验收 |
| `ioannis75/spin-ladder-synth` | 公开 README | 比较物理模型、控制映射和音源层的分工；它的双自旋 NMR 模型不作为本项目引擎 |

官方测量流程：每次点击先执行 `circuit.run()`，再调用 `measureAll()`。
本项目最初采用每次重新制备并采样配置电路的工作流。2026-11-03 的
工作台补修改为采样当前状态，使测后归零及投影后的拖动与下一次测量一致。
首次测量使用电路输出，之后使用当前投影及其局部旋转；
“恢复电路输出”才重新制备。此项是本地工作台的交互选择，
不将其描述为上述参考产品的相同实现。保存的制备设置和量子门不被改写。

原版拖动本身包含角度限制，本轮没有复制这个限制；
改为单位四元数累计，在完整联合态上施加局部旋转。
可视网格的转动反馈与真实约化态向量共存：Bell 态局部半径为零时，
旋转网格不会凭空产生非零局部向量。

`moth-quantum/Actias` 的 GitHub 描述明确是应用发行包仓库。
它和公开的 `actias-backend` 源码仓库用途不同，不能将发行包仓库
或技能目录的更新时间等同于所有产品源码的版本。

## 文献

- Bob Coecke, *A Quantum Guitar*, arXiv:2509.04526v1，
  2025-09-03。此前完整读取用户提供的五页 PDF，本轮重新核对多轴控制、
  脚踏测量、持续声音、连接与预设问题。用于约束演奏流程与状态管理；
  不据此声称本项目已经接入论文中的吉他硬件或完成其声音复现。
- Eduardo Reck Miranda, Peter Thomas, Paulo Vitor Itaboraí,
  *Q1Synth: A Quantum Computer Musical Instrument*,
  Applied Sciences 13(4), 2386, 2023，DOI `10.3390/app13042386`。
  本轮通过 Crossref 核对题名、作者、日期与 DOI；
  出版商全文请求返回 403，未把元数据核验写成全文精读。

## 实现边界

- 一份联合态驱动概率；局部布洛赫向量来自约化密度矩阵。
  球面控制使用局部 SU(2) 旋转，不把各位伪装成互不相关的纯态。
- 抽样为离散结果；动画和音频插值是演奏呈现。
  不能把设置的秒数解释为真实量子测量的物理塌缩时间。
- 归零目标是 |0>。连续回零轨迹是产品的可控表现方式，
  不等同于模拟一个真实开放量子系统的复位过程。
- 波形峰值、消息与画布像素检查分别证明数字输出、消息链路与显示。
  它们不能代替物理声卡、MIDI 键盘、人工听感或使用手感验收。

## 可复查入口

- 官方文档：`https://q1-synth-docs.netlify.app/`
- 源码：`https://github.com/moth-quantum/actias-backend`
- 发行包：`https://github.com/moth-quantum/Actias`
- Three.js 控件：`https://github.com/mrdoob/three.js/blob/r128/examples/jsm/controls/TrackballControls.js`
- 量子电路引擎：`https://github.com/quantastica/quantum-circuit`
- 原版项目：`https://github.com/iccmr-quantum/q1synth`
- 对照项目：`https://github.com/ioannis75/spin-ladder-synth`
- 论文：`https://arxiv.org/abs/2509.04526`
- 论文元数据：`https://api.crossref.org/works/10.3390/app13042386`
