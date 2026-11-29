import React, { PointerEvent, useEffect, useRef, useState } from 'react';
import { SampleWaveform as WaveformData, subscribeSampleWaveform } from '../../synthesis/sampleWaveform';

type Edge = 'begin' | 'end';

interface Props {
    source: string;
    failed: boolean;
    begin: number;
    end: number;
    looping?: boolean;
    mapped: Record<Edge, boolean>;
    onChange: (edge: Edge, value: number) => void;
    onRetry: () => void;
}

const width = 768;
const height = 136;

export default function SampleWaveform({ source, failed, begin, end, looping = true, mapped, onChange, onRetry }: Props) {
    const [sample, setSample] = useState<WaveformData | null>(null);
    const canvas = useRef<HTMLCanvasElement>(null);
    const plot = useRef<HTMLDivElement>(null);
    useEffect(() => subscribeSampleWaveform(setSample), []);
    const waveform = !failed && sample?.source === source ? sample : null;

    useEffect(() => {
        const ctx = canvas.current?.getContext('2d');
        if (!ctx || !waveform) return;
        ctx.clearRect(0, 0, width, height);
        ctx.strokeStyle = '#b0d3c7';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        const mid = height / 2;
        for (let i = 0; i < waveform.peaks.length; i += 2) {
            const x = (i + 1) * width / waveform.peaks.length;
            ctx.moveTo(x, mid - waveform.peaks[i + 1] * mid);
            ctx.lineTo(x, mid - waveform.peaks[i] * mid);
        }
        ctx.stroke();
    }, [waveform]);

    const update = (edge: Edge, value: number) => {
        const min = edge === 'begin' ? 0 : Math.round(begin * 100 + 1) / 100;
        const max = edge === 'end' ? 1 : Math.round(end * 100 - 1) / 100;
        onChange(edge, Math.min(max, Math.max(min, Math.round(value * 100) / 100)));
    };
    const moveHandle = (event: PointerEvent<HTMLSpanElement>, edge: Edge) => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId) || !plot.current) return;
        const box = plot.current.getBoundingClientRect();
        update(edge, (event.clientX - box.left) / box.width);
    };
    const seconds = (value: number) => ((waveform?.duration || 0) * value).toFixed(2) + ' s';

    const regionLabel = looping ? '循环' : '播放区间';
    return <div className="sample-waveform" role="group" aria-label={regionLabel}>
        {waveform ? <>
            <div className="sample-wave-plot" ref={plot}>
                <div className="sample-wave-region" style={{ left: begin * 100 + '%', width: (end - begin) * 100 + '%' }} />
                <canvas ref={canvas} width={width} height={height} aria-label="采样波形" role="img" />
                {(['begin', 'end'] as const).map(edge => <span key={edge} className="sample-wave-handle"
                    data-edge={edge} data-mapped={mapped[edge]} aria-hidden="true"
                    style={{ left: (edge === 'begin' ? begin : end) * 100 + '%' }}
                    onPointerDown={event => {
                        if (event.isPrimary && event.button === 0 && !mapped[edge]) {
                            event.currentTarget.setPointerCapture(event.pointerId);
                        }
                    }}
                    onPointerMove={event => moveHandle(event, edge)} />)}
            </div>
            <div className="sample-wave-readout"><span>0 s</span><span>{regionLabel} {seconds(end - begin)}</span><span>{seconds(1)}</span></div>
            <div className="sample-wave-controls">
                {(['begin', 'end'] as const).map(edge => <label key={edge}>
                    <span>{edge === 'begin' ? '起点' : '终点'}{mapped[edge] && ' · 受映射控制'}</span>
                    <output>{seconds(edge === 'begin' ? begin : end)}</output>
                    <input type="range" min={0} max={1} step={0.01} aria-label={`${looping ? '循环' : '播放'}${edge === 'begin' ? '起点' : '终点'}`}
                        value={edge === 'begin' ? begin : end} disabled={mapped[edge]}
                        onChange={event => update(edge, Number(event.target.value))} />
                </label>)}
            </div>
        </> : <div className="sample-wave-placeholder">
            {failed ? <>
                <p role="alert">采样载入失败，请选择其他采样</p>
                <button type="button" className="retry-sample" onClick={onRetry}>重试采样</button>
            </> : <p role="status">正在载入采样…</p>}
        </div>}
    </div>;
}
