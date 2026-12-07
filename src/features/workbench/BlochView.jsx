import React, { useLayoutEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { blochCameraPosition, directionThreshold, getOutputAngles, identityRotation } from '../../quantum/rotation';

export default function BlochView({ vector, rotation = identityRotation, label, disabled = false, onRotate, onPhase }) {
    const host = useRef(null);
    const stage = useRef(null);
    const north = useRef(null);
    const south = useRef(null);
    const sceneRef = useRef(null);
    const latest = useRef({ disabled, onRotate, onPhase });
    latest.current = { disabled, onRotate, onPhase };
    const [failed, setFailed] = useState(false);

    useLayoutEffect(() => {
        const element = host.current;
        let renderer;
        try {
            renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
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
        const gridVertices = [];
        const addCircle = points => points.forEach((point, i) => {
            const end = points[(i + 1) % points.length];
            gridVertices.push(point.x, point.y, point.z, end.x, end.y, end.z);
        });
        for (let i = 1; i < 12; i++) {
            const theta = i * Math.PI / 12;
            const points = circle.map(point => point.clone().multiplyScalar(Math.sin(theta)).setY(Math.cos(theta)));
            addCircle(points);
        }
        for (let i = 0; i < 12; i++) {
            const phi = i * Math.PI / 12;
            const points = circle.map(point => new THREE.Vector3(point.x * Math.cos(phi), point.z, point.x * Math.sin(phi)));
            addCircle(points);
        }
        const gridGeometry = new THREE.BufferGeometry();
        gridGeometry.setAttribute('position', new THREE.Float32BufferAttribute(gridVertices, 3));
        grid.add(new THREE.LineSegments(gridGeometry, gridMaterial));
        const colors = [0xff887b, 0x66d1bb, 0xe67db7];
        const directions = [
            new THREE.Vector3(1.17, 0, 0), new THREE.Vector3(0, 0, -1.17), new THREE.Vector3(0, 1.17, 0),
        ];
        directions.forEach((direction, index) => scene.add(new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([direction.clone().negate(), direction]),
            new THREE.LineBasicMaterial({ color: colors[index], opacity: 0.25, transparent: true }),
        )));
        const point = new THREE.Mesh(new THREE.SphereGeometry(0.025, 16, 12), new THREE.MeshBasicMaterial({ color: 0xfffaf0 }));
        const ringGeometry = new THREE.TorusGeometry(1, 0.008, 8, 128);
        const meridian = new THREE.Mesh(ringGeometry, new THREE.MeshBasicMaterial({ color: 0xff695a }));
        const latitude = new THREE.Mesh(ringGeometry, new THREE.MeshBasicMaterial({ color: 0xffa552 }));
        latitude.rotation.x = Math.PI / 2;
        const halo = new THREE.Mesh(
            new THREE.TorusGeometry(0.063, 0.01, 6, 40),
            new THREE.MeshBasicMaterial({ color: 0x9ce4d4, transparent: true, opacity: 0.85, depthTest: false }),
        );
        halo.quaternion.copy(camera.quaternion);
        halo.renderOrder = 2;
        halo.visible = false;
        scene.add(meridian, latitude, point, halo);

        const canvas = renderer.domElement;
        const axis = new THREE.Vector3();
        const delta = new THREE.Quaternion();
        const pendingRotation = new THREE.Quaternion();
        let drag = null;
        let frame = 0;
        let drawing = false;
        let disposed = false;
        let hasPendingRotation = false;
        let phaseDelta = 0;
        const render = () => renderer.render(scene, camera);
        const commitRotation = () => {
            if (phaseDelta) {
                if (!latest.current.disabled) latest.current.onPhase?.(phaseDelta);
                phaseDelta = 0;
            }
            if (!hasPendingRotation) return;
            const { x, y, z, w } = pendingRotation;
            pendingRotation.identity();
            hasPendingRotation = false;
            if (!latest.current.disabled) latest.current.onRotate?.([x, -z, y, w]);
        };
        const tick = () => {
            frame = 0;
            if (disposed) return;
            drawing = true;
            commitRotation();
            render();
            drawing = false;
        };
        const schedule = () => {
            if (!disposed && !drawing && !frame) frame = requestAnimationFrame(tick);
        };
        const start = event => {
            if (drag || latest.current.disabled || event.button !== 0) return;
            canvas.setPointerCapture(event.pointerId);
            const size = Math.max(1, Math.min(element.clientWidth, element.clientHeight));
            drag = { id: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp, size };
            halo.visible = true;
            stage.current?.setAttribute('data-dragging', 'true');
            schedule();
        };
        const move = event => {
            if (drag?.id !== event.pointerId || latest.current.disabled) return;
            const x = event.clientX - drag.x;
            const y = event.clientY - drag.y;
            const elapsed = THREE.MathUtils.clamp(event.timeStamp - drag.time, 1, 40);
            drag.x = event.clientX;
            drag.y = event.clientY;
            drag.time = event.timeStamp;
            if (!x && !y) return;
            if (event.shiftKey && latest.current.onPhase) {
                phaseDelta += x * 2 * Math.PI / drag.size;
                return;
            }
            const travel = Math.hypot(x, y) / drag.size;
            // Vary the gain without filtering direction, so each reversal takes effect on its first sample.
            const speed = THREE.MathUtils.smoothstep(travel * 1000 / elapsed, 0.20, 1.1);
            const gain = (event.altKey || event.shiftKey) ? 0.22 : THREE.MathUtils.lerp(0.65, 1.25, speed);
            axis.set(y, x, 0).normalize().applyQuaternion(camera.quaternion);
            delta.setFromAxisAngle(axis, travel * 2.6 * gain);
            pendingRotation.premultiply(delta).normalize();
            hasPendingRotation = true;
        };
        const pointerMove = event => {
            if (drag?.id !== event.pointerId) return;
            const samples = event.getCoalescedEvents?.();
            if (samples?.length) samples.forEach(move);
            else move(event);
            if (hasPendingRotation || phaseDelta) schedule();
        };
        const finish = () => {
            if (!drag) return;
            const { id } = drag;
            drag = null;
            halo.visible = !point.visible;
            stage.current?.removeAttribute('data-dragging');
            if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
            schedule();
        };
        const stop = event => {
            if (drag?.id !== event.pointerId) return;
            move(event);
            finish();
            commitRotation();
        };
        const cancel = () => {
            phaseDelta = 0;
            finish();
            pendingRotation.identity();
            hasPendingRotation = false;
        };
        const pointerCancel = event => {
            if (drag?.id === event.pointerId) cancel();
        };
        canvas.addEventListener('pointerdown', start);
        canvas.addEventListener('pointermove', pointerMove);
        canvas.addEventListener('pointerup', stop);
        canvas.addEventListener('pointercancel', pointerCancel);
        canvas.addEventListener('lostpointercapture', pointerCancel);
        window.addEventListener('blur', cancel);
        const resize = () => {
            if (disposed) return;
            const width = Math.max(element.clientWidth, 1), height = Math.max(element.clientHeight, 1);
            renderer.setSize(width, height, false);
            const aspect = width / height;
            camera.left = -1.3 * Math.max(aspect, 1);
            camera.right = -camera.left;
            camera.top = 1.3 * Math.max(1 / aspect, 1);
            camera.bottom = -camera.top;
            camera.updateProjectionMatrix();
            [north.current, south.current].forEach((target, i) => {
                if (!target) return;
                const projected = new THREE.Vector3(0, i === 0 ? 1.15 : -1.15, 0).project(camera);
                target.style.left = `${(projected.x + 1) * 50}%`;
                target.style.top = `${(1 - projected.y) * 50}%`;
            });
            render();
        };
        sceneRef.current = { camera, point, meridian, latitude, halo, schedule, cancel };
        const observer = new ResizeObserver(resize);
        observer.observe(element);
        resize();
        return () => {
            disposed = true;
            cancelAnimationFrame(frame);
            observer.disconnect();
            canvas.removeEventListener('pointerdown', start);
            canvas.removeEventListener('pointermove', pointerMove);
            canvas.removeEventListener('pointerup', stop);
            canvas.removeEventListener('pointercancel', pointerCancel);
            canvas.removeEventListener('lostpointercapture', pointerCancel);
            window.removeEventListener('blur', cancel);
            sceneRef.current = null;
            const geometries = new Set();
            const materials = new Set();
            scene.traverse(object => {
                if (object.geometry) geometries.add(object.geometry);
                (Array.isArray(object.material) ? object.material : [object.material]).filter(Boolean).forEach(material => materials.add(material));
            });
            geometries.forEach(geometry => geometry.dispose());
            materials.forEach(material => material.dispose());
            renderer.dispose();
            renderer.domElement.remove();
        };
    }, []);

    const { x, y, z, radius } = vector;
    const [qx, qy, qz, qw] = rotation;
    const mixed = radius < directionThreshold;
    useLayoutEffect(() => {
        const view = sceneRef.current;
        if (!view) return;
        const position = new THREE.Vector3(x, z, -y);
        const { theta, phi } = getOutputAngles({ x, y, z, radius }, [qx, qy, qz, qw]);
        const latitudeRadius = Math.sin(theta);
        view.meridian.rotation.y = phi;
        view.latitude.position.y = Math.cos(theta);
        view.latitude.scale.set(latitudeRadius, latitudeRadius, 1);
        view.latitude.visible = latitudeRadius > directionThreshold;
        view.point.position.copy(position);
        view.point.visible = !mixed;
        if (mixed) {
            view.halo.position.set(0, 1, 0).applyQuaternion(new THREE.Quaternion(qx, qz, -qy, qw));
        } else view.halo.position.copy(position);
        view.halo.visible = mixed || Boolean(stage.current?.hasAttribute('data-dragging'));
        if (disabled) view.cancel();
        view.schedule();
    }, [x, y, z, radius, mixed, qx, qy, qz, qw, disabled]);

    return <div ref={stage} className="bloch-stage" role="group" aria-roledescription="三维旋转控制" tabIndex={0} aria-disabled={disabled}
        title={mixed ? '完全混合态，空环显示旋转方向' : undefined}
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
