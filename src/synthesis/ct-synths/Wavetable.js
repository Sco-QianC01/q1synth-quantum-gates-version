import { Gain, Oscillator, Signal, immediate } from 'tone';
import { getWaveMix, waveTables } from '../wavetables';
import BaseSynth from './BaseSynth';

class Wavetable extends BaseSynth {
    #banks;
    #table = 0;
    #position = 0;

    constructor(params) {
        super(params);
        const frequency = new Signal(220, 'frequency');
        const detune = new Signal(0);
        this.#banks = waveTables.map(table => table.frames.map(frame => {
            const gain = new Gain(0).connect(this.envelope);
            const oscillator = new Oscillator({ type: 'custom', partials: frame.partials }).connect(gain);
            frequency.connect(oscillator.frequency);
            detune.connect(oscillator.detune);
            return { gain, oscillator };
        }));
        const frames = this.#banks.flat();
        this.synth = {
            frequency, detune,
            triggerAttack: (pitch, time, amplitude) => {
                frequency.setValueAtTime(pitch, time);
                frames.forEach(frame => frame.oscillator.start(time));
                this.envelope.triggerAttack(time, amplitude);
            },
            triggerRelease: time => {
                this.envelope.triggerRelease(time);
                const end = time + this.envelope.release + 0.02;
                frames.forEach(frame => frame.oscillator.stop(end));
            },
            dispose: () => {
                frames.forEach(({ gain, oscillator }) => { oscillator.dispose(); gain.dispose(); });
                frequency.dispose();
                detune.dispose();
            },
        };
    }

    #mix(time, lag) {
        const { lower, blend } = getWaveMix(this.#position, this.#banks[this.#table].length);
        this.#banks.forEach((frames, bank) => frames.forEach(({ gain }, index) => {
            const weight = bank === this.#table ? Math.max(0, 1 - Math.abs(index - lower - blend)) : 0;
            gain.gain.cancelAndHoldAtTime(time);
            if (lag > 0) gain.gain.linearRampTo(weight * 0.25, lag, time);
            else gain.gain.setValueAtTime(weight * 0.25, time);
        }));
    }

    set waveTable(value) {
        this.#table = value < 0.5 ? 0 : 1;
        this.#mix(this.time ?? immediate(), 0);
    }

    set wavePosition(value) {
        this.#position = value;
        this.#mix(this.time ?? immediate(), 0);
    }

    _wavePosition(value, time, lag) {
        this.#position = value;
        this.#mix(time, Math.max(0.015, lag));
    }
    _wavePosition = this._wavePosition.bind(this);

    _waveTable(value, time, lag) {
        const table = value < 0.5 ? 0 : 1;
        if (table === this.#table) return;
        this.#table = table;
        this.#mix(time, Math.max(0.025, lag));
    }
    _waveTable = this._waveTable.bind(this);
}

export default Wavetable;
