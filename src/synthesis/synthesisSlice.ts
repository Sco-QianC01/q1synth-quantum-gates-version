import { createAction, createSlice, nanoid, PayloadAction } from '@reduxjs/toolkit';
import type { AppThunk, RootState } from '../app/store';
import { bundledSample, synthesisParams, genericParams, effectParams, usesSampleBuffer } from './params';

// These should remain in sync
export const synthTypes = ['fm', 'sampler', 'granular', 'wavetable', 'wavegrid', 'subtractive'] as const
export type SynthType = typeof synthTypes[number]

export type GateName = 'X' | 'Y' | 'Z' | 'Rx' | 'Ry' | 'Rz' | 'H' | 'T' | 'S'
export const gateNames: GateName[] = ['X', 'Y', 'Z', 'Rx', 'Ry', 'Rz', 'H', 'T', 'S']

export interface GateOperation {
    id: string
    gate: GateName
    value: number
}

export interface Param {
    type: string
    id: string
    min: number
    max: number
    step: number
    values: number[]
    selected: boolean
    rangeLocked?: true
}

export interface Coordinates {
    x: number
    y: number
    z: number
}

export interface SynthesisState {
    synth: SynthType
    disabled: boolean
    qubit: Coordinates
    gates: GateOperation[]
    params: {[key: string]: Param[]}
    measureTime: number
    resetAfterMeasure: boolean
    sample: number
    samples: string[]
    sampleError: boolean
}

const initialSynth = 'fm'

const initialState: SynthesisState = {
    synth: initialSynth,
    disabled: false,
    qubit: {
        x: 0,
        y: 0,
        z: 0
    },
    gates: [],
    measureTime: 5,
    resetAfterMeasure: true,
    params: {
        xParams: genericParams,
        yParams: synthesisParams[initialSynth],
        zParams: effectParams,
        envParams: [
            { type: '起音', id: 'a', min: 0, max: 2, step: 0, values: [0.1], selected: false}, // attack -> 起音
            { type: '衰减', id: 'd', min: 0, max: 1, step: 0, values: [0.2], selected: false}, // decay -> 衰减
            { type: '维持', id: 's', min: 0, max: 1, step: 0, values: [0.5], selected: false}, // sustain -> 维持
            { type: '释放', id: 'r', min: 0, max: 4, step: 0, values: [1], selected: false }  // release -> 释放
        ],
        modEnvParams: [
            { type: '起音', id: 'moda', min: 0, max: 2, step: 0, values: [0], selected: false}, // attack -> 起音
            { type: '衰减', id: 'modd', min: 0, max: 1, step: 0, values: [0.2], selected: false}, // decay -> 衰减
            { type: '维持', id: 'mods', min: 0, max: 1, step: 0, values: [0.5], selected: false}, // sustain -> 维持
            { type: '释放', id: 'modr', min: 0, max: 4, step: 0, values: [1], selected: false } // release -> 释放
        ],
        globalParams: [
            { type: '音量', id: 'volume', min: 0, max: 4, step: 0, values: [0.5], selected: false} // volume -> 音量
        ]

    },
    sample: 0,
    sampleError: false,
    samples: [
        'https://tonejs.github.io/audio/berklee/arpeggio3crazy.mp3',
        'https://tonejs.github.io/audio/berklee/taps_1c.mp3',
        'https://tonejs.github.io/audio/berklee/tinkle3.mp3',
        'https://tonejs.github.io/audio/berklee/tapping1.mp3',
        'https://tonejs.github.io/audio/berklee/gong_1.mp3',
        'https://tonejs.github.io/audio/berklee/gurgling_theremin_1.mp3'
    ]
};

