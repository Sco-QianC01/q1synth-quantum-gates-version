import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

export default function BlochView({ vector, label, onRotate }) {
    const host = useRef(null);
    const sceneRef = useRef(null);
    const drag = useRef(null);
    const north = useRef(null);
    const south = useRef(null);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        const element = host.current;
        let renderer;
        try {
            renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
        } catch {
            setFailed(true);
            return;
        }
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        element.appendChild(renderer.domElement);
        const scene = new THREE.Scene();
        const camera = new THREE.OrthographicCamera(-1.3, 1.3, 1.3, -1.3, 0.1, 20);
        camera.position.set(2.2, 1.2, 3.8);
        camera.lookAt(0, 0, 0);
        const gridMaterial = new THREE.LineBasicMaterial({ color: 0xb6bdb9, transparent: true, opacity: 0.25 });
        const circlePoints = Array.from({ length: 128 }, (_, i) => {
            const angle = i * Math.PI / 64;
            return new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
        });
        for (let i = 1; i < 12; i++) {
            const theta = i * Math.PI / 12;
            const points = circlePoints.map(point => point.clone().multiplyScalar(Math.sin(theta)).setY(Math.cos(theta)));
            scene.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), gridMaterial));
        }
        for (let i = 0; i < 12; i++) {
            const phi = i * Math.PI / 12;
            const points = circlePoints.map(point => new THREE.Vector3(point.x * Math.cos(phi), point.z, point.x * Math.sin(phi)));
            scene.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), gridMaterial));
        }
        const colors = [0xff887b, 0x66d1bb, 0xe67db7];
        // The three great circles are the yz, xz and xy coordinate planes.
        colors.forEach((color, index) => {
            const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.006, 6, 128), new THREE.MeshBasicMaterial({ color }));
            if (index === 0) ring.rotation.y = Math.PI / 2;
            if (index === 2) ring.rotation.x = Math.PI / 2;
            scene.add(ring);
        });
        const directions = [
            new THREE.Vector3(1.25, 0, 0), new THREE.Vector3(0, 0, -1.25), new THREE.Vector3(0, 1.25, 0),
        ];
        directions.forEach((direction, index) => {
            const line = new THREE.BufferGeometry().setFromPoints([direction.clone().negate(), direction]);
            scene.add(new THREE.Line(line, new THREE.LineBasicMaterial({ color: colors[index], opacity: 0.4, transparent: true })));
        });
        const point = new THREE.Mesh(new THREE.SphereGeometry(0.028, 16, 12), new THREE.MeshBasicMaterial({ color: 0xfffaf0 }));
        const arrow = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(), 1, 0xfffaf0, 0.1, 0.05);
        scene.add(arrow, point);
        const render = () => renderer.render(scene, camera);
        const resize = () => {
            const width = Math.max(element.clientWidth, 1);
            const height = Math.max(element.clientHeight, 1);
            renderer.setSize(width, height);
            const aspect = width / height;
            camera.left = -1.3 * Math.max(aspect, 1);
            camera.right = -camera.left;
            camera.top = 1.3 * Math.max(1 / aspect, 1);
            camera.bottom = -camera.top;
            camera.updateProjectionMatrix();
            render();
            [north.current, south.current].forEach((label, i) => {
                if (!label) return;
                const projected = new THREE.Vector3(0, i === 0 ? 1.15 : -1.15, 0).project(camera);
                label.style.left = `${(projected.x + 1) * 50}%`;
                label.style.top = `${(1 - projected.y) * 50}%`;
            });
        };
        sceneRef.current = { point, arrow, render };
        const observer = new ResizeObserver(resize);
        observer.observe(element);
        resize();
        return () => {
            observer.disconnect();
            sceneRef.current = null;
            scene.traverse(object => {
                object.geometry?.dispose();
                if (Array.isArray(object.material)) object.material.forEach(material => material.dispose());
                else object.material?.dispose();
            });
            renderer.dispose();
            renderer.domElement.remove();
        };
    }, []);
    useEffect(() => {
        if (!sceneRef.current) return;
        const { point, arrow, render } = sceneRef.current;
        // Quantum z is vertical; quantum y points into the scene.
        const position = new THREE.Vector3(vector.x, vector.z, -vector.y);
        point.position.copy(position);
        const radius = position.length();
        arrow.visible = radius > 0.00001;
        if (arrow.visible) {
            arrow.setDirection(position.clone().normalize());
            arrow.setLength(radius, Math.min(0.1, radius / 3), Math.min(0.05, radius / 6));
        }
        render();
    }, [vector]);
    return <div className="bloch-stage" role="img" aria-label={`${label} 布洛赫向量 x ${vector.x.toFixed(3)} y ${vector.y.toFixed(3)} z ${vector.z.toFixed(3)} r ${vector.radius.toFixed(3)}`}
        onPointerDown={event => { drag.current = { x: event.clientX, y: event.clientY }; event.currentTarget.setPointerCapture(event.pointerId); }}
        onPointerMove={event => {
            if (!drag.current) return;
            const width = Math.max(event.currentTarget.clientWidth, 1);
            const height = Math.max(event.currentTarget.clientHeight, 1);
            onRotate?.((event.clientY - drag.current.y) * Math.PI / height, (event.clientX - drag.current.x) * 2 * Math.PI / width);
            drag.current = { x: event.clientX, y: event.clientY };
        }}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
        onLostPointerCapture={() => { drag.current = null; }}>
        <div ref={host} className="bloch-canvas" />
        <span ref={north} className="bloch-north">|0⟩</span><span ref={south} className="bloch-south">|1⟩</span>
        {failed && <p role="status">三维显示不可用</p>}
    </div>;
}
