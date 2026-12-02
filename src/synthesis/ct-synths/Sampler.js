import { ToneBufferSource, immediate } from 'tone';
import BaseSynth from './BaseSynth';

class Sampler extends BaseSynth {
    #duration;
    #start = 0;
    #end = 1;
    #size = 1;
    #note = 60;
    #speed = 1;
    #oneShotEnd = Infinity;

    constructor(buffer, params) {
        super(params);
        this.#duration = buffer.duration;
        this.synth = new ToneBufferSource({
            url: buffer,
            fadeIn: 0.003,
            fadeOut: 0.006,
            onended: () => this.dispose(immediate() + 0.025),
        }).connect(this.envelope);
    }

    #applyRegion() {
        this.synth.loopStart = this.#start * this.#duration;
        const legacyEnd = Math.max(this.#end, this.#start + 0.01);
        this.synth.loopEnd = Math.min(legacyEnd, this.#start + this.#size) * this.#duration;
    }

    #rate() {
        return this.#speed * 2 ** Math.max(-5, Math.min(5, (this.#note + this.octave * 12 - 60) / 12));
    }

    on(params, time) {
        this.time = time;
        this.#note = params.n;
        this.setParams(params);
        this.synth.playbackRate.setValueAtTime(this.#rate(), time);
        const offset = this.synth.loopStart;
        const duration = (this.synth.loopEnd - offset) / this.#rate();
        this.envelope.triggerAttack(time, this.amplitude);
        if (this.synth.loop) {
            this.synth.start(time, offset);
        } else {
            this.#oneShotEnd = time + duration;
            this.synth.start(time, offset, duration);
        }
    }

    off(time = immediate()) {
        const release = Math.max(time, this.time);
        if (release >= this.#oneShotEnd) return;
        if (release > time) this.gain.gain.cancelAndHoldAtTime(time).setValueAtTime(0, time);
        this.envelope.triggerRelease(release);
        const end = Math.min(this.#oneShotEnd, release + this.envelope.release + 0.008);
        this.synth.stop(end);
        this.dispose(end + 0.04);
    }

    set begin(value) {
        this.#start = Math.min(0.99, Math.max(0, value));
        this.#applyRegion();
    }

    set end(value) {
        this.#end = Math.min(1, Math.max(0, value));
        this.#applyRegion();
    }

    set samplerRate(value) { this.#speed = value; }
    set loopsize(value) {
        this.#size = Math.max(0.001, Math.min(1, value));
        this.#applyRegion();
    }
    set samplerLoop(value) { this.synth.loop = value === 1; }

    #rampRate(time, lag) {
        if (!this.synth.loop) return;
        this.synth.playbackRate.cancelAndHoldAtTime(time);
        this.synth.playbackRate.rampTo(this.#rate(), lag, time);
    }

    _n(value, time, lag) {
        this.#note = value;
        this.#rampRate(time, lag);
    }
    _n = this._n.bind(this);

    _samplerRate(value, time, lag) {
        this.samplerRate = value;
        this.#rampRate(time, lag);
    }
    _samplerRate = this._samplerRate.bind(this);

    // Preserve the trigger mode of a sounding note.
    _samplerLoop() {}
}

export default Sampler;