export const synthesisSlice = createSlice({
    name: 'synthesis',
    initialState,
    reducers: {
        setSynth: (state, action: PayloadAction<SynthType>) => {
            if (!synthTypes.includes(action.payload) || action.payload === state.synth) return;
            const previousIds = synthesisParams[state.synth].map(param => param.id);
            for (const group of ['xParams', 'yParams', 'zParams']) {
                state.params[group] = state.params[group].filter(param => !previousIds.includes(param.id));
            }
            state.params.yParams.push(...synthesisParams[action.payload]);
            if ((action.payload === 'sampler' || action.payload === 'wavegrid') && state.sample === 0 && !usesSampleBuffer(state.synth)) {
                const source = action.payload === 'wavegrid' ? '/samples/actias/wt0.wav' : bundledSample;
                const bundledUrl = typeof window === 'undefined' ? source : new URL(source, window.location.origin).href;
                if (!state.samples.includes(bundledUrl)) state.samples.push(bundledUrl);
                state.sample = state.samples.indexOf(bundledUrl);
            }
            state.synth = action.payload;
        },
        setParam: (state, action: PayloadAction<{id: string, valuesI: number, value: number}>) => {
            const { id, valuesI, value } = action.payload;
            const params = [...Object.values(state.params).flat()];
            
            const param = params.find(p => p.id === id)
            if (!param || !Number.isInteger(valuesI) || valuesI < 0 ||
                valuesI >= param.values.length || !Number.isFinite(value)) return;
            param.values[valuesI] = Math.max(0, Math.min(1, value));
        },
        toggleParamRangeLock: (state, { payload }: PayloadAction<string>) => {
            const param = [...state.params.xParams, ...state.params.yParams, ...state.params.zParams].find(p => p.id === payload);
            if (!param) return;
            if (param.rangeLocked) delete param.rangeLocked;
            else param.rangeLocked = true;
        },
        reverseParamRange: (state, { payload }: PayloadAction<string>) => {
            const param = [...state.params.xParams, ...state.params.yParams, ...state.params.zParams]
                .find(item => item.id === payload);
            if (param?.values.length !== 2 || param.values[0] === param.values[1]) return;
            param.values = [param.values[1], param.values[0]];
        },
        toggleSelectedParam: (state, action: PayloadAction<string>) => {
            const id = action.payload
            const params = [...Object.values(state.params).flat()];
            const param = params.find(p => p.id === id)
            
            param && (param.selected = true);
        },
        moveSelectedParams: (state, action: PayloadAction<string>) => {
            const { xParams, yParams, zParams } = state.params;
            const selectedParams = [...xParams, ...yParams, ...zParams].filter(p => p.selected);
            state.params = {
                ...state.params,
                xParams: xParams.filter(p => !p.selected),
                yParams: yParams.filter(p => !p.selected),
                zParams: zParams.filter(p => !p.selected)
            }
            state.params[action.payload] = [
                ...state.params[action.payload], 
                ...selectedParams.map(p => ({...p, selected: false}))
            ];
        },
        setQubit: (state, action: PayloadAction<Coordinates>) => {
            if (!action.payload || !(['x', 'y', 'z'] as const).every(
                axis => Number.isFinite(action.payload[axis])
            )) return;
            state.qubit = {
                x: Math.max(-1, Math.min(1, action.payload.x)),
                y: Math.max(-1, Math.min(1, action.payload.y)),
                z: Math.max(-1, Math.min(1, action.payload.z)),
            };
        },
        setQubitAxis: (state, action: PayloadAction<{axis: keyof Coordinates, value: number}>) => {
            if(state.disabled) return;
            const { axis, value } = action.payload;
            if (!['x', 'y', 'z'].includes(axis) || !Number.isFinite(value)) return;
            state.qubit[axis] = Math.max(-1, Math.min(1, value));
        },
        incrementQubitBy: (state, action: PayloadAction<Coordinates>) => {
            const { x, y, z } = action.payload;
            state.qubit.x += x
            state.qubit.y += y
            state.qubit.z += z
        },
        addGate: {
            reducer: (state, action: PayloadAction<GateOperation>) => {
                if (gateNames.includes(action.payload.gate)) state.gates.push(action.payload);
            },
            prepare: (gate: GateName) => ({ payload: { id: nanoid(), gate, value: 0.5 } }),
        },
        removeGate: (state, action: PayloadAction<string>) => {
            state.gates = state.gates.filter(gate => gate.id !== action.payload);
        },
        setGateValue: (state, action: PayloadAction<{id: string, value: number}>) => {
            const gate = state.gates.find(item => item.id === action.payload.id);
            if (gate && Number.isFinite(action.payload.value)) {
                gate.value = Math.max(0, Math.min(1, action.payload.value));
            }
        },
        setRandomisedParams: (state, action: PayloadAction<Array<{id: string, values: number[]}>>) => {
            const { xParams, yParams, zParams } = state.params;
            const params = [...xParams, ...yParams, ...zParams];
            action.payload.forEach(({id, values}) => {
                const param = params.find(item => item.id === id);
                if (param) param.values = values;
            });
        },
        loadState: (state, action: PayloadAction<SynthesisState>) => {
            const { synth, params, sample, measureTime } = action.payload || {};
            if (!synthTypes.includes(synth) || !params || typeof params !== 'object' ||
                Object.values(params).some(group => !Array.isArray(group) || group.some(param =>
                    !param || typeof param.id !== 'string' || typeof param.type !== 'string' ||
                    !Number.isFinite(param.min) || !Number.isFinite(param.max) || !Number.isFinite(param.step) ||
                    !Array.isArray(param.values) || param.values.length === 0 ||
                    param.values.some(value => !Number.isFinite(value) || value < 0 || value > 1)
                ))) return;
            
            state.synth = synth;
            
            state.params = {
                ...state.params,
                ...params,
                globalParams: [
                    ...state.params.globalParams,
                ]
            }
            if (Number.isFinite(measureTime) && measureTime > 0) state.measureTime = measureTime;
            if (typeof action.payload.resetAfterMeasure === 'boolean') state.resetAfterMeasure = action.payload.resetAfterMeasure;
            
            if (Number.isInteger(sample) && sample >= 0 && sample < state.samples.length) state.sample = sample;
            if (Array.isArray(action.payload.gates)) {
                const ids = new Set<string>();
                state.gates = action.payload.gates.filter(gate => {
                    if (!gate || typeof gate.id !== 'string' || !gate.id || ids.has(gate.id) ||
                        !gateNames.includes(gate.gate) || !Number.isFinite(gate.value)) return false;
                    ids.add(gate.id);
                    return true;
                }).map(gate => ({ ...gate, value: Math.max(0, Math.min(1, gate.value)) }));
            }
        },
        setDisabled: (state, action: PayloadAction<boolean>) => {
            state.disabled = action.payload;
        },
        setSample: (state, action: PayloadAction<number>) => {
            if (!Number.isInteger(action.payload) || action.payload < 0 ||
                action.payload >= state.samples.length) return;
            state.sample = action.payload;
        },
        updateSamples: (state, action: PayloadAction<string[]>) => {
            state.samples = Array.from(new Set([...state.samples, ...action.payload.filter(url => typeof url === 'string')]));
        },
        setSampleError: (state, action: PayloadAction<boolean>) => {
            state.sampleError = action.payload;
        },
        setMeasureTime: (state, action: PayloadAction<number>) => {
            if (Number.isFinite(action.payload) && action.payload > 0) state.measureTime = action.payload;
        },
        setResetAfterMeasure: (state, action: PayloadAction<boolean>) => {
            if (typeof action.payload === 'boolean') state.resetAfterMeasure = action.payload;
        }
    }
});

