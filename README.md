# Q1Synth—Add Quantum Gates

## 开发与验证

本项目以 `.nvmrc` 中的 Node.js 版本及 `package-lock.json` 为依赖基线；
使用 npm，项目配置会为现有依赖启用兼容模式。旧的 Yarn 锁文件暂时保留，
不作为当前可复现安装的依据。

```text
npm ci
npm run dev
npm run typecheck
npm run test:ci
npm run build
npm run preview
```

`dev` 和 `build` 在旧版构建工具进程中启用 OpenSSL 兼容选项。核心播放不要求
QASM 或 OSC 服务；使用粒子音源时才需要载入所选采样。默认远程采样需要联网，
也可以在 `public/samples` 中放置本地采样并重新生成或构建。
可选服务地址可参考 `.env.example` 配置，环境文件不包含凭据。
默认打开多量子工作台：1 至 6 个量子比特的联合态与量子电路、各比特约化态布洛赫球、
参数来源与范围、25 键屏幕键盘和八声部演奏。
音符输入支持计算机键盘及 Web MIDI，包含延音踏板、热插拔与紧急停音。
MIDI 页可学习各量子比特的 θ/φ、总音量和 Z 测量；选择目标后移动控制器，
首条 CC 建立通道映射，后续消息执行控制。CC64 仍用于延音。
映射随工程保存，旧工程可继续打开。参考对照与验收见 `docs/reference-comparison.md`。
使用外接 MIDI 前可以点击“启用音频”。工程工具栏的“预设”按音源整理内置音色，
另有 Actias 参考组。八个自订槽位可保存当前量子电路、
声音和 MIDI 映射。槽位在当前浏览器中保存，载入后可用“导出工程”带走。
工程可保存到浏览器，并以版本 1 JSON 文件导入或导出。
点击“演奏模式”可展开布洛赫球和演奏区域。按 Esc 或点击“退出演奏”返回原编辑页，
已保持的音符和正在进行的测量会继续。
量子电路页可从门库拖入指定线路，也可拖动已放置的门改变顺序或目标线路。
落在一格的左侧或右侧决定先后。点选图上的门或列表中的门名仍可编辑门型、控制位和角度。
CCX 的两个控制点和目标门可分别拖动。拖到同门已有端点的线路时，两个角色交换。
映射页可从布洛赫球的输出端拖到声音参数，也可依次点击输出和输入端子。
可继续通过下拉框选择来源、按当前球筛选、查看读数，以及用 ⇄ 交换 A/B 两端。
声音页按音源参数、包络、音高与增益、效果分组。颗粒音源显示当前采样的波形，
可拖动循环起止点，也可用滑杆调整。已接线的端点显示当前映射值。
独立采样器支持变调、单次触发和循环。波表音源有两套四帧波表，可在发声时连续扫描，
并对采样器和波表分别设置截止频率与共振。音源、播放区间、波表位置和连线均随预设保存。
网站入口统一打开多量子工作台，测量由浏览器内的状态向量模拟器执行。
电路引擎使用的 Quantum Circuit 许可见 `public/quantum-circuit-LICENSE.txt`。

模块状态和验收边界见 `docs/development-status.md`；设计与实现记录见
`DESIGN.md` 和 `docs/design/README.md`。

