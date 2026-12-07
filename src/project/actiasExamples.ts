// Parameter subset adapted from moth-quantum/actias-backend, src/lib/examples/projects.ts,
// bf61d111ddba525cba7c87c196212701029eddce (Apache-2.0). UAT Slider.c31733b4.js
// contains the same four project objects. Actias loads the first matching parameter key.
import type { SynthType } from '../synthesis/synthesisSlice';

interface ActiasExample {
    name: string;
    synth: SynthType;
    angles: [number, number, number];
    envelopes: [number[], number[]];
    ranges: Record<string, [number, number]>;
    axes: Record<string, 'x' | 'y' | 'z'>;
    seconds?: number;
    sample?: string;
    voicing: { ranges: Record<string, [number, number]>; amplitudeEnvelope: number[] };
}

export const actiasExamples: ActiasExample[] = [
    {
        name: 'a demo', synth: 'fm',
        angles: [0, 0, 0],
        envelopes: [[0.01, 0.15, 0.5, 0.3786875], [0.23731811523437502, 0.15, 0.5, 0.125]],
        seconds: 5,
        ranges: {
            rsize: [50, 100], dcolour: [25, 50], semitone: [0, 0],
            vol: [0.75, 0.75], pan: [0, 0], reverb: [0, 100],
            delay: [0, 100], dtime: [10, 2000], dfb: [10, 50],
            chorus: [0, 100], chdepth: [0, 100], dist: [0, 10],
            crush: [0, 100], hicut: [0, 0], locut: [0, 25],
            op2ratio: [0.5, 5], op2gain: [0, 1],
        },
        axes: { op2ratio: 'z', op2gain: 'y', pan: 'x', semitone: 'y', reverb: 'z' },
        voicing: {
            ranges: { vol: [0.13, 0.13], octave: [-1, -1] },
            amplitudeEnvelope: [0.01, 0.15, 0.5, 0.81],
        },
    },
    {
        name: 'CT glass synth', synth: 'fm',
        angles: [1.5282295889009736, 1.3721297038941274, 0.712128721828905],
        envelopes: [[0.4208886718749999, 0.08730322265624998, 0.27913525390625, 1], [0.42274975585937496, 0.48424584960937495, 0.83569287109375, 0.274153076171875]],
        ranges: {
            rsize: [75.85, 100], dcolour: [25, 50], semitone: [0, 0],
            vol: [0.75, 0.75], pan: [-0.2, 0.19], reverb: [43.81, 100],
            delay: [31.42, 67.94], dtime: [1549, 210], dfb: [84.42, 50],
            chorus: [0, 100], chdepth: [0, 100], dist: [0, 0],
            crush: [0, 0], hicut: [28.62, 29.86], locut: [44.81, 37.97],
            op1fb: [0, 0], op2ratio: [18.5, 17.5], op2gain: [0.46, 0],
            op2fb: [0.91, 0.44], op3ratio: [0.5, 11], op3gain: [0, 1],
            op3fb: [0, 1],
        },
        axes: { reverb: 'x', delay: 'x', dtime: 'y', op2gain: 'z', dfb: 'y', op3gain: 'y', pan: 'y' },
        voicing: {
            ranges: { vol: [0.94, 0.94], locut: [19, 16], semitone: [-0.4, -0.4], op2gain: [0.52, 0], dfb: [70, 50] },
            amplitudeEnvelope: [0.30, 0.0873, 0.2791, 1],
        },
    },
    {
        name: 'ct resonant combs', synth: 'sampler',
        angles: [1.7806317412005424, 2.167077407880808, 0.5370875859388322],
        envelopes: [[0.30963452148437504, 0.15, 0.5, 1], [0.01, 0.15, 0.5, 0.125]],
        sample: '03.wav',
        ranges: {
            rsize: [50, 100], dcolour: [25, 50], semitone: [0, 0],
            vol: [0.75, 0.75], pan: [0, 0], reverb: [0, 100],
            delay: [6.6, 100], dtime: [10, 2000], dfb: [72.87, 89.67],
            chorus: [0, 100], chdepth: [0, 100], dist: [0, 56.98],
            crush: [10.63, 48.91], hicut: [58.43, 32.43], locut: [0, 0],
            loop: [1, 1], begin: [0, 0], loopsize: [1, 0.254],
            rate: [0.25, 2], cutoff: [100, 43.45], res: [14.43, 45.67],
        },
        axes: { rate: 'z', loopsize: 'y', reverb: 'z', res: 'z', cutoff: 'y', dfb: 'y', delay: 'y', dist: 'x', hicut: 'y' },
        voicing: {
            ranges: { vol: [0.10, 0.10], delay: [30, 64], dfb: [35, 52],
                reverb: [0, 33], rsize: [15, 48], dcolour: [39, 58], dist: [0, 32],
                crush: [0, 0], hicut: [91, 86], locut: [2, 2] },
            amplitudeEnvelope: [0.58, 0.15, 0.5, 0.75],
        },
    },
    {
        name: 'ct drone pads', synth: 'wavegrid',
        angles: [2.168588723236359, 1.958477669399577, 0.7831143379444989],
        envelopes: [[0.7690563964843751, 0.537274658203125, 0.688404541015625, 1], [0.01, 0.15, 0.5, 0.125]],
        seconds: 10,
        sample: 'wt4.wav',
        ranges: {
            rsize: [56.66, 72.29], dcolour: [25, 50], semitone: [0, 0],
            vol: [0.75, 0.75], pan: [-0.4, 0.43], reverb: [74.83, 20.59],
            delay: [0, 37.85], dtime: [358, 2000], dfb: [10, 50],
            chorus: [0, 100], chdepth: [0, 100], dist: [0, 10],
            crush: [0, 100], hicut: [17.19, 35.39], locut: [0, 25],
            tablesize: [256, 256], rows: [16, 33], xlfo: [0.02, 0.12],
            ylfo: [0.18, 0.03], cutoff: [1.25, 20.78], res: [18.07, 49.75],
        },
        axes: { cutoff: 'z', ylfo: 'y', xlfo: 'z', reverb: 'x', pan: 'y', rows: 'x', delay: 'x', dtime: 'y' },
        voicing: {
            ranges: { vol: [0.16, 0.16], locut: [7, 25], cutoff: [2.5, 28],
                delay: [18, 62], rsize: [32, 58] },
            amplitudeEnvelope: [0.88, 0.48, 0.6884, 1.16],
        },
    },
];
