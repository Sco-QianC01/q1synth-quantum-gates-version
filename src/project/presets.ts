import synthReducer, { setSynth } from '../synthesis/synthesisSlice';
import type { SynthType } from '../synthesis/synthesisSlice';
import type { QuantumProgram } from '../quantum/model';
import type { Routes } from '../patching/patchingSlice';
import { decodeProject, encodeProject } from './project';
import type { Project } from './project';
import { bundledSample } from '../synthesis/params';

import { actiasExamples } from './actiasExamples';
import { addMissingMappings, referenceMidiMappings } from '../midi/midiMappings';
import type { MidiMapping } from '../midi/midiMappings';

interface FactoryPreset {
    name: string;
    description: string;
    synth: SynthType;
    program: QuantumProgram;
    routes: Routes;
    values: Record<string, number[]>;
    measureTime?: number;
    sampleSource?: string;
    reference?: boolean;
    midiMappings?: MidiMapping[];
}

const qubit = (id: string, theta = 0, phi = 0) => ({ id, theta, phi, lambda: 0 });
const glassBell = '/samples/Glass_Bell.wav';
const softString = '/samples/Soft_String.wav';
const harmonicRatio = (value: number) => Math.min(1, Math.max(0, (value - 0.25) / 9.75));
const fogCircuit: QuantumProgram = {
    qubits: ['q0', 'q1', 'q2'].map(id => qubit(id)),
    gates: [
        { id: 'ghz-h', gate: 'H', target: 'q0' },
        { id: 'ghz-cx1', gate: 'CX', control: 'q0', target: 'q1' },
        { id: 'ghz-cx2', gate: 'CX', control: 'q0', target: 'q2' },
    ],
};

