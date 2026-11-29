import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { TrackballControls } from 'three/examples/jsm/controls/TrackballControls';
import { blochCameraPosition, identityRotation } from '../../quantum/rotation';

export default function BlochView({ vector, rotation = identityRotation, label, disabled = false, onRotate }) {
    const host = useRef(null);
    const stage = useRef(null);
    const north = useRef(null);
    const south = useRef(null);
    const sceneRef = useRef(null);
    const latest = useRef({ vector, rotation, disabled, onRotate });
    latest.current = { vector, rotation, disabled, onRotate };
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
        camera.position.set(...blochCameraPosition);
        camera.lookAt(0, 0, 0);
        camera.updateMatrixWorld();
        const grid = new THREE.Group();
        scene.add(grid);
        const gridMaterial = new THREE.LineBasicMaterial({
            color: 0xc1c5c2, transparent: true, opacity: 0.48, depthWrite: false,
        });
        gridMaterial.onBeforeCompile = shader => {
            shader.vertexShader = `varying float facing;\n${shader.vertexShader}`.replace(
                '#include <begin_vertex>',
                '#include <begin_vertex>\nfacing = normalize(mat3(modelViewMatrix) * position).z;',
            );
            shader.fragmentShader = `varying float facing;\n${shader.fragmentShader}`.replace(
                'gl_FragColor = vec4( outgoingLight, diffuseColor.a );',
                'gl_FragColor = vec4(outgoingLight, diffuseColor.a * mix(0.17, 1.0, smoothstep(-0.1, 0.35, facing)));',
            );
        };
        const circle = Array.from({ length: 128 }, (_, i) => {
            const angle = i * Math.PI / 64;
            return new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
        });
        for (let i = 1; i < 12; i++) {
            const theta = i * Math.PI / 12;
            const points = circle.map(point => point.clone().multiplyScalar(Math.sin(theta)).setY(Math.cos(theta)));
            grid.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), gridMaterial));
        }
        for (let i = 0; i < 12; i++) {
            const phi = i * Math.PI / 12;
            const points = circle.map(point => new THREE.Vector3(point.x * Math.cos(phi), point.z, point.x * Math.sin(phi)));
            grid.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), gridMaterial));
        }
        const colors = [0xff887b, 0x66d1bb, 0xe67db7];
        colors.forEach((color, index) => {
            const ring = new THREE.Mesh(
                new THREE.TorusGeometry(1, 0.004, 6, 128),
                new THREE.MeshBasicMaterial({ color, transparent: true, opacity: index === 1 ? 0.45 : 0.8 }),
            );
            if (index === 0) ring.rotation.y = Math.PI / 2;
            if (index === 2) ring.rotation.x = Math.PI / 2;
            grid.add(ring);
        });
        const directions = [
            new THREE.Vector3(1.17, 0, 0), new THREE.Vector3(0, 0, -1.17), new THREE.Vector3(0, 1.17, 0),
        ];
        directions.forEach((direction, index) => scene.add(new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([direction.clone().negate(), direction]),
            new THREE.LineBasicMaterial({ color: colors[index], opacity: 0.25, transparent: true }),
        )));
        const point = new THREE.Mesh(new THREE.SphereGeometry(0.025, 16, 12), new THREE.MeshBasicMaterial({ color: 0xfffaf0 }));
        const arrow = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(), 1, 0xfffaf0, 0.08, 0.035);
        const halo = new THREE.Mesh(
            new THREE.TorusGeometry(0.055, 0.004, 6, 40),
            new THREE.MeshBasicMaterial({ color: 0x9ce4d4, transparent: true, opacity: 0.85, depthTest: false }),
        );
        halo.quaternion.copy(camera.quaternion);
        halo.visible = false;
        scene.add(arrow, point, halo);
        const trailGeometry = new THREE.BufferGeometry();
        const trailPositions = new Float32Array(96 * 3);
        const trailColors = new Float32Array(96 * 3);
        trailGeometry.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
        trailGeometry.setAttribute('color', new THREE.BufferAttribute(trailColors, 3));
        const trail = new THREE.Line(trailGeometry, new THREE.LineBasicMaterial({
            vertexColors: true, transparent: true, opacity: 0.75, depthWrite: false,
        }));
        trailGeometry.setDrawRange(0, 0);
        scene.add(trail);
        const history = [];
        const trailColor = new THREE.Color(0xa8e1d4);
        const background = new THREE.Color(0x3b3b3b);

        // A virtual camera supplies TrackballControls' rotation; the visible camera stays fixed.
        const controlCamera = camera.clone();
        const controls = new TrackballControls(controlCamera, renderer.domElement);
        controls.enabled = !latest.current.disabled;
        controls.noZoom = true;
        controls.noPan = true;
        controls.staticMoving = true;
        controls.rotateSpeed = 1.25;
        controls.keys = [];
        let previousControl = new THREE.Quaternion();
        let frame = 0;
        let dragging = false;
        let disposed = false;
        let pendingRotation = new THREE.Quaternion();
        let hasPendingRotation = false;
        const render = () => renderer.render(scene, camera);
        const refreshBounds = () => {
            controls.handleResize();
            const size = Math.max(1, Math.min(element.clientWidth, element.clientHeight) / 1.3);
            controls.screen.left += (element.clientWidth - size) / 2;
            controls.screen.top += (element.clientHeight - size) / 2;
            controls.screen.width = size;
            controls.screen.height = size;
        };
        const tick = now => {
            frame = 0;
            if (disposed) return;
            if (dragging && controls.enabled) controls.update();
            if (hasPendingRotation && !latest.current.disabled) {
                const delta = pendingRotation;
                pendingRotation = new THREE.Quaternion();
                hasPendingRotation = false;
                latest.current.onRotate?.([delta.x, -delta.z, delta.y, delta.w]);
            }
            while (history.length && now - history[0].time > 350) history.shift();
            history.forEach((sample, i) => {
                sample.position.toArray(trailPositions, i * 3);
                const strength = Math.max(0, 1 - (now - sample.time) / 350);
                background.clone().lerp(trailColor, strength).toArray(trailColors, i * 3);
            });
            trailGeometry.setDrawRange(0, history.length);
            trailGeometry.attributes.position.needsUpdate = true;
            trailGeometry.attributes.color.needsUpdate = true;
            render();
            if ((dragging || history.length) && !frame) frame = requestAnimationFrame(tick);
        };
        const schedule = () => {
            if (!disposed && !frame) frame = requestAnimationFrame(tick);
        };
        const change = () => {
            const orientation = camera.quaternion.clone().multiply(controlCamera.quaternion.clone().invert());
            const delta = orientation.clone().multiply(previousControl.clone().invert()).normalize();
            previousControl.copy(orientation);
            if (!dragging || latest.current.disabled) return;
            if (Math.hypot(delta.x, delta.y, delta.z) < 0.00000001) return;
            // Compose all pointer samples, then commit once per display frame.
            pendingRotation.premultiply(delta).normalize();
            hasPendingRotation = true;
            schedule();
        };
        const start = () => {
            if (latest.current.disabled) return;
            dragging = true;
            halo.visible = true;
            stage.current?.setAttribute('data-dragging', 'true');
            schedule();
        };
        const stop = () => {
            if (!dragging) return;
            controls.update();
            dragging = false;
            halo.visible = false;
            stage.current?.removeAttribute('data-dragging');
            schedule();
        };
        const pointerMove = event => {
            controls.rotateSpeed = event.shiftKey ? 0.22 : 1.25;
            queueMicrotask(() => {
                if (!disposed && dragging && controls.enabled) {
                    controls.update();
                    schedule();
                }
            });
        };
        const cancel = () => {
            if (dragging) {
                element.ownerDocument.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'mouse' }));
                stop();
            }
            pendingRotation.identity();
            hasPendingRotation = false;
        };
        const suspend = () => {
            cancel();
            controls.enabled = false;
        };
        controls.addEventListener('change', change);
        controls.addEventListener('start', start);
        controls.addEventListener('end', stop);
        renderer.domElement.addEventListener('pointerdown', refreshBounds, true);
        renderer.domElement.addEventListener('touchstart', refreshBounds, true);
        renderer.domElement.addEventListener('pointermove', pointerMove);
        renderer.domElement.addEventListener('touchmove', pointerMove);
        renderer.domElement.addEventListener('pointercancel', cancel);
        window.addEventListener('blur', cancel);
        const resize = () => {
            if (disposed) return;
            const width = Math.max(element.clientWidth, 1), height = Math.max(element.clientHeight, 1);
            renderer.setSize(width, height);
            const aspect = width / height;
            camera.left = -1.3 * Math.max(aspect, 1);
            camera.right = -camera.left;
            camera.top = 1.3 * Math.max(1 / aspect, 1);
            camera.bottom = -camera.top;
            camera.updateProjectionMatrix();
            refreshBounds();
            [north.current, south.current].forEach((target, i) => {
                if (!target) return;
                const projected = new THREE.Vector3(0, i === 0 ? 1.15 : -1.15, 0).project(camera);
                target.style.left = `${(projected.x + 1) * 50}%`;
                target.style.top = `${(1 - projected.y) * 50}%`;
            });
            render();
        };
        sceneRef.current = { camera, point, arrow, grid, halo, controls, history, schedule, suspend };
        const observer = new ResizeObserver(resize);
        observer.observe(element);
        resize();
        return () => {
            disposed = true;
            cancelAnimationFrame(frame);
            observer.disconnect();
            controls.dispose();
            renderer.domElement.removeEventListener('pointerdown', refreshBounds, true);
            renderer.domElement.removeEventListener('touchstart', refreshBounds, true);
            renderer.domElement.removeEventListener('pointermove', pointerMove);
            renderer.domElement.removeEventListener('touchmove', pointerMove);
            renderer.domElement.removeEventListener('pointercancel', cancel);
            window.removeEventListener('blur', cancel);
            sceneRef.current = null;
            const materials = new Set();
            scene.traverse(object => {
                object.geometry?.dispose();
                (Array.isArray(object.material) ? object.material : [object.material]).filter(Boolean).forEach(material => materials.add(material));
            });
            materials.forEach(material => material.dispose());
            renderer.dispose();
            renderer.domElement.remove();
        };
    }, []);

    useEffect(() => {
        const view = sceneRef.current;
        if (!view) return;
        const position = new THREE.Vector3(vector.x, vector.z, -vector.y);
        if (view.point.position.distanceTo(position) > 0.00001 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            if (view.history.length >= 96) view.history.shift();
            view.history.push({ position: position.clone(), time: performance.now() });
        }
        view.point.position.copy(position);
        view.halo.position.copy(position);
        view.grid.quaternion.set(rotation[0], rotation[2], -rotation[1], rotation[3]);
        const radius = position.length();
        view.arrow.visible = radius > 0.00001;
        if (view.arrow.visible) {
            view.arrow.setDirection(position.clone().normalize());
            view.arrow.setLength(radius, Math.min(0.08, radius / 3), Math.min(0.035, radius / 6));
        }
        if (disabled) view.suspend();
        else view.controls.enabled = true;
        view.schedule();
    }, [vector, rotation, disabled]);

    return <div ref={stage} className="bloch-stage" role="group" aria-roledescription="三维旋转控制" tabIndex={0} aria-disabled={disabled}
        data-rotation={rotation.join(',')}
        aria-label={`${label} 布洛赫向量 x ${vector.x.toFixed(3)} y ${vector.y.toFixed(3)} z ${vector.z.toFixed(3)} r ${vector.radius.toFixed(3)}`}
        onKeyDown={event => {
            const view = sceneRef.current;
            if (disabled || !view || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
            event.preventDefault();
            const angle = (event.shiftKey ? 0.01 : 0.08) * (['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 1);
            const axis = new THREE.Vector3(...(event.key.includes('Left') || event.key.includes('Right') ? [0, 1, 0] : [1, 0, 0]));
            axis.applyQuaternion(view.camera.quaternion);
            const q = new THREE.Quaternion().setFromAxisAngle(axis, angle);
            onRotate?.([q.x, -q.z, q.y, q.w]);
        }}>
        <div ref={host} className="bloch-canvas" />
        <span ref={north} className="bloch-north">|0⟩</span><span ref={south} className="bloch-south">|1⟩</span>
        {failed && <p role="status">三维显示不可用</p>}
    </div>;
}
