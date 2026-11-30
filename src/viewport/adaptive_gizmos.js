const AdaptiveGizmos = (() => {
    const GROUP_NAME = 'animcue_adaptive_gizmos';
    let rootGroup = null;
    let visible = true;
    const cleanups = [];

    function register() {
        if (typeof Blockbench === 'undefined') return {delete() {}};
        const onRefresh = () => refresh();
        ['select_animation', 'finished_edit', 'select_project', 'close_project', 'update_selection'].forEach(ev => {
            Blockbench.on(ev, onRefresh);
            cleanups.push(() => Blockbench.removeListener(ev, onRefresh));
        });
        return {
            delete() {
                while (cleanups.length) cleanups.pop()();
                disposeGroup();
            }
        };
    }

    function disposeGroup() {
        if (!rootGroup) return;
        if (rootGroup.parent) rootGroup.parent.remove(rootGroup);
        rootGroup.traverse(obj => {
            if (obj.geometry && obj.geometry.dispose) obj.geometry.dispose();
            if (obj.material) {
                const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
                mats.forEach(m => m && m.dispose && m.dispose());
            }
        });
        rootGroup = null;
    }

    function ensureSceneGroup() {
        if (typeof THREE === 'undefined' || typeof Canvas === 'undefined' || !Canvas.scene) return null;
        if (rootGroup && rootGroup.parent !== Canvas.scene) {
            disposeGroup();
        }
        if (!rootGroup) {
            rootGroup = new THREE.Group();
            rootGroup.name = GROUP_NAME;
            rootGroup.renderOrder = 999;
            Canvas.scene.add(rootGroup);
        }
        while (rootGroup.children.length) {
            const child = rootGroup.children.pop();
            if (child.geometry && child.geometry.dispose) child.geometry.dispose();
            if (child.material && child.material.dispose) child.material.dispose();
        }
        return rootGroup;
    }

    function resolveAnchorPositionPx(anchor) {
        if (Array.isArray(anchor.position) && anchor.position.length === 3) {
            return [anchor.position[0] * 16, anchor.position[1] * 16, anchor.position[2] * 16];
        }
        const offset = Array.isArray(anchor.offset) ? anchor.offset : [0, 0, 0];
        let base = [0, 18, 0];
        if (anchor.role && typeof Participants !== 'undefined') {
            const root = Participants.list().find(g => g[Participants.roleKey] === anchor.role);
            if (root && root.mesh) {
                base = [root.mesh.position.x, root.mesh.position.y + 18, root.mesh.position.z];
            }
        }
        return [base[0] + offset[0], base[1] + offset[1], base[2] + offset[2]];
    }

    function addMarkerSphere(group, posPx, colorHex, radius = 1.35) {
        const geo = new THREE.SphereGeometry(radius, 12, 10);
        const mat = new THREE.MeshBasicMaterial({color: colorHex, depthTest: false, transparent: true, opacity: 0.85});
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(posPx[0], posPx[1], posPx[2]);
        group.add(mesh);
        return mesh;
    }

    function addSocketAxes(group, posPx, size = 3.2) {
        const axes = new THREE.AxesHelper(size);
        axes.position.set(posPx[0], posPx[1], posPx[2]);
        group.add(axes);
    }

    function addLine(group, fromPx, toPx, colorHex) {
        const geo = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(fromPx[0], fromPx[1], fromPx[2]),
            new THREE.Vector3(toPx[0], toPx[1], toPx[2])
        ]);
        const mat = new THREE.LineBasicMaterial({color: colorHex, depthTest: false});
        group.add(new THREE.Line(geo, mat));
    }

    function refresh() {
        const group = ensureSceneGroup();
        if (!group) return;
        group.visible = visible;
        if (!visible || typeof Animation === 'undefined' || !Animation.selected) return;
        const cfg = AdaptiveConfig.get(Animation.selected);
        if (!cfg) return;

        const anchorPosMap = new Map();
        for (const a of cfg.anchors) {
            const p = resolveAnchorPositionPx(a);
            anchorPosMap.set(a.id, p);
            addMarkerSphere(group, p, 0x22d3ee, 1.4); // Cyan: dynamic anchor / IK target
        }

        for (const sock of cfg.sockets || []) {
            const p = resolveAnchorPositionPx({role: sock.role, offset: sock.offset});
            addSocketAxes(group, p, 3.6); // RGB axes: 6DoF Socket
        }

        for (const [role, iks] of Object.entries(cfg.roleIk || {})) {
            for (const ik of iks) {
                const targetPx = anchorPosMap.get(ik.target);
                if (!targetPx) continue;
                const pole = Array.isArray(ik.pole_hint) ? ik.pole_hint : [0, -0.35, -1];
                const polePx = [
                    targetPx[0] + pole[0] * 10,
                    targetPx[1] + pole[1] * 10,
                    targetPx[2] + pole[2] * 10
                ];
                addMarkerSphere(group, polePx, 0xf59e0b, 1.0); // Amber: Pole vector
                addLine(group, targetPx, polePx, 0xf59e0b);
                if (IkPreview.isEnabled() && ik.type === 'two_bone') {
                    const shoulderPx = resolveAnchorPositionPx({role, offset: [0, 4, 0]});
                    const solved = IkPreview.solveTwoBone(
                        shoulderPx.map(v => v / 16),
                        IkPreview.SEGMENT_LENGTH_BLOCKS,
                        IkPreview.SEGMENT_LENGTH_BLOCKS,
                        targetPx.map(v => v / 16),
                        pole
                    );
                    const midPx = solved.midPos.map(v => v * 16);
                    const endPx = solved.endPos.map(v => v * 16);
                    addLine(group, shoulderPx, midPx, 0x34d399);
                    addLine(group, midPx, endPx, 0x34d399);
                    addMarkerSphere(group, midPx, 0x34d399, 0.9);
                }
            }
        }

        for (const [, warps] of Object.entries(cfg.roleWarp || {})) {
            for (const w of warps) {
                for (const sp of w.sync_points || []) {
                    const base = anchorPosMap.get(sp.target);
                    if (!base) continue;
                    const off = Array.isArray(sp.offset) ? sp.offset : [0, 0, 0];
                    addMarkerSphere(group, [base[0] + off[0] * 16, base[1] + off[1] * 16, base[2] + off[2] * 16], 0xe879f9, 1.2);
                }
            }
        }
    }

    function setVisible(next) {
        visible = Boolean(next);
        refresh();
        return visible;
    }

    function isVisible() { return visible; }

    return {register, refresh, setVisible, isVisible};
})();
