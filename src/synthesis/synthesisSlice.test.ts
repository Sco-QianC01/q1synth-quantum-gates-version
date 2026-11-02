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
} from './synthesisSlice';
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