export const factoryPresets: FactoryPreset[] = [
    {
        name: '玻璃脉冲', description: 'FM · 单量子比特', synth: 'fm',
        program: { qubits: [qubit('q0', Math.PI / 2, Math.PI / 4)], gates: [] },
        routes: [
            { param: 'n', qubit: 'q0', component: 'z' },
            { param: 'modi', qubit: 'q0', component: 'x' },
            { param: 'pan', qubit: 'q0', component: 'y' },
        ],
        values: { a: [0.005], d: [0.28], s: [0.38], r: [0.12],
            modi: [0.025, 0.22], harm: [0.3, 0.3], pan: [0.25, 0.75], reverb: [0.16, 0.16] },
        measureTime: 1.2,
    },
    {
        name: '双星合鸣', description: '减法 · Bell 态', synth: 'subtractive',
        program: {
            qubits: [qubit('q0'), qubit('q1')],
            gates: [
                { id: 'bell-h', gate: 'H', target: 'q0' },
                { id: 'bell-cx', gate: 'CX', control: 'q0', target: 'q1' },
            ],
        },
        routes: [
            { param: 'n', qubit: 'q0', component: 'p1' },
            { param: 'depth', qubit: 'q1', component: 'p1' },
            { param: 'pan', qubit: 'q1', component: 'z' },
            { param: 'locut', qubit: 'q0', component: 'gesture' },
            { param: 'amp', qubit: 'q1', component: 'gesture' },
        ],
        values: { a: [0.065], d: [0.35], s: [0.65], r: [0.23], depth: [0.12, 0.55],
            rate: [0.22, 0.22], hicut: [0.43, 0.43], pan: [0.2, 0.8], reverb: [0.2, 0.2],
            locut: [0, 0.22], amp: [0.75, 0.24] },
        measureTime: 2,
    },
    {
        name: '冷雾颗粒', description: '颗粒 · 三量子比特', synth: 'granular',
        program: fogCircuit,
        routes: [
            { param: 'bend', qubit: 'q0', component: 'gestureX' },
            { param: 'size', qubit: 'q0', component: 'gestureUp' },
            { param: 'rate', qubit: 'q0', component: 'gestureDown' },
            { param: 'pan', qubit: 'q2', component: 'z' },
            { param: 'reverb', qubit: 'q1', component: 'gesture' },
            { param: 'amp', qubit: 'q2', component: 'gesture' },
        ],
        values: { a: [0.16], d: [0.28], s: [0.6], r: [0.33], bend: [0, 1],
            rate: [0.205, 0.5], size: [0.23, 0.045], overlap: [0.25, 0.25], pan: [0.2, 0.8],
            reverb: [0.22, 0.76], amp: [0.75, 0.22] },
        measureTime: 2.8,
        sampleSource: bundledSample,
    },
    {
        name: '细雾颗粒', description: '颗粒 · 细密柔亮', synth: 'granular',
        program: fogCircuit,
        routes: [
            { param: 'rate', qubit: 'q0', component: 'p1' },
            { param: 'size', qubit: 'q1', component: 'p1' },
            { param: 'pan', qubit: 'q2', component: 'x' },
            { param: 'hicut', qubit: 'q2', component: 'z' },
            { param: 'locut', qubit: 'q0', component: 'gesture' },
            { param: 'reverb', qubit: 'q1', component: 'gesture' },
            { param: 'amp', qubit: 'q2', component: 'gesture' },
        ],
        values: { begin: [0.12, 0.12], end: [0.83, 0.83], amp: [0.67, 0.24],
            a: [0.2], d: [0.34], s: [0.71], r: [0.39], rate: [0.11, 0.25],
            size: [0.14, 0.24], overlap: [0.12, 0.12], pan: [0.30, 0.70],
            hicut: [0.30, 0.66], locut: [0, 0.35], reverb: [0.31, 0.8] },
        measureTime: 3.0,
        sampleSource: bundledSample,
    },
    {
        name: '深湾冷雾', description: '颗粒 · 暗色低音', synth: 'granular',
        program: {
            qubits: [qubit('q0'), qubit('q1')],
            gates: [{ id: 'deep-h', gate: 'H', target: 'q0' }, { id: 'deep-cx', gate: 'CX', control: 'q0', target: 'q1' }],
        },
        routes: [
            { param: 'rate', qubit: 'q0', component: 'p1' },
            { param: 'size', qubit: 'q1', component: 'p1' },
            { param: 'pan', qubit: 'q1', component: 'z' },
            { param: 'hicut', qubit: 'q0', component: 'gesture' },
            { param: 'amp', qubit: 'q1', component: 'gesture' },
        ],
        values: { begin: [0.24, 0.24], end: [0.78, 0.78], amp: [0.72, 0.28], oct: [0.25, 0.25],
            a: [0.23], d: [0.48], s: [0.76], r: [0.43], rate: [0.02, 0.12],
            size: [0.43, 0.66], overlap: [0.31, 0.31], pan: [0.33, 0.67],
            hicut: [0.032, 0.012], locut: [0.009, 0.009], reverb: [0.29, 0.29] },
        measureTime: 3.4,
        sampleSource: bundledSample,
    },
    {
        name: '弦雾漂移', description: '颗粒 · 柔弦长音', synth: 'granular',
        program: { qubits: [qubit('q0', Math.PI / 2, Math.PI / 3), qubit('q1', Math.PI / 3)], gates: [] },
        routes: [
            { param: 'rate', qubit: 'q0', component: 'p1' },
            { param: 'size', qubit: 'q1', component: 'z' },
            { param: 'pan', qubit: 'q1', component: 'x' },
            { param: 'hicut', qubit: 'q0', component: 'gesture' },
            { param: 'amp', qubit: 'q1', component: 'gesture' },
        ],
        values: { begin: [0.25, 0.25], end: [0.75, 0.75], amp: [0.58, 0.24],
            a: [0.25], d: [0.4], s: [0.7], r: [0.46], rate: [0.06, 0.19],
            size: [0.27, 0.52], overlap: [0.23, 0.23], pan: [0.27, 0.73],
            hicut: [0.25, 0.012], reverb: [0.36, 0.36] },
        measureTime: 3.5,
        sampleSource: softString,
    },
    {
        name: '碎冰回声', description: '颗粒 · 短粒回响', synth: 'granular',
        program: fogCircuit,
        routes: [
            { param: 'rate', qubit: 'q0', component: 'p1' },
            { param: 'size', qubit: 'q1', component: 'p1' },
            { param: 'pan', qubit: 'q2', component: 'z' },
            { param: 'delay', qubit: 'q2', component: 'p1' },
            { param: 'locut', qubit: 'q0', component: 'gesture' },
            { param: 'reverb', qubit: 'q1', component: 'gesture' },
            { param: 'amp', qubit: 'q2', component: 'gesture' },
        ],
        values: { begin: [0.05, 0.05], end: [0.55, 0.55], amp: [0.60, 0.25],
            a: [0.10], d: [0.30], s: [0.59], r: [0.30], rate: [0.22, 0.38],
            size: [0.08, 0.22], overlap: [0.04, 0.04], pan: [0.12, 0.88],
            hicut: [0.68, 0.68], locut: [0.018, 0.42], reverb: [0.27, 0.77], delay: [0.13, 0.26] },
        measureTime: 2.5,
        sampleSource: bundledSample,
    },
    {
        name: '磁带切片', description: '采样器 · 单次触发', synth: 'sampler',
        program: { qubits: [qubit('q0', Math.PI / 3)], gates: [] },
        routes: [{ param: 'pan', qubit: 'q0', component: 'x' }],
        values: { begin: [0.13, 0.13], end: [0.32, 0.32], a: [0.007], d: [0.2], s: [0.8], r: [0.06],
            pan: [0.35, 0.65], reverb: [0.08, 0.08] },
        measureTime: 1.3,
        sampleSource: bundledSample,
    },
    {
        name: '玻璃钟', description: '采样器 · 金属余振', synth: 'sampler',
        program: { qubits: [qubit('q0', Math.PI / 2, Math.PI / 4)], gates: [] },
        routes: [{ param: 'cutoff', qubit: 'q0', component: 'x' }, { param: 'pan', qubit: 'q0', component: 'y' }],
        values: { amp: [0.64, 0.64], a: [0.005], d: [0.34], s: [0.74], r: [0.11],
            cutoff: [0.42, 0.86], pan: [0.3, 0.7], reverb: [0.19, 0.19] },
        measureTime: 1.4,
        sampleSource: glassBell,
    },
    {
        name: '柔弦循环', description: '采样器 · 双声道长音', synth: 'sampler',
        program: { qubits: [qubit('q0', Math.PI / 2)], gates: [] },
        routes: [{ param: 'cutoff', qubit: 'q0', component: 'z' }, { param: 'pan', qubit: 'q0', component: 'y' }],
        values: { samplerLoop: [1, 1], begin: [0.25, 0.25], end: [0.75, 0.75],
            amp: [0.62, 0.62], a: [0.076], d: [0.36], s: [0.75], r: [0.18],
            cutoff: [0.21, 0.56], pan: [0.32, 0.68], reverb: [0.24, 0.24] },
        measureTime: 2.3,
        sampleSource: softString,
    },
    {
        name: '绒面弦波', description: '波表 · 暖弦至空管', synth: 'wavetable',
        program: { qubits: [qubit('q0', Math.PI / 2, Math.PI / 6)], gates: [] },
        routes: [{ param: 'wavePosition', qubit: 'q0', component: 'z' }, { param: 'pan', qubit: 'q0', component: 'y' }],
        values: { waveTable: [1, 1], wavePosition: [0.10, 0.43], a: [0.055], d: [0.35], s: [0.76],
            r: [0.18], cutoff: [0.26, 0.26], pan: [0.28, 0.72], reverb: [0.19, 0.19] },
        measureTime: 2.2,
    },
    {
        name: '钟影泛音', description: '波表 · 金属短音', synth: 'wavetable',
        program: { qubits: [qubit('q0', Math.PI / 2, -Math.PI / 4)], gates: [] },
        routes: [{ param: 'wavePosition', qubit: 'q0', component: 'x' }, { param: 'cutoff', qubit: 'q0', component: 'p1' }],
        values: { waveTable: [1, 1], wavePosition: [0.56, 0.98], a: [0.006], d: [0.32], s: [0.31],
            r: [0.12], cutoff: [0.45, 0.75], resonance: [0.12, 0.12], reverb: [0.24, 0.24] },
        measureTime: 1.4,
    },
    {
        name: '慢雾垫', description: '波表 · 柔起慢收', synth: 'wavetable',
        program: { qubits: [qubit('q0', Math.PI / 3), qubit('q1', Math.PI / 2)], gates: [] },
        routes: [{ param: 'wavePosition', qubit: 'q0', component: 'z' }, { param: 'pan', qubit: 'q1', component: 'x' }],
        values: { waveTable: [1, 1], wavePosition: [0.02, 0.51], a: [0.23], d: [0.64],
            s: [0.82], r: [0.27], cutoff: [0.17, 0.17], pan: [0.25, 0.75], reverb: [0.34, 0.34] },
        measureTime: 3.1,
    },
    {
        name: '脉冲低音', description: '波表 · 低八度', synth: 'wavetable',
        program: { qubits: [qubit('q0', Math.PI / 2, Math.PI / 2)], gates: [] },
        routes: [{ param: 'wavePosition', qubit: 'q0', component: 'y' }, { param: 'cutoff', qubit: 'q0', component: 'z' }],
        values: { wavePosition: [0.57, 0.98], oct: [0.25, 0.25], a: [0.006], d: [0.27],
            s: [0.53], r: [0.065], cutoff: [0.12, 0.32], resonance: [0.17, 0.17], reverb: [0.025, 0.025] },
        measureTime: 1.4,
    },
    {
        name: 'a demo', description: 'FM', synth: 'fm', reference: true,
        program: { qubits: [qubit('q0', Math.PI / 2)], gates: [] },
        routes: [{ param: 'harm', qubit: 'q0', component: 'z' }, { param: 'modi', qubit: 'q0', component: 'p1' },
            { param: 'pan', qubit: 'q0', component: 'y' }, { param: 'reverb', qubit: 'q0', component: 'x' }],
        values: { harm: [harmonicRatio(0.5), harmonicRatio(20)], modi: [0, 0.5], pan: [0.375, 0.625],
            reverb: [0, 1], a: [0.018], d: [0.32], s: [0.56], r: [0.12] },
        measureTime: 1.8,
    },
    {
        name: 'ct drone pads', description: '波表', synth: 'wavetable', reference: true,
        program: { qubits: [qubit('q0', Math.PI / 2), qubit('q1', Math.PI / 2, Math.PI / 2)], gates: [] },
        routes: [{ param: 'wavePosition', qubit: 'q0', component: 'z' }, { param: 'cutoff', qubit: 'q0', component: 'p1' },
            { param: 'resonance', qubit: 'q0', component: 'z' }, { param: 'pan', qubit: 'q1', component: 'x' },
            { param: 'reverb', qubit: 'q1', component: 'y' }, { param: 'delay', qubit: 'q1', component: 'p1' }],
        values: { waveTable: [1, 1], wavePosition: [0.14, 0.69], cutoff: [0.0125, 0.2078], resonance: [0.1807, 0.4975],
            amp: [0.75, 0.75], pan: [0.3, 0.715], reverb: [0.7483, 0.2059], delay: [0, 0.3785],
            hicut: [0.1719, 0.3539], locut: [0, 0.25], a: [0.19], d: [0.63], s: [0.8], r: [0.23] },
        measureTime: 2.8,
    },
    {
        name: 'CT glass synth', description: 'FM', synth: 'fm', reference: true,
        program: { qubits: [qubit('q0', Math.PI / 2, Math.PI / 3)], gates: [] },
        routes: [{ param: 'harm', qubit: 'q0', component: 'z' }, { param: 'modi', qubit: 'q0', component: 'p1' },
            { param: 'pan', qubit: 'q0', component: 'y' }, { param: 'reverb', qubit: 'q0', component: 'x' }],
        values: { harm: [harmonicRatio(0.5), harmonicRatio(11)], modi: [0.06, 0.18], amp: [0.75, 0.75],
            pan: [0.4, 0.595], reverb: [0.4381, 1], delay: [0.3142, 0.6794], hicut: [0.2862, 0.2986],
            a: [0.009], d: [0.29], s: [0.45], r: [0.13] },
        measureTime: 1.8,
    },
    {
        name: 'ct resonant combs', description: '采样器', synth: 'sampler', reference: true,
        program: { qubits: [qubit('q0', Math.PI / 2)], gates: [] },
        routes: [{ param: 'end', qubit: 'q0', component: 'p1' }, { param: 'samplerRate', qubit: 'q0', component: 'z' },
            { param: 'cutoff', qubit: 'q0', component: 'x' }, { param: 'resonance', qubit: 'q0', component: 'y' },
            { param: 'delay', qubit: 'q0', component: 'p1' }, { param: 'reverb', qubit: 'q0', component: 'z' }],
        values: { samplerLoop: [1, 1], begin: [0, 0], end: [1, 0.254], samplerRate: [0, (2 - 0.25) / 3.75],
            cutoff: [1, 0.4345], resonance: [0.1443, 0.4567], amp: [0.75, 0.75], pan: [0.5, 0.5],
            reverb: [0, 1], delay: [0.066, 1], hicut: [0.5843, 0.3243],
            a: [0.037], d: [0.41], s: [0.72], r: [0.15] },
        measureTime: 2.0,
        sampleSource: softString,
    },
];

