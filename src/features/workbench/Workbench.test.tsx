import React from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import Workbench from './Workbench';
import data from '../../data/dataSlice';
import midi, { setMidiMapping } from '../../midi/midiSlice';
import qasm from '../../qasm/qasmSlice';
import quantum, { addGate, addQubit, clearMeasurement, finishMeasurement, setQubitAngle, startMeasurement } from '../../quantum/quantumSlice';
import { identityRotation } from '../../quantum/rotation';
import synthesis, { setResetAfterMeasure } from '../../synthesis/synthesisSlice';
import patching from '../../patching/patchingSlice';
import project from '../../project/projectSlice';

jest.mock('tone', () => ({ start: jest.fn().mockResolvedValue(undefined) }));
jest.mock('webmidi', () => ({ WebMidi: { enabled: false, getInputById: jest.fn() } }));
jest.mock('./BlochView', () => ({ label, vector, rotation, onRotate }: any) => <div
    className="bloch-stage"
    role="group"
    aria-label={`${label} 布洛赫向量 x ${vector.x.toFixed(3)} y ${vector.y.toFixed(3)} z ${vector.z.toFixed(3)} r ${vector.radius.toFixed(3)}`}
    data-rotation={rotation.join(',')}
>
    <button aria-label={`旋转 ${label}`} onClick={() => onRotate([Math.SQRT1_2, 0, 0, Math.SQRT1_2])} />
</div>);

const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;

beforeEach(() => {
    localStorage.clear();
    frames.clear();
    frameId = 0;
    jest.spyOn(performance, 'now').mockReturnValue(0);
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
        frames.set(++frameId, callback);
        return frameId;
    });
    jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => { frames.delete(id); });
});
afterEach(() => jest.restoreAllMocks());

function finishFrame() {
    const callbacks = Array.from(frames.values());
    frames.clear();
    act(() => callbacks.forEach(callback => callback(10000)));
}

test.each([false, true])('measurement preserves the latch and its released key, reset=%s', async reset => {
    const store = configureStore({ reducer: { data, midi, qasm, quantum, synthesis, patching, project } });
    store.dispatch(setResetAfterMeasure(reset));
    const view = render(<Provider store={store}><Workbench /></Provider>);
    const latch = view.container.querySelector<HTMLButtonElement>('.drone-button')!;
    await act(async () => {
        fireEvent.click(latch);
        await Promise.resolve();
    });
    await act(async () => {
        fireEvent.keyDown(window, { code: 'KeyZ' });
        fireEvent.keyUp(window, { code: 'KeyZ' });
        await Promise.resolve();
    });
    expect(view.container.querySelectorAll('.piano-key.held')).toHaveLength(1);
    await act(async () => {
        fireEvent.click(view.container.querySelector<HTMLButtonElement>('.measure-button')!);
        await Promise.resolve();
    });
    expect(store.getState().quantum.transition).not.toBeNull();
    finishFrame();
    if (reset) finishFrame();
    expect(store.getState().quantum.transition).toBeNull();
    expect(latch).toHaveAttribute('aria-pressed', 'true');
    expect(view.container.querySelectorAll('.piano-key.held')).toHaveLength(1);
});

test('deleting a mapped qubit keeps the workbench render and project snapshot valid', () => {
    const store = configureStore({ reducer: { data, midi, qasm, quantum, synthesis, patching, project } });
    store.dispatch(addQubit());
    store.dispatch(setMidiMapping({ target: 'theta', qubit: 'q0', channel: 1, controller: 21 }));
    const view = render(<Provider store={store}><Workbench /></Provider>);
    fireEvent.click(view.getByLabelText('删除量子比特'));
    expect(store.getState().quantum.program.qubits).toHaveLength(1);
    expect(store.getState().midi.mappings).toEqual([]);
    expect(view.container.querySelector('.workbench')).not.toBeNull();
});

