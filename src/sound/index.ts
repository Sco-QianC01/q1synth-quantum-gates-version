import * as Tone from 'tone'
import { Dictionary } from '../types'

export interface SynthArgs extends Dictionary {
    freq: number
    volume: number
    reverb: number
    modulationIndex: number
    harmonicity: number
    envelope: {
        attack: number
        decay: number
        sustain: number
        release: number
    }
    modulationEnvelope: {
        attack: number
        decay: number
        sustain: number
        release: number
    },
    lfoFreq: number
    lfoDepth: number
    blend: number
}

async function startAudio() : Promise<void> {
    await Tone.start()
    window.removeEventListener('click', startAudio)
}

window.addEventListener('click', startAudio)