// UAT stores filter/FX depths as percentages. This engine stores control endpoints in [0, 1].
const actiasAxes = { x: 'lambda', y: 'phi', z: 'theta' } as const;
const actiasParamIds: Record<string, string> = {
    vol: 'amp', op2gain: 'modi', res: 'resonance', dist: 'distWet',
    loop: 'samplerLoop', rate: 'samplerRate', tablesize: 'gridSize',
    rows: 'gridRows', xlfo: 'gridXRate', ylfo: 'gridYRate', octave: 'oct',
};
const percentage = new Set(['cutoff', 'res', 'reverb', 'delay', 'chorus', 'chdepth', 'crush', 'locut', 'dist', 'rsize', 'dcolour']);

// Separate catalogue so existing reference patches and saved slot names retain their meaning.
export const actiasPerformancePresets: FactoryPreset[] = actiasExamples.map(example => {
    const params = Object.values(synthReducer(undefined, setSynth(example.synth)).params).flat();
    const values: Record<string, number[]> = {};
    for (const [key, endpoints] of Object.entries({ ...example.ranges, ...example.voicing.ranges })) {
        const id = actiasParamIds[key] ?? key;
        const param = params.find(item => item.id === id)!;
        values[id] = endpoints.map(value => {
            if (percentage.has(key)) return value / 100;
            if (key === 'hicut') return 1 - value / 100;
            const physical = key === 'dfb' ? value / 100 : key === 'octave' ? value + 5 : value;
            return Math.min(1, Math.max(0, (physical - param.min) / (param.max - param.min)));
        });
    }
    [example.voicing.amplitudeEnvelope, example.envelopes[1]].forEach((envelope, index) => {
        ['a', 'd', 's', 'r'].forEach((key, i) => {
            const id = index ? 'mod' + key : key;
            values[id] = [envelope[i] / params.find(param => param.id === id)!.max];
        });
    });
    const [theta, phi, lambda] = example.angles;
    return {
        name: example.name, description: 'Actias UAT 演奏工程', synth: example.synth,
        program: { qubits: [{ id: 'q0', theta, phi, lambda }], gates: [] },
        routes: Object.entries(example.axes).map(([key, component]) => ({
            param: actiasParamIds[key] ?? key, qubit: 'q0', component: actiasAxes[component],
        })),
        values, measureTime: example.seconds,
        sampleSource: example.sample && '/samples/actias/' + example.sample,
        midiMappings: referenceMidiMappings('q0'),
    };
});