test('shows six qubit spheres and keeps each rotation attached to its qubit', () => {
    const store = configureStore({ reducer: { data, midi, qasm, quantum, synthesis, patching, project } });
    for (let i = 1; i < 6; i++) store.dispatch(addQubit());
    const view = render(<Provider store={store}><Workbench /></Provider>);

    expect(view.container.querySelectorAll('.bloch-overview-item')).toHaveLength(6);
    fireEvent.click(view.getByLabelText('旋转 q1'));
    expect(store.getState().quantum.program.qubits[0].rotation).toBeUndefined();
    expect(store.getState().quantum.program.qubits[1].rotation).toBeDefined();
    fireEvent.click(view.getByLabelText('选择量子比特 q2'));
    expect(view.getByLabelText('选择量子比特 q2')).toHaveAttribute('aria-pressed', 'true');
    expect(view.getByLabelText('添加量子比特')).toBeDisabled();
});

test('uses precise labels for qubits, circuits, and sound mappings', () => {
    const store = configureStore({ reducer: { data, midi, qasm, quantum, synthesis, patching, project } });
    const view = render(<Provider store={store}><Workbench /></Provider>);

    const tab = (label: string) => view.getByText(label, { selector: '.wb-nav span' }).closest('button')!;
    expect(tab('量子比特')).toBeInTheDocument();
    expect(tab('量子电路')).toBeInTheDocument();
    expect(tab('映射')).toBeInTheDocument();
    expect(view.getByText('参数映射', { exact: true })).toBeInTheDocument();
    fireEvent.click(tab('映射'));
    expect(view.getByText('声音参数映射', { exact: true })).toBeInTheDocument();
    fireEvent.click(tab('量子电路'));
    expect(view.getByLabelText('目标量子比特')).toBeInTheDocument();
});

test('labels the joint target and keeps the qubit percentage on the displayed trajectory', () => {
    const store = configureStore({ reducer: { data, midi, qasm, quantum, synthesis, patching, project } });
    store.dispatch(setQubitAngle({ id: 'q0', axis: 'theta', value: Math.PI / 2 }));
    const view = render(<Provider store={store}><Workbench /></Provider>);
    const qubit = view.getByLabelText('快速选择量子比特 q0');
    const joint = view.container.querySelector('.state-readout h2');
    expect(qubit).toHaveTextContent('50%');
    expect(joint).toHaveTextContent(/^联合概率$/);

    act(() => { store.dispatch(startMeasurement({
        id: 'shot', bits: [1], from: [{ x: 1, y: 0, z: 0, radius: 1 }],
        rotations: [identityRotation], seconds: 2, reset: true,
    })); });
    expect(qubit).toHaveTextContent('50%');
    expect(joint).toHaveTextContent('测量目标联合概率');

    act(() => { store.dispatch(finishMeasurement('shot')); });
    expect(qubit).toHaveTextContent('100%');
    expect(joint).toHaveTextContent('归零目标联合概率');

    finishFrame();
    expect(qubit.querySelector('span')).toHaveTextContent(/^P\(1\) 0%$/);
    expect(joint).toHaveTextContent(/^联合概率$/);
    expect(view.getByLabelText('测量结果')).toHaveTextContent('|1⟩');

    act(() => { store.dispatch(clearMeasurement()); });
    expect(qubit).toHaveTextContent('50%');
});

test('a pointer close to the south pole distinguishes near certainty from a deterministic result', () => {
    const store = configureStore({ reducer: { data, midi, qasm, quantum, synthesis, patching, project } });
    store.dispatch(setQubitAngle({ id: 'q0', axis: 'theta', value: Math.PI - 0.01 }));
    const view = render(<Provider store={store}><Workbench /></Provider>);
    const qubit = view.getByLabelText('快速选择量子比特 q0');
    const joint = view.getByLabelText('Z 基测量概率');
    expect(qubit).toHaveTextContent('P(1) >99.9%');
    expect(joint).toHaveTextContent('|0⟩<0.1%');
    expect(joint).toHaveTextContent('|1⟩>99.9%');
    act(() => { store.dispatch(setQubitAngle({ id: 'q0', axis: 'theta', value: Math.PI })); });
    expect(qubit).toHaveTextContent('P(1) 100%');
    expect(joint).toHaveTextContent('|1⟩100.0%');
});

