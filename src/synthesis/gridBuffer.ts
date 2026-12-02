// Wavetable frame sizes are measured in source samples. Device-rate decoding shifts the boundaries.
export function waveSampleRate(bytes: ArrayBuffer): number | undefined {
    const view = new DataView(bytes);
    if (view.byteLength < 12 || view.getUint32(0) !== 0x52494646 || view.getUint32(8) !== 0x57415645) return;
    for (let pos = 12; pos + 8 <= view.byteLength;) {
        const size = view.getUint32(pos + 4, true);
        if (pos + 8 + size > view.byteLength) return;
        if (view.getUint32(pos) === 0x666d7420 && size >= 16) {
            const rate = view.getUint32(pos + 12, true);
            if (rate >= 8000 && rate <= 192000) return rate;
            return;
        }
        pos += 8 + size + (size % 2);
    }
}

export async function decodeGridSource(url: string, fallbackRate: number): Promise<AudioBuffer> {
    const response = await fetch(url);
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const bytes = await response.arrayBuffer();
    const context = new OfflineAudioContext(1, 1, waveSampleRate(bytes) ?? fallbackRate);
    return context.decodeAudioData(bytes);
}
