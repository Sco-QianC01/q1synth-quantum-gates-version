import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

export default function BlochView({ vector, label, onRotate }) {
    const host = useRef(null);
    const sceneRef = useRef(null);
    const drag = useRef(null);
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
        const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 20);
        camera.position.set(2.2, 1.2, 2.9);
        camera.lookAt(0, 0, 0);
        const geometry = new THREE.SphereGeometry(1, 32, 16);
        const sphere = new THREE.LineSegments(
            new THREE.WireframeGeometry(geometry),
            new THREE.LineBasicMaterial({ color: 0x666c70, transparent: true, opacity: 0.23 }),
        );
        geometry.dispose();
        scene.add(sphere);
        const colors = [0xfa786d, 0x63c9b3, 0xa6a8ff];
        const directions = [
            new THREE.Vector3(1.25, 0, 0), new THREE.Vector3(0, 0, -1.25), new THREE.Vector3(0, 1.25, 0),
        ];
        directions.forEach((direction, index) => {
            const line = new THREE.BufferGeometry().setFromPoints([direction.clone().negate(), direction]);
            scene.add(new THREE.Line(line, new THREE.LineBasicMaterial({ color: colors[index], opacity: 0.65, transparent: true })));
        });
        const point = new THREE.Mesh(new THREE.SphereGeometry(0.045, 16, 12), new THREE.MeshBasicMaterial({ color: 0xf5e9d4 }));
        const arrow = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(), 1, 0xf5e9d4, 0.1, 0.05);
        scene.add(arrow, point);
        const render = () => renderer.render(scene, camera);
        const resize = () => {
            const width = Math.max(element.clientWidth, 1);
            const height = Math.max(element.clientHeight, 1);
            renderer.setSize(width, height);
            camera.aspect = width / height;
            camera.updateProjectionMatrix();
            render();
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
        <span className="bloch-north">|0⟩</span><span className="bloch-south">|1⟩</span>
        {failed && <p role="status">三维显示不可用</p>}
    </div>;
}
