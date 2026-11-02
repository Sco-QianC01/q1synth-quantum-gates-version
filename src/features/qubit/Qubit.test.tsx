import React from 'react';
import { act, render } from '@testing-library/react';
import { Qubit } from './Qubit';

jest.mock('react-p5-wrapper', () => ({
    ReactP5Wrapper: ({ size }: { size: number }) => <span data-testid="canvas-size">{size}</span>,
}));
jest.mock('../../app/hooks', () => ({
    useAppDispatch: () => jest.fn(),
    useAppSelector: (selector: Function) => selector(),
}));
jest.mock('../../data/dataSlice', () => ({ getMode: () => 'simple' }));
jest.mock('../../qasm/qasmSlice', () => ({ getIsCollapsing: () => false }));
jest.mock('../../synthesis/synthesisSlice', () => ({
    getQubit: () => ({ x: 0, y: 0, z: 0 }),
    setQubit: (value: unknown) => ({ type: 'setQubit', payload: value }),
}));
jest.mock('../dataStream/DataStream', () => ({ DataStream: () => null }));

test('updates the canvas size when the viewport changes', () => {
    const originalWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    const view = render(<Qubit size={350} />);
    expect(view.getByTestId('canvas-size')).toHaveTextContent('290');
    act(() => {
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1440 });
        window.dispatchEvent(new Event('resize'));
    });
    expect(view.getByTestId('canvas-size')).toHaveTextContent('350');
    view.unmount();
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalWidth });
});
