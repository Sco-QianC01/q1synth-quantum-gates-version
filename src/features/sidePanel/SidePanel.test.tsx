import React from 'react';
import { configureStore } from '@reduxjs/toolkit';
import { act, fireEvent, render } from '@testing-library/react';
import { Provider } from 'react-redux';
import dataReducer, { setMode, setShouldRecord } from '../../data/dataSlice';
import midiReducer from '../../midi/midiSlice';
import qasmReducer from '../../qasm/qasmSlice';
import quantumReducer, { addGate as addCircuitGate, addQubit } from '../../quantum/quantumSlice';
import synthesisReducer, { addGate as addLegacyGate, removeGate as removeLegacyGate, setDisabled } from '../../synthesis/synthesisSlice';
import { audioMiddleware } from '../../synthesis/audioMiddleware';
import { formatSynthParams } from '../../synthesis/mapping';
import sound from '../../synthesis/sound';
import { SidePanel } from './SidePanel';

jest.mock('../../synthesis/sound', () => ({
    __esModule: true,
    default: {
        on: jest.fn(), off: jest.fn(), mutate: jest.fn(), collapse: jest.fn(),
        setType: jest.fn(), setBuffer: jest.fn(), setSampleErrorHandler: jest.fn(), allNotesOff: jest.fn(),
    },
}));
jest.mock('../../synthesis/global', () => ({ gain: { gain: { rampTo: jest.fn() } } }));

function makeStore() {
    return configureStore({
        reducer: {
            data: dataReducer, midi: midiReducer, qasm: qasmReducer,
            quantum: quantumReducer, synthesis: synthesisReducer,
        },
        middleware: defaults => defaults().concat(audioMiddleware),
    });
}

test('keeps settings available in simple mode with keyboard tabs and a workbench command', () => {
    const store = makeStore();
    store.dispatch(setMode('simple'));
    store.dispatch(setShouldRecord(true));
    const view = render(<Provider store={store}><SidePanel /></Provider>);
    const tabs = Array.from(view.container.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    expect(tabs.map(tab => tab.textContent)).toEqual(['设置', '量子门', '电路', '信息']);
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    const panels = Array.from(view.container.querySelectorAll<HTMLElement>('[role="tabpanel"]'));
    expect(panels.map(panel => panel.hidden)).toEqual([false, true, true, true]);
    tabs.forEach((tab, index) => {
        expect(tab.getAttribute('aria-controls')).toBe(panels[index].id);
        expect(panels[index].getAttribute('aria-labelledby')).toBe(tab.id);
    });
    expect(panels[0].querySelectorAll('select').length).toBe(2);
    expect(panels[0].querySelectorAll('button').length).toBe(11);
    const record = view.container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(record).toBeDisabled();
    expect(record).toHaveAttribute('title', '录音未启用');
    fireEvent.click(record);
    expect(store.getState().data.shouldRecord).toBe(true);
    tabs[0].focus();
    fireEvent.keyDown(tabs[0], { key: 'ArrowRight' });
    expect(document.activeElement).toBe(tabs[1]);
    expect(panels.map(panel => panel.hidden)).toEqual([true, false, true, true]);
    fireEvent.click(view.getByText('Rx', { selector: 'button' }));
    fireEvent.change(view.getByLabelText('Rx 角度'), { target: { value: '0.42' } });
    fireEvent.keyDown(tabs[1], { key: 'End' });
    expect(document.activeElement).toBe(tabs[3]);
    fireEvent.keyDown(tabs[3], { key: 'ArrowRight' });
    expect(document.activeElement).toBe(tabs[0]);
    expect(record.checked).toBe(true);
    expect(store.getState().synthesis.gates[0].value).toBe(0.42);
    fireEvent.click(tabs[1]);
    expect(view.getByLabelText('Rx 角度')).toHaveValue('0.42');
    fireEvent.click(view.getByText('删除', { selector: 'button' }));
    expect(store.getState().synthesis.gates).toHaveLength(0);
    fireEvent.click(view.getByText('回工作台', { selector: 'button' }));
    expect(store.getState().data.mode).toBe('quantum');
});

test('routes a selected measured qubit to the existing voice without mixing legacy gates', async () => {
    const store = makeStore();
    store.dispatch(setMode('advanced'));
    store.dispatch(addQubit());
    const target = store.getState().quantum.program.qubits[1].id;
    store.dispatch(addCircuitGate({ gate: 'X', target }));
    const view = render(<Provider store={store}><SidePanel /></Provider>);
    fireEvent.click(view.getByText('电路', { selector: 'button' }));
    fireEvent.click(await view.findByLabelText('测量电路'));
    fireEvent.change(view.getByLabelText('发送量子位'), { target: { value: target } });
    fireEvent.click(view.getByText('设置', { selector: 'button' }));
    fireEvent.click(view.getByText('电路', { selector: 'button' }));
    expect(view.getByLabelText('发送量子位')).toHaveValue(target);
    expect(store.getState().synthesis.qubit.x).toBe(0);
    fireEvent.click(view.getByLabelText('发送至单声部'));
    expect(store.getState().synthesis.qubit.x).toBe(1);
    const state = store.getState().synthesis;
    expect(sound.mutate).toHaveBeenLastCalledWith(formatSynthParams(state.params, state.qubit));

    act(() => { store.dispatch(addLegacyGate('H')); });
    expect(view.getByLabelText('发送至单声部')).toBeDisabled();
    act(() => { store.dispatch(removeLegacyGate(store.getState().synthesis.gates[0].id)); });
    expect(view.getByLabelText('发送至单声部')).toBeEnabled();
    act(() => { store.dispatch(setDisabled(true)); });
    expect(view.getByLabelText('发送至单声部')).toBeDisabled();
});
