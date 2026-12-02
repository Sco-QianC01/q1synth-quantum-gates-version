import { formatCurve } from "./utils/tone";
import { Delay, FMSynth, Gain, Oscillator } from "tone";
import BaseSynth from "./BaseSynth";

// TODO: presets

class FM extends BaseSynth {    
    #paths = {}
    #ratio = 1
    constructor(params) {
        super(params)
        this.#initGraph()
    }

    #initGraph() {
        this.synth = new FMSynth()
        this.envelope.dispose() // not needed
        this.envelope = this.synth.envelope
        this.synth.connect(this.panner)
    }

    #third(time) {
        if (!this.thirdOperator) {
            this.thirdOperator = new Oscillator({ frequency: 0, type: 'sine' })
            this.thirdRatio = new Gain(this.#ratio).connect(this.thirdOperator.frequency)
            this.synth.frequency.connect(this.thirdRatio)
            this.synth.detune.connect(this.thirdOperator.detune)
            this.thirdOperator.start(time)
        }
        return this.thirdOperator
    }

    // Scale frequency deviation with the played note. A native delay breaks each feedback cycle.
    #depth(key, value, time, lag = 0) {
        if (!this.#paths[key]) {
            if (!value) return
            const source = key === 'op1fb' ? this.synth.oscillator
                : key === 'op2fb' ? this.synth.modulation : this.#third(time)
            const target = key === 'op3gain' ? this.synth.modulation : source
            const scale = new Gain(0)
            const deviation = new Gain(0).connect(target.frequency)
            this.synth.frequency.connect(scale)
            scale.connect(deviation)
            const delay = key === 'op3gain' ? null : new Delay(this.synth.blockTime)
            if (delay) source.chain(delay, deviation.gain)
            else source.connect(deviation.gain)
            this.#paths[key] = scale
            this[key + 'Path'] = { dispose: () => { scale.dispose(); deviation.dispose(); delay?.dispose() } }
        }
        this.#paths[key].gain.linearRampTo(value, lag, time)
    }

    set op3ratio(value) { this._op3ratio(value, this.time, 0) }
    _op3ratio(value, time, lag) {
        this.#ratio = value
        this.thirdRatio?.gain.linearRampTo(value, lag, time)
    }
    _op3ratio = this._op3ratio.bind(this)
    set op3gain(value) { this.#depth('op3gain', value, this.time) }
    set op1fb(value) { this.#depth('op1fb', value, this.time) }
    set op2fb(value) { this.#depth('op2fb', value, this.time) }
    set op3fb(value) { this.#depth('op3fb', value, this.time) }
    _op3gain(value, time, lag) { this.#depth('op3gain', value, time, lag) }
    _op1fb(value, time, lag) { this.#depth('op1fb', value, time, lag) }
    _op2fb(value, time, lag) { this.#depth('op2fb', value, time, lag) }
    _op3fb(value, time, lag) { this.#depth('op3fb', value, time, lag) }
    _op3gain = this._op3gain.bind(this)
    _op1fb = this._op1fb.bind(this)
    _op2fb = this._op2fb.bind(this)
    _op3fb = this._op3fb.bind(this)

    set moda(value) { this.synth.modulationEnvelope.attack = value }
    set modd(value) { this.synth.modulationEnvelope.decay = value }
    set mods(value) { this.synth.modulationEnvelope.sustain = value }
    set modr(value) { this.synth.modulationEnvelope.release = value }

    set modacurve(value) { this.synth.modulationEnvelope.attackCurve = formatCurve(value) }
    set moddcurve(value) { this.synth.modulationEnvelope.decayCurve = formatCurve(value) }
    set modrcurve(value) { this.synth.modulationEnvelope.releaseCurve = formatCurve(value) }    
    
    set modcurve(value) { 
        this.modacurve = formatCurve(value)
        this.moddcurve = formatCurve(value)
        this.modrcurve = formatCurve(value)
    }

    set harm(value) { this.synth.harmonicity.setValueAtTime(value, this.time) }
    set modi(value) { this.synth.modulationIndex.setValueAtTime(value, this.time) }

    _harm(value, time, lag = 0.1) { this.synth.harmonicity.rampTo(value, lag, time) }
    _harm = this._harm.bind(this)

    _modi(value, time, lag = 0.1) { this.synth.modulationIndex.rampTo(value, lag, time) }
    _modi = this._modi.bind(this)
}


export default FM
