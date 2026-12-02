import { getContext, immediate, ToneAudioBuffer } from "tone"
import { chorus, delay, distortion, reverb, resetEffects } from "./global"
import { getSynthByType, formatMutationParams } from "./utils"
import { publishSampleWaveform } from "./sampleWaveform"
import { decodeGridSource } from "./gridBuffer"
import { usesSampleBuffer } from "./params"
import { instrumentValues } from './instrumentValues'

const sound = () => {
    let isPlaying = false
    let synth = null
    let params = {n: 48, reverb: 0, delay: 0, pan: 0}
    let synthType = 'fm'
    let buffer = new ToneAudioBuffer()
    let sampleUrl = 'https://tonejs.github.io/audio/berklee/arpeggio3crazy.mp3'
    let loadedUrl = null
    let loadingUrl = null
    let loadedGrid = false
    let loadingGrid = false
    let gridReady = false
    let gridModule
    function prepareGrid() {
        if (!gridModule) gridModule = Promise.resolve().then(() =>
            getContext().rawContext.audioWorklet.addModule('/q1-wavegrid-v1.js')
        ).then(() => { gridReady = true }).catch(error => {
            gridModule = null
            throw error
        })
        return gridModule
    }
    let loading = null
    let loadVersion = 0
    let pendingPlayback = null
    let sampleErrorHandler = () => {}
    const voices = new Map()
    const measurementVoice = Symbol('measurement')
    let measurementActive = false
    let measurementRamp = null
    const liveSynths = new Set()
    let hasPlayed = false
    const maxVoices = 8
    const sampleReady = () => buffer.loaded && loadedUrl === sampleUrl && !loading && (synthType !== 'wavegrid' || (gridReady && loadedGrid))

    function effects(ps, lag, time) {
        reverb.wet.rampTo(ps.reverb, lag, time)
        reverb.size.rampTo(ps.rsize ?? 1, lag, time)
        delay.setColour(ps.dcolour ?? 1, lag, time)
        const amount = Math.max(0, Math.min(1, ps.delay))
        delay.wet.rampTo(amount, lag, time)
        delay.feedback.rampTo(ps.dfb >= 0 ? Math.min(0.99, ps.dfb) : amount * 0.85, lag, time)
        delay.delayTime.rampTo(ps.dtime > 0 ? Math.max(0.01, Math.min(2, ps.dtime / 1000)) : '4n', lag, time)
        chorus.wet.rampTo(ps.chorus ?? 0, lag, time)
        chorus.effect.depth = ps.chdepth ?? 0.5
        distortion.wet.rampTo(ps.distWet ?? 0, lag, time)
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
        const controls = instrumentValues(ps)
        const next = getSynthByType(synthType, controls, buffer)
        liveSynths.add(next)
        next.onDisposeAction = () => {
            liveSynths.delete(next)
            if (synth === next) synth = null
            voices.forEach(voice => { if (voice.synth === next) voice.synth = null })
        }
        hasPlayed = true
        next.connect(delay.input)
        next.on(controls, time)
        return next
    }

    function voiceParams(voice, ps = params) {
        return {...ps, n: voice.note + (ps.n - 36)}
    }

    function voiceLevel(voice, ps = params) {
        return (ps.vol ?? ps.amp ?? 1) * voice.velocity
    }

    function rampMeasurementSynth(next, voiceTime, target) {
        if (!measurementRamp) return
        const time = Math.max(immediate(), voiceTime, measurementRamp.time)
        const slow = instrumentValues(target)
        const fast = {}
        for (const key of ['detune', ...(synthType === 'granular' ? ['n'] : [])]) {
            if (key in slow) {
                fast[key] = slow[key]
                delete slow[key]
            }
        }
        next.setParams({oct: target.oct})
        next.mutate(formatMutationParams(slow), time, Math.max(0, measurementRamp.end - time))
        if (Object.keys(fast).length) {
            next.mutate(formatMutationParams(fast), time, Math.max(0, measurementRamp.fastEnd - time) * 10)
        }
    }

    function rampMeasurementVoice(voice) {
        if (!voice.synth || !measurementRamp) return
        const target = voiceParams(voice, measurementRamp.target)
        delete target.vol
        target.amp = voiceLevel(voice, measurementRamp.target)
        rampMeasurementSynth(voice.synth, voice.time, target)
    }

    function startVoice(voice) {
        if (voice.synth) return
        if (usesSampleBuffer(synthType) && !sampleReady()) {
            if (!loading) setBuffer(sampleUrl)
            return
        }
        const time = immediate() + 0.05
        voice.time = time
        // CtSynth attack velocity and output gain must not both scale the level.
        voice.synth = startSynth({...voiceParams(voice), amp: 1, vol: 1}, time)
        if (synthType === 'granular') voice.synth.setParams({note: instrumentValues(voiceParams(voice)).n})
        voice.synth.mutate(formatMutationParams({amp: voiceLevel(voice)}), time, 0)
        if (measurementRamp) rampMeasurementVoice(voice)
        else effects(params, 0.1)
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
        // Let a replacement key finish arriving before restoring the measurement preview.
        if (id !== measurementVoice && measurementActive) Promise.resolve().then(resumeMeasurement)
        return true
    }

    function stopMeasurement() {
        measurementActive = false
        measurementRamp = null
        return noteOff(measurementVoice)
    }

    function startMeasurement(ps) {
        measurementActive = true
        mutate(ps)
        return resumeMeasurement()
    }

    function resumeMeasurement() {
        if (!measurementActive || isPlaying || voices.size) return false
        const voice = {note: 36, velocity: 1, synth: null}
        voices.set(measurementVoice, voice)
        startVoice(voice)
        return true
    }

    function updateMeasurement(ps, target, seconds, wait = 0) {
        params = {...ps}
        if (!measurementActive || !target) return
        const time = immediate() + wait
        measurementRamp = {target: {...target}, time, end: time + seconds, fastEnd: time + seconds / 10}
        effects(target, seconds, time)
        if (synth) rampMeasurementSynth(synth, synth.time ?? immediate(), target)
        voices.forEach(rampMeasurementVoice)
    }

    // Velocity is normalized to 0..1; sustain is owned by the input layer.
    function noteOn(id, note, velocity) {
        if (typeof id !== 'string' || !id.trim() ||
            !Number.isInteger(note) || note < 0 || note > 127 ||
            !Number.isFinite(velocity) || velocity < 0 || velocity > 1) return false
        if (velocity === 0) return noteOff(id)
        noteOff(measurementVoice)
        noteOff(id)
        if (voices.size >= maxVoices) noteOff(voices.keys().next().value)
        const voice = {note, velocity, synth: null}
        voices.set(id, voice)
        startVoice(voice)
        return true
    }

    function setBuffer(url, type = synthType) {
        if (!url) return Promise.resolve()
        sampleUrl = url
        sampleErrorHandler(false)
        const grid = type === 'wavegrid'
        if (url === loadedUrl && buffer.loaded && (!grid || (gridReady && loadedGrid))) {
            if (loading) {
                ++loadVersion
                loading = null
                loadingUrl = null
            }
            if (isPlaying && usesSampleBuffer(synthType) && pendingPlayback) {
                const resume = pendingPlayback
                pendingPlayback = null
                resume()
            }
            if (usesSampleBuffer(synthType)) voices.forEach(startVoice)
            return Promise.resolve()
        }
        if (url === loadingUrl && loading && (!grid || loadingGrid)) return loading

        const version = ++loadVersion
        const nextBuffer = new ToneAudioBuffer()
        loadingUrl = url
        loadingGrid = grid
        loading = (grid ? Promise.all([
            decodeGridSource(url, getContext().sampleRate).then(decoded => nextBuffer.set(decoded)),
            prepareGrid(),
        ]) : nextBuffer.load(url))
            .then(() => {
                if (version !== loadVersion) {
                    nextBuffer.dispose()
                    return
                }
                loading = null
                loadingUrl = null
                loadedUrl = url
                loadedGrid = grid
                if (isPlaying && usesSampleBuffer(synthType) && synth) {
                    synth.off(immediate())
                    synth = null
                }
                if (usesSampleBuffer(synthType)) releaseVoices()
                buffer.dispose()
                buffer = nextBuffer
                const decoded = buffer.get?.()
                if (decoded) publishSampleWaveform(url, decoded)
                if (isPlaying && usesSampleBuffer(synthType)) {
                    const resume = pendingPlayback || (() => on(params))
                    pendingPlayback = null
                    resume()
                }
                if (usesSampleBuffer(synthType)) voices.forEach(startVoice)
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
        noteOff(measurementVoice)
        isPlaying = true
        params = {...ps}
        if (usesSampleBuffer(synthType) && !sampleReady()) {
            pendingPlayback = () => on(params)
            if (!loading) setBuffer(sampleUrl)
            return
        }
        synth && synth.off(immediate())
        if (!measurementRamp) effects(params, 0.1)
        synth = startSynth(params, immediate() + 0.05)
        if (measurementRamp) rampMeasurementSynth(synth, immediate() + 0.05, measurementRamp.target)
    }

    function stopDrone() {
        isPlaying = false
        pendingPlayback = null
        synth && synth.off(immediate())
        synth = null
        if (measurementActive) Promise.resolve().then(resumeMeasurement)
    }

    function off() {
        measurementActive = false
        measurementRamp = null
        stopDrone()
        releaseVoices()
        voices.clear()
    }

    function allNotesOff() {
        measurementActive = false
        measurementRamp = null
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
        if (usesSampleBuffer(synthType) && !sampleReady()) {
            pendingPlayback = () => collapse(startPs, params, lag)
            if (!loading) setBuffer(sampleUrl)
            return
        }
        synth && synth.off(immediate())
        effects(endPs, lag)
        synth = startSynth(startPs, immediate() + 0.05)
        synth.setParams({oct: endPs.oct})
        synth.mutate(formatMutationParams(instrumentValues(endPs)), immediate() + 0.1, lag)
    }

    function mutate(ps, lag=0.05) {
        params = {...ps}
        if (pendingPlayback) pendingPlayback = () => on(params)
        effects(ps, lag)
        synth && synth.setParams({oct: ps.oct})
        synth && synth.mutate(formatMutationParams(instrumentValues(ps)), immediate(), lag)
        voices.forEach(voice => {
            if (!voice.synth) return
            const mapped = voiceParams(voice)
            delete mapped.vol
            mapped.amp = voiceLevel(voice)
            voice.synth.setParams({oct: ps.oct})
            voice.synth.mutate(formatMutationParams(instrumentValues(mapped)), Math.max(immediate(), voice.time), lag)
        })
    }

    return {
        on, 
        off,
        noteOn,
        noteOff,
        startMeasurement,
        updateMeasurement,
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
            if (!usesSampleBuffer(type)) sampleErrorHandler(false)
            if (isPlaying) on(params)
            voices.forEach(startVoice)
        },
        setSampleErrorHandler: (handler) => { sampleErrorHandler = handler },
        setBuffer,
    }

}

export default sound()
