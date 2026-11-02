import React from 'react';
import { configureStore } from '@reduxjs/toolkit';
import { act, fireEvent, render } from '@testing-library/react';
import { Provider } from 'react-redux';
import dataReducer, { setMode } from '../../data/dataSlice';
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

test('routes a selected measured qubit to the existing voice without mixing legacy gates', async () => {
    const store = configureStore({
        reducer: {
            data: dataReducer, midi: midiReducer, qasm: qasmReducer,
            quantum: quantumReducer, synthesis: synthesisReducer,
        },
        middleware: defaults => defaults().concat(audioMiddleware),
    });
    store.dispatch(setMode('advanced'));
    store.dispatch(addQubit());
    const target = store.getState().quantum.program.qubits[1].id;
    store.dispatch(addCircuitGate({ gate: 'X', target }));
    const view = render(<Provider store={store}><SidePanel /></Provider>);
    fireEvent.click(view.getByText('电路', { selector: 'button' }));
    fireEvent.click(await view.findByLabelText('测量电路'));
    fireEvent.change(view.getByLabelText('发送量子位'), { target: { value: target } });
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
