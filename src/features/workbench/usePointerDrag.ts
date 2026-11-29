import { MouseEvent, PointerEvent, useEffect, useRef, useState } from 'react';

interface Gesture<Item> {
    item: Item;
    pointer: number;
    originX: number;
    originY: number;
    startX: number;
    startY: number;
    dragging: boolean;
}

export function usePointerDrag<Item, Drop>(
    hitTest: (item: Item, x: number, y: number) => Drop | null,
    onDrop: (item: Item, target: Drop) => void,
    scrollAt: (item: Item, x: number, y: number) => boolean,
) {
    const gesture = useRef<Gesture<Item> | null>(null);
    const suppressClick = useRef(false);
    const frame = useRef(0);
    const [preview, setPreview] = useState<(Gesture<Item> & { x: number; y: number; target: Drop | null }) | null>(null);
    useEffect(() => () => cancelAnimationFrame(frame.current), []);

    const start = (event: PointerEvent<Element>, item: Item, origin?: { x: number; y: number }) => {
        if (!event.isPrimary || event.button !== 0 || gesture.current) return;
        const box = event.currentTarget.getBoundingClientRect();
        event.currentTarget.setPointerCapture(event.pointerId);
        gesture.current = {
            item, pointer: event.pointerId, originX: origin?.x ?? box.x + box.width / 2,
            originY: origin?.y ?? box.y + box.height / 2,
            startX: event.clientX, startY: event.clientY, dragging: false,
        };
    };
    const move = (event: PointerEvent) => {
        const current = gesture.current;
        if (!current || current.pointer !== event.pointerId) return;
        const { clientX: x, clientY: y } = event;
        if (!current.dragging && Math.hypot(x - current.startX, y - current.startY) < 6) return;
        current.dragging = true;
        const show = () => setPreview({ ...current, x, y, target: hitTest(current.item, x, y) });
        const scroll = () => {
            if (!scrollAt(current.item, x, y)) return;
            show();
            frame.current = requestAnimationFrame(scroll);
        };
        cancelAnimationFrame(frame.current);
        show();
        frame.current = requestAnimationFrame(scroll);
    };
    const cancel = () => {
        if (gesture.current?.dragging) suppressClick.current = true;
        cancelAnimationFrame(frame.current);
        gesture.current = null;
        setPreview(null);
    };
    const clearPointer = (event: PointerEvent) => {
        if (event.pointerId === gesture.current?.pointer) cancel();
    };
    const end = (event: PointerEvent) => {
        const current = gesture.current;
        if (!current || current.pointer !== event.pointerId) return;
        cancel();
        if (current.dragging) {
            const target = hitTest(current.item, event.clientX, event.clientY);
            if (target) onDrop(current.item, target);
        }
    };

    return {
        start, preview, cancel,
        handlers: {
            onPointerDownCapture: () => { suppressClick.current = false; },
            onPointerMove: move, onPointerUp: end, onPointerCancel: clearPointer, onLostPointerCapture: clearPointer,
            onClickCapture: (event: MouseEvent) => {
                if (event.detail === 0 || !suppressClick.current) return;
                suppressClick.current = false;
                event.preventDefault();
                event.stopPropagation();
            },
        },
    };
}
