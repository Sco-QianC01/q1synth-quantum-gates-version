import synthReducer, { setSynth } from '../synthesis/synthesisSlice';
import type { SynthType } from '../synthesis/synthesisSlice';
import type { QuantumProgram } from '../quantum/model';
import type { Routes } from '../patching/patchingSlice';
import { decodeProject, encodeProject } from './project';
import type { Project } from './project';

interface FactoryPreset {
    name: string;
    description: string;
    synth: SynthType;
    program: QuantumProgram;
    routes: Routes;
    values: Record<string, number[]>;
    measureTime: number;
    sampleSource?: string;
}

const qubit = (id: string, theta = 0, phi = 0) => ({ id, theta, phi, lambda: 0 });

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
        ],
        values: { a: [0.065], d: [0.35], s: [0.65], r: [0.23], depth: [0.12, 0.55],
            rate: [0.22, 0.22], hicut: [0.43, 0.43], pan: [0.2, 0.8], reverb: [0.2, 0.2] },
        measureTime: 2,
    },
    {
        name: '冷雾颗粒', description: '颗粒 · 三量子比特', synth: 'granular',
        program: {
            qubits: ['q0', 'q1', 'q2'].map(id => qubit(id)),
            gates: [
                { id: 'ghz-h', gate: 'H', target: 'q0' },
                { id: 'ghz-cx1', gate: 'CX', control: 'q0', target: 'q1' },
                { id: 'ghz-cx2', gate: 'CX', control: 'q0', target: 'q2' },
            ],
        },
        routes: [
            { param: 'rate', qubit: 'q0', component: 'p1' },
            { param: 'size', qubit: 'q1', component: 'p1' },
            { param: 'pan', qubit: 'q2', component: 'z' },
        ],
        values: { a: [0.16], d: [0.28], s: [0.6], r: [0.33], rate: [0.09, 0.32],
            size: [0.1, 0.36], overlap: [0.25, 0.25], pan: [0.2, 0.8], reverb: [0.22, 0.22] },
        measureTime: 2.8,
        sampleSource: '/samples/IBM_Refrigerators.wav',
    },
];

export function factoryProject(preset: FactoryPreset, volume: number): Project {
    const baseline = synthReducer(undefined, setSynth(preset.synth));
    const params = Object.fromEntries(Object.entries(baseline.params).map(([group, entries]) =>
        [group, entries.map(param => ({
            ...param, values: param.id === 'volume' ? [volume] : preset.values[param.id] ?? param.values,
        }))]));
    const samples = preset.sampleSource ? [preset.sampleSource] : baseline.samples;
    return decodeProject(encodeProject(preset.name, preset.program, preset.routes, {
        ...baseline, params, samples, measureTime: preset.measureTime,
    }));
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
