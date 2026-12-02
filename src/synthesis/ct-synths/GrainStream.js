import { Clock, Gain, Panner, ToneAudioBuffer, ToneBufferSource } from 'tone'

export default class GrainStream {
    grainSize = 0.2
    playbackRate = 1
    detune = 0
    overlap = 0.1
    loopStart = 0
    loopEnd = 0
    density = 0
    spread = 0
    #sources = new Map()
    #position = 0
    #lastTime = 0
    #lastRate = 1
    #firstGrain = true

    constructor(buffer, output) {
        this.buffer = new ToneAudioBuffer(buffer)
        this.output = output
        this.clock = new Clock({
            context: output.context,
            frequency: this.playbackRate / this.grainSize,
            callback: time => this.#grain(time),
        })
        this.clock.on('stop', time => this.#sources.forEach((_, source) => {
            source.fadeOut = 0
            source.stop(time)
        }))
    }

    set(options) {
        const frequency = this.density || this.playbackRate / this.grainSize
        Object.assign(this, options)
        const next = this.density || this.playbackRate / this.grainSize
        if (next !== frequency) this.clock.frequency.setValueAtTime(next, this.output.context.now())
    }

    set reverse(value) { this.buffer.reverse = value }

    start(time, offset, duration) {
        this.#position = offset
        this.#lastTime = time
        this.#lastRate = this.playbackRate
        this.#firstGrain = true
        this.clock.start(time)
        if (duration) this.stop(time + duration)
    }

    stop(time) { this.clock.stop(time) }

    #grain(time) {
        // Integrate scan position independently of the clock rate and of the current grain size.
        const rate = this.playbackRate
        this.#position += (time - this.#lastTime) * (this.#lastRate + rate) / 2
        this.#lastTime = time
        this.#lastRate = rate
        const end = this.loopEnd || this.buffer.duration
        const begin = Math.min(this.loopStart, end - 1 / this.output.context.sampleRate)
        const length = end - begin
        if (this.#position < begin || this.#position >= end) {
            this.#position = begin + ((this.#position - begin) % length + length) % length
        }
        const extras = []
        let output = this.output
        if (this.spread > 0) {
            output = new Panner((Math.random() * 2 - 1) * this.spread).connect(output)
            extras.push(output)
        }
        const duration = this.density ? this.grainSize : this.grainSize / rate
        if (this.density * (duration + this.overlap) > 1) {
            output = new Gain(1 / Math.sqrt(this.density * (duration + this.overlap))).connect(output)
            extras.push(output)
        }
        const source = new ToneBufferSource({
            context: this.output.context,
            url: this.buffer,
            loop: true,
            loopStart: begin,
            loopEnd: end,
            fadeIn: this.#firstGrain && this.#position < this.overlap ? 0 : this.overlap,
            fadeOut: this.overlap,
            playbackRate: 2 ** (this.detune / 1200),
            onended: node => {
                if (this.#sources.delete(node)) extras.forEach(extra => extra.dispose())
            },
        }).connect(output)
        this.#firstGrain = false
        this.#sources.set(source, extras)
        source.start(time, this.#position)
        source.stop(time + duration)
    }

    dispose() {
        this.clock.dispose()
        this.#sources.forEach((extras, source) => {
            this.#sources.delete(source)
            source.dispose()
            extras.forEach(extra => extra.dispose())
        })
        this.#sources.clear()
        this.buffer.dispose()
    }
}
