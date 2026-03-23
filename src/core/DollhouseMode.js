import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import gsap from 'gsap';

/**
 * DollhouseMode — Interactive 3D dollhouse view.
 * Each uploaded panorama becomes a textured sphere that users can drag
 * around in 3D space to create their own spatial layout.
 *
 * Drag on ground plane (XZ), Shift+drag for vertical (Y) movement.
 * Click a sphere to fire onSphereClick callback (enter immersive view).
 */
export default class DollhouseMode {
    constructor(container) {
        this.container = container;

        // ─── Three.js core ───────────────────────────────────
        this.scene = new THREE.Scene();
        this.camera = new THREE.PerspectiveCamera(
            60,
            container.clientWidth / container.clientHeight || window.innerWidth / window.innerHeight,
            1,
            20000
        );
        this.camera.position.set(0, 2200, 3500);

        this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        this.renderer.setClearColor(0x07070d, 1);
        container.appendChild(this.renderer.domElement);

        // ─── Controls (orbit when not dragging) ──────────────
        this.controls = new OrbitControls(this.camera, this.renderer.domElement);
        this.controls.enableDamping = true;
        this.controls.dampingFactor = 0.08;
        this.controls.maxPolarAngle = Math.PI * 0.85;
        this.controls.minDistance = 800;
        this.controls.maxDistance = 12000;
        this.controls.target.set(0, 0, 0);

        // ─── State ───────────────────────────────────────────
        this.spheres = [];        // { id, name, mesh, label, position }
        this.edges = [];          // line meshes
        this.textureLoader = new THREE.TextureLoader();
        this.raycaster = new THREE.Raycaster();
        this.mouse = new THREE.Vector2();
        this.dragPlane = new THREE.Plane();
        this.intersection = new THREE.Vector3();
        this.offset = new THREE.Vector3();

        this.isDragging = false;
        this.dragTarget = null;
        this.isShiftDown = false;
        this.pointerDownTime = 0;
        this.pointerDownPos = new THREE.Vector2();
        this.visible = false;

        // Callbacks
        this.onSphereClick = null;

        // ─── Lighting ────────────────────────────────────────
        const ambient = new THREE.AmbientLight(0xffffff, 0.6);
        this.scene.add(ambient);
        const dirLight = new THREE.DirectionalLight(0xffffff, 0.4);
        dirLight.position.set(500, 2000, 1000);
        this.scene.add(dirLight);

        // ─── Grid helper (subtle) ───────────────────────────
        this.grid = new THREE.GridHelper(8000, 40, 0x1a1a2e, 0x111122);
        this.grid.material.opacity = 0.3;
        this.grid.material.transparent = true;
        this.scene.add(this.grid);

        // ─── Particle dust (ambient) ─────────────────────────
        this._createDust();

        // ─── Label container ─────────────────────────────────
        this.labelContainer = document.createElement('div');
        this.labelContainer.className = 'dollhouse-labels';
        container.appendChild(this.labelContainer);

        // ─── Help tooltip ────────────────────────────────────
        this.helpTooltip = document.createElement('div');
        this.helpTooltip.className = 'dollhouse-help';
        this.helpTooltip.innerHTML = '🖱️ Drag spheres to rearrange &nbsp;·&nbsp; Click to enter &nbsp;·&nbsp; Shift+drag for height';
        container.appendChild(this.helpTooltip);

        // ─── Events ──────────────────────────────────────────
        this._onPointerDown = this._onPointerDown.bind(this);
        this._onPointerMove = this._onPointerMove.bind(this);
        this._onPointerUp = this._onPointerUp.bind(this);
        this._onKeyDown = this._onKeyDown.bind(this);
        this._onKeyUp = this._onKeyUp.bind(this);
        this._onResize = this._onResize.bind(this);

        this.renderer.domElement.addEventListener('pointerdown', this._onPointerDown);
        this.renderer.domElement.addEventListener('pointermove', this._onPointerMove);
        this.renderer.domElement.addEventListener('pointerup', this._onPointerUp);
        document.addEventListener('keydown', this._onKeyDown);
        document.addEventListener('keyup', this._onKeyUp);
        window.addEventListener('resize', this._onResize);

        // ─── Animation loop ──────────────────────────────────
        this._animationId = null;
        this._animate = this._animate.bind(this);
    }

    // ═══════════════════════════════════════════════════
    //  PUBLIC API
    // ═══════════════════════════════════════════════════

