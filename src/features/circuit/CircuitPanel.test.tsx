import React from 'react';
import { fireEvent, render } from '@testing-library/react';
import CircuitPanel from './CircuitPanel';
import { QuantumProgram } from '../../quantum/engine';

const program: QuantumProgram = {
    qubits: [{ id: 'a', theta: 0, phi: 0, lambda: 0 }, { id: 'b', theta: 0, phi: 0, lambda: 0 }],
    gates: [{ id: 'h', gate: 'H', target: 'a' }],
};
const props = () => ({ program, onAddQubit: jest.fn(), onRemoveQubit: jest.fn(), onSetAngle: jest.fn(), onAddGate: jest.fn(), onRemoveGate: jest.fn(), onMoveGate: jest.fn(), onApplyMeasurement: jest.fn(), canApplyMeasurement: true });

test('converts degrees and adds a controlled or rotation gate with valid operands', () => {
    const callbacks = props();
    const view = render(<CircuitPanel {...callbacks} />);
    fireEvent.change(view.getByLabelText('q0 theta 角度'), { target: { value: '180' } });
    expect(callbacks.onSetAngle).toHaveBeenCalledWith('a', 'theta', Math.PI);
    fireEvent.change(view.getByLabelText('门类型'), { target: { value: 'CX' } });
    fireEvent.click(view.getByLabelText('添加门'));
    expect(callbacks.onAddGate).toHaveBeenCalledWith({ gate: 'CX', target: 'a', control: 'b' });
    fireEvent.change(view.getByLabelText('门类型'), { target: { value: 'Rx' } });
    fireEvent.change(view.getByLabelText('旋转角度'), { target: { value: '' } });
    expect(view.getByLabelText('添加门')).toBeDisabled();
    fireEvent.change(view.getByLabelText('旋转角度'), { target: { value: '180' } });
    fireEvent.click(view.getByLabelText('添加门'));
    expect(callbacks.onAddGate).toHaveBeenLastCalledWith({ gate: 'Rx', target: 'a', angle: Math.PI });
});

test('confirms removal of qubits with related gates and supports gate ordering', () => {
    const callbacks = props();
    const confirm = jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    const view = render(<CircuitPanel {...callbacks} />);
    fireEvent.click(view.getByLabelText('删除 q0'));
    expect(callbacks.onRemoveQubit).not.toHaveBeenCalled();
    fireEvent.click(view.getByLabelText('删除 q0'));
    expect(callbacks.onRemoveQubit).toHaveBeenCalledWith('a');
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(view.getByLabelText('上移门 1')).toBeDisabled();
    fireEvent.click(view.getByLabelText('删除门 1'));
    expect(callbacks.onRemoveGate).toHaveBeenCalledWith('h');
    confirm.mockRestore();
});

test('runs, measures, and discards stale output when the program changes', () => {
    const callbacks = props();
    const view = render(<CircuitPanel {...callbacks} />);
    fireEvent.click(view.getByLabelText('运行电路'));
    expect(view.getByLabelText('运行概率')).toHaveTextContent('50.00%');
    fireEvent.click(view.getByLabelText('测量电路'));
    expect(view.getByLabelText('测量结果')).toHaveTextContent('q0:');
    view.rerender(<CircuitPanel {...callbacks} program={{ ...program, gates: [] }} />);
    expect(view.queryByLabelText('测量结果')).toBeNull();
    expect(view.getByText('未保存 · 单声部试连')).toBeInTheDocument();
});

test('sends the selected measured bit to the existing voice only when requested', () => {
    const callbacks = props();
    const deterministic = { ...program, gates: [{ id: 'x', gate: 'X' as const, target: 'b' }] };
    const view = render(<CircuitPanel {...callbacks} program={deterministic} />);
    fireEvent.click(view.getByLabelText('测量电路'));
    expect(callbacks.onApplyMeasurement).not.toHaveBeenCalled();
    fireEvent.change(view.getByLabelText('发送量子位'), { target: { value: 'b' } });
    fireEvent.click(view.getByRole('button', { name: '发送至单声部' }));
    expect(callbacks.onApplyMeasurement).toHaveBeenCalledWith(1);
    view.rerender(<CircuitPanel {...callbacks} program={deterministic} canApplyMeasurement={false} />);
    expect(view.getByRole('button', { name: '发送至单声部' })).toBeDisabled();
});

test('shows engine errors and prevents invalid controlled gates', () => {
    const view = render(<CircuitPanel {...props()} program={{ qubits: [program.qubits[0]], gates: [{ id: 'bad', gate: 'CX', target: 'a', control: 'a' }] }} />);
    fireEvent.click(view.getByLabelText('运行电路'));
    expect(view.getByRole('alert')).toHaveTextContent('Invalid quantum program');
    fireEvent.change(view.getByLabelText('门类型'), { target: { value: 'CX' } });
    expect(view.getByLabelText('添加门')).toBeDisabled();
});