export const getSynth = (state: RootState) => state.synthesis.synth;
export const getSample = (state: RootState) => state.synthesis.sample;
export const getSampleError = (state: RootState) => state.synthesis.sampleError;
export const getSamples = (state: RootState) => state.synthesis.samples;
export const getXParams = (state: RootState) => state.synthesis.params.xParams;
export const getYParams = (state: RootState) => state.synthesis.params.yParams;
export const getZParams = (state: RootState) => state.synthesis.params.zParams;
export const getGlobalParams = (state: RootState) => state.synthesis.params.globalParams;
export const getEnvParams = (state: RootState) => state.synthesis.params.envParams;
export const getModEnvParams = (state: RootState) => state.synthesis.params.modEnvParams;
export const getQubit = (state: RootState) => state.synthesis.qubit;
export const getGates = (state: RootState) => state.synthesis.gates;
export const getDisabled = (state: RootState) => state.synthesis.disabled;
export const getMeasureTime = (state: RootState) => state.synthesis.measureTime;
export const getState = (state: RootState) : SynthesisState => {
    return {...state.synthesis}
}

export const { 
    setSynth,
    setParam,
    reverseParamRange,
    toggleParamRangeLock,
    setQubit,
    setQubitAxis,
    incrementQubitBy,
    addGate,
    removeGate,
    setGateValue,
    setRandomisedParams,
    loadState,
    setDisabled,
    toggleSelectedParam,
    moveSelectedParams,
    setSample,
    setSampleError,
    updateSamples,
    setMeasureTime,
    setResetAfterMeasure
} = synthesisSlice.actions;

export const play = createAction('synthesis/play');
export const stop = createAction('synthesis/stop');
export const collapseSynth = createAction<Coordinates>('synthesis/collapseSynth');

export const randomise = (): AppThunk => (dispatch, getState) => {
    const { xParams, yParams, zParams } = getState().synthesis.params;
    const params = [...xParams, ...yParams, ...zParams]
        .filter(param => !['高切', '低切', '增益'].includes(param.type))
        .map(param => ({ id: param.id, values: param.values.map(() => Math.random()) }));
    dispatch(setRandomisedParams(params));
};

export default synthesisSlice.reducer;
