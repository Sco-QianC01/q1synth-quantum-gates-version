import React, { useEffect, useRef } from 'react';
import { getWaveMix, waveTables } from '../../synthesis/wavetables';

interface Props {
    table: number;
    position: number;
    mappedTable: boolean;
    mappedPosition: boolean;
    onChange: (id: 'waveTable' | 'wavePosition', value: number) => void;
}

const width = 768;
const height = 132;
const points = 256;
const traces = waveTables.map(table => table.frames.map(frame => {
    const signal = Array.from({ length: points + 1 }, (_, n) =>
        frame.partials.reduce((sum, partial, i) => sum + partial * Math.sin(2 * Math.PI * n * (i + 1) / points), 0));
    const peak = Math.max(...signal.map(Math.abs));
    return signal.map(sample => sample / peak);
}));

export default function WavetablePanel({ table, position, mappedTable, mappedPosition, onChange }: Props) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const { frames } = waveTables[table];
    const { lower, blend } = getWaveMix(position, frames.length);

    useEffect(() => {
        const context = canvas.current?.getContext('2d');
        if (!context) return;
        const [first, second] = traces[table].slice(lower, lower + 2);
        context.clearRect(0, 0, width, height);
        context.strokeStyle = '#a5e2d0';
        context.lineWidth = 2.5;
        context.beginPath();
        first.forEach((value, i) => {
            const y = height / 2 - (value + (second[i] - value) * blend) * height * 0.39;
            const x = 1 + i * (width - 2) / points;
            if (i === 0) context.moveTo(x, y);
            else context.lineTo(x, y);
        });
        context.stroke();
    }, [table, lower, blend]);

    return <div className="sample-waveform" role="group" aria-label="波表控制">
        <label className="sample-mode">波表<select aria-label="波表选择" value={table} disabled={mappedTable}
            onChange={event => onChange('waveTable', Number(event.target.value))}>
            {waveTables.map((wave, index) => <option key={wave.name} value={index}>{wave.name}</option>)}
        </select></label>
        <div className="sample-wave-plot"><canvas ref={canvas} width={width} height={height} role="img" aria-label="波表周期" /></div>
        <div className="sample-wave-readout wave-frames">{frames.map((frame, index) =>
            <span key={frame.name} data-audible={(index === lower && blend < 1) || (index === lower + 1 && blend > 0)}>{frame.name}</span>)}</div>
        <label className="wave-position">
            <span>扫描位置{mappedPosition && ' · 受映射控制'}</span><output>{Math.round(position * 100)}%</output>
            <input type="range" min="0" max="1" step="0.01" value={position} aria-label="波表扫描位置" disabled={mappedPosition}
                onChange={event => onChange('wavePosition', Number(event.target.value))} />
        </label>
    </div>;
}
