const IkPreview = (() => {
    const EPSILON = 1e-6;
    const SEGMENT_LENGTH_BLOCKS = 6.0 / 16.0;
    const DUMMY_PRESETS = {
        player: {id: 'player', scale: 1.0, height: 1.8, width: 0.6},
        baby_zombie: {id: 'baby_zombie', scale: 0.5, height: 0.975, width: 0.3},
        iron_golem: {id: 'iron_golem', scale: 1.5, height: 2.7, width: 1.4},
        enderman: {id: 'enderman', scale: 1.6, height: 2.9, width: 0.6}
    };

    let previewEnabled = false;
    let dummyPreset = 'player';

    function clamp(v, min, max) {
        return Math.max(min, Math.min(max, v));
    }

    function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
    function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
    function scaleVec(v, s) { return [v[0] * s, v[1] * s, v[2] * s]; }
    function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
    function len(v) { return Math.hypot(v[0], v[1], v[2]); }
    function cross(a, b) {
        return [
            a[1] * b[2] - a[2] * b[1],
            a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0]
        ];
    }

    function safeNormalize(v, fallback) {
        const l = len(v);
        return l < EPSILON ? fallback.slice() : scaleVec(v, 1.0 / l);
    }

    function softClampDistance(distance, maxLength, softZoneRatio, maxReachRatio) {
        if (maxLength <= EPSILON) return 0;
        const maxReach = maxLength * Math.min(0.9995, maxReachRatio);
        const softStart = maxLength * Math.min(softZoneRatio, maxReachRatio - 0.005);
        if (distance <= softStart) return distance;
        const da = maxReach - softStart;
        if (da <= EPSILON) return Math.min(distance, maxReach);
        return softStart + da * (1.0 - Math.exp(-(distance - softStart) / da));
    }

    function perpendicularUnit(pole, unitAxis, fallback) {
        const proj = sub(pole, scaleVec(unitAxis, dot(pole, unitAxis)));
        if (len(proj) > EPSILON) return safeNormalize(proj, fallback);
        const alt = Math.abs(unitAxis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
        const c = cross(unitAxis, alt);
        return len(c) > EPSILON ? safeNormalize(c, fallback) : fallback.slice();
    }

    /** Exact JS mirror of Java TwoBoneIkSolver.solve for 1:1 viewport preview parity. */
    function solveTwoBone(rootPos, upperLen, lowerLen, targetPos, poleHint,
                          softZoneRatio = 0.92, maxReachRatio = 0.998,
                          minBendDeg = 0.0, maxBendDeg = 155.0) {
        const l1 = Math.max(EPSILON, upperLen);
        const l2 = Math.max(EPSILON, lowerLen);
        const maxLen = l1 + l2;
        const minLen = Math.abs(l1 - l2) + 1e-4;

        const toTarget = sub(targetPos, rootPos);
        const rawDist = len(toTarget);
        const dirToTarget = safeNormalize(toTarget, [0, -1, 0]);
        let clampedDist = softClampDistance(rawDist, maxLen, softZoneRatio, maxReachRatio);
        clampedDist = Math.max(minLen, clampedDist);

        const minBendRad = clamp(minBendDeg, 0, 179) * Math.PI / 180;
        const maxBendRad = clamp(maxBendDeg, minBendDeg, 179) * Math.PI / 180;
        const maxDistByMinBend = Math.sqrt(l1 * l1 + l2 * l2 + 2 * l1 * l2 * Math.cos(minBendRad));
        const minDistByMaxBend = Math.sqrt(Math.max(1e-8, l1 * l1 + l2 * l2 + 2 * l1 * l2 * Math.cos(maxBendRad)));
        const dist = clamp(clampedDist, Math.max(minLen, minDistByMaxBend), Math.min(maxLen * maxReachRatio, maxDistByMinBend));

        const cosAlpha = clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1);
        const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));
        const poleAxis = perpendicularUnit(poleHint || [0, -0.35, -1], dirToTarget, [0, 0, -1]);
        const upperDir = safeNormalize(add(scaleVec(dirToTarget, cosAlpha), scaleVec(poleAxis, sinAlpha)), dirToTarget);
        const midPos = add(rootPos, scaleVec(upperDir, l1));
        const endPos = add(rootPos, scaleVec(dirToTarget, dist));
        const lowerDir = safeNormalize(sub(endPos, midPos), upperDir);
        const elbowBendRad = Math.acos(clamp(dot(upperDir, lowerDir), -1, 1));
        return {rootPos, midPos, endPos, upperDir, lowerDir, elbowBendRad, effectiveDistance: dist};
    }

    /** Exact JS mirror of Java FabrikSolver.solve. */
    function solveFabrik(initialJoints, targetPos, poleHint, maxIterations = 8,
                         softZoneRatio = 0.95, maxReachRatio = 0.998) {
        const n = initialJoints.length;
        const lengths = [];
        let totalLength = 0;
        for (let i = 0; i < n - 1; i++) {
            const seg = Math.max(EPSILON, len(sub(initialJoints[i + 1], initialJoints[i])));
            lengths.push(seg);
            totalLength += seg;
        }
        const root = initialJoints[0].slice();
        const toTarget = sub(targetPos, root);
        const rawDist = len(toTarget);
        const dirToTarget = safeNormalize(toTarget, [0, 0, 1]);
        const effectiveDist = softClampDistance(rawDist, totalLength, softZoneRatio, maxReachRatio);
        const effectiveTarget = add(root, scaleVec(dirToTarget, effectiveDist));
        const joints = initialJoints.map(j => j.slice());

        if (rawDist >= totalLength * maxReachRatio) {
            joints[0] = root;
            for (let i = 0; i < n - 1; i++) joints[i + 1] = add(joints[i], scaleVec(dirToTarget, lengths[i]));
            return {jointPositions: joints, iterationsUsed: 1, residualError: len(sub(joints[n - 1], targetPos))};
        }
        if (poleHint && len(poleHint) > 1e-3) {
            const pole = perpendicularUnit(poleHint, dirToTarget, [0, 1, 0]);
            for (let i = 1; i < n - 1; i++) {
                const frac = Math.sin(Math.PI * i / (n - 1));
                joints[i] = add(joints[i], scaleVec(pole, 0.05 * totalLength * frac));
            }
        }
        let iters = 0;
        const cap = Math.max(1, Math.min(32, maxIterations));
        let error = len(sub(joints[n - 1], effectiveTarget));
        while (iters < cap && error > 1e-4) {
            iters++;
            joints[n - 1] = effectiveTarget.slice();
            for (let i = n - 2; i >= 0; i--) {
                const d = safeNormalize(sub(joints[i], joints[i + 1]), scaleVec(dirToTarget, -1));
                joints[i] = add(joints[i + 1], scaleVec(d, lengths[i]));
            }
            joints[0] = root.slice();
            for (let i = 0; i < n - 1; i++) {
                const d = safeNormalize(sub(joints[i + 1], joints[i]), dirToTarget);
                joints[i + 1] = add(joints[i], scaleVec(d, lengths[i]));
            }
            error = len(sub(joints[n - 1], effectiveTarget));
        }
        return {jointPositions: joints, iterationsUsed: iters, residualError: len(sub(joints[n - 1], targetPos))};
    }

    /** Exact JS mirror of Java AimIkSolver.solve. */
    function solveAim(chain, rawWeights, originLocal, targetLocal, maxYawDeg = 75, maxPitchDeg = 60) {
        if (!Array.isArray(chain) || !chain.length) return [];
        const delta = sub(targetLocal, originLocal);
        const horiz = Math.hypot(delta[0], delta[2]);
        if (horiz < EPSILON && Math.abs(delta[1]) < EPSILON) return [];
        const pitch = clamp(Math.atan2(-delta[1], Math.max(EPSILON, horiz)) * 180 / Math.PI, -Math.abs(maxPitchDeg), Math.abs(maxPitchDeg));
        const yaw = clamp(Math.atan2(-delta[0], delta[2]) * 180 / Math.PI, -Math.abs(maxYawDeg), Math.abs(maxYawDeg));
        const weights = chain.map((_, i) => (Array.isArray(rawWeights) && rawWeights.length === chain.length ? Math.max(0, Number(rawWeights[i]) || 0) : 1 / chain.length));
        const sum = weights.reduce((a, b) => a + b, 0);
        const norm = sum > 1 ? weights.map(w => w / sum) : (sum <= EPSILON ? weights.map(() => 1 / chain.length) : weights);
        return chain.map((bone, i) => ({bone, rotationDeltaDeg: [pitch * norm[i], yaw * norm[i], 0]}));
    }

    function applyDummyScaleToRole(roleName, presetId) {
        const preset = DUMMY_PRESETS[presetId] || DUMMY_PRESETS.player;
        dummyPreset = preset.id;
        if (typeof Participants === 'undefined') return preset;
        const root = Participants.list().find(g => g[Participants.roleKey] === roleName);
        if (root && root.mesh) {
            root.mesh.scale.set(preset.scale, preset.scale, preset.scale);
            if (typeof Canvas !== 'undefined' && Canvas.updateView) Canvas.updateView({});
        }
        return preset;
    }

    function setEnabled(enabled) {
        previewEnabled = Boolean(enabled);
        if (typeof AdaptiveGizmos !== 'undefined' && AdaptiveGizmos.refresh) {
            AdaptiveGizmos.refresh();
        }
        return previewEnabled;
    }

    function isEnabled() { return previewEnabled; }
    function currentDummyPreset() { return dummyPreset; }

    return {
        SEGMENT_LENGTH_BLOCKS,
        DUMMY_PRESETS,
        solveTwoBone,
        solveFabrik,
        solveAim,
        applyDummyScaleToRole,
        setEnabled,
        isEnabled,
        currentDummyPreset
    };
})();
