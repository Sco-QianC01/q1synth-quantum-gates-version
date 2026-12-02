import reducer, { setSynth, setParam, toggleSelectedParam, moveSelectedParams } from '../synthesis/synthesisSlice';
import { decodeProject, encodeProject } from './project';
import { QuantumProgram } from '../quantum/model';
import type { MidiMapping } from '../midi/midiMappings';

const program: QuantumProgram = {
    qubits: [{ id: 'q0', theta: 0, phi: 0, lambda: 0 }],
    gates: [{ id: 'h', gate: 'H', target: 'q0' }],
};
const state = reducer(undefined, { type: 'init' });
const encoded = () => encodeProject('演奏工程', program, [{ param: 'n', qubit: 'q0', component: 'p1' }], state);

test('projects round trip without carrying runtime or old preset slots', () => {
    const result = decodeProject(encoded());
    expect(result.program).toEqual(program);
    expect(result.synthesis.params).toEqual(state.params);
    expect(result.synthesis).not.toHaveProperty('disabled');
    expect(result).not.toHaveProperty('measurement');
});
test('MIDI mappings round trip across projects while legacy projects default to no mappings', () => {
    const mappings: MidiMapping[] = [
        { target: 'theta', qubit: 'q0', controller: 0, channel: 1 },
        { target: 'phi', qubit: 'q0', controller: 119, channel: 16 },
        { target: 'volume', controller: 7, channel: 1 },
        { target: 'measure', controller: 7, channel: 2 },
    ];
    const text = encodeProject('mapped', program, [], state, mappings);
    expect(decodeProject(text).midiMappings).toEqual(mappings);
    const other = { qubits: [{ ...program.qubits[0], id: 'other:wire' }], gates: [] };
    expect(decodeProject(encodeProject('other', other, [], state, [
        { ...mappings[0], target: 'theta', qubit: 'other:wire' },
    ])).midiMappings[0].qubit).toBe('other:wire');
    expect(decodeProject(text).midiMappings).toEqual(mappings);
    expect(decodeProject(encoded()).midiMappings).toEqual([]);
    const legacy = JSON.parse(encoded());
    delete legacy.midiMappings;
    expect(decodeProject(JSON.stringify(legacy)).midiMappings).toEqual([]);
    expect(decodeProject(text).version).toBe(1);
});
test('normalizes MIDI snapshots to persisted fields without device or runtime metadata', () => {
    const mapping = { target: 'volume', channel: 1, controller: 7,
        deviceID: 'private-device', connectionRevision: 10, learning: true };
    const expected = [{ target: 'volume', channel: 1, controller: 7 }];
    const raw = JSON.parse(encoded());
    raw.midiMappings = [mapping];
    expect(decodeProject(JSON.stringify(raw)).midiMappings).toEqual(expected);
    const output = JSON.parse(encodeProject('normalized', program, [], state, [mapping as MidiMapping]));
    expect(output.midiMappings).toEqual(expected);
    expect(JSON.stringify(output)).not.toContain('private-device');
});
test.each([
    null,
    [{ target: 'theta', qubit: 'missing', controller: 1, channel: 1 }],
    [{ target: 'unknown', controller: 1, channel: 1 }],
    [{ target: 'volume', controller: 64, channel: 1 }],
    [{ target: 'volume', controller: 120, channel: 1 }],
    [{ target: 'volume', controller: -1, channel: 1 }],
    [{ target: 'volume', controller: 1.5, channel: 1 }],
    [{ target: 'volume', controller: 7, channel: 0 }],
    [{ target: 'volume', controller: 7, channel: 17 }],
    [{ target: 'volume', controller: 7, channel: 1.5 }],
    [{ target: 'volume', qubit: 'q0', controller: 7, channel: 1 }],
    [{ target: 'volume', controller: 7, channel: 1 }, { target: 'measure', controller: 7, channel: 1 }],
    [{ target: 'theta', qubit: 'q0', controller: 1, channel: 1 },
        { target: 'theta', qubit: 'q0', controller: 2, channel: 1 }],
].map(mappings => ({ mappings })))('rejects malformed project MIDI mappings %# with a specific error', ({ mappings }) => {
    const raw = JSON.parse(encoded());
    raw.midiMappings = mappings;
    expect(() => decodeProject(JSON.stringify(raw))).toThrow('MIDI映射无效');
    expect(() => encodeProject('invalid', program, [], state, mappings as MidiMapping[]))
        .toThrow('MIDI映射无效');
});
test('import keeps trusted parameter ranges and rejects unsafe values', () => {
    const result = JSON.parse(encoded());
    result.synthesis.params.xParams[0].max = 100000;
    expect(decodeProject(JSON.stringify(result)).synthesis.params.xParams[0].max).toBe(7);
    result.synthesis.params.xParams[0].values = [0, 2];
    expect(() => decodeProject(JSON.stringify(result))).toThrow();
});
test.each(['granular', 'subtractive'] as const)('keeps inactive routes when switching to %s', synth => {
    const changed = reducer(state, setSynth(synth));
    const text = encodeProject('切换音源', program, [{ param: 'modi', qubit: 'q0', component: 'x' }], changed);
    expect(decodeProject(text).routes[0].param).toBe('modi');
});
test('stores a stable source for samples appended after startup', () => {
    const changed = { ...state, sample: 6, samples: [...state.samples, 'https://example.com/samples/local.wav'] };
    expect(decodeProject(encodeProject('采样工程', program, [], changed)).synthesis.sampleSource)
        .toBe('https://example.com/samples/local.wav');
});
test('sample URLs serialize identically before and after the sample manifest arrives', () => {
    const source = window.location.origin + '/samples/actias/03.wav';
    const other = window.location.origin + '/samples/actias/01.wav';
    const saveWith = (catalog: string[]) => encodeProject('采样工程', program, [], {
        ...state, samples: catalog, sample: catalog.indexOf(source),
    });
    const early = saveWith([...state.samples, source]);
    const late = saveWith([...state.samples, other, source]);
    expect(early).toBe(late);
    expect(decodeProject(early).synthesis.sampleSource).toBe('/samples/actias/03.wav');
    expect(decodeProject(encodeProject('旧工程', program, [], { ...state, sample: 3 })).synthesis.sample).toBe(3);
});
test('round trips parameters moved between legacy axis groups', () => {
    const selected = reducer(state, toggleSelectedParam('n'));
    const moved = reducer(selected, moveSelectedParams('yParams'));
    const restored = decodeProject(encodeProject('参数分组', program, [], moved));
    expect(restored.synthesis.params.xParams.some(param => param.id === 'n')).toBe(false);
    expect(restored.synthesis.params.yParams.find(param => param.id === 'n')?.values)
        .toEqual(moved.params.yParams.find(param => param.id === 'n')?.values);
});
test('engine switching keeps common edits and grouping in the saved project', () => {
    let changed = reducer(state, setParam({ id: 'amp', valuesI: 0, value: 0 }));
    changed = reducer(changed, setParam({ id: 'amp', valuesI: 1, value: 0 }));
    changed = reducer(changed, toggleSelectedParam('amp'));
    changed = reducer(changed, moveSelectedParams('yParams'));
    changed = reducer(changed, setSynth('subtractive'));
    const restored = decodeProject(encodeProject('静音工程', program, [], changed));
    expect(restored.synthesis.params.yParams.find(param => param.id === 'amp')?.values).toEqual([0, 0]);
    expect(restored.synthesis.params.xParams.some(param => param.id === 'amp')).toBe(false);
});

