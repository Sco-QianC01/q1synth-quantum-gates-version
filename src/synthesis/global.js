import * as Tone from 'tone'
import { Reverb, FeedbackDelay, Limiter, Gain } from "tone";

Tone.context.lookAhead = 0

export const limiter = new Limiter(-1).toDestination()
export const gain = new Gain(2).connect(limiter)
export let reverb = new Reverb(4).connect(gain)
export let delay = new FeedbackDelay({ delayTime: '4n', feedback: 0, wet: 0 }).connect(reverb)

export function resetEffects() {
    delay.dispose()
    reverb.dispose()
    reverb = new Reverb(4).connect(gain)
    delay = new FeedbackDelay({ delayTime: '4n', feedback: 0, wet: 0 }).connect(reverb)
}
