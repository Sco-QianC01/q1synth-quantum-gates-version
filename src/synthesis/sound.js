import { immediate, ToneAudioBuffer } from "tone"
import { delay, reverb } from "./global"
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
                buffer.dispose()
                buffer = nextBuffer
                if (isPlaying && synthType === 'granular') {
                    const resume = pendingPlayback || (() => on(params))
                    pendingPlayback = null
                    resume()
                }
            })
            .catch(error => {
                nextBuffer.dispose()
                if (version === loadVersion) {
                    loading = null
                    loadingUrl = null
                    pendingPlayback = null
                    sampleErrorHandler(true)
                    console.warn('Unable to load sample:', error)
                }
            })
        return loading
    }

    function on(ps) {
        isPlaying = true
        params = ps
        if (synthType === 'granular' && (!buffer.loaded || loading)) {
            pendingPlayback = () => on(params)
            if (!loading) setBuffer(sampleUrl)
            return
        }
        synth && synth.off(immediate())
        synth = getSynthByType(synthType, params, buffer)
        synth.connect(delay)
        reverb.wet.rampTo(params.reverb, 0.1)
        delay.feedback.rampTo(params.delay, 0.1)
        synth.on(params, immediate() + 0.05)
    }

    function off() {
        isPlaying = false
        pendingPlayback = null
        synth && synth.off(immediate())
        synth = null
    }

    function collapse(startPs, endPs, lag) {
        isPlaying = true
        params = startPs
        if (synthType === 'granular' && (!buffer.loaded || loading)) {
            pendingPlayback = () => collapse(startPs, endPs, lag)
            if (!loading) setBuffer(sampleUrl)
            return
        }
        synth && synth.off(immediate())
        synth = getSynthByType(synthType, startPs, buffer)
        synth.connect(delay)
        reverb.wet.rampTo(endPs.reverb, lag)
        delay.feedback.rampTo(endPs.delay, lag)
        synth.on(startPs, immediate() + 0.05)
        synth.mutate(formatMutationParams(endPs), immediate() + 0.1, lag)
    }

    return {
        on, 
        off,
        mutate: (ps, lag=0.05) => {
            reverb.wet.rampTo(ps.reverb, lag)
            delay.feedback.rampTo(ps.delay, lag)
            synth && synth.setParams({oct: ps.oct})
            synth && synth.mutate(formatMutationParams(ps), immediate(), lag)
        },
        collapse,
        setType: (type) => {
            synthType = type
            if (type !== 'granular') sampleErrorHandler(false)
            if (type !== 'granular' && isPlaying && pendingPlayback) {
                const resume = pendingPlayback
                pendingPlayback = null
                resume()
            }
        },
        setSampleErrorHandler: (handler) => { sampleErrorHandler = handler },
        setBuffer,
    }
}

export default sound()