test('opens older granular projects with neutral pitch and round trips a directional route', () => {
    const granular = reducer(state, setSynth('granular'));
    const saved = JSON.parse(encodeProject('颗粒工程', program, [], granular));
    for (const group of ['xParams', 'yParams', 'zParams']) {
        saved.synthesis.params[group] = saved.synthesis.params[group].filter((param: { id: string }) => param.id !== 'bend');
    }
    const restored = decodeProject(JSON.stringify(saved));
    const params = Object.values(restored.synthesis.params).flat();
    expect(params.find(param => param.id === 'bend')?.values).toEqual([0.5, 0.5]);
    const routes = [{ param: 'bend', qubit: 'q0', component: 'gestureX' as const }];
    expect(decodeProject(encodeProject('滑音工程', program, routes, granular)).routes).toEqual(routes);
});
test('new rotations and reset settings round trip while older projects retain defaults', () => {
    const rotated = { ...program, qubits: [{ ...program.qubits[0], rotation: [0, 1, 0, 0] as [number, number, number, number] }] };
    const data = JSON.parse(encodeProject('旋转工程', rotated, [], { ...state, resetAfterMeasure: false }));
    expect(decodeProject(JSON.stringify(data)).program.qubits[0].rotation).toEqual([0, 1, 0, 0]);
    expect(decodeProject(JSON.stringify(data)).synthesis.resetAfterMeasure).toBe(false);
    delete data.synthesis.resetAfterMeasure;
    expect(decodeProject(JSON.stringify(data)).synthesis.resetAfterMeasure).toBe(true);
    data.program.qubits[0].rotation = [1, 1, 1, 1];
    expect(() => decodeProject(JSON.stringify(data))).toThrow();
});
test.each([
    (data: any) => { data.routes[0].qubit = 'missing'; },
    (data: any) => { data.routes.push(data.routes[0]); },
    (data: any) => { data.program.gates = Array(129).fill(data.program.gates[0]); },
    (data: any) => { data.synthesis.measureTime = 0; },
    (data: any) => { data.version = 2; },
])('rejects malformed snapshots before replacing live state', change => {
    const data = JSON.parse(encoded());
    change(data);
    expect(() => decodeProject(JSON.stringify(data))).toThrow();
});
