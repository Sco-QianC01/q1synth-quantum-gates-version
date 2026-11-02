import reducer, { setSynth } from '../synthesis/synthesisSlice';
import { decodeProject, encodeProject } from './project';
import { QuantumProgram } from '../quantum/model';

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