test('a pending measurement cannot start after input ownership is released', async () => {
    const store = configureStore({ reducer: { data, midi, qasm, quantum, synthesis, patching, project } });
    let resume: () => void = () => {};
    require('tone').start.mockImplementationOnce(() => new Promise<void>(resolve => { resume = resolve; }));
    const view = render(<Provider store={store}><Workbench /></Provider>);
    fireEvent.click(view.container.querySelector<HTMLButtonElement>('.measure-button')!);
    fireEvent.blur(window);
    await act(async () => { resume(); await Promise.resolve(); });
    expect(store.getState().quantum.transition).toBeNull();
});

test('loads a playable factory preset only after confirming replacement of unsaved edits', () => {
    const store = configureStore({ reducer: { data, midi, qasm, quantum, synthesis, patching, project } });
    const view = render(<Provider store={store}><Workbench /></Provider>);
    fireEvent.change(view.getByLabelText('工程名称'), { target: { value: '未保存的演奏' } });
    fireEvent.click(view.getByText('预设', { selector: 'button' }));
    const confirm = jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    fireEvent.click(view.getByLabelText('载入双星合鸣'));
    expect(store.getState().project.name).toBe('未保存的演奏');
    expect(store.getState().quantum.program.qubits).toHaveLength(1);

    fireEvent.click(view.getByLabelText('载入双星合鸣'));
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(store.getState().project.name).toBe('双星合鸣');
    expect(store.getState().synthesis.synth).toBe('subtractive');
    expect(store.getState().quantum.program.gates.map(gate => gate.gate)).toEqual(['H', 'CX']);
    expect(view.container.querySelector('.probability-list')).toHaveTextContent('|11⟩');
    expect(localStorage.getItem('q1synth.project.v1')).toBeNull();
});

