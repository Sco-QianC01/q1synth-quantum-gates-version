import type { Middleware } from '@reduxjs/toolkit';
import { mapToRange } from '../functions/utils';
import { gain } from './global';
import { applyLegacyGates } from './legacyGates';
import { formatSynthParams } from './mapping';
import sound from './sound';
import type { SynthesisState } from './synthesisSlice';
import {
    collapseSynth, loadState, play, setParam, setQubit, setQubitAxis,
    setRandomisedParams, setSample, setSampleError, setSynth, stop,
} from './synthesisSlice';

export const audioMiddleware: Middleware<{}, {synthesis: SynthesisState}> = ({ getState, dispatch }) => {
    sound.setSampleErrorHandler((hasError: boolean) => dispatch(setSampleError(hasError)));
    return next => action => {
        const before = getState().synthesis;
        const result = next(action);
        const state = getState().synthesis;

        if (action.type === play.type) {
            const qubit = applyLegacyGates(state.qubit, state.gates);
            sound.on(formatSynthParams(state.params, qubit));
            console.log('Updated Qubit:', qubit);
        } else if (action.type === stop.type) {
            sound.off();
        } else if (action.type === collapseSynth.type) {
            sound.collapse(
                formatSynthParams(state.params, state.qubit),
                formatSynthParams(state.params, action.payload),
                state.measureTime,
            );
        } else if (action.type === setSynth.type && before !== state) {
            sound.setType(state.synth);
        } else if (action.type === setSample.type && before !== state && state.samples[state.sample]) {
            sound.setBuffer(state.samples[state.sample]);
        } else if (action.type === loadState.type && before !== state) {
            sound.setType(state.synth);
            const samples = action.payload.samples;
            if (state.synth === 'granular' && samples && samples[state.sample]) {
                sound.setBuffer(samples[state.sample]);
            }
            sound.mutate(formatSynthParams(state.params, state.qubit));
        } else if (
            before !== state && [
                setParam.type, setQubit.type, setQubitAxis.type, setRandomisedParams.type,
            ].includes(action.type)
        ) {
            if (action.type === setParam.type && action.payload.id === 'volume') {
                const volume = state.params.globalParams.find(param => param.id === 'volume');
                if (volume) gain.gain.rampTo(mapToRange(volume.values[0], 0, 1, 0, 4), 0.1);
            }
            sound.mutate(formatSynthParams(state.params, state.qubit));
        }
        return result;
    };
};