    addSphere(id, name, blobUrl) {
        // Check if sphere with this id already exists
        if (this.spheres.find(s => s.id === id)) return;

        const radius = 350;
        const geometry = new THREE.SphereGeometry(radius, 48, 32);
        geometry.scale(-1, 1, 1); // Invert so texture is visible from OUTSIDE too

        const texture = this.textureLoader.load(blobUrl);
        texture.colorSpace = THREE.SRGBColorSpace;

        const material = new THREE.MeshBasicMaterial({
            map: texture,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.92,
        });

        const mesh = new THREE.Mesh(geometry, material);

        // Layout: arrange in a circle, new spheres go to the next slot
        const count = this.spheres.length;
        const spacing = 1200;
        let x, y, z;

        if (count === 0) {
            x = 0; y = 0; z = 0;
        } else {
            const angle = (count / Math.max(count + 1, 3)) * Math.PI * 2;
            x = Math.cos(angle) * spacing * Math.ceil((count + 1) / 6);
            z = Math.sin(angle) * spacing * Math.ceil((count + 1) / 6);
            y = 0;
        }

        mesh.position.set(x, y, z);
        mesh.userData = { id, name, type: 'dollhouse-sphere' };

        this.scene.add(mesh);

        // ── Glow ring at base ──
        const ringGeo = new THREE.RingGeometry(radius * 0.9, radius * 1.05, 64);
        const ringMat = new THREE.MeshBasicMaterial({
            color: 0xd4a853,
            transparent: true,
            opacity: 0.25,
            side: THREE.DoubleSide,
        });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(x, -radius + 5, z);
        this.scene.add(ring);

        // ── Label ──
        const label = document.createElement('div');
        label.className = 'dollhouse-label';
        label.textContent = name;
        this.labelContainer.appendChild(label);

        const sphereData = {
            id,
            name,
            mesh,
            ring,
            label,
            radius,
            position: mesh.position,
        };
        this.spheres.push(sphereData);

        // Rebuild connections
        this._rebuildEdges();

        // Entrance animation
        if (this.visible) {
            mesh.scale.set(0, 0, 0);
            gsap.to(mesh.scale, { x: 1, y: 1, z: 1, duration: 0.6, ease: 'back.out(1.4)' });
        }
    }

    removeSphere(id) {
        const idx = this.spheres.findIndex(s => s.id === id);
        if (idx === -1) return;

        const sphere = this.spheres[idx];
        this.scene.remove(sphere.mesh);
        this.scene.remove(sphere.ring);
        sphere.mesh.geometry.dispose();
        sphere.mesh.material.dispose();
        sphere.ring.geometry.dispose();
        sphere.ring.material.dispose();
        sphere.label.remove();

        this.spheres.splice(idx, 1);
        this._rebuildEdges();
    }

    show() {
        this.visible = true;
        this.container.classList.remove('hidden');

        // Resize renderer to actual container size
        const w = this.container.clientWidth || window.innerWidth;
        const h = this.container.clientHeight || window.innerHeight;
        this.renderer.setSize(w, h);
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();

        // Fly camera in with animation
        const center = this._getCenter();
        const dist = this._getViewDistance();

        this.camera.position.set(center.x + dist * 0.5, dist * 0.9, center.z + dist);
        this.controls.target.copy(center);

        gsap.to(this.camera.position, {
            x: center.x,
            y: center.y + dist * 0.6,
            z: center.z + dist * 0.9,
            duration: 1.5,
            ease: 'power3.inOut',
        });

        gsap.to(this.controls.target, {
            x: center.x,
            y: center.y,
            z: center.z,
            duration: 1.5,
            ease: 'power3.inOut',
        });

        // Pulse spheres in
        this.spheres.forEach((s, i) => {
            s.mesh.scale.set(0.3, 0.3, 0.3);
            gsap.to(s.mesh.scale, {
                x: 1, y: 1, z: 1,
                duration: 0.7,
                delay: 0.08 * i,
                ease: 'back.out(1.2)',
            });
        });

        // Show help tooltip briefly
        this.helpTooltip.classList.add('visible');
        clearTimeout(this._helpTimeout);
        this._helpTimeout = setTimeout(() => {
            this.helpTooltip.classList.remove('visible');
        }, 5000);

        this._startLoop();
    }

    hide() {
        this.visible = false;
        this.container.classList.add('hidden');
        this.helpTooltip.classList.remove('visible');
        this._stopLoop();
    }

    // ═══════════════════════════════════════════════════
    //  INTERNALS
    // ═══════════════════════════════════════════════════