test('keeps user presets across reloads and preserves occupied slots on cancelled overwrite', () => {
    const makeStore = () => configureStore({ reducer: { data, midi, qasm, quantum, synthesis, patching, project } });
    const first = makeStore();
    first.dispatch(addQubit());
    first.dispatch(setMidiMapping({ target: 'theta', qubit: 'q0', channel: 2, controller: 23 }));
    const view = render(<Provider store={first}><Workbench /></Provider>);
    fireEvent.change(view.getByLabelText('工程名称'), { target: { value: '排练 A' } });
    fireEvent.click(view.getByText('预设', { selector: 'button' }));
    fireEvent.click(view.getByText('存入当前', { selector: 'button' }));
    expect(view.getByLabelText('自订槽位')).toHaveTextContent('排练 A');
    fireEvent.change(view.getByLabelText('工程名称'), { target: { value: '排练 B' } });
    const confirm = jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    fireEvent.click(view.getByText('存入当前', { selector: 'button' }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(view.getByLabelText('自订槽位')).not.toHaveTextContent('排练 B');
    view.unmount();

    const reopened = makeStore();
    const next = render(<Provider store={reopened}><Workbench /></Provider>);
    fireEvent.click(next.getByText('预设', { selector: 'button' }));
    fireEvent.click(next.getByText('载入槽位', { selector: 'button' }));
    expect(reopened.getState().project.name).toBe('排练 A');
    expect(reopened.getState().quantum.program.qubits).toHaveLength(2);
    expect(reopened.getState().midi.mappings).toEqual([{ target: 'theta', qubit: 'q0', channel: 2, controller: 23 }]);
    fireEvent.click(next.getByText('预设', { selector: 'button' }));
    fireEvent.click(next.getByText('清空槽位', { selector: 'button' }));
    expect(next.getByLabelText('自订槽位')).toHaveTextContent('空槽');
    expect(reopened.getState().project.name).toBe('排练 A');
});

test('keeps held notes and an active measurement while showing the performance view', async () => {
    const store = configureStore({ reducer: { data, midi, qasm, quantum, synthesis, patching, project } });
    store.dispatch(setResetAfterMeasure(false));
    const view = render(<Provider store={store}><Workbench /></Provider>);
    fireEvent.change(view.getByLabelText('工程名称'), { target: { value: '演出草稿' } });
    fireEvent.click(view.getByText('映射', { selector: '.wb-nav span' }));
    await act(async () => {
        fireEvent.click(view.getByText('持续音', { selector: 'button' }));
        await Promise.resolve();
    });
    await act(async () => {
        fireEvent.keyDown(window, { code: 'KeyZ' });
        fireEvent.keyUp(window, { code: 'KeyZ' });
        fireEvent.click(view.getByText('测量 Z', { selector: 'button' }));
        await Promise.resolve();
    });
    const measurement = store.getState().quantum.transition;
    expect(measurement).not.toBeNull();
    expect(view.container.querySelectorAll('.piano-key.held')).toHaveLength(1);

    fireEvent.click(view.getByText('演奏模式', { selector: 'button' }));
    expect(view.container.querySelector('.workbench--perform .bloch-stage')).toBeInTheDocument();
    expect(view.getByText('退出演奏', { selector: 'button' })).toBeInTheDocument();
    expect(store.getState().quantum.transition).toBe(measurement);
    expect(view.container.querySelectorAll('.piano-key.held')).toHaveLength(1);

    fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' });
    expect(view.getByText('声音参数映射')).toBeInTheDocument();
    expect(view.getByLabelText('工程名称')).toHaveValue('演出草稿');
    expect(store.getState().quantum.transition).toBe(measurement);
    finishFrame();
    expect(view.container.querySelectorAll('.piano-key.held')).toHaveLength(1);
});

test('edits a gate in place from the circuit and cancels an unapplied change', () => {
    const store = configureStore({ reducer: { data, midi, qasm, quantum, synthesis, patching, project } });
    store.dispatch(addQubit());
    const second = store.getState().quantum.program.qubits[1].id;
    store.dispatch(addGate({ gate: 'Ry', target: 'q0', angle: Math.PI / 2 }));
    store.dispatch(addGate({ gate: 'H', target: 'q0' }));
    const gates = store.getState().quantum.program.gates;
    const view = render(<Provider store={store}><Workbench /></Provider>);
    fireEvent.click(view.getByText('量子电路', { selector: '.wb-nav span' }));
    fireEvent.click(view.getByLabelText('从电路图编辑门 1'));
    expect(view.getByLabelText('量子门角度')).toHaveValue(90);
    fireEvent.change(view.getByLabelText('量子门角度'), { target: { value: '' } });
    expect(view.getByText('应用修改', { selector: 'button' })).toBeDisabled();
    fireEvent.change(view.getByLabelText('量子门角度'), { target: { value: '180' } });
    fireEvent.change(view.getByLabelText('目标量子比特'), { target: { value: second } });
    fireEvent.click(view.getByText('应用修改', { selector: 'button' }));
    expect(store.getState().quantum.program.gates).toEqual([
        { ...gates[0], target: second, angle: Math.PI }, gates[1],
    ]);
    fireEvent.click(view.getByLabelText('编辑门 1'));
    fireEvent.change(view.getByLabelText('量子门'), { target: { value: 'X' } });
    fireEvent.click(view.getByText('取消修改', { selector: 'button' }));
    expect(store.getState().quantum.program.gates[0].gate).toBe('Ry');
});

test('filters mappings by the selected qubit and reverses only the range of the chosen parameter', () => {
    const store = configureStore({ reducer: { data, midi, qasm, quantum, synthesis, patching, project } });
    store.dispatch(addQubit());
    const second = store.getState().quantum.program.qubits[1].id;
    const view = render(<Provider store={store}><Workbench /></Provider>);
    const amp = () => store.getState().synthesis.params.xParams.find(param => param.id === 'amp')!.values;
    const before = [...amp()];
    fireEvent.click(view.getByText('映射', { selector: '.wb-nav span' }));
    fireEvent.change(view.getByLabelText('增益来源'), { target: { value: second + ':z' } });
    fireEvent.click(view.getByLabelText('快速选择量子比特 q1'));
    fireEvent.click(view.getByText('仅当前球', { selector: 'button' }));
    expect(view.queryByLabelText('音符来源')).not.toBeInTheDocument();
    expect(view.getByLabelText('增益来源读数')).toHaveAttribute('value', '1');
    fireEvent.click(view.getByLabelText('反转增益范围'));
    expect(amp()).toEqual([before[1], before[0]]);
    expect(store.getState().patching).toContainEqual({ param: 'amp', qubit: second, component: 'z' });
    fireEvent.click(view.getByText('仅当前球', { selector: 'button' }));
    expect(view.getByLabelText('音符来源')).toBeInTheDocument();
});
