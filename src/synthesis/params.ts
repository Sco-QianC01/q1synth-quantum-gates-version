
import { Param } from './synthesisSlice'

export const usesSampleBuffer = (synth: string) => synth === 'granular' || synth === 'sampler' || synth === 'wavegrid';
export const bundledSample = '/samples/IBM_Refrigerators.wav';

const instrumentFilter: Param[] = [
    { type: '截止频率', id: 'cutoff', min: 120, max: 16000, step: 0, values: [1, 1], selected: false },
    { type: '共振', id: 'resonance', min: 0.5, max: 6, step: 0, values: [0.02, 0.02], selected: false },
];

const control = (id: string, type: string, min: number, max: number, initial: number, step = 0): Param => {
    const value = (initial - min) / (max - min);
    return { id, type, min, max, step, values: [value, value], selected: false };
};

export const granularParams: Param[] = [
    { type: '速率', id: 'rate', min: 0.25, max: 4, step: 0, values: [0, 1], selected: false }, // rate -> 速率
    { type: '大小', id: 'size', min: 0.05, max: 1, step: 0, values: [0, 1], selected: false }, // size -> 大小
    { type: '重叠', id: 'overlap', min: 0.1, max: 1, step: 0, values: [0, 0.5], selected: false }, // overlap -> 重叠
    { type: '开始', id: 'begin', min: 0, max: 1, step: 0, values: [0, 0], selected: false }, // begin -> 开始
    { type: '结束', id: 'end', min: 0, max: 1, step: 0, values: [1, 1], selected: false }, // end -> 结束
    { type: '滑音（半音）', id: 'bend', min: -7, max: 7, step: 0, values: [0.5, 0.5], selected: false },
    control('grainrate', '颗粒密度（粒/秒，0 自动）', 0, 64, 0, 1),
    control('grainpan', '颗粒立体声宽度', 0, 1, 0),
    ...instrumentFilter,
]

export const samplerParams: Param[] = [
    { type: '采样速率', id: 'samplerRate', min: 0.25, max: 4, step: 0, values: [0.2, 0.2], selected: false },
    ...granularParams.slice(3, 5),
    { type: '循环模式', id: 'samplerLoop', min: 0, max: 1, step: 1, values: [0, 0], selected: false },
    control('loopsize', '采样长度（占全样本）', 0.001, 1, 1, 0.001),
    ...instrumentFilter,
]

export const wavetableParams: Param[] = [
    { type: '波表', id: 'waveTable', min: 0, max: 1, step: 1, values: [0, 0], selected: false },
    { type: '波表位置', id: 'wavePosition', min: 0, max: 1, step: 0, values: [0.18, 0.7], selected: false },
    ...instrumentFilter,
]

export const fmParams: Param[] = [
    { type: '调制', id: 'modi', min: 0, max: 20, step: 0, values: [0.5, 1], selected: false }, // modi -> 调制
    { type: '和声', id: 'harm', min: 0.25, max: 10, step: 0.25, values: [0.25, 1], selected: false }, // harm -> 和声
    control('op3ratio', '算子 3 频率比', 0.5, 20, 1, 0.25),
    control('op2ratio', '算子 2 频率比（0 沿用和声）', 0, 20, 0, 0.5),
    control('op3gain', '算子 3 调制量', 0, 1, 0),
    ...[1, 2, 3].map(i => control(`op${i}fb`, `算子 ${i} 反馈`, 0, 1, 0)),
]

export const subtractiveParams: Param[] = [
    { type: '速率', id: 'rate', min: 0, max: 1, step: 0, values: [0, 1], selected: false }, // rate -> 速率
    { type: '深度', id: 'depth', min: 0, max: 1, step: 0, values: [0, 1], selected: false }, // depth -> 深度
]

export const synthesisParams = {
    granular: granularParams,
    sampler: samplerParams,
    wavetable: wavetableParams,
    wavegrid: [
        { type: '周期长度', id: 'gridSize', min: 32, max: 2048, step: 1, values: [224 / 2016, 224 / 2016], selected: false },
        { type: '行数', id: 'gridRows', min: 1, max: 64, step: 1, values: [15 / 63, 15 / 63], selected: false },
        { type: '横向扫描 Hz', id: 'gridXRate', min: 0, max: 20, step: 0, values: [0.001, 0.015], selected: false },
        { type: '纵向扫描 Hz', id: 'gridYRate', min: 0, max: 20, step: 0, values: [0.01, 0.0015], selected: false },
        ...instrumentFilter,
    ],
    fm: fmParams,
    subtractive: subtractiveParams,
}

export const genericParams = [
    { type: '音符', id: 'n', min: 0, max: 7, step: 1, values: [0, 1], selected: false }, // note -> 音符
    { type: '增益', id: 'amp', min: 0, max: 1, step: 0, values: [0.75, 1], selected: false }, // gain -> 增益
    { type: '八度', id: 'oct', min: 3, max: 7, step: 1, values: [0.5, 0.5], selected: false }, // octave -> 八度
    control('semitone', '总微调（半音）', -12, 12, 0, 0.1),
]

export const effectParams = [
    { type: '混响', id: 'reverb', min: 0, max: 1, step: 0, values: [0, 0], selected: false }, // reverb -> 混响
    { type: '延迟', id: 'delay', min: 0, max: 1, step: 0, values: [0, 0], selected: false }, // delay -> 延迟
    { type: '压缩', id: 'crush', min: 16, max: 4, step: 0, values: [0, 0], selected: false }, // crush -> 压碎
    { type: '声像', id: 'pan', min: -1, max: 1, step: 0, values: [0.5, 0.5], selected: false }, // pan -> 声像
    { type: '高切', id: 'hicut', min: 100, max: 20000, step: 0, values: [1, 1], selected: false }, // hicut -> 高切
    { type: '低切', id: 'locut', min: 0, max: 5000, step: 0, values: [0, 0], selected: false }, // locut -> 低切
    // Zero delay time follows the tempo. Negative feedback follows the legacy wet mix.
    control('dtime', '延迟时间（毫秒，0 随拍）', 0, 2000, 0, 1),
    control('dfb', '延迟反馈（负值随湿度）', -0.01, 0.99, -0.01),
    control('chorus', '合唱混合', 0, 1, 0),
    control('chdepth', '合唱深度', 0, 1, 0.5),
    control('distWet', '失真混合', 0, 1, 0),
    control('rsize', '混响时间', 0, 1, 1),
    control('dcolour', '延迟音色（暗至亮）', 0, 1, 1),
]
