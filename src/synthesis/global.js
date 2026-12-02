import * as Tone from 'tone'
import { Chorus, Distortion, Limiter, Gain } from "tone";
import { makeVariableReverb, makeColouredDelay, makeInsert } from './sharedEffects'

Tone.context.lookAhead = 0

export const limiter = new Limiter(-1).toDestination()
export const gain = new Gain(2).connect(limiter)
const makeChorus = () => makeInsert(new Chorus({ depth: 0.5, wet: 1 }).start(), gain)
export let chorus = makeChorus()
const makeDistortion = () => makeInsert(new Distortion({ distortion: 0.6, wet: 1 }), chorus.input)
export let distortion = makeDistortion()
export let reverb = makeVariableReverb(distortion.input)
export let delay = makeColouredDelay(reverb)

export function resetEffects() {
    delay.dispose()
    reverb.dispose()
    distortion.dispose()
    chorus.dispose()
    chorus = makeChorus()
    distortion = makeDistortion()
    reverb = makeVariableReverb(distortion.input)
    delay = makeColouredDelay(reverb)
}
