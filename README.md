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
主界面仍沿用旧版单量子位门和测量行为。新增电路面板支持 1 至 6 位本地
计算及单声部试连，尚未实现多声部、完整参数连线或工程保存。
电路引擎使用的 Quantum Circuit 许可见 `public/quantum-circuit-LICENSE.txt`。

You can try it on the following website: https://q1synth-quantum-gates-version.vercel.app/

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

This project builds upon the original work of [ICCMR Q1Synth](https://qusynth.cephasteom.co.uk/). We extend our gratitude to the original authors for their foundational work and inspiration.
