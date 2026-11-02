import React from 'react';
import { act, render } from '@testing-library/react';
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

function osc(value?: any) {
    act(() => { Array.from(mockOscListeners).forEach(fn => fn({
        address: '/q1synth/0/meas', args: value === undefined ? [] : [{ type: 'i', value }],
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

test('passes zero continuous values, ignores releases and respects disabled actions', () => {
    localStorage.setItem('q1synth', JSON.stringify({ 0: { test: 1 } }));
    const view = render(<><Controller /><Presets /></>);
    cc(1, 0); cc(4, 0); cc(58, 0); cc(54, 0); cc(46, 0);
    expect(mockDispatch).toHaveBeenCalledWith({ type: 'axis', payload: { axis: 'x', value: -1 } });
    expect(mockDispatch).toHaveBeenCalledWith({ type: 'param', payload: { id: 'n', valuesI: 0, value: 0 } });
    expect(mockDispatch).toHaveBeenCalledWith({ type: 'param', payload: { id: 'volume', valuesI: 0, value: 0 } });
    expect(mockDispatch).not.toHaveBeenCalledWith({ type: 'play' });
    expect(mockDispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'load' }));
    cc(54, 1); cc(46, 1);
    expect(mockDispatch).toHaveBeenCalledWith({ type: 'play' });
    expect(mockDispatch).toHaveBeenCalledWith({ type: 'load', payload: { test: 1 } });
    mockDispatch.mockClear();
    mockState = { ...mockState, disabled: true };
    view.rerender(<><Controller /><Presets /></>);
    cc(54, 1); cc(55, 1); cc(56, 1); cc(46, 1);
    expect(mockDispatch).not.toHaveBeenCalled();
});

test('OSC uses exact numeric destination and respects disabled', () => {
    const view = render(<Controller />);
    osc(0); osc(1); osc(); osc(null); osc('0'); osc(2);
    expect(handleMeasure).toHaveBeenCalledTimes(1);
    expect((handleMeasure as jest.Mock).mock.calls.map(call => call[0].destination)).toEqual([0]);
    mockState = { ...mockState, disabled: true };
    view.rerender(<Controller />);
    osc(1);
    expect(handleMeasure).toHaveBeenCalledTimes(1);
    mockState = { ...mockState, disabled: false };
    view.rerender(<Controller />);
    osc(1);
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
    expect(mockDispatch).toHaveBeenCalledWith({ type: 'fullscreen' });
    expect(view.getByRole('alert')).toHaveTextContent('测量失败');
    osc(1);
    expect(handleMeasure).toHaveBeenCalledTimes(2);
    warn.mockRestore();
});
