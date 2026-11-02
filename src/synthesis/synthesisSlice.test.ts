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

const initial = () => reducer(undefined, { type: '@@init' });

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
