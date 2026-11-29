import React, { useEffect, useState } from 'react';
import type { Route, Routes } from '../../patching/patchingSlice';

export const cableColors = ['#72ddc5', '#f4bd79', '#cfacf7', '#7ebcf3', '#f293ad', '#bdd67d'];

type Point = { x: number; y: number };
type Cable = { route: Route; path: string; color: string; origin: Point; visible: boolean };
type BrowserWithResizeObserver = Window & {
    ResizeObserver?: new (callback: () => void) => { observe(element: Element): void; disconnect(): void };
};

function curve(from: Point, to: Point, laneX: number, laneY: number) {
    const across = Math.sign(laneX - from.x);
    const down = Math.sign(to.y - laneY);
    const into = Math.sign(to.x - laneX);
    const r = Math.min(9, (from.y - laneY) / 2, Math.abs(laneX - from.x) / 3,
        Math.abs(to.y - laneY) / 3, Math.abs(to.x - laneX));
    return `M ${from.x} ${from.y} V ${laneY + r} Q ${from.x} ${laneY} ${from.x + across * r} ${laneY}
        H ${laneX - across * r} Q ${laneX} ${laneY} ${laneX} ${laneY + down * r}
        V ${to.y - down * r} Q ${laneX} ${to.y} ${laneX + into * r} ${to.y} H ${to.x}`;
}

interface Props {
    board: React.RefObject<HTMLDivElement>;
    routes: Routes;
    layoutKey: string;
    selected?: string;
    lifted?: string;
    onGrab: (event: React.PointerEvent<SVGPathElement>, route: Route, origin: Point) => void;
    onSelect: (route: Route) => void;
}

export default function PatchCables({ board, routes, layoutKey, selected, lifted, onGrab, onSelect }: Props) {
    const [cables, setCables] = useState<Cable[]>([]);
    useEffect(() => {
        const view = board.current;
        const sidebar = view?.querySelector('.performance-side');
        const grid = view?.querySelector('.bloch-grid');
        const tools = sidebar?.querySelector('.performance-patch-tools');
        const rows = sidebar?.querySelector('.route-table');
        if (!view || !grid || !sidebar || !tools || !rows) return;
        const ports = Array.from(view.querySelectorAll<HTMLElement>('[data-cable-wire]'));
        const jacks = Array.from(view.querySelectorAll<HTMLElement>('[data-cable-input]'));
        let frame = 0;
        const measure = () => {
            frame = 0;
            const viewBox = view.getBoundingClientRect();
            const gridBox = grid.getBoundingClientRect();
            const sideBox = sidebar.getBoundingClientRect();
            const toolsBottom = tools.getBoundingClientRect().bottom;
            const stacked = sideBox.top >= gridBox.bottom - 1;
            const floor = Math.max(gridBox.top - viewBox.top + 2, 0);
            const next = routes.flatMap((route, lane): Cable[] => {
                const port = ports.find(element =>
                    element.dataset.outputQubit === route.qubit && element.dataset.component === route.component);
                const jack = jacks.find(element => element.dataset.cableInput === route.param);
                if (!port || !jack) return [];
                const source = port.getBoundingClientRect();
                const target = jack.getBoundingClientRect();
                const sourceY = source.top + source.height / 2;
                const targetY = target.top + target.height / 2;
                if (!source.width || !target.width) return [];
                const visible = sourceY >= gridBox.top && sourceY <= gridBox.bottom &&
                    targetY >= toolsBottom && targetY <= sideBox.bottom;
                const origin = { x: source.left + source.width / 2, y: sourceY };
                const from = { x: origin.x - viewBox.left, y: origin.y - viewBox.top };
                const to = { x: target.left + target.width / 2 - viewBox.left, y: targetY - viewBox.top };
                const cardTop = port.closest('.bloch-overview-item')!.getBoundingClientRect().top - viewBox.top;
                const step = lane % 8;
                const laneX = stacked ? viewBox.width - 3 - step * 2 : sideBox.right - viewBox.left + step * 2;
                const laneY = Math.max(floor, cardTop - 4 - step * 2.5);
                const color = cableColors[Number(port.dataset.cableWire)];
                return [{ route, origin, color, visible, path: curve(from, to, laneX, laneY) }];
            });
            setCables(next);
        };
        const schedule = () => {
            if (!frame) frame = requestAnimationFrame(measure);
        };
        const Observer = (window as BrowserWithResizeObserver).ResizeObserver;
        const observer = Observer && new Observer(schedule);
        [view, grid, sidebar, rows, tools].forEach(element => observer?.observe(element));
        window.addEventListener('scroll', schedule, true);
        window.addEventListener('resize', schedule);
        measure();
        return () => {
            observer?.disconnect();
            cancelAnimationFrame(frame);
            window.removeEventListener('scroll', schedule, true);
            window.removeEventListener('resize', schedule);
        };
    }, [board, routes, layoutKey]);

    const ordered = [...cables.filter(cable => cable.route.param !== selected), ...cables.filter(cable => cable.route.param === selected)];
    return <svg className="performance-cables" aria-hidden="true" width="100%" height="100%">
        {ordered.map(({ route, path, color, origin, visible }) => <g key={route.param} style={{ color }}
            data-occluded={!visible || undefined}
            data-selected={route.param === selected || undefined}
            data-dimmed={selected && route.param !== selected ? true : undefined}
            data-lifted={route.param === lifted || undefined}>
            <path className="performance-cable-shadow" d={path} />
            <path className="performance-cable-line" d={path} />
            <path className="performance-cable-hit" d={path} data-cable-param={route.param}
                data-cable-qubit={route.qubit} data-cable-component={route.component}
                onPointerDown={event => onGrab(event, route, origin)} onClick={() => onSelect(route)} />
        </g>)}
    </svg>;
}
