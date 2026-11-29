export interface SampleWaveform {
    source: string;
    duration: number;
    peaks: Float32Array;
}

let current: SampleWaveform | null = null;
const listeners = new Set<(sample: SampleWaveform) => void>();

export function publishSampleWaveform(source: string, buffer: AudioBuffer) {
    const buckets = Math.min(buffer.length, 384);
    if (!buckets) return;
    const peaks = new Float32Array(buckets * 2);
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
        const samples = buffer.getChannelData(channel);
        for (let i = 0; i < buckets; i++) {
            const start = Math.floor(i * samples.length / buckets);
            const end = Math.floor((i + 1) * samples.length / buckets);
            let low = peaks[i * 2];
            let high = peaks[i * 2 + 1];
            for (let j = start; j < end; j++) {
                low = Math.min(low, samples[j]);
                high = Math.max(high, samples[j]);
            }
            peaks[i * 2] = low;
            peaks[i * 2 + 1] = high;
        }
    }
    const sample = { source, duration: buffer.duration, peaks };
    current = sample;
    listeners.forEach(listener => listener(sample));
}

export function subscribeSampleWaveform(listener: (sample: SampleWaveform) => void) {
    listeners.add(listener);
    if (current) listener(current);
    return () => { listeners.delete(listener); };
}
