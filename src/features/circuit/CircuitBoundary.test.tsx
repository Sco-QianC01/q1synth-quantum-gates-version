import React from 'react';
import { render } from '@testing-library/react';
import CircuitBoundary from './CircuitBoundary';

test('contains circuit loading errors without unmounting the rest of the app', () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    const Broken = (): JSX.Element => { throw new Error('failed to load'); };
    const view = render(<><span>原有音源</span><CircuitBoundary><Broken /></CircuitBoundary></>);
    expect(view.getByText('原有音源')).toBeInTheDocument();
    expect(view.getByRole('alert')).toHaveTextContent('电路加载失败');
    log.mockRestore();
});
