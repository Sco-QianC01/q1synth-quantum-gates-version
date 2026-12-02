import { connect, getContext, Signal } from 'tone';
import BaseSynth from './BaseSynth';

let lastBuffer;
let bankId = 0;

export default class SampleGrid extends BaseSynth {
    constructor(buffer, params) {
        super(params);
        const decoded = buffer.get();
        const fresh = decoded !== lastBuffer;
        if (fresh) { lastBuffer = decoded; bankId++; }
        const samples = decoded.getChannelData(0);
        const node = getContext().createAudioWorkletNode('q1-sample-grid', {
            numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1],
            processorOptions: { id: bankId, samples: fresh ? samples : undefined },
        });
        node.port.onmessage = ({ data }) => { if (data === 'bank') node.port.postMessage(samples); };
        connect(node, this.envelope);
        const frequency = new Signal(220, 'frequency');
        const detune = new Signal(0);
        frequency.connect(node.parameters.get('frequency'));
        detune.connect(node.parameters.get('detune'));
        this.gridParams = node.parameters;
        this.synth = {
            frequency, detune,
            triggerAttack: (pitch, time, velocity) => {
                frequency.setValueAtTime(pitch, time);
                this.envelope.triggerAttack(time, velocity);
            },
            triggerRelease: time => this.envelope.triggerRelease(time),
            dispose: () => {
                node.port.postMessage('dispose');
                node.disconnect();
                node.port.close();
                frequency.dispose();
                detune.dispose();
            },
        };
    }

    set gridSize(value) { this.gridParams.get('gridSize').value = value; }
    set gridRows(value) { this.gridParams.get('gridRows').value = value; }
    set gridXRate(value) { this.gridParams.get('gridXRate').value = value; }
    set gridYRate(value) { this.gridParams.get('gridYRate').value = value; }
    #ramp(name, value, time, lag) {
        const param = this.gridParams.get(name);
        const start = param.value;
        param.cancelScheduledValues(time);
        param.setValueAtTime(start, time);
        param.linearRampToValueAtTime(value, time + Math.max(0.01, lag));
    }
    _gridSize(v, t, lag) { this.#ramp('gridSize', v, t, lag); }
    _gridSize = this._gridSize.bind(this);
    _gridRows(v, t, lag) { this.#ramp('gridRows', v, t, lag); }
    _gridRows = this._gridRows.bind(this);
    _gridXRate(v, t, lag) { this.#ramp('gridXRate', v, t, lag); }
    _gridXRate = this._gridXRate.bind(this);
    _gridYRate(v, t, lag) { this.#ramp('gridYRate', v, t, lag); }
    _gridYRate = this._gridYRate.bind(this);
}