    _createDust() {
        const count = 300;
        const positions = new Float32Array(count * 3);
        for (let i = 0; i < count; i++) {
            positions[i * 3] = (Math.random() - 0.5) * 8000;
            positions[i * 3 + 1] = Math.random() * 3000;
            positions[i * 3 + 2] = (Math.random() - 0.5) * 8000;
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        const mat = new THREE.PointsMaterial({
            color: 0xd4a853,
            size: 4,
            transparent: true,
            opacity: 0.25,
            sizeAttenuation: true,
        });
        this.dust = new THREE.Points(geo, mat);
        this.scene.add(this.dust);
    }

    _rebuildEdges() {
        // Remove old edges
        this.edges.forEach(e => {
            this.scene.remove(e);
            e.geometry.dispose();
            e.material.dispose();
        });
        this.edges = [];

        // Connect spheres sequentially (ring topology)
        const n = this.spheres.length;
        if (n < 2) return;

        for (let i = 0; i < n; i++) {
            const nextIdx = (i + 1) % n;

            const curve = new THREE.QuadraticBezierCurve3(
                this.spheres[i].position.clone(),
                new THREE.Vector3(
                    (this.spheres[i].position.x + this.spheres[nextIdx].position.x) / 2,
                    Math.max(this.spheres[i].position.y, this.spheres[nextIdx].position.y) + 200,
                    (this.spheres[i].position.z + this.spheres[nextIdx].position.z) / 2,
                ),
                this.spheres[nextIdx].position.clone(),
            );

            const points = curve.getPoints(30);
            const geo = new THREE.BufferGeometry().setFromPoints(points);
            const mat = new THREE.LineBasicMaterial({
                color: 0xd4a853,
                transparent: true,
                opacity: 0.35,
            });
            const line = new THREE.Line(geo, mat);
            this.scene.add(line);
            this.edges.push(line);
        }
    }

    _getCenter() {
        if (this.spheres.length === 0) return new THREE.Vector3(0, 0, 0);
        const box = new THREE.Box3();
        this.spheres.forEach(s => box.expandByPoint(s.position));
        const center = new THREE.Vector3();
        box.getCenter(center);
        return center;
    }

    _getViewDistance() {
        if (this.spheres.length <= 1) return 2500;
        const box = new THREE.Box3();
        this.spheres.forEach(s => box.expandByPoint(s.position));
        const size = new THREE.Vector3();
        box.getSize(size);
        const maxDim = Math.max(size.x, size.y, size.z);
        const fov = this.camera.fov * (Math.PI / 180);
        return Math.abs(maxDim / 2 / Math.tan(fov / 2)) * 1.3;
    }

    // ─── Pointer Events ──────────────────────────────────

    _onPointerDown(event) {
        if (event.button !== 0) return;

        this.pointerDownTime = performance.now();
        this.pointerDownPos.set(event.clientX, event.clientY);

        const rect = this.renderer.domElement.getBoundingClientRect();
        this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

        this.raycaster.setFromCamera(this.mouse, this.camera);
        const meshes = this.spheres.map(s => s.mesh);
        const intersects = this.raycaster.intersectObjects(meshes);

        if (intersects.length > 0) {
            this.controls.enabled = false;
            this.isDragging = true;
            this.dragTarget = intersects[0].object;

            // Set up drag plane
            if (this.isShiftDown) {
                // Vertical drag: plane perpendicular to camera facing, through object
                const camDir = new THREE.Vector3();
                this.camera.getWorldDirection(camDir);
                camDir.y = 0;
                camDir.normalize();
                this.dragPlane.setFromNormalAndCoplanarPoint(
                    camDir,
                    this.dragTarget.position
                );
            } else {
                // Horizontal drag: XZ plane through object
                this.dragPlane.setFromNormalAndCoplanarPoint(
                    new THREE.Vector3(0, 1, 0),
                    this.dragTarget.position
                );
            }

            this.raycaster.ray.intersectPlane(this.dragPlane, this.intersection);
            this.offset.copy(this.dragTarget.position).sub(this.intersection);

            this.renderer.domElement.style.cursor = 'grabbing';

            // Highlight the sphere being dragged
            gsap.to(this.dragTarget.material, { opacity: 1, duration: 0.2 });
        }
    }

    _onPointerMove(event) {
        const rect = this.renderer.domElement.getBoundingClientRect();
        this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

        if (this.isDragging && this.dragTarget) {
            this.raycaster.setFromCamera(this.mouse, this.camera);

            if (this.raycaster.ray.intersectPlane(this.dragPlane, this.intersection)) {
                if (this.isShiftDown) {
                    // Only adjust Y
                    this.dragTarget.position.y = this.intersection.y + this.offset.y;
                } else {
                    this.dragTarget.position.x = this.intersection.x + this.offset.x;
                    this.dragTarget.position.z = this.intersection.z + this.offset.z;
                }

                // Move the ring too
                const sphereData = this.spheres.find(s => s.id === this.dragTarget.userData.id);
                if (sphereData) {
                    sphereData.ring.position.x = this.dragTarget.position.x;
                    sphereData.ring.position.y = this.dragTarget.position.y - sphereData.radius + 5;
                    sphereData.ring.position.z = this.dragTarget.position.z;
                }

                this._rebuildEdges();
            }
            return;
        }

        // Hover effect
        this.raycaster.setFromCamera(this.mouse, this.camera);
        const meshes = this.spheres.map(s => s.mesh);
        const intersects = this.raycaster.intersectObjects(meshes);

        if (intersects.length > 0) {
            this.renderer.domElement.style.cursor = 'grab';
        } else {
            this.renderer.domElement.style.cursor = 'default';
        }
    }

    _onPointerUp(event) {
        if (this.isDragging) {
            // Restore opacity
            if (this.dragTarget) {
                gsap.to(this.dragTarget.material, { opacity: 0.92, duration: 0.3 });
            }

            // Check if it was a click (not a drag)
            const elapsed = performance.now() - this.pointerDownTime;
            const dx = event.clientX - this.pointerDownPos.x;
            const dy = event.clientY - this.pointerDownPos.y;
            const distMoved = Math.sqrt(dx * dx + dy * dy);

            if (elapsed < 300 && distMoved < 8 && this.dragTarget) {
                // It's a click — fire callback
                if (this.onSphereClick) {
                    this.onSphereClick(this.dragTarget.userData.id);
                }
            }

            this.isDragging = false;
            this.dragTarget = null;
            this.controls.enabled = true;
            this.renderer.domElement.style.cursor = 'default';
        }
    }

    _onKeyDown(event) {
        if (event.key === 'Shift') this.isShiftDown = true;
    }

    _onKeyUp(event) {
        if (event.key === 'Shift') this.isShiftDown = false;
    }

    _onResize() {
        if (!this.visible) return;
        const w = this.container.clientWidth || window.innerWidth;
        const h = this.container.clientHeight || window.innerHeight;
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(w, h);
    }

    // ─── Labels ──────────────────────────────────────────

    _updateLabels() {
        const w = this.renderer.domElement.clientWidth;
        const h = this.renderer.domElement.clientHeight;

        this.spheres.forEach(s => {
            const pos = s.position.clone();
            pos.y += s.radius + 60;
            pos.project(this.camera);

            const x = (pos.x * 0.5 + 0.5) * w;
            const y = (-pos.y * 0.5 + 0.5) * h;

            // Check if behind camera
            if (pos.z > 1) {
                s.label.style.display = 'none';
            } else {
                s.label.style.display = 'block';
                s.label.style.left = x + 'px';
                s.label.style.top = y + 'px';
            }
        });
    }

    // ─── Animation ───────────────────────────────────────

    _startLoop() {
        if (this._animationId) return;
        this._animate();
    }

    _stopLoop() {
        if (this._animationId) {
            cancelAnimationFrame(this._animationId);
            this._animationId = null;
        }
    }

    _animate() {
        if (!this.visible) return;
        this._animationId = requestAnimationFrame(this._animate);

        const time = performance.now() * 0.001;

        // Rotate spheres slowly for visual interest
        this.spheres.forEach((s, i) => {
            s.mesh.rotation.y = time * 0.08 + i * 0.5;

            // Subtle floating bob
            const bob = Math.sin(time * 0.8 + i * 1.2) * 8;
            s.ring.position.y = s.mesh.position.y - s.radius + 5 + bob;

            // Pulsing ring glow
            s.ring.material.opacity = 0.2 + 0.1 * Math.sin(time * 1.5 + i);
        });

        // Dust drift
        if (this.dust) {
            this.dust.rotation.y = time * 0.02;
        }

        this.controls.update();
        this._updateLabels();
        this.renderer.render(this.scene, this.camera);
    }

    dispose() {
        this._stopLoop();
        this.renderer.domElement.removeEventListener('pointerdown', this._onPointerDown);
        this.renderer.domElement.removeEventListener('pointermove', this._onPointerMove);
        this.renderer.domElement.removeEventListener('pointerup', this._onPointerUp);
        document.removeEventListener('keydown', this._onKeyDown);
        document.removeEventListener('keyup', this._onKeyUp);
        window.removeEventListener('resize', this._onResize);

        this.spheres.forEach(s => {
            this.scene.remove(s.mesh);
            s.mesh.geometry.dispose();
            s.mesh.material.dispose();
            this.scene.remove(s.ring);
            s.ring.geometry.dispose();
            s.ring.material.dispose();
            s.label.remove();
        });
        this.edges.forEach(e => {
            this.scene.remove(e);
            e.geometry.dispose();
            e.material.dispose();
        });

        this.renderer.dispose();
        this.labelContainer.remove();
        this.helpTooltip.remove();
    }
}
