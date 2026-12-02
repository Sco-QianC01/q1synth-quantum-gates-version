import type { Middleware } from '@reduxjs/toolkit';
import { mapToRange } from '../functions/utils';
import { gain } from './global';
import { applyLegacyGates } from './legacyGates';
import { formatSynthParams } from './mapping';
import { usesSampleBuffer } from './params';
import sound from './sound';
import { noteOn, noteOff, allNotesOff, stopDrone } from '../performance/actions';
import { formatQuantumParams, Routes } from '../patching/patchingSlice';
import { getQuantumControlOutput, QuantumState } from '../quantum/quantumSlice';
import type { RootState } from '../app/store';
import type { SynthesisState } from './synthesisSlice';
import {
    collapseSynth, loadState, play, setParam, reverseParamRange, setQubit, setQubitAxis,
    setRandomisedParams, setSample, setSampleError, setSynth, stop,
} from './synthesisSlice';

type AudioState = { synthesis: SynthesisState; data?: { mode: string }; quantum?: QuantumState; patching?: Routes };
export const audioMiddleware: Middleware<{}, AudioState> = ({ getState, dispatch }) => {
    sound.setSampleErrorHandler((hasError: boolean) => dispatch(setSampleError(hasError)));
    return next => action => {
        const previous = getState();
        const before = previous.synthesis;
        const result = next(action);
        const root = getState();
        const state = root.synthesis;
        const masterVolume = action.type === setParam.type && action.payload.id === 'volume';
        const quantum = root.data?.mode === 'quantum' && root.quantum && root.patching;
        const transition = quantum ? root.quantum!.transition : null;
        const mapped = () => quantum
            ? formatQuantumParams(state, root.patching!, root.quantum!.program,
                getQuantumControlOutput(root as RootState), root.quantum!.transition)
            : formatSynthParams(state.params, state.qubit);

        const modeChanged = previous.data?.mode !== root.data?.mode;
        if (!modeChanged && previous.quantum?.transition && (!quantum || !root.quantum!.transition)) {
            sound.stopMeasurement();
        }

        if (modeChanged || action.type === allNotesOff.type) {
            sound.allNotesOff();
        } else if (action.type === noteOn.type) {
            if (transition) sound.updateMeasurement(mapped());
            else sound.mutate(mapped());
            sound.noteOn(action.payload.id, action.payload.note, action.payload.velocity);
        } else if (action.type === noteOff.type) {
            sound.noteOff(action.payload);
        } else if (action.type === stopDrone.type) {
            sound.stopDrone();
        } else if (action.type === play.type) {
            const qubit = applyLegacyGates(state.qubit, state.gates);
            sound.on(quantum ? mapped() : formatSynthParams(state.params, qubit));
        } else if (action.type === stop.type) {
            sound.off();
        } else if (action.type === collapseSynth.type) {
            sound.collapse(
                formatSynthParams(state.params, state.qubit),
                formatSynthParams(state.params, action.payload),
                state.measureTime,
            );
        } else if (action.type === setSynth.type && before !== state) {
            if (usesSampleBuffer(state.synth) && state.samples[state.sample]) {
                if (state.synth === 'wavegrid') sound.setBuffer(state.samples[state.sample], state.synth);
                else sound.setBuffer(state.samples[state.sample]);
            }
            sound.setType(state.synth, mapped());
        } else if (action.type === setSample.type && state.samples[state.sample] &&
            (before !== state || (state.sampleError && action.payload === state.sample))) {
            sound.setBuffer(state.samples[state.sample]);
        } else if (action.type === loadState.type && before !== state) {
            sound.stopMeasurement();
            if (usesSampleBuffer(state.synth) && state.samples[state.sample]) {
                if (state.synth === 'wavegrid') sound.setBuffer(state.samples[state.sample], state.synth);
                else sound.setBuffer(state.samples[state.sample]);
            }
            sound.setType(state.synth, mapped());
            sound.mutate(mapped());
        } else if (
            before !== state && [
                setParam.type, reverseParamRange.type, setQubit.type, setQubitAxis.type, setRandomisedParams.type,
            ].includes(action.type)
        ) {
            if (masterVolume) {
                const volume = state.params.globalParams.find(param => param.id === 'volume');
                if (volume) gain.gain.rampTo(mapToRange(volume.values[0], 0, 1, 0, 4), 0.1);
            }
            else sound.mutate(mapped());
        } else if (quantum && (previous.quantum !== root.quantum || previous.patching !== root.patching)) {
            if (!modeChanged && !previous.quantum?.transition && root.quantum!.transition) {
                sound.startMeasurement(mapped());
            } else if (!transition) {
                sound.mutate(mapped(), action.type === 'quantum/setMeasurement' ? state.measureTime : 0.03);
            }
        }
        if (transition) {
            if (transition.id !== previous.quantum?.transition?.id || (before !== state && !masterVolume) ||
                previous.patching !== root.patching) {
                const end = formatQuantumParams(state, root.patching!, root.quantum!.program,
                    getQuantumControlOutput(root as RootState), { ...transition, progress: 1 });
                sound.updateMeasurement(mapped(), end, transition.seconds * (1 - transition.progress),
                    transition.progress === 0 ? transition.delay : 0);
            } else if (previous.quantum !== root.quantum) {
                // Progress updates the display and handoff cache, never the scheduled audio ramp.
                sound.updateMeasurement(mapped());
            }
        }
        return result;
    };
};
