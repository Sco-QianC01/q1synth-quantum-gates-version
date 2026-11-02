import React from 'react';

export default class CircuitBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
    state = { failed: false };

    static getDerivedStateFromError() {
        return { failed: true };
    }

    render() {
        return this.state.failed ? <p role="alert">电路加载失败。</p> : this.props.children;
    }
}
