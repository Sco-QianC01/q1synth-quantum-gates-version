import React from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import Workbench from './Workbench';
import data from '../../data/dataSlice';
import midi, { setMidiMapping } from '../../midi/midiSlice';
import qasm from '../../qasm/qasmSlice';
import quantum, { addQubit } from '../../quantum/quantumSlice';
import synthesis, { setResetAfterMeasure } from '../../synthesis/synthesisSlice';
import patching from '../../patching/patchingSlice';
import project from '../../project/projectSlice';

jest.mock('tone', () => ({ start: jest.fn().mockResolvedValue(undefined) }));
jest.mock('webmidi', () => ({ WebMidi: { enabled: false, getInputById: jest.fn() } }));
jest.mock('./BlochView', () => () => null);

const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;

beforeEach(() => {
    localStorage.clear();
    frames.clear();
    frameId = 0;
    jest.spyOn(performance, 'now').mockReturnValue(0);
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
        frames.set(++frameId, callback);
        return frameId;
    });
    jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => { frames.delete(id); });
});
afterEach(() => jest.restoreAllMocks());

function finishFrame() {
    const callbacks = Array.from(frames.values());
    frames.clear();
    act(() => callbacks.forEach(callback => callback(10000)));
}

test.each([false, true])('measurement preserves the latch and its released key, reset=%s', async reset => {
    const store = configureStore({ reducer: { data, midi, qasm, quantum, synthesis, patching, project } });
    store.dispatch(setResetAfterMeasure(reset));
    const view = render(<Provider store={store}><Workbench /></Provider>);
    const latch = view.container.querySelector<HTMLButtonElement>('.drone-button')!;
    await act(async () => {
        fireEvent.click(latch);
        await Promise.resolve();
    });
    await act(async () => {
        fireEvent.keyDown(window, { code: 'KeyZ' });
        fireEvent.keyUp(window, { code: 'KeyZ' });
        await Promise.resolve();
    });
    expect(view.container.querySelectorAll('.piano-key.held')).toHaveLength(1);
    await act(async () => {
        fireEvent.click(view.container.querySelector<HTMLButtonElement>('.measure-button')!);
        await Promise.resolve();
    });
    expect(store.getState().quantum.transition).not.toBeNull();
    finishFrame();
    if (reset) finishFrame();
    expect(store.getState().quantum.transition).toBeNull();
    expect(latch).toHaveAttribute('aria-pressed', 'true');
    expect(view.container.querySelectorAll('.piano-key.held')).toHaveLength(1);
});

test('deleting a mapped qubit keeps the workbench render and project snapshot valid', () => {
    const store = configureStore({ reducer: { data, midi, qasm, quantum, synthesis, patching, project } });
    store.dispatch(addQubit());
    store.dispatch(setMidiMapping({ target: 'theta', qubit: 'q0', channel: 1, controller: 21 }));
    const view = render(<Provider store={store}><Workbench /></Provider>);
    fireEvent.click(view.getByLabelText('删除量子位'));
    expect(store.getState().quantum.program.qubits).toHaveLength(1);
    expect(store.getState().midi.mappings).toEqual([]);
    expect(view.container.querySelector('.workbench')).not.toBeNull();
});

test('a pending measurement cannot start after input ownership is released', async () => {
    const store = configureStore({ reducer: { data, midi, qasm, quantum, synthesis, patching, project } });
    let resume: () => void = () => {};
    require('tone').start.mockImplementationOnce(() => new Promise<void>(resolve => { resume = resolve; }));
    const view = render(<Provider store={store}><Workbench /></Provider>);
    fireEvent.click(view.container.querySelector<HTMLButtonElement>('.measure-button')!);
    fireEvent.blur(window);
    await act(async () => { resume(); await Promise.resolve(); });
    expect(store.getState().quantum.transition).toBeNull();
});
