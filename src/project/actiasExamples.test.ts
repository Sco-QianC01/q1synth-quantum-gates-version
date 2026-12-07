import { actiasPerformancePresets, factoryPresets, factoryProject } from './presets';
import type { MidiMapping } from '../midi/midiMappings';
import { decodeProject, encodeProject } from './project';
import { formatQuantumParams } from '../patching/patchingSlice';
import { runCircuit } from '../quantum/engine';
import reducer, { setSynth } from '../synthesis/synthesisSlice';

test.each(actiasPerformancePresets)('restores the UAT circuit and playable controls for $name', preset => {
    const project = factoryProject(preset, 0.31, 3.25);
    const { program, routes, synthesis, midiMappings } = project;
    const state = { ...reducer(undefined, setSynth(synthesis.synth)), ...synthesis };
    if (synthesis.sampleSource) state.samples = [synthesis.sampleSource];
    expect(decodeProject(encodeProject(project.name, program, routes, state, midiMappings))).toEqual(project);
    expect(synthesis.measureTime).toBe(preset.measureTime ?? 3.25);
    expect(program.qubits).toHaveLength(1);
    const result = runCircuit(program);
    expect(result.probabilities[1]).toBeCloseTo(Math.sin(program.qubits[0].theta / 2) ** 2, 12);
    const controls = formatQuantumParams(state, routes, program, result);
    expect(Object.values(controls).every(Number.isFinite)).toBe(true);
    expect(controls.amp).toBeGreaterThan(0.02);
    expect(controls.amp).toBeLessThan(1);
    if (preset.name === 'a demo') expect(controls.oct).toBe(4);
    if (preset.name === 'CT glass synth') expect(controls.semitone).toBe(-0.4);
    if (preset.synth === 'sampler') expect(controls.dfb).toBeLessThan(0.53);
    expect(midiMappings.map(mapping => mapping.controller)).toEqual(Array.from({ length: 14 }, (_, i) => i));
    if (preset.synth === 'wavegrid') {
        expect(controls.gridSize).toBe(256);
        expect(synthesis.sampleSource).toBe('/samples/actias/wt4.wav');
        expect(synthesis.measureTime).toBe(10);
    } else if (preset.synth === 'sampler') {
        expect(synthesis.sampleSource).toBe('/samples/actias/03.wav');
        expect(controls.samplerLoop).toBe(1);
    }
});

test.each(['fm', 'granular', 'sampler', 'subtractive', 'wavetable'] as const)(
    'restores only new controls when importing a version 1 %s project', synth => {
        const state = reducer(undefined, setSynth(synth));
        const program = { qubits: [{ id: 'q0', theta: 0, phi: 0, lambda: 0 }], gates: [] };
        const raw = JSON.parse(encodeProject('legacy', program, [], state));
        const additions = ['dtime', 'dfb', 'chorus', 'chdepth', 'distWet', 'op3ratio', 'op3gain',
            'op1fb', 'op2fb', 'op3fb', 'grainrate', 'grainpan', 'loopsize', 'op2ratio', 'semitone', 'rsize', 'dcolour'];
        if (synth === 'granular') additions.push('cutoff', 'resonance');
        for (const group of ['xParams', 'yParams', 'zParams']) {
            raw.synthesis.params[group] = state.params[group].filter(param => !additions.includes(param.id));
        }
        const restored = decodeProject(JSON.stringify(raw)).synthesis.params;
        for (const group of Object.keys(state.params)) {
            expect(restored[group]).toHaveLength(state.params[group].length);
            expect(restored[group]).toEqual(expect.arrayContaining(state.params[group]));
        }
        raw.synthesis.params.zParams.push({id: 'dfb', values: [-1, 2]});
        expect(() => decodeProject(JSON.stringify(raw))).toThrow('dfb');
        raw.synthesis.params.zParams.pop();
        raw.synthesis.params.xParams = raw.synthesis.params.xParams.filter((param: {id: string}) => param.id !== 'n');
        expect(() => decodeProject(JSON.stringify(raw))).toThrow('参数数据缺失');
    });

test('early wavegrid projects recover new global controls while keeping grid geometry required', () => {
    const preset = actiasPerformancePresets.find(item => item.synth === 'wavegrid')!;
    const project = factoryProject(preset, 0.5);
    const params = project.synthesis.params;
    for (const key of ['xParams', 'yParams', 'zParams']) {
        params[key] = params[key].filter(param => !['semitone', 'rsize', 'dcolour'].includes(param.id));
    }
    expect(decodeProject(JSON.stringify(project)).synthesis.params.xParams.some(p => p.id === 'semitone')).toBe(true);
    params.yParams = params.yParams.filter(param => param.id !== 'gridSize');
    expect(() => decodeProject(JSON.stringify(project))).toThrow('参数数据缺失');
});

test('loading Cold Fog keeps learned MIDI controls for its wires', () => {
    const coldFog = factoryPresets.find(preset => preset.name === '冷雾颗粒')!;
    const mappings: MidiMapping[] = [
        { target: 'theta', qubit: 'q0', channel: 1, controller: 15 },
        { target: 'phi', qubit: 'q2', channel: 1, controller: 16 },
        { target: 'lambda', qubit: 'q3', channel: 1, controller: 17 },
        { target: 'measure', channel: 1, controller: 18 },
    ];
    const reloaded = factoryProject(coldFog, 0.5, 2, mappings);
    expect(reloaded.midiMappings).toEqual([mappings[0], mappings[1], mappings[3]]);
});
