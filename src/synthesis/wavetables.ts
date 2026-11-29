export const waveTables = [
    {
        name: '经典波形',
        frames: [
            { name: '正弦', partials: [1] },
            { name: '三角', partials: [1, 0, -1 / 9, 0, 1 / 25, 0, -1 / 49, 0, 1 / 81] },
            { name: '锯齿', partials: Array.from({ length: 16 }, (_, i) => (-1) ** i / (i + 1)) },
            { name: '方波', partials: Array.from({ length: 15 }, (_, i) => i % 2 === 0 ? 1 / (i + 1) : 0) },
        ],
    },
    {
        name: '谐波纹理',
        frames: [
            { name: '暖弦', partials: [1, 0.22, 0.13, 0.045, 0.032, 0.01] },
            { name: '空管', partials: [1, 0.02, 0.54, 0, 0.17, 0, 0.06, 0, 0.025] },
            { name: '金属', partials: [0.68, 0.14, 0.42, 0.08, 0.48, 0.07, 0.2, 0.06, 0.14, 0.08] },
            { name: '泛音', partials: [0.88, 0.04, 0.14, 0.37, 0.02, 0.42, 0.02, 0.16, 0.05, 0.12] },
        ],
    },
];

export function getWaveMix(position: number, frames: number) {
    const scaled = Math.max(0, Math.min(1, position)) * (frames - 1);
    const lower = Math.min(frames - 2, Math.floor(scaled));
    return { lower, blend: scaled - lower };
}
