jest.mock('tone', () => {
    class Signal {
        constructor(value = 0) { this.value = value }
        rampTo = jest.fn()
        linearRampTo = jest.fn()
        cancelScheduledValues = jest.fn()
        setValueAtTime = jest.fn()
        getValueAtTime = () => this.value
        dispose = jest.fn()
    }
    class Node {
        context = { now: () => 1, sampleRate: 48000 }
        connect = jest.fn(() => this)
        disconnect = jest.fn(() => this)
        chain = jest.fn()
        dispose = jest.fn()
    }
    class Gain extends Node {
        constructor(value = 1) { super(); this.gain = new Signal(value) }
    }
    class Panner extends Node {
        pan = new Signal(0)
    }
    class AmplitudeEnvelope extends Node {
        constructor(options) { super(); Object.assign(this, options) }
        set = jest.fn(options => Object.assign(this, options))
        triggerAttack = jest.fn()
        triggerAttackRelease = jest.fn()
        triggerRelease = jest.fn()
    }
    class Filter extends Node {
        constructor({ frequency, type, Q }) {
            super()
            this.type = type
            this.frequency = new Signal(frequency)
            this.Q = new Signal(Q)
        }
    }
    class ToneAudioBuffer extends Node {
        constructor(buffer) { super(); this.duration = buffer.length / 48000 }
    }
    class Clock extends Node {
        constructor(callback) {
            super()
            this.callback = typeof callback === 'function' ? callback : callback.callback
            this.frequency = new Signal()
        }
        start = jest.fn(() => this)
        stop = jest.fn(() => this)
        on = jest.fn(() => this)
    }
    return {
        Signal, Gain, Panner, AmplitudeEnvelope, Filter, ToneAudioBuffer, Clock,
        ToneBufferSource: class extends Node {
            constructor(options) { super(); Object.assign(this, options) }
            playbackRate = new Signal(1)
            start = jest.fn()
            stop = jest.fn()
        },
        Delay: Node,
        Oscillator: class extends Node {
            start = jest.fn()
            frequency = new Signal()
            detune = new Signal()
        },
        FMSynth: class extends Node {
            frequency = new Node()
            detune = new Node()
            envelope = new AmplitudeEnvelope()
            oscillator = Object.assign(new Node(), { frequency: new Signal() })
            modulation = Object.assign(new Node(), { frequency: new Signal() })
            triggerAttack = jest.fn()
        },
        Distortion: class extends Node {},
        BitCrusher: class extends Node {},
        context: { sampleRate: 48000 },
        Transport: { bpm: { value: 120 } },
        Midi: n => ({ toFrequency: () => 440 * Math.pow(2, (n - 69) / 12) }),
        now: () => 1,
        immediate: () => 1,
    }
})
jest.mock('./utils/tone', () => ({
    ...jest.requireActual('./utils/tone'),
    doAtTime: jest.fn(),
}))

const { Filter } = require('tone')
const { doAtTime } = require('./utils/tone')
const BaseSynth = require('./BaseSynth').default
const Granular = require('./Granular').default
const FM = require('./FMSynth').default

beforeEach(() => jest.clearAllMocks())

test('sampler SIZE follows BEGIN, respects END, and uses the same crop for a one-shot', () => {
    const Sampler = require('./Sampler').default
    const sample = new Sampler({ duration: 10 })
    sample.on({ n: 60, begin: 0.4, end: 0.95, loopsize: 0.2, samplerRate: 2 }, 1)
    const [time, offset, duration] = sample.synth.start.mock.calls[0]
    expect([time, offset]).toEqual([1, 4])
    expect(duration).toBeCloseTo(1)
    sample.mutate({ _begin: 0.9, _loopsize: 0.2 }, 2, 0)
    expect(sample.synth.loopEnd).toBeCloseTo(9.5)
    sample.mutate({ _loopsize: 0.001 }, 2, 0)
    expect(sample.synth.loopEnd).toBeCloseTo(9.01)
    sample.mutate({ _loopsize: 1 }, 2, 0)
    expect(sample.synth.loopEnd).toBeCloseTo(9.5)
})

