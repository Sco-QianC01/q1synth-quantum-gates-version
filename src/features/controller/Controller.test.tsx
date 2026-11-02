import React from 'react';
import { act, fireEvent, render as renderReact } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { Controller } from './Controller';
import { Presets } from '../presets/Presets';
import midiReducer, { setActiveInput } from '../../midi/midiSlice';
import { WebMidi } from 'webmidi';
import { oscSocket } from '../../osc/socket';
import { handleMeasure } from '../../qasm/measure';

const mockDispatch = jest.fn();
let mockState: any;
const mockListeners = new Set<Function>();
const mockOscListeners = new Set<Function>();
const mockInput = {
    addListener: jest.fn((_event: string, callback: Function) => { mockListeners.add(callback); }),
    removeListener: jest.fn((_event: string, callback: Function) => { mockListeners.delete(callback); }),
};

jest.mock('tone', () => ({ start: jest.fn().mockResolvedValue(undefined) }));
jest.mock('webmidi', () => ({ WebMidi: { getInputById: jest.fn() } }));
jest.mock('../../osc/socket', () => ({ oscSocket: { on: jest.fn(), removeListener: jest.fn() } }));
jest.mock('../../qasm/measure', () => ({ handleMeasure: jest.fn() }));
jest.mock('../../app/hooks', () => ({
    useAppDispatch: () => mockDispatch,
    useAppSelector: (selector: Function) => selector(mockState),
}));
jest.mock('../qubit/Qubit', () => ({ Qubit: () => null }));
jest.mock('../sliderGroup/SliderGroup', () => ({ SliderGroup: () => null }));
jest.mock('../../synthesis/synthesisSlice', () => ({
    getXParams: () => [], getYParams: () => [], getZParams: () => [],
    getMeasureTime: () => 1, getQubit: () => ({ x: 0, y: 0, z: 0 }),
    getDisabled: (s: any) => s.disabled, getSampleError: () => false, getState: () => ({}),
    setParam: (payload: any) => ({ type: 'param', payload }),
    setQubitAxis: (payload: any) => ({ type: 'axis', payload }),
    setDisabled: (payload: any) => ({ type: 'disabled', payload }),
    loadState: (payload: any) => ({ type: 'load', payload }),
    play: () => ({ type: 'play' }), stop: () => ({ type: 'stop' }),
    randomise: () => ({ type: 'randomise' }),
}));
jest.mock('../../data/dataSlice', () => ({
    getMode: () => 'simple', getIsFullScreen: () => false, getDestination: () => null,
    getMintData: () => null, getShouldRecord: () => false,
    toggleIsFullScreen: () => ({ type: 'fullscreen' }),
}));
jest.mock('../../qasm/qasmSlice', () => ({
    getBackend: () => null, getIsCollapsing: () => false, getQasmStatus: () => false,
    setIsMeasuring: (payload: any) => ({ type: 'measuring', payload }),
    setIsCollapsing: (payload: any) => ({ type: 'collapsing', payload }),
}));

beforeEach(() => {
    (require('tone').start as jest.Mock).mockResolvedValue(undefined);
    mockState = { midi: { isEnabled: true, activeInputID: 'one' }, disabled: false };
    mockListeners.clear();
    mockOscListeners.clear();
    jest.clearAllMocks();
    mockInput.addListener.mockImplementation((_event: string, callback: Function) => { mockListeners.add(callback); });
    mockInput.removeListener.mockImplementation((_event: string, callback: Function) => { mockListeners.delete(callback); });
    (WebMidi.getInputById as jest.Mock).mockReturnValue(mockInput);
    (oscSocket.on as jest.Mock).mockImplementation((_event, cb) => mockOscListeners.add(cb));
    (oscSocket.removeListener as jest.Mock).mockImplementation((_event, cb) => mockOscListeners.delete(cb));
    (handleMeasure as jest.Mock).mockResolvedValue(undefined);
    localStorage.clear();
});

function cc(number: number, value: number) {
    act(() => { Array.from(mockListeners).forEach(fn => fn({ controller: { number }, value })); });
}

function render(ui: React.ReactElement) {
    const view = renderReact(<MemoryRouter>{ui}</MemoryRouter>);
    return { ...view, rerender: (next: React.ReactElement) => view.rerender(<MemoryRouter>{next}</MemoryRouter>) };
}

