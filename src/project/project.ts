import reducer, { SynthesisState, setSynth } from '../synthesis/synthesisSlice';
import { components, Routes } from '../patching/patchingSlice';
import { QuantumProgram } from '../quantum/model';
import { runCircuit } from '../quantum/engine';

export const storageKey = 'q1synth.project.v1';
export interface Project {
    version: 1;
    name: string;
    program: QuantumProgram;
    routes: Routes;
    synthesis: Pick<SynthesisState, 'synth' | 'params' | 'sample' | 'measureTime'> & { sampleSource?: string };
}
export function encodeProject(name: string, program: QuantumProgram, routes: Routes, synthesis: SynthesisState): string {
    const { synth, params, sample, measureTime } = synthesis;
    const source = synthesis.samples[sample];
    const sampleSource = typeof window !== 'undefined' && source?.startsWith(`${window.location.origin}/samples/`)
        ? new URL(source).pathname : source;
    return JSON.stringify({ version: 1, name, program, routes, synthesis: { synth, params, sample, measureTime, sampleSource } });
}
export function decodeProject(text: string): Project {
    if (text.length > 1024 * 1024) throw new Error('工程文件超过 1 MB');
    const data = JSON.parse(text);
    if (!data || data.version !== 1 || typeof data.name !== 'string' || data.name.length > 80 ||
        !data.program || !Array.isArray(data.program.gates) || data.program.gates.length > 128 ||
        !data.synthesis || !['fm', 'granular', 'subtractive'].includes(data.synthesis.synth)) {
        throw new Error('工程格式不受支持');
    }
    try { runCircuit(data.program); } catch { throw new Error('量子电路数据无效'); }
    const baseline = reducer(undefined, setSynth(data.synthesis.synth));
    const params = baseline.params;
    const incoming = data.synthesis.params;
    if (!incoming || typeof incoming !== 'object') throw new Error('参数数据无效');
    const normalizedParams: SynthesisState['params'] = {};
    Object.entries(params).forEach(([group, entries]) => {
        normalizedParams[group] = entries.map(param => {
            const entry = Array.isArray(incoming[group]) && incoming[group].find((item: any) => item?.id === param.id);
            if (!entry || !Array.isArray(entry.values) || entry.values.length !== param.values.length ||
                entry.values.some((value: unknown) => typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1)) {
                throw new Error(`参数 ${param.id} 无效`);
            }
            return { ...param, values: [...entry.values] };
        });
    });
    const ids = new Set(['fm', 'granular', 'subtractive'].flatMap(synth =>
        Object.values(reducer(undefined, setSynth(synth as SynthesisState['synth'])).params).flat().map(param => param.id)));
    if (!Array.isArray(data.routes) || data.routes.length > ids.size) throw new Error('参数连线无效');
    const seen = new Set();
    data.routes.forEach((route: any) => {
        if (!route || !ids.has(route.param) || seen.has(route.param) || !components.includes(route.component) ||
            !data.program.qubits.some((qubit: any) => qubit.id === route.qubit)) throw new Error('参数连线无效');
        seen.add(route.param);
    });
    const { sample, measureTime, sampleSource } = data.synthesis;
    if (!Number.isInteger(sample) || sample < 0 || sample > 10000 ||
        !Number.isFinite(measureTime) || measureTime < 0.01 || measureTime > 30) throw new Error('演奏设置无效');
    if (sampleSource !== undefined) {
        if (typeof sampleSource !== 'string' || sampleSource.length > 2048) throw new Error('采样地址无效');
        const relative = sampleSource.startsWith('/samples/') && !sampleSource.includes('..');
        const url = new URL(sampleSource, relative ? 'https://q1synth.invalid' : undefined);
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('采样地址无效');
    } else if (sample >= baseline.samples.length) throw new Error('采样地址缺失');
    return { version: 1, name: data.name, program: data.program, routes: data.routes,
        synthesis: { synth: data.synthesis.synth, params: normalizedParams, sample, measureTime, ...(sampleSource ? { sampleSource } : {}) } };
}
