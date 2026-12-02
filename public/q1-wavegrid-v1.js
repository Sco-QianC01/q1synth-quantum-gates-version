// One decoded table is shared by the voices in each AudioWorkletGlobalScope.
let lastBank;
class SampleGridProcessor extends AudioWorkletProcessor {
    static get parameterDescriptors() {
        return [
            { name: 'frequency', defaultValue: 220 },
            { name: 'detune', defaultValue: 0 },
            { name: 'gridSize', defaultValue: 256, automationRate: 'k-rate' },
            { name: 'gridRows', defaultValue: 16, automationRate: 'k-rate' },
            { name: 'gridXRate', defaultValue: 0.02, automationRate: 'k-rate' },
            { name: 'gridYRate', defaultValue: 0.2, automationRate: 'k-rate' },
        ];
    }

    constructor({ processorOptions: { id, samples } }) {
        super();
        if (samples) lastBank = { id, samples };
        this.samples = lastBank && lastBank.id === id ? lastBank.samples : null;
        this.phase = this.xPhase = this.yPhase = 0;
        this.active = true;
        this.port.onmessage = ({ data }) => {
            if (data === 'dispose') { this.active = false; this.samples = null; }
            else { this.samples = data; lastBank = { id, samples: data }; }
        };
        if (!this.samples) this.port.postMessage('bank');
    }

    cycle(frame, offset, next, frac, size, lastFrame) {
        const base = Math.min(lastFrame, frame) * size;
        return this.samples[base + offset] * (1 - frac) + this.samples[base + next] * frac;
    }

    process(_, outputs, params) {
        if (!this.active) return false;
        const samples = this.samples;
        if (!samples || !samples.length) return true;
        const out = outputs[0][0];
        const size = Math.min(samples.length, Math.max(2, Math.round(params.gridSize[0])));
        const frames = Math.floor(samples.length / size);
        const rows = Math.min(frames, Math.max(1, Math.round(params.gridRows[0])));
        const cols = Math.max(1, Math.ceil(frames / rows));
        const xStep = params.gridXRate[0] / sampleRate;
        const yStep = params.gridYRate[0] / sampleRate;
        const { frequency, detune } = params;
        for (let i = 0; i < out.length; i++) {
            const x = (1 - Math.cos(2 * Math.PI * this.xPhase)) * 0.5 * (cols - 1);
            const y = (1 - Math.cos(2 * Math.PI * this.yPhase)) * 0.5 * (rows - 1);
            const col = Math.floor(x), row = Math.floor(y);
            const nextCol = Math.min(cols - 1, col + 1), nextRow = Math.min(rows - 1, row + 1);
            const position = this.phase * size;
            const offset = Math.floor(position), next = (offset + 1) % size;
            const frac = position - offset;
            const left = x - col, down = y - row;
            const lastFrame = frames - 1;
            const top = this.cycle(row * cols + col, offset, next, frac, size, lastFrame) * (1 - left) +
                this.cycle(row * cols + nextCol, offset, next, frac, size, lastFrame) * left;
            const bottom = this.cycle(nextRow * cols + col, offset, next, frac, size, lastFrame) * (1 - left) +
                this.cycle(nextRow * cols + nextCol, offset, next, frac, size, lastFrame) * left;
            out[i] = 0.5 * (top + (bottom - top) * down);
            const hz = frequency[frequency.length === 1 ? 0 : i] * 2 ** (detune[detune.length === 1 ? 0 : i] / 1200);
            this.phase = (this.phase + Math.min(sampleRate / 2, Math.max(0, hz)) / sampleRate) % 1;
            this.xPhase = (this.xPhase + xStep) % 1;
            this.yPhase = (this.yPhase + yStep) % 1;
        }
        return true;
    }
}
registerProcessor('q1-sample-grid', SampleGridProcessor);