function osc(value?: any, id = '0') {
    act(() => { Array.from(mockOscListeners).forEach(fn => fn({
        address: `/q1synth/${id}/meas`, args: value === undefined ? [] : [{ type: 'i', value }],
    })); });
}

test('owns listeners across input changes and unmount without removing others', () => {
    const external = jest.fn();
    mockListeners.add(external);
    const view = render(<><Controller /><Presets /></>);
    expect(mockListeners.size).toBe(3);
    expect(mockOscListeners.size).toBe(1);
    mockState = { ...mockState, midi: { isEnabled: true, activeInputID: 'missing' } };
    (WebMidi.getInputById as jest.Mock).mockReturnValue(undefined);
    view.rerender(<><Controller /><Presets /></>);
    expect(mockListeners.size).toBe(1);
    view.unmount();
    expect(mockOscListeners.size).toBe(0);
    expect(mockListeners.has(external)).toBe(true);
});

test('passes zero continuous values, ignores releases and respects disabled actions', async () => {
    localStorage.setItem('q1synth', JSON.stringify({ 0: { test: 1 } }));
    const view = render(<><Controller /><Presets /></>);
    cc(1, 0); cc(4, 0); cc(58, 0); cc(54, 0); cc(46, 0);
    expect(mockDispatch).toHaveBeenCalledWith({ type: 'axis', payload: { axis: 'x', value: -1 } });
    expect(mockDispatch).toHaveBeenCalledWith({ type: 'param', payload: { id: 'n', valuesI: 0, value: 0 } });
    expect(mockDispatch).toHaveBeenCalledWith({ type: 'param', payload: { id: 'volume', valuesI: 0, value: 0 } });
    expect(mockDispatch).not.toHaveBeenCalledWith({ type: 'play' });
    expect(mockDispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'load' }));
    cc(54, 1); cc(46, 1);
    await act(async () => { await Promise.resolve(); });
    expect(mockDispatch).toHaveBeenCalledWith({ type: 'play' });
    expect(mockDispatch).toHaveBeenCalledWith({ type: 'load', payload: { test: 1 } });
    mockDispatch.mockClear();
    mockState = { ...mockState, disabled: true };
    view.rerender(<><Controller /><Presets /></>);
    cc(54, 1); cc(55, 1); cc(56, 1); cc(46, 1);
    expect(mockDispatch).not.toHaveBeenCalled();
});

test('OSC uses exact numeric destination and respects disabled', async () => {
    const view = render(<Controller />);
    osc(0); osc(1); osc(); osc(null); osc('0'); osc(2);
    await act(async () => { await Promise.resolve(); });
    expect(handleMeasure).toHaveBeenCalledTimes(1);
    expect((handleMeasure as jest.Mock).mock.calls.map(call => call[0].destination)).toEqual([0]);
    mockState = { ...mockState, disabled: true };
    view.rerender(<Controller />);
    osc(1);
    expect(handleMeasure).toHaveBeenCalledTimes(1);
    mockState = { ...mockState, disabled: false };
    view.rerender(<Controller />);
    osc(1);
    await act(async () => { await Promise.resolve(); });
    expect(handleMeasure).toHaveBeenCalledTimes(2);
    expect((handleMeasure as jest.Mock).mock.calls.map(call => call[0].destination)).toEqual([0, 1]);
});

test('selecting an input does not remove any listeners', () => {
    const state = { isEnabled: true, inputs: [{ id: 'one', name: 'one' }], activeInputID: 'one' };
    expect(midiReducer(state, setActiveInput('two')).activeInputID).toBe('two');
    expect(mockInput.removeListener).not.toHaveBeenCalled();
});

test('a failed measurement releases the lock and permits retry', async () => {
    (handleMeasure as jest.Mock).mockRejectedValueOnce(new Error('failed'));
    const warn = jest.spyOn(console, 'error').mockImplementation(() => {});
    const view = render(<Controller />);
    osc(0);
    await act(async () => { await Promise.resolve(); });
    expect(mockDispatch).toHaveBeenCalledWith({ type: 'disabled', payload: false });
    expect(mockDispatch).not.toHaveBeenCalledWith({ type: 'fullscreen' });
    expect(view.getByRole('alert')).toHaveTextContent('测量失败');
    osc(1);
    await act(async () => { await Promise.resolve(); });
    expect(handleMeasure).toHaveBeenCalledTimes(2);
    warn.mockRestore();
});