test('old FM patches retain two operators, live operator three and feedback use separate branches', () => {
    const fm = new FM()
    fm.on({ n: 60, op3gain: 0, op3ratio: 2, op1fb: 0 }, 1)
    expect(fm.thirdOperator).toBeUndefined()
    fm.mutate({ _op3gain: 0.5, _op3ratio: 4, _op1fb: 0.2, _op2fb: 0.4, _op3fb: 0.3 }, 2, 0.25)
    expect(fm.thirdOperator.start).toHaveBeenCalledWith(2)
    expect(fm.thirdRatio.gain.linearRampTo).toHaveBeenCalledWith(4, 0.25, 2)
    expect(fm.synth.oscillator.chain).toHaveBeenCalledTimes(1)
    expect(fm.synth.modulation.chain).toHaveBeenCalledTimes(1)
    expect(fm.thirdOperator.chain).toHaveBeenCalledTimes(1)
    const scale = fm.synth.frequency.connect.mock.calls[1][0]
    expect(scale.gain.linearRampTo).toHaveBeenCalledWith(0.5, 0.25, 2)
    expect(scale.connect.mock.calls[0][0].connect).toHaveBeenCalledWith(fm.synth.modulation.frequency)
    fm.mutate({ _op3gain: 0 }, 3, 0.1)
    expect(scale.gain.linearRampTo).toHaveBeenLastCalledWith(0, 0.1, 3)
})

test('grain density controls the clock independently of scan speed and zero restores automatic spacing', () => {
    const synth = new Granular({ length: 480000 }, { cutoff: 16000, resonance: 0.61 })
    expect(synth.fx[0].frequency.value).toBe(24000)
    synth.on({ n: 0, grainrate: 32, grainpan: 0.7 }, 1)
    expect(synth.synth.detune).toBe(-6000)
    expect(synth.synth.clock.frequency.setValueAtTime).toHaveBeenLastCalledWith(32, 1)
    synth.synth.clock.callback(1)
    synth.mutate({ _grainrate: 0, _grainpan: 0 }, 2, 0.1)
    expect(synth.synth.spread).toBe(0)
    expect(synth.synth.clock.frequency.setValueAtTime).toHaveBeenLastCalledWith(5, 1)
    synth.mutate({ _cutoff: 1200, _resonance: 4 }, 2, 0.1)
    expect(synth.fx[0].frequency.rampTo).toHaveBeenLastCalledWith(1200, 0.1, 2)
    expect(synth.fx[0].Q.rampTo).toHaveBeenLastCalledWith(4, 0.1, 2)
})

test('live high and low cuts ramp the correct filters', () => {
    const synth = new BaseSynth({ hicut: 20000, locut: 0 })
    synth.mutate({ _hicut: 8000, _locut: 250 }, 2, 0.4)
    const filters = synth.fx.filter(fx => fx instanceof Filter)
    expect(filters.find(fx => fx.type === 'lowpass').frequency.rampTo).toHaveBeenCalledWith(8000, 0.4, 2)
    expect(filters.find(fx => fx.type === 'highpass').frequency.rampTo).toHaveBeenCalledWith(250, 0.4, 2)
})

test('instrument cutoff and resonance leave the global high cut independent', () => {
    const synth = new BaseSynth({ cutoff: 2400, resonance: 1.2, hicut: 14000 });
    synth.mutate({ _cutoff: 900, _resonance: 3, _hicut: 7500 }, 2, 0.25);
    const [instrument, effect] = synth.fx;
    expect(instrument.frequency.rampTo).toHaveBeenCalledWith(900, 0.25, 2);
    expect(instrument.Q.rampTo).toHaveBeenCalledWith(3, 0.25, 2);
    expect(effect.frequency.rampTo).toHaveBeenCalledWith(7500, 0.25, 2);
});

test('live ADSR and curve controls use the existing setters, including zero values', () => {
    const synth = new BaseSynth()
    synth.mutate({ _a: 0, _d: 0.3, _s: 0, _r: 1.2, _acurve: 'exp' }, 2, 0.4)
    expect(synth.envelope).toMatchObject({
        attack: 0, decay: 0.3, sustain: 0, release: 1.2, attackCurve: 'exponential',
    })
})

