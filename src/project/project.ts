import reducer, { SynthesisState, setSynth, synthTypes } from '../synthesis/synthesisSlice';
import { components, Routes } from '../patching/patchingSlice';
import { QuantumProgram } from '../quantum/model';
import { runCircuit } from '../quantum/engine';
import { validateMidiMappings } from '../midi/midiMappings';
import type { MidiMapping } from '../midi/midiMappings';

export const storageKey = 'q1synth.project.v1';
export interface Project {
    version: 1;
    name: string;
    program: QuantumProgram;
    routes: Routes;
    midiMappings: MidiMapping[];
    synthesis: Pick<SynthesisState, 'synth' | 'params' | 'sample' | 'measureTime' | 'resetAfterMeasure'> & { sampleSource?: string };
}
// Only the original built-in URLs have stable numeric indices across sessions.
const legacySamples = reducer(undefined, { type: 'init' }).samples;
const normalizeMidiMappings = (mappings: MidiMapping[]): MidiMapping[] =>
    mappings.map(({ target, qubit, controller, channel, unipolar }) => target === 'theta' || target === 'phi' || target === 'lambda'
        ? { target, qubit: qubit!, controller, channel, ...(unipolar ? { unipolar } : {}) } : { target, controller, channel });

export function encodeProject(name: string, program: QuantumProgram, routes: Routes, synthesis: SynthesisState,
    midiMappings: MidiMapping[] = []): string {
    if (!validateMidiMappings(midiMappings, program)) throw new Error('MIDI映射无效');
    const { synth, params, sample, measureTime, resetAfterMeasure } = synthesis;
    const source = synthesis.samples[sample];
    const sampleSource = typeof window !== 'undefined' && source?.startsWith(`${window.location.origin}/samples/`)
        ? new URL(source).pathname : source;
    return JSON.stringify({ version: 1, name, program, routes, midiMappings: normalizeMidiMappings(midiMappings),
        synthesis: { synth, params, sample: Math.max(0, legacySamples.indexOf(source)), measureTime, resetAfterMeasure, sampleSource } });
}
export function decodeProject(text: string): Project {
    if (text.length > 1024 * 1024) throw new Error('工程文件超过 1 MB');
    const data = JSON.parse(text);
    if (!data || data.version !== 1 || typeof data.name !== 'string' || data.name.length > 80 ||
        !data.program || !Array.isArray(data.program.gates) || data.program.gates.length > 128 ||
        !data.synthesis || !synthTypes.includes(data.synthesis.synth)) {
        throw new Error('工程格式不受支持');
    }
    try { runCircuit(data.program); } catch { throw new Error('量子电路数据无效'); }
    const midiMappings = data.midiMappings === undefined ? [] : data.midiMappings;
    if (!validateMidiMappings(midiMappings, data.program)) throw new Error('MIDI映射无效');
    const baseline = reducer(undefined, setSynth(data.synthesis.synth));
    const params = baseline.params;
    const incoming = data.synthesis.params;
    if (!incoming || typeof incoming !== 'object') throw new Error('参数数据无效');
    const normalizedParams: SynthesisState['params'] = {};
    const movableGroups = ['xParams', 'yParams', 'zParams'];
    const movable = new Map(movableGroups.flatMap(group => params[group]).map(param => [param.id, param]));
    const seenParams = new Set<string>();
    Object.entries(params).forEach(([group, entries]) => {
        const moving = movableGroups.includes(group);
        if (!Array.isArray(incoming[group])) throw new Error('参数分组无效');
        normalizedParams[group] = (moving ? incoming[group] : entries).map((item: any) => {
            const param = moving ? movable.get(item?.id) : item;
            if (!param || seenParams.has(param.id)) throw new Error('参数分组无效');
            const entry = moving ? item : incoming[group].find((value: any) => value?.id === param.id);
            if (!entry || !Array.isArray(entry.values) || entry.values.length !== param.values.length ||
                entry.values.some((value: unknown) => typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1)) {
                throw new Error(`参数 ${param.id} 无效`);
            }
            seenParams.add(param.id);
            if (entry.rangeLocked !== undefined && entry.rangeLocked !== true) throw new Error('范围锁定值无效');
            return { ...param, values: [...entry.values], ...(entry.rangeLocked ? { rangeLocked: true as const } : {}) };
        });
    });
    // Version 1 has no minor version. Backfill only controls added after each engine shipped.
    const legacyAdditions = new Set(['semitone', 'rsize', 'dcolour']);
    if (data.synthesis.synth !== 'wavegrid') {
        for (const id of ['dtime', 'dfb', 'chorus', 'chdepth', 'distWet']) legacyAdditions.add(id);
    }
    if (data.synthesis.synth === 'granular') {
        for (const id of ['bend', 'grainrate', 'grainpan', 'cutoff', 'resonance']) legacyAdditions.add(id);
    }
    if (data.synthesis.synth === 'sampler') legacyAdditions.add('loopsize');
    if (data.synthesis.synth === 'fm') {
        for (const id of ['op2ratio', 'op3ratio', 'op3gain', 'op1fb', 'op2fb', 'op3fb']) legacyAdditions.add(id);
    }
    for (const group of movableGroups) {
        for (const param of params[group]) {
            if (!seenParams.has(param.id) && legacyAdditions.has(param.id)) {
                normalizedParams[group].push(param);
                seenParams.add(param.id);
            }
        }
    }
    if (Array.from(movable.keys()).some(id => !seenParams.has(id))) throw new Error('参数数据缺失');
    const ids = new Set(synthTypes.flatMap(synth =>
        Object.values(reducer(undefined, setSynth(synth)).params).flat().map(param => param.id)));
    if (!Array.isArray(data.routes) || data.routes.length > ids.size) throw new Error('参数连线无效');
    const seen = new Set();
    data.routes.forEach((route: any) => {
        if (!route || !ids.has(route.param) || seen.has(route.param) || !components.includes(route.component) ||
            (route.locked !== undefined && typeof route.locked !== 'boolean') ||
            !data.program.qubits.some((qubit: any) => qubit.id === route.qubit)) throw new Error('参数连线无效');
        seen.add(route.param);
    });
    const { sample, measureTime, sampleSource, resetAfterMeasure = true } = data.synthesis;
    if (!Number.isInteger(sample) || sample < 0 || sample > 10000 ||
        !Number.isFinite(measureTime) || measureTime < 0.01 || measureTime > 30 ||
        typeof resetAfterMeasure !== 'boolean') throw new Error('演奏设置无效');
    if (sampleSource !== undefined) {
        if (typeof sampleSource !== 'string' || sampleSource.length > 2048) throw new Error('采样地址无效');
        const relative = sampleSource.startsWith('/samples/') && !sampleSource.includes('..');
        const url = new URL(sampleSource, relative ? 'https://q1synth.invalid' : undefined);
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('采样地址无效');
    } else if (sample >= baseline.samples.length) throw new Error('采样地址缺失');
    return { version: 1, name: data.name, program: data.program, routes: data.routes,
        midiMappings: normalizeMidiMappings(midiMappings),
        synthesis: { synth: data.synthesis.synth, params: normalizedParams, sample, measureTime, resetAfterMeasure, ...(sampleSource ? { sampleSource } : {}) } };
}