正式站 [Q1Synth](https://q1synth.pages.dev/)。项目沿革、声音素材、演奏工程及许可证统一列在页尾「来源与声音」。

「预设 → 演奏工程」包含 a demo、CT glass synth、ct resonant combs 与 ct drone pads。
「声音 → 波表方式 → 二维采样」可将 WAV 按周期长度与行数组织为波表，再用两路扫描速度改变音色。
Shift 横拖布洛赫球调整 λ，Alt 拖动细调方向。量子电路可独立保存、命名和载入。
双向接线、锁定和随机范围都可以在保持音符时操作。

以下英文段落保留上游版本的历史用法。当前应用的运行、控制和保存流程见上文。

## New Features
In addition to the original functionality, this version of Q1Synth introduces quantum gate operations. Quantum gates manipulate the state of qubits in various ways, allowing for more complex quantum computations and experiments. This extension provides users with additional controls and parameters to apply different quantum gates and observe their effects on qubit states.

## Prerequisites
* Install [Node](https://nodejs.org/en/)
* Install [Node Version Manager (NVM)](https://github.com/nvm-sh/nvm)
* Install [Yarn](https://classic.yarnpkg.com/lang/en/docs/install/)

## Local Setup
* Clone this repo and navigate to the directory root
* `nvm use` - use node version manager to switch to the correct node version
* `yarn` or `npm i` - install node packages
* `yarn start` or `npm run start` - spin up the app

## Measurement
By default, qubit measurement is handled by a local, weighted coin toss function. To connect to a QASM simulator or a real quantum computer, you will need to set up a local Python server running a socket/qasm script. See ICCMR's [socket-qasm](https://github.com/iccmr-quantum/SOC-Qasm) implementation.

Once socket-qasm is up and running, include the query parameter `?qasm` in the app URL. For example, locally -> `http://localhost:3000/?qasm=true`. Successful connection should print an alert in your browser.

## Midi Input
A MIDI input device can be chosen from the dropdown in the config panel. Q1Synth listens for control change messages on any MIDI channel of the selected device. A Max patch is included in this repo to map controls to a MIDI controller.

### Midi Mapping
Control change messages are mapped to the controls, as laid out in the file `src/midi/midiMap.ts`.

## Ensemble Mode
* Build a local version of the app (see above)
* `yarn build` or `npm run build` to bundle assets
* `yarn start-ensemble` or `npm run start-ensemble` to serve bundle and send osc
* Open [http://localhost:3000?ensemble=true&id=someID](http://localhost:3000?ensemble=true&id=0) to run the app in ensemble mode.

This transmits the x, y, and z position of the qubit over osc. See `/src/osc/socket-to-udp.js` for details of the osc port.

## Further Development

This project was bootstrapped with [Create React App](https://github.com/facebook/create-react-app), using the [Redux](https://redux.js.org/) and [Redux Toolkit](https://redux-toolkit.js.org/) template.

### Available Scripts

In the project directory, you can run:

#### `yarn start`

Runs the app in development mode.<br />
Open [http://localhost:3000](http://localhost:3000) to view it in the browser.

The page will reload if you make edits.<br />
You will also see any lint errors in the console.

#### `yarn test`

Launches the test runner in advanced watch mode.<br />
See the section about [running tests](https://facebook.github.io/create-react-app/docs/running-tests) for more information.

#### `yarn build`

Builds the app for production to the `build` folder.<br />
It correctly bundles React in production mode and optimizes the build for the best performance.

The build is minified and the filenames include the hashes.<br />
Your app is ready to be deployed!

See the section about [deployment](https://facebook.github.io/create-react-app/docs/deployment) for more information.

#### `yarn eject`

**Note: this is a one-way operation. Once you `eject`, you can’t go back!**

If you aren’t satisfied with the build tool and configuration choices, you can `eject` at any time. This command will remove the single build dependency from your project.

Instead, it will copy all the configuration files and the transitive dependencies (webpack, Babel, ESLint, etc.) right into your project so you have full control over them. All of the commands except `eject` will still work, but they will point to the copied scripts so you can tweak them. At this point, you’re on your own.

You don’t have to ever use `eject`. The curated feature set is suitable for small and middle deployments, and you shouldn’t feel obligated to use this feature. However, we understand that this tool wouldn’t be useful if you couldn’t customize it when you are ready for it.

## Learn More

You can learn more in the [Create React App documentation](https://facebook.github.io/create-react-app/docs/getting-started).

To learn React, check out the [React documentation](https://reactjs.org/).

## Authors
* Xinjian Ji at Peking University
* Weijia Yang at Kyounggi University of South Korea

## Acknowledgements

This project is a fork of the quantum-gates version of [ICCMR Q1Synth](https://doi.org/10.3390/app13042386), originally developed at the University of Plymouth. We extend our gratitude to the original authors for their foundational work and inspiration.
