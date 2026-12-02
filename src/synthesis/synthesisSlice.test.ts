jest.mock('./sound', () => ({
    __esModule: true,
    default: {
        on: jest.fn(),
        off: jest.fn(),
        mutate: jest.fn(),
        collapse: jest.fn(),
        setType: jest.fn(),
        setBuffer: jest.fn(),
    },
}));

jest.mock('./global', () => ({
    gain: { gain: { rampTo: jest.fn() } },
}));

jest.mock('../features/sidePanel/SidePanel', () => ({
    getGateHistory: () => [],
}));

import reducer, {
    collapseSynth,
    play,
    setParam,
    setQubit,
    setSynth,
    stop,
    synthesisSlice,
    moveSelectedParams,
    toggleSelectedParam,
} from './synthesisSlice';
import { effectParams, genericParams, synthesisParams } from './params';
import sound from './sound';
import { gain } from './global';
import { decodeProject, encodeProject } from '../project/project';
import { actiasPerformancePresets, factoryProject } from '../project/presets';
import { scaleParamValue, formatSynthParams } from './mapping';
import { instrumentValues } from './instrumentValues';

const initial = () => reducer(undefined, { type: '@@init' });

test('CT glass retains both OP2 endpoints while legacy harmonicity keeps its original scale', () => {
    const preset = actiasPerformancePresets.find(item => item.name === 'CT glass synth')!;
    const groups = factoryProject(preset, 0.5).synthesis.params;
    const ratio = groups.yParams.find(param => param.id === 'op2ratio')!;
    const harm = groups.yParams.find(param => param.id === 'harm')!;
    expect(ratio.values.map(endpoint => instrumentValues({ harm: 10, op2ratio: scaleParamValue(ratio, endpoint) }).harm))
        .toEqual([18.5, 17.5]);
    expect([0, 1].map(endpoint => scaleParamValue(harm, endpoint))).toEqual([0.25, 10]);
});

test('global tuning sums with granular bend exactly once', () => {
    let state = reducer(initial(), setSynth('granular'));
    for (const id of ['bend', 'semitone']) {
        for (const valuesI of [0, 1]) state = reducer(state, setParam({ id, valuesI, value: 1 }));
    }
    const controls = formatSynthParams(state.params, state.qubit);
    const untuned = formatSynthParams(reducer(initial(), setSynth('granular')).params, state.qubit);
    expect(instrumentValues(controls).n - untuned.n).toBe(19);
});

test.each(['fm', 'granular'] as const)('opens version 1 %s patches with neutral additions and their original routes', synth => {
    const state = reducer(initial(), setSynth(synth));
    const id = synth === 'fm' ? 'modi' : 'rate';
    const routes = [{ param: id, qubit: 'q0', component: 'z' as const }];
    const program = { qubits: [{ id: 'q0', theta: 0, phi: 0, lambda: 0 }], gates: [] };
    const saved = JSON.parse(encodeProject('旧预设', program, routes, state));
    const groups = saved.synthesis.params;
    const previous = new Set(['n', 'amp', 'oct', 'reverb', 'delay', 'pan', 'crush', 'hicut', 'locut',
        'modi', 'harm', 'rate', 'size', 'overlap', 'begin', 'end', 'bend']);
    for (const group of ['xParams', 'yParams', 'zParams']) {
        groups[group] = groups[group].filter((param: { id: string }) => previous.has(param.id));
    }
    groups.yParams.find((param: { id: string }) => param.id === id).values = [0.15, 0.85];
    const decoded = decodeProject(JSON.stringify(saved));
    expect(decoded.routes).toEqual(routes);
    expect(decoded.synthesis.params.yParams.find(param => param.id === id)?.values).toEqual([0.15, 0.85]);
    for (const group of ['yParams', 'zParams']) {
        for (const param of state.params[group].filter(entry => !previous.has(entry.id))) {
            expect(decoded.synthesis.params[group]).toContainEqual(param);
        }
    }
});

beforeEach(() => {
    jest.clearAllMocks();
});

test('state reducers do not start or mutate audio', () => {
    let state = initial();
    state = reducer(state, setSynth('granular'));
    state = reducer(state, setParam({ id: 'volume', valuesI: 0, value: 0.4 }));
    state = reducer(state, setQubit({ x: 0.2, y: 0.3, z: 0.4 }));
    state = reducer(state, play());
    state = reducer(state, collapseSynth({ x: 1, y: 0, z: 0 }));
    reducer(state, stop());

    expect(sound.setType).not.toHaveBeenCalled();
    expect(sound.mutate).not.toHaveBeenCalled();
    expect(sound.on).not.toHaveBeenCalled();
    expect(sound.collapse).not.toHaveBeenCalled();
    expect(sound.off).not.toHaveBeenCalled();
    expect(gain.gain.rampTo).not.toHaveBeenCalled();
});

test('engine changes preserve common values and their legacy axis groups', () => {
    let state = initial();
    state = reducer(state, setParam({ id: 'amp', valuesI: 0, value: 0 }));
    state = reducer(state, setParam({ id: 'amp', valuesI: 1, value: 0 }));
    state = reducer(state, setParam({ id: 'pan', valuesI: 0, value: 0.1 }));
    state = reducer(state, setParam({ id: 'r', valuesI: 0, value: 0.25 }));
    for (const id of ['n', 'amp', 'reverb']) {
        state = reducer(state, toggleSelectedParam(id));
        state = reducer(state, moveSelectedParams('yParams'));
    }
    state = reducer(state, toggleSelectedParam('modi'));
    state = reducer(state, moveSelectedParams('zParams'));
    const commonIds = [...genericParams, ...effectParams].map(param => param.id);
    const previous = state;
    for (const synth of ['granular', 'subtractive', 'fm'] as const) {
        state = reducer(state, setSynth(synth));
        for (const group of ['xParams', 'yParams', 'zParams']) {
            expect(state.params[group].filter(param => commonIds.includes(param.id)))
                .toEqual(previous.params[group].filter(param => commonIds.includes(param.id)));
        }
        expect(state.params.envParams).toEqual(previous.params.envParams);
        const engineParams = ['xParams', 'yParams', 'zParams']
            .flatMap(group => state.params[group]).filter(param => !commonIds.includes(param.id));
        expect(engineParams).toEqual(synthesisParams[synth]);
        const ids = Object.values(state.params).flat().map(param => param.id);
        expect(new Set(ids).size).toBe(ids.length);
    }
});

test('gate operations are held in serializable synthesis state', () => {
    const actions = synthesisSlice.actions as any;
    expect(actions.addGate).toEqual(expect.any(Function));
    expect(actions.removeGate).toEqual(expect.any(Function));
    expect(actions.setGateValue).toEqual(expect.any(Function));

    let state = reducer(initial(), actions.addGate('H'));
    state = reducer(state, actions.addGate('Rx'));
    const gates = (state as any).gates;
    expect(gates.map((gate: any) => gate.gate)).toEqual(['H', 'Rx']);
    expect(gates[0].id).not.toEqual(gates[1].id);

    state = reducer(state, actions.setGateValue({ id: gates[1].id, value: 0.75 }));
    expect((state as any).gates[1].value).toBe(0.75);
    state = reducer(state, actions.removeGate(gates[0].id));
    expect((state as any).gates.map((gate: any) => gate.gate)).toEqual(['Rx']);
    expect(JSON.parse(JSON.stringify(state)).gates).toEqual((state as any).gates);
});