export function factoryProject(preset: FactoryPreset, volume: number, currentMeasureTime = 1,
    currentMappings: MidiMapping[] = []): Project {
    const baseline = synthReducer(undefined, setSynth(preset.synth));
    const params = Object.fromEntries(Object.entries(baseline.params).map(([group, entries]) =>
        [group, entries.map(param => ({
            ...param, values: param.id === 'volume' ? [volume] : preset.values[param.id] ?? param.values,
        }))]));
    const samples = preset.sampleSource ? [preset.sampleSource] : baseline.samples;
    const compatibleMappings = currentMappings.filter(mapping => !mapping.qubit ||
        preset.program.qubits.some(qubit => qubit.id === mapping.qubit));
    const mappings = addMissingMappings(compatibleMappings, preset.midiMappings ?? []);
    return decodeProject(encodeProject(preset.name, preset.program, preset.routes, {
        ...baseline, params, samples, sample: preset.sampleSource ? 0 : baseline.sample, measureTime: preset.measureTime ?? currentMeasureTime,
    }, mappings));
}

export const presetSlots = Array.from({ length: 8 }, (_, i) => i + 1);
export const presetSlotKey = (slot: number) => `q1synth.workbench.preset.v1.${slot}`;

export function presetSlotName(text: string | null): string {
    if (text === null) return '空槽';
    if (text.length > 1024 * 1024) return '预设无法读取';
    try {
        const { version, name } = JSON.parse(text);
        if (version === 1 && typeof name === 'string' && name.length <= 80) return name.trim() || '未命名工程';
    } catch { /* Keep the stored entry available for explicit removal or replacement. */ }
    return '预设无法读取';
}
