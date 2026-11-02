import { immediate, ToneAudioBuffer } from "tone"
import { delay, reverb, resetEffects } from "./global"
import { getSynthByType, formatMutationParams } from "./utils"

const sound = () => {
    let isPlaying = false
    let synth = null
    let params = {n: 48, reverb: 0, delay: 0, pan: 0}
    let synthType = 'fm'
    let buffer = new ToneAudioBuffer()
    let sampleUrl = 'https://tonejs.github.io/audio/berklee/arpeggio3crazy.mp3'
    let loadedUrl = null
    let loadingUrl = null
    let loading = null
    let loadVersion = 0
    let pendingPlayback = null
    let sampleErrorHandler = () => {}
    const voices = new Map()
    const measurementVoice = Symbol('measurement')
    const liveSynths = new Set()
    let hasPlayed = false
    const maxVoices = 8

    function effects(ps, lag) {
        reverb.wet.rampTo(ps.reverb, lag)
        const amount = Math.max(0, Math.min(1, ps.delay))
        delay.wet.rampTo(amount, lag)
        delay.feedback.rampTo(amount * 0.85, lag)
    }

    function startSynth(ps, time) {
        if (liveSynths.size >= 32) {
            const active = new Set([...voices.values()].map(voice => voice.synth))
            const releasing = [...liveSynths].find(voice => voice !== synth && !active.has(voice))
            if (releasing) {
                releasing.kill(immediate())
                liveSynths.delete(releasing)
            }
        }
        const next = getSynthByType(synthType, ps, buffer)
        liveSynths.add(next)
        next.onDisposeAction = () => liveSynths.delete(next)
        hasPlayed = true
        next.connect(delay)
        next.on(ps, time)
        return next
    }

    function voiceParams(voice) {
        return {...params, n: voice.note + (params.n - 36)}
    }

    function voiceLevel(voice) {
        return (params.vol ?? params.amp ?? 1) * voice.velocity
    }

    function startVoice(voice) {
        if (voice.synth) return
        if (synthType === 'granular' && (!buffer.loaded || loading)) {
            if (!loading) setBuffer(sampleUrl)
            return
        }
        const time = immediate() + 0.05
        voice.time = time
        // CtSynth attack velocity and output gain must not both scale the level.
        voice.synth = startSynth({...voiceParams(voice), amp: 1, vol: 1}, time)
        if (synthType === 'granular') voice.synth.setParams({note: voiceParams(voice).n})
        voice.synth.mutate(formatMutationParams({amp: voiceLevel(voice)}), time, 0)
        effects(params, 0.1)
    }

    function releaseVoices() {
        voices.forEach(voice => {
            voice.synth && voice.synth.off(immediate())
            voice.synth = null
        })
    }

    function noteOff(id) {
        const voice = voices.get(id)
        if (!voice) return false
        voice.synth && voice.synth.off(immediate())
        voices.delete(id)
        return true
    }

    function stopMeasurement() {
        return noteOff(measurementVoice)
    }

    function startMeasurement(ps) {
        mutate(ps)
        if (isPlaying || voices.size) return false
        const voice = {note: 36, velocity: 1, synth: null}
        voices.set(measurementVoice, voice)
        startVoice(voice)
        return true
    }

    // Velocity is normalized to 0..1; sustain is owned by the input layer.
    function noteOn(id, note, velocity) {
        if (typeof id !== 'string' || !id.trim() ||
            !Number.isInteger(note) || note < 0 || note > 127 ||
            !Number.isFinite(velocity) || velocity < 0 || velocity > 1) return false
        if (velocity === 0) return noteOff(id)
        stopMeasurement()
        noteOff(id)
        if (voices.size >= maxVoices) noteOff(voices.keys().next().value)
        const voice = {note, velocity, synth: null}
        voices.set(id, voice)
        startVoice(voice)
        return true
    }

    function setBuffer(url) {
        if (!url) return Promise.resolve()
        sampleUrl = url
        sampleErrorHandler(false)
        if (url === loadedUrl && buffer.loaded) {
            if (loading) {
                ++loadVersion
                loading = null
                loadingUrl = null
            }
            if (isPlaying && synthType === 'granular' && pendingPlayback) {
                const resume = pendingPlayback
                pendingPlayback = null
                resume()
            }
            if (synthType === 'granular') voices.forEach(startVoice)
            return Promise.resolve()
        }
        if (url === loadingUrl && loading) return loading

        const version = ++loadVersion
        const nextBuffer = new ToneAudioBuffer()
        loadingUrl = url
        loading = nextBuffer.load(url)
            .then(() => {
                if (version !== loadVersion) {
                    nextBuffer.dispose()
                    return
                }
                loading = null
                loadingUrl = null
                loadedUrl = url
                if (isPlaying && synthType === 'granular' && synth) {
                    synth.off(immediate())
                    synth = null
                }
                if (synthType === 'granular') releaseVoices()
                buffer.dispose()
                buffer = nextBuffer
                if (isPlaying && synthType === 'granular') {
                    const resume = pendingPlayback || (() => on(params))
                    pendingPlayback = null
                    resume()
                }
                if (synthType === 'granular') voices.forEach(startVoice)
            })
            .catch(error => {
                nextBuffer.dispose()
                if (version === loadVersion) {
                    loading = null
                    loadingUrl = null
                    pendingPlayback = null
                    voices.forEach((voice, id) => {
                        if (!voice.synth) voices.delete(id)
                    })
                    sampleErrorHandler(true)
                    console.warn('Unable to load sample:', error)
                }
            })
        return loading
    }

    function on(ps) {
        stopMeasurement()
        isPlaying = true
        params = {...ps}
        if (synthType === 'granular' && (!buffer.loaded || loading)) {
            pendingPlayback = () => on(params)
            if (!loading) setBuffer(sampleUrl)
            return
        }
        synth && synth.off(immediate())
        effects(params, 0.1)
        synth = startSynth(params, immediate() + 0.05)
    }

    function stopDrone() {
        isPlaying = false
        pendingPlayback = null
        synth && synth.off(immediate())
        synth = null
    }

    function off() {
        stopDrone()
        releaseVoices()
        voices.clear()
    }

    function allNotesOff() {
        isPlaying = false
        pendingPlayback = null
        voices.clear()
        synth = null
        // Keep released voices reachable until disposal so panic also stops their tails.
        liveSynths.forEach(voice => voice.kill(immediate()))
        liveSynths.clear()
        if (hasPlayed) resetEffects()
        hasPlayed = false
    }

    function collapse(startPs, endPs, lag) {
        stopMeasurement()
        isPlaying = true
        params = {...endPs}
        if (synthType === 'granular' && (!buffer.loaded || loading)) {
            pendingPlayback = () => collapse(startPs, params, lag)
            if (!loading) setBuffer(sampleUrl)
            return
        }
        synth && synth.off(immediate())
        effects(endPs, lag)
        synth = startSynth(startPs, immediate() + 0.05)
        synth.setParams({oct: endPs.oct})
        synth.mutate(formatMutationParams(endPs), immediate() + 0.1, lag)
    }

    function mutate(ps, lag=0.05) {
        params = {...ps}
        if (pendingPlayback) pendingPlayback = () => on(params)
        effects(ps, lag)
        synth && synth.setParams({oct: ps.oct})
        synth && synth.mutate(formatMutationParams(ps), immediate(), lag)
        voices.forEach(voice => {
            if (!voice.synth) return
            const mapped = voiceParams(voice)
            delete mapped.vol
            mapped.amp = voiceLevel(voice)
            voice.synth.setParams({oct: ps.oct})
            voice.synth.mutate(formatMutationParams(mapped), Math.max(immediate(), voice.time), lag)
        })
    }

    return {
        on, 
        off,
        noteOn,
        noteOff,
        startMeasurement,
        stopMeasurement,
        allNotesOff,
        stopDrone,
        mutate,
        collapse,
        setType: (type, ps) => {
            if (type === synthType) {
                if (ps) mutate(ps)
                return
            }
            if (ps) params = {...ps}
            pendingPlayback = null
            synth && synth.off(immediate())
            synth = null
            releaseVoices()
            synthType = type
            if (type !== 'granular') sampleErrorHandler(false)
            if (isPlaying) on(params)
            voices.forEach(startVoice)
        },
        setSampleErrorHandler: (handler) => { sampleErrorHandler = handler },
        setBuffer,
    }

}

export default sound()