test.each(['/?id=7', '/?id=7&ensemble=true', '/?ensemble=true&id=7'])(
    'reads the app ID from router search %s and follows navigation', async path => {
        let navigate: ReturnType<typeof useNavigate>;
        function Navigation() {
            navigate = useNavigate();
            return null;
        }
        renderReact(<MemoryRouter initialEntries={[path]}><Navigation /><Controller /></MemoryRouter>);
        osc(0, '0');
        expect(handleMeasure).not.toHaveBeenCalled();
        act(() => navigate('/?id=9&ensemble=true'));
        osc(0, '7');
        expect(handleMeasure).not.toHaveBeenCalled();
        act(() => navigate(path));
        osc(1, '7');
        await act(async () => { await Promise.resolve(); });
        expect(handleMeasure).toHaveBeenCalledTimes(1);
        expect(handleMeasure).toHaveBeenCalledWith(expect.objectContaining({ destination: 1 }));
    }
);

test('audio startup failure leaves measurement unlocked and allows retry', async () => {
    require('tone').start.mockRejectedValueOnce(new Error('blocked'));
    const view = render(<Controller />);
    osc(0);
    await act(async () => { await Promise.resolve(); });
    expect(handleMeasure).not.toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalledWith({ type: 'disabled', payload: true });
    expect(view.getByRole('alert')).toHaveTextContent('音频启动失败');
    osc(1);
    await act(async () => { await Promise.resolve(); });
    expect(handleMeasure).toHaveBeenCalledWith(expect.objectContaining({ destination: 1 }));
});

test('panic cancels a play gesture that is still waiting for audio startup', async () => {
    let resume: () => void = () => {};
    require('tone').start.mockImplementationOnce(() => new Promise<void>(resolve => { resume = resolve; }));
    const view = render(<Controller />);
    fireEvent.click(view.getByRole('button', { name: '播放' }));
    fireEvent.click(view.getByLabelText('全部停音'));
    await act(async () => { resume(); await Promise.resolve(); });
    expect(mockDispatch).not.toHaveBeenCalledWith({ type: 'play' });
});

test('Controller and Presets rebind a replacement MIDI object with the same ID', () => {
    const external = jest.fn();
    mockListeners.add(external);
    const view = render(<><Controller /><Presets /></>);
    const oldListeners = Array.from(mockListeners).filter(listener => listener !== external);
    const replacement = new Set<Function>();
    (WebMidi.getInputById as jest.Mock).mockReturnValue({
        addListener: (_event: string, callback: Function) => replacement.add(callback),
        removeListener: (_event: string, callback: Function) => replacement.delete(callback),
    });
    mockState.midi.connectionRevision = 1;
    view.rerender(<><Controller /><Presets /></>);
    expect(replacement.size).toBe(2);
    expect(mockListeners).toEqual(new Set([external]));
    oldListeners.forEach(listener =>
        expect(mockInput.removeListener).toHaveBeenCalledWith('controlchange', listener));
    act(() => { view.unmount(); });
    expect(replacement.size).toBe(0);
    expect(mockListeners.has(external)).toBe(true);
});

test.each(['{bad json', 'null', '[]', '42', '"text"', '{"0":42}'])(
    'ignores invalid stored presets without overwriting them: %s', stored => {
        localStorage.setItem('q1synth', stored);
        const view = render(<Presets />);
        fireEvent.click(view.getByText('1'));
        cc(46, 1);
        expect(mockDispatch).not.toHaveBeenCalled();
        expect(localStorage.getItem('q1synth')).toBe(stored);
    }
);

test('preset loading reads storage again safely after mount and accepts a later valid preset', () => {
    localStorage.setItem('q1synth', '{"0":{"test":1}}');
    const view = render(<Presets />);
    localStorage.setItem('q1synth', '{broken');
    fireEvent.click(view.getByText('1'));
    cc(46, 1);
    expect(mockDispatch).not.toHaveBeenCalled();
    localStorage.setItem('q1synth', '{"0":{"test":2}}');
    fireEvent.click(view.getByText('1'));
    expect(mockDispatch).toHaveBeenCalledWith({ type: 'load', payload: { test: 2 } });
});
