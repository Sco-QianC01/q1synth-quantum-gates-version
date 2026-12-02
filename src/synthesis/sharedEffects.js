import { CrossFade, Delay, Filter, Gain, Reverb, getContext } from 'tone'

// A zero wet gain must reproduce the original input sample for sample.
export function makeInsert(effect, destination) {
    const input = new Gain(1)
    const dry = new Gain(1).connect(destination)
    const wet = new Gain(0).connect(destination)
    input.fan(dry, effect)
    effect.connect(wet)
    return {
        input, effect,
        wet: { rampTo(amount, lag, time) {
            const angle = amount * Math.PI / 2
            dry.gain.linearRampTo(amount === 1 ? 0 : Math.cos(angle), lag, time)
            wet.gain.linearRampTo(Math.sin(angle), lag, time)
        } },
        dispose: () => [input, dry, wet, effect].forEach(node => node.dispose()),
    }
}

export function makeVariableReverb(destination) {
    const input = new Gain(1)
    const mix = new CrossFade(0).connect(destination)
    const tails = new CrossFade(1).connect(mix.b)
    const short = new Reverb({ decay: 0.2, wet: 1 }).connect(tails.a)
    const long = new Reverb({ decay: 4, wet: 1 }).connect(tails.b)
    input.fan(mix.a, short, long)
    return {
        input, wet: mix.fade, size: tails.fade, ready: Promise.all([short.ready, long.ready]),
        dispose: () => [input, mix, tails, short, long].forEach(node => node.dispose()),
    }
}

export function makeColouredDelay(destination) {
    const input = new Gain(1)
    const mix = new CrossFade(0).connect(destination.input)
    const line = new Delay('4n', 2)
    const nyquist = getContext().sampleRate / 2
    const tone = new Filter({ type: 'lowpass', frequency: nyquist, Q: Math.SQRT1_2 })
    const feedback = new Gain(0)
    input.fan(mix.a, line)
    line.chain(tone, mix.b)
    tone.chain(feedback, line)
    return {
        input, wet: mix.fade, feedback: feedback.gain, delayTime: line.delayTime,
        setColour: (value, lag, time) => tone.frequency.rampTo(200 * (nyquist / 200) ** value, lag, time),
        dispose: () => [input, mix, line, tone, feedback].forEach(node => node.dispose()),
    }
}