test('setter fallback respects subclass envelopes', () => {
    class Dual extends BaseSynth {
        envelopes = [{}, {}]
        set a(value) { this.envelopes.forEach(envelope => envelope.attack = value) }
    }
    const synth = new Dual()
    synth.mutate({ _a: 0.7 }, 2, 0.4)
    expect(synth.envelopes).toEqual([{ attack: 0.7 }, { attack: 0.7 }])
})

test('granular live region and overlap controls reach the grain stream and preserve zero overlap', () => {
    const synth = new Granular({ length: 480000 })
    synth.on({ n: 60, begin: 0.1, end: 1, overlap: 0.25 }, 1)
    synth.mutate({ _begin: 0.2, _end: 0.7, _overlap: 0, _r: 0.8 }, 2, 0.5)
    expect(synth.synth.loopStart).toBe(2)
    expect(synth.synth.loopEnd).toBe(7)
    expect(synth.synth.overlap).toBe(0)
    expect(synth.envelope.release).toBe(0.8)
    synth.off(3)
    expect(synth.synth.clock.stop.mock.calls[0][0]).toBeCloseTo(3.85)
    expect(doAtTime.mock.calls[0][1]).toBeCloseTo(3.85)
})

test('granular pitch, rate and size retain their ramp paths', () => {
    const synth = new Granular({ length: 480000 })
    synth.on({ n: 60 }, 1)
    synth.mutate({ _n: 72, _rate: 2, _size: 0.4 }, 2, 0.5)
    expect(synth.pitchRamp.rampTo).toHaveBeenCalledWith(1200, 0.05, 2)
    expect(synth.rateRamp.rampTo).toHaveBeenCalledWith(2, 0.5, 2)
    expect(synth.sizeRamp.rampTo).toHaveBeenCalledWith(0.2, 0.5, 2)
})

test('stopping before a scheduled granular attack mutes it and disposes its clock', () => {
    const synth = new Granular({ length: 480000 })
    synth.on({ n: 60 }, 1.05)
    synth.off(1)
    expect(synth.gain.gain.cancelScheduledValues).toHaveBeenCalledWith(1)
    expect(synth.gain.gain.setValueAtTime).toHaveBeenCalledWith(0, 1)
    expect(synth.envelope.triggerRelease).toHaveBeenCalledWith(1.05)
    expect(synth.synth.clock.stop.mock.calls[0][0]).toBeCloseTo(1.2)
    doAtTime.mock.calls[0][0]()
    expect(synth.clock.dispose).toHaveBeenCalledTimes(1)
    expect(synth.synth.clock.dispose).toHaveBeenCalledTimes(1)
})

test('stopping before a scheduled oscillator attack mutes it and schedules a finite release', () => {
    const synth = new BaseSynth()
    synth.synth = { triggerRelease: jest.fn() }
    synth.time = 1.05
    synth.off(1)
    expect(synth.gain.gain.cancelScheduledValues).toHaveBeenCalledWith(1)
    expect(synth.gain.gain.setValueAtTime).toHaveBeenCalledWith(0, 1)
    expect(synth.synth.triggerRelease).toHaveBeenCalledWith(1.05)
    expect(Number.isFinite(synth.endTime)).toBe(true)
})

test('granular off without an explicit time still schedules a finite stop', () => {
    const synth = new Granular({ length: 480000 })
    synth.on({ n: 60 }, 1)
    synth.off()
    expect(synth.synth.clock.stop.mock.calls[0][0]).toBeCloseTo(1.15)
})

test('hard stop cancels pending gain automation and bypasses long release', () => {
    const synth = new BaseSynth()
    synth.synth = { triggerRelease: jest.fn(), dispose: jest.fn() }
    synth.time = 1
    synth.envelope.release = 4
    synth.off(2)
    synth.kill(2.1)
    expect(synth.gain.gain.cancelScheduledValues).toHaveBeenLastCalledWith(2.1)
    expect(synth.gain.gain.setValueAtTime).toHaveBeenLastCalledWith(0, 2.1)
    expect(synth.endTime).toBeCloseTo(2.12)
})
