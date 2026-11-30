const AdaptiveConfig = (() => {
    const PROP_KEY = 'animcue_adaptive';

    const SEMANTIC_POINTS = [
        'feet', 'waist', 'chest', 'front_chest', 'back', 'neck', 'head', 'eye',
        'left_shoulder', 'right_shoulder', 'left_hand', 'right_hand',
        'weapon_grip', 'weapon_tip', 'mount_seat'
    ];
    const WARP_MODES = ['hybrid_approach', 'skew_additive', 'scale_root_motion'];
    const WARP_AXES = ['xyz', 'xz', 'y'];
    const COLLISION_POLICIES = ['slide', 'ignore', 'abort_blocked'];
    const BLEND_CURVES = ['smoothstep', 'linear', 'cubic_in_out', 'ease_out_quad'];
    const BLEND_OUT_MODES = ['post_release', 'tail_fade'];
    const IK_TYPES = ['two_bone', 'aim', 'fabrik'];
    const BRANCH_TRIGGERS = ['marker', 'window', 'end'];

    function register() {
        if (typeof Property === 'undefined' || typeof Animation === 'undefined') {
            return {delete() {}};
        }
        return new Property(Animation, 'object', PROP_KEY);
    }

    function emptyConfig() {
        return {
            blend: {
                in: {seconds: 0, curve: 'smoothstep', root: true, bones: true, camera: true},
                out: {seconds: 0, curve: 'ease_out_quad', mode: 'post_release', root: true, bones: true, camera: true}
            },
            anchors: [],
            branches: [],
            roleWarp: {},
            roleIk: {}
        };
    }

    function normalizeConfig(raw) {
        const base = emptyConfig();
        if (!raw || typeof raw !== 'object') return base;
        if (raw.blend && typeof raw.blend === 'object') {
            if (raw.blend.in && typeof raw.blend.in === 'object') {
                base.blend.in = {
                    seconds: nonNegNumber(raw.blend.in.seconds, 0),
                    curve: enumVal(raw.blend.in.curve, BLEND_CURVES, 'smoothstep'),
                    root: raw.blend.in.root !== false,
                    bones: raw.blend.in.bones !== false,
                    camera: raw.blend.in.camera !== false
                };
            }
            if (raw.blend.out && typeof raw.blend.out === 'object') {
                base.blend.out = {
                    seconds: nonNegNumber(raw.blend.out.seconds, 0),
                    curve: enumVal(raw.blend.out.curve, BLEND_CURVES, 'ease_out_quad'),
                    mode: enumVal(raw.blend.out.mode ?? raw.blend.out_mode, BLEND_OUT_MODES, 'post_release'),
                    root: raw.blend.out.root !== false,
                    bones: raw.blend.out.bones !== false,
                    camera: raw.blend.out.camera !== false
                };
            }
        }
        if (Array.isArray(raw.anchors)) {
            base.anchors = raw.anchors.filter(Boolean).map(normalizeAnchor).filter(Boolean);
        }
        if (Array.isArray(raw.branches)) {
            base.branches = raw.branches.filter(Boolean).map(normalizeBranch).filter(Boolean);
        }
        if (raw.roleWarp && typeof raw.roleWarp === 'object') {
            for (const [role, list] of Object.entries(raw.roleWarp)) {
                if (!role || !Array.isArray(list)) continue;
                const items = list.filter(Boolean).map(normalizeWarp).filter(Boolean);
                if (items.length) base.roleWarp[role] = items;
            }
        }
        if (raw.roleIk && typeof raw.roleIk === 'object') {
            for (const [role, list] of Object.entries(raw.roleIk)) {
                if (!role || !Array.isArray(list)) continue;
                const items = list.filter(Boolean).map(normalizeIk).filter(Boolean);
                if (items.length) base.roleIk[role] = items;
            }
        }
        return base;
    }

    function normalizeAnchor(raw) {
        const id = String(raw?.id ?? '').trim();
        if (!id) return null;
        const role = String(raw.role ?? '').trim();
        const bone = String(raw.bone ?? '').trim();
        const semantic = raw.semantic ? enumVal(raw.semantic, SEMANTIC_POINTS, '') : '';
        const fallback = raw.fallback ? enumVal(raw.fallback, SEMANTIC_POINTS, semantic || 'chest') : (semantic || 'chest');
        const offset = vec3OrZero(raw.offset);
        const position = Array.isArray(raw.position) && raw.position.length === 3 ? vec3OrZero(raw.position) : null;
        const yaw = raw.yaw !== undefined && raw.yaw !== null && raw.yaw !== '' && Number.isFinite(Number(raw.yaw))
            ? Number(raw.yaw) : null;
        return {
            id,
            role,
            bone,
            offset,
            semantic,
            fallback,
            clearance: Boolean(raw.clearance),
            margin: nonNegNumber(raw.margin, 0.08),
            ground_snap: Boolean(raw.ground_snap),
            position,
            yaw
        };
    }

    function normalizeWarp(raw) {
        const id = String(raw?.id ?? '').trim();
        const target = String(raw?.target ?? '').trim();
        if (!id || !target) return null;
        const start = nonNegNumber(raw.start, 0);
        const end = Math.max(start + 0.05, nonNegNumber(raw.end, start + 0.35));
        return {
            id,
            start,
            end,
            target,
            mode: enumVal(raw.mode, WARP_MODES, 'hybrid_approach'),
            axes: enumVal(raw.axes, WARP_AXES, 'xz'),
            warp_yaw: raw.warp_yaw !== false,
            arc_length_weighted: raw.arc_length_weighted !== false,
            max_distance: positiveNumber(raw.max_distance, 6.0),
            max_step: positiveNumber(raw.max_step, 1.5),
            min_scale: positiveNumber(raw.min_scale, 0.35),
            max_scale: positiveNumber(raw.max_scale, 2.5),
            collision: enumVal(raw.collision, COLLISION_POLICIES, 'slide'),
            easing: enumVal(raw.easing, BLEND_CURVES, 'smoothstep')
        };
    }

    function normalizeIk(raw) {
        const id = String(raw?.id ?? '').trim();
        const target = String(raw?.target ?? '').trim();
        const chain = Array.isArray(raw?.chain)
            ? raw.chain.map(b => String(b ?? '').trim()).filter(Boolean)
            : String(raw?.chain ?? '').split(',').map(b => b.trim()).filter(Boolean);
        if (!id || !target || !chain.length) return null;
        const type = enumVal(raw.type, IK_TYPES, 'two_bone');
        const weights = Array.isArray(raw.weights)
            ? raw.weights.map(Number).filter(Number.isFinite)
            : (typeof raw.weights === 'string' && raw.weights.trim()
                ? raw.weights.split(',').map(v => Number(v.trim())).filter(Number.isFinite)
                : []);
        return {
            id,
            type,
            chain,
            weights: weights.length === chain.length ? weights : [],
            target,
            effector_offset: vec3OrZero(raw.effector_offset),
            pole_hint: Array.isArray(raw.pole_hint) && raw.pole_hint.length === 3
                ? vec3OrZero(raw.pole_hint) : [0, -0.35, -1],
            weight: parseWeightSpec(raw.weight, 1.0),
            max_reach_ratio: clampNum(Number(raw.max_reach_ratio), 0.1, 1.5, 0.998),
            soft_zone_ratio: clampNum(Number(raw.soft_zone_ratio), 0.5, 1.0, 0.92),
            min_angle: clampNum(Number(raw.min_angle), 0, 179, 0),
            max_angle: clampNum(Number(raw.max_angle), 0, 179, 155),
            max_yaw: positiveNumber(raw.max_yaw, 75),
            max_pitch: positiveNumber(raw.max_pitch, 60),
            max_iterations: Math.max(1, Math.min(32, Math.round(positiveNumber(raw.max_iterations, type === 'fabrik' ? 8 : 1))))
        };
    }

    function normalizeBranch(raw) {
        const id = String(raw?.id ?? '').trim();
        const condition = String(raw?.condition ?? '').trim();
        const target = String(raw?.target ?? '').trim();
        if (!id || !condition || !target) return null;
        const trigger = enumVal(raw.trigger, BRANCH_TRIGGERS, 'window');
        const start = nonNegNumber(raw.start, 0);
        const end = Math.max(start, nonNegNumber(raw.end, start));
        return {
            id,
            trigger,
            marker: String(raw.marker ?? '').trim(),
            start,
            end,
            condition,
            target,
            blend_seconds: nonNegNumber(raw.blend_seconds, 0),
            priority: Number.isFinite(Number(raw.priority)) ? Math.round(Number(raw.priority)) : 0,
            inherit_bindings: raw.inherit_bindings !== false,
            inherit_warp_targets: raw.inherit_warp_targets !== false
        };
    }

    function get(clip) {
        if (!clip) return emptyConfig();
        return normalizeConfig(clip[PROP_KEY]);
    }

    function save(clip, config, editLabel = 'Edit AnimCue adaptive config') {
        if (!clip) throw new Error(Locale.t('err_no_animation'));
        const clean = normalizeConfig(config);
        const hasUndo = typeof Undo !== 'undefined' && typeof Undo.initEdit === 'function';
        if (hasUndo) Undo.initEdit({animations: [clip]});
        clip[PROP_KEY] = clean;
        if (typeof Project !== 'undefined' && Project) Project.saved = false;
        if (hasUndo) Undo.finishEdit(editLabel);
        if (typeof StudioPanel !== 'undefined' && StudioPanel?.refresh) StudioPanel.refresh();
        return clean;
    }

    function update(clip, mutator, editLabel) {
        const cfg = get(clip);
        mutator(cfg);
        return save(clip, cfg, editLabel);
    }

    function renameRole(oldRole, newRole) {
        if (!oldRole || !newRole || oldRole === newRole || typeof Animation === 'undefined') return;
        for (const clip of Animation.all ?? []) {
            if (!clip?.[PROP_KEY]) continue;
            const cfg = get(clip);
            let changed = false;
            for (const a of cfg.anchors) {
                if (a.role === oldRole) { a.role = newRole; changed = true; }
            }
            if (cfg.roleWarp[oldRole]) {
                cfg.roleWarp[newRole] = (cfg.roleWarp[newRole] ?? []).concat(cfg.roleWarp[oldRole]);
                delete cfg.roleWarp[oldRole];
                changed = true;
            }
            if (cfg.roleIk[oldRole]) {
                cfg.roleIk[newRole] = (cfg.roleIk[newRole] ?? []).concat(cfg.roleIk[oldRole]);
                delete cfg.roleIk[oldRole];
                changed = true;
            }
            if (changed) clip[PROP_KEY] = cfg;
        }
    }

    function removeRole(role) {
        if (!role || typeof Animation === 'undefined') return;
        for (const clip of Animation.all ?? []) {
            if (!clip?.[PROP_KEY]) continue;
            const cfg = get(clip);
            let changed = false;
            if (cfg.roleWarp[role]) { delete cfg.roleWarp[role]; changed = true; }
            if (cfg.roleIk[role]) { delete cfg.roleIk[role]; changed = true; }
            if (changed) clip[PROP_KEY] = cfg;
        }
    }

    function parseWeightSpec(raw, fallback = 1.0) {
        if (raw === undefined || raw === null || raw === '') return fallback;
        if (typeof raw === 'number') {
            if (!Number.isFinite(raw)) throw new Error(Locale.t('err_numeric_required'));
            return round6(raw);
        }
        if (typeof raw === 'string') {
            const trimmed = raw.trim();
            if (!trimmed) return fallback;
            if (trimmed.startsWith('{')) {
                const parsed = JSON.parse(trimmed);
                return parseWeightSpec(parsed, fallback);
            }
            if (!trimmed.includes(':') && Number.isFinite(Number(trimmed))) {
                return round6(Number(trimmed));
            }
            const out = {};
            for (const pair of trimmed.split(',')) {
                const parts = pair.split(':').map(s => s.trim());
                if (parts.length !== 2) throw new Error(Locale.t('err_weight_curve_format'));
                const t = Number(parts[0]);
                const v = Number(parts[1]);
                if (!Number.isFinite(t) || t < 0 || !Number.isFinite(v)) {
                    throw new Error(Locale.t('err_weight_curve_format'));
                }
                out[formatSec(t)] = round6(v);
            }
            return Object.keys(out).length ? out : fallback;
        }
        if (typeof raw === 'object' && !Array.isArray(raw)) {
            const out = {};
            for (const [k, v] of Object.entries(raw)) {
                const t = Number(k);
                const val = typeof v === 'object' && v !== null ? Number(v.post ?? v.pre) : Number(v);
                if (!Number.isFinite(t) || t < 0 || !Number.isFinite(val)) {
                    throw new Error(Locale.t('err_weight_curve_format'));
                }
                out[formatSec(t)] = round6(val);
            }
            return Object.keys(out).length ? out : fallback;
        }
        throw new Error(Locale.t('err_weight_curve_format'));
    }

    function formatWeightSpec(weight) {
        if (typeof weight === 'number') return String(weight);
        if (weight && typeof weight === 'object') {
            return Object.entries(weight)
                .sort((a, b) => Number(a[0]) - Number(b[0]))
                .map(([t, v]) => `${t}:${typeof v === 'object' ? (v.post ?? v.pre ?? 1) : v}`)
                .join(', ');
        }
        return '1';
    }

    /**
     * Compiles per-clip adaptive configuration into canonical AnimCue 0.2.0 JSON blocks.
     * Validates all invariants identically to Java SceneReader.
     */
    function compileForExport(clip, roleSet) {
        const cfg = get(clip);
        let maxTime = 0;

        // 1. Blend
        let blendOut = null;
        const hasIn = cfg.blend.in.seconds > 1e-6;
        const hasOut = cfg.blend.out.seconds > 1e-6;
        if (hasIn || hasOut) {
            blendOut = {};
            if (hasIn) {
                const inObj = {seconds: round6(cfg.blend.in.seconds), curve: cfg.blend.in.curve};
                if (!cfg.blend.in.root) inObj.root = false;
                if (!cfg.blend.in.bones) inObj.bones = false;
                if (!cfg.blend.in.camera) inObj.camera = false;
                blendOut.in = inObj;
            }
            if (hasOut) {
                const outObj = {
                    seconds: round6(cfg.blend.out.seconds),
                    curve: cfg.blend.out.curve,
                    mode: cfg.blend.out.mode
                };
                if (!cfg.blend.out.root) outObj.root = false;
                if (!cfg.blend.out.bones) outObj.bones = false;
                if (!cfg.blend.out.camera) outObj.camera = false;
                blendOut.out = outObj;
            }
        }

        // 2. Anchors
        let anchorsOut = null;
        if (cfg.anchors.length) {
            anchorsOut = {};
            for (const a of cfg.anchors) {
                if (Object.hasOwn(anchorsOut, a.id)) {
                    throw new Error(Locale.t('err_duplicate_anchor', {id: a.id}));
                }
                if (!a.position && !a.role) {
                    throw new Error(Locale.t('err_anchor_needs_role_or_pos', {id: a.id}));
                }
                const obj = {};
                if (a.role) obj.role = a.role;
                if (a.bone) obj.bone = a.bone;
                if (a.offset.some(v => Math.abs(v) > 1e-6)) obj.offset = a.offset.map(round6);
                if (a.semantic) obj.semantic = a.semantic;
                if (a.fallback && (!a.semantic || a.fallback !== a.semantic)) obj.fallback = a.fallback;
                if (a.clearance) {
                    obj.clearance = true;
                    obj.margin = round6(a.margin);
                }
                if (a.ground_snap) obj.ground_snap = true;
                if (a.position) obj.position = a.position.map(round6);
                if (a.yaw !== null) obj.yaw = round6(a.yaw);
                anchorsOut[a.id] = obj;
            }
        }

        // 3. Per-role Motion Warping
        const warpByRole = new Map();
        let warpCount = 0;
        for (const [role, list] of Object.entries(cfg.roleWarp)) {
            if (roleSet && !roleSet.has(role)) continue;
            if (!list.length) continue;
            const seen = new Set();
            const outList = [];
            for (const w of list) {
                if (seen.has(w.id)) throw new Error(Locale.t('err_duplicate_warp', {role, id: w.id}));
                seen.add(w.id);
                if (w.end <= w.start) throw new Error(Locale.t('err_invalid_window', {id: w.id}));
                maxTime = Math.max(maxTime, w.end);
                const obj = {
                    id: w.id,
                    start: round6(w.start),
                    end: round6(w.end),
                    target: w.target,
                    mode: w.mode,
                    axes: w.axes,
                    warp_yaw: w.warp_yaw
                };
                if (!w.arc_length_weighted) obj.arc_length_weighted = false;
                if (Math.abs(w.max_distance - 6.0) > 1e-6) obj.max_distance = round6(w.max_distance);
                if (Math.abs(w.max_step - 1.5) > 1e-6) obj.max_step = round6(w.max_step);
                if (Math.abs(w.min_scale - 0.35) > 1e-6) obj.min_scale = round6(w.min_scale);
                if (Math.abs(w.max_scale - 2.5) > 1e-6) obj.max_scale = round6(w.max_scale);
                if (w.collision !== 'slide') obj.collision = w.collision;
                if (w.easing !== 'smoothstep') obj.easing = w.easing;
                outList.push(obj);
                warpCount += 1;
            }
            warpByRole.set(role, outList);
        }

        // 4. Per-role IK Constraints
        const ikByRole = new Map();
        let ikCount = 0;
        for (const [role, list] of Object.entries(cfg.roleIk)) {
            if (roleSet && !roleSet.has(role)) continue;
            if (!list.length) continue;
            const seen = new Set();
            const outList = [];
            for (const ik of list) {
                if (seen.has(ik.id)) throw new Error(Locale.t('err_duplicate_ik', {role, id: ik.id}));
                seen.add(ik.id);
                if (ik.weight && typeof ik.weight === 'object') {
                    for (const t of Object.keys(ik.weight)) {
                        const n = Number(t);
                        if (Number.isFinite(n) && n >= 0) maxTime = Math.max(maxTime, n);
                    }
                }
                const obj = {
                    id: ik.id,
                    type: ik.type,
                    chain: ik.chain.slice(),
                    target: ik.target
                };
                if (ik.weights.length === ik.chain.length) obj.weights = ik.weights.map(round6);
                if (ik.effector_offset.some(v => Math.abs(v) > 1e-6)) obj.effector_offset = ik.effector_offset.map(round6);
                if (ik.type !== 'aim') obj.pole_hint = ik.pole_hint.map(round6);
                if (ik.weight !== 1) obj.weight = ik.weight;
                if (ik.type === 'aim') {
                    if (Math.abs(ik.max_yaw - 75) > 1e-6) obj.max_yaw = round6(ik.max_yaw);
                    if (Math.abs(ik.max_pitch - 60) > 1e-6) obj.max_pitch = round6(ik.max_pitch);
                } else {
                    if (Math.abs(ik.max_reach_ratio - 0.998) > 1e-6) obj.max_reach_ratio = round6(ik.max_reach_ratio);
                    if (Math.abs(ik.soft_zone_ratio - 0.92) > 1e-6) obj.soft_zone_ratio = round6(ik.soft_zone_ratio);
                    if (Math.abs(ik.min_angle) > 1e-6) obj.min_angle = round6(ik.min_angle);
                    if (Math.abs(ik.max_angle - 155) > 1e-6) obj.max_angle = round6(ik.max_angle);
                }
                if (ik.type === 'fabrik' && ik.max_iterations !== 8) obj.max_iterations = ik.max_iterations;
                outList.push(obj);
                ikCount += 1;
            }
            ikByRole.set(role, outList);
        }

        // 5. Branches
        let branchesOut = null;
        if (cfg.branches.length) {
            const seen = new Set();
            branchesOut = [];
            for (const b of cfg.branches) {
                if (seen.has(b.id)) throw new Error(Locale.t('err_duplicate_branch', {id: b.id}));
                seen.add(b.id);
                if (b.trigger === 'marker' && !b.marker) {
                    throw new Error(Locale.t('err_branch_needs_marker', {id: b.id}));
                }
                if (b.trigger === 'window') {
                    if (b.end < b.start) throw new Error(Locale.t('err_invalid_window', {id: b.id}));
                    maxTime = Math.max(maxTime, b.end);
                }
                const obj = {
                    id: b.id,
                    trigger: b.trigger,
                    condition: b.condition,
                    target: b.target
                };
                if (b.trigger === 'marker') obj.marker = b.marker;
                if (b.trigger === 'window') {
                    obj.start = round6(b.start);
                    obj.end = round6(b.end);
                }
                if (b.blend_seconds > 1e-6) obj.blend_seconds = round6(b.blend_seconds);
                if (b.priority !== 0) obj.priority = b.priority;
                if (!b.inherit_bindings) obj.inherit_bindings = false;
                if (!b.inherit_warp_targets) obj.inherit_warp_targets = false;
                branchesOut.push(obj);
            }
        }

        return {
            blend: blendOut,
            anchors: anchorsOut,
            branches: branchesOut,
            warpByRole,
            ikByRole,
            maxTime,
            stats: {
                hasBlend: Boolean(blendOut),
                anchorCount: anchorsOut ? Object.keys(anchorsOut).length : 0,
                warpCount,
                ikCount,
                branchCount: branchesOut ? branchesOut.length : 0
            }
        };
    }

    /** Imports blend, anchors, branches, and per-participant motion_warping / ik from a scene JSON extension. */
    function importFromExtension(clip, ext) {
        if (!clip || !ext || typeof ext !== 'object') return false;
        const cfg = emptyConfig();
        let any = false;

        if (ext.blend && typeof ext.blend === 'object') {
            const normalized = normalizeConfig({blend: ext.blend});
            cfg.blend = normalized.blend;
            if (cfg.blend.in.seconds > 0 || cfg.blend.out.seconds > 0) any = true;
        }
        if (ext.anchors && typeof ext.anchors === 'object' && !Array.isArray(ext.anchors)) {
            for (const [id, raw] of Object.entries(ext.anchors)) {
                if (!raw || typeof raw !== 'object') continue;
                const a = normalizeAnchor({...raw, id});
                if (a) { cfg.anchors.push(a); any = true; }
            }
        }
        if (Array.isArray(ext.branches)) {
            for (const raw of ext.branches) {
                const b = normalizeBranch(raw);
                if (b) { cfg.branches.push(b); any = true; }
            }
        }
        for (const p of ext.participants ?? []) {
            if (!p?.role) continue;
            if (Array.isArray(p.motion_warping) && p.motion_warping.length) {
                const list = p.motion_warping.map(normalizeWarp).filter(Boolean);
                if (list.length) { cfg.roleWarp[p.role] = list; any = true; }
            }
            if (Array.isArray(p.ik) && p.ik.length) {
                const list = p.ik.map(normalizeIk).filter(Boolean);
                if (list.length) { cfg.roleIk[p.role] = list; any = true; }
            }
        }

        if (any) clip[PROP_KEY] = cfg;
        return any;
    }

    /** Generates a complete Universal Grab adaptive triad (Anchors + Motion Warping + Dual-Hand & Aim IK + Blend). */
    function applyUniversalGrabPreset(clip, attackerRole, victimRole, options = {}) {
        if (!clip) throw new Error(Locale.t('err_no_animation'));
        if (!attackerRole || !victimRole || attackerRole === victimRole) {
            throw new Error(Locale.t('err_preset_distinct_roles'));
        }
        const contactTime = positiveNumber(options.contactTime, 0.35);
        const releaseTime = Math.max(contactTime + 0.1, positiveNumber(options.releaseTime, 0.9));
        const endTime = Math.max(releaseTime + 0.2, Number(clip.length) || 1.2);
        if (endTime > (Number(clip.length) || 0)) clip.length = round6(endTime);

        return update(clip, cfg => {
            cfg.blend.in = {seconds: 0.15, curve: 'smoothstep', root: true, bones: true, camera: true};
            cfg.blend.out = {seconds: 0.2, curve: 'ease_out_quad', mode: 'post_release', root: true, bones: true, camera: true};

            const upsert = (arr, item) => {
                const idx = arr.findIndex(x => x.id === item.id);
                if (idx >= 0) arr[idx] = item;
                else arr.push(item);
            };

            const standId = `${victimRole}_stand`;
            const leftGripId = `${victimRole}_left_grip`;
            const rightGripId = `${victimRole}_right_grip`;
            const headId = `${victimRole}_head`;

            upsert(cfg.anchors, normalizeAnchor({
                id: standId, role: victimRole, semantic: 'front_chest',
                clearance: true, margin: 0.12, ground_snap: true
            }));
            upsert(cfg.anchors, normalizeAnchor({
                id: leftGripId, role: victimRole, bone: 'left_arm',
                offset: [0, -2, 2], fallback: 'left_shoulder'
            }));
            upsert(cfg.anchors, normalizeAnchor({
                id: rightGripId, role: victimRole, bone: 'right_arm',
                offset: [0, -2, 2], fallback: 'right_shoulder'
            }));
            upsert(cfg.anchors, normalizeAnchor({
                id: headId, role: victimRole, bone: 'head', fallback: 'eye'
            }));

            cfg.roleWarp[attackerRole] ??= [];
            upsert(cfg.roleWarp[attackerRole], normalizeWarp({
                id: `approach_${victimRole}`, start: 0, end: contactTime, target: standId,
                mode: 'hybrid_approach', axes: 'xz', warp_yaw: true, max_distance: 5.0
            }));

            cfg.roleIk[attackerRole] ??= [];
            const rampStart = round6(Math.max(0, contactTime - 0.2));
            const fadeEnd = round6(Math.min(endTime, releaseTime + 0.2));
            upsert(cfg.roleIk[attackerRole], normalizeIk({
                id: 'aim_upper_body', type: 'aim', chain: ['torso', 'head'], weights: [0.35, 0.65],
                target: headId, max_yaw: 75, max_pitch: 60,
                weight: {'0': 0, [formatSec(round6(contactTime * 0.6))]: 1, [formatSec(releaseTime)]: 1, [formatSec(fadeEnd)]: 0}
            }));
            upsert(cfg.roleIk[attackerRole], normalizeIk({
                id: 'left_hand_grip', type: 'two_bone', chain: ['left_arm'], target: leftGripId,
                pole_hint: [0.35, -0.75, -0.55],
                weight: {[formatSec(rampStart)]: 0, [formatSec(contactTime)]: 1, [formatSec(releaseTime)]: 1, [formatSec(fadeEnd)]: 0}
            }));
            upsert(cfg.roleIk[attackerRole], normalizeIk({
                id: 'right_hand_grip', type: 'two_bone', chain: ['right_arm'], target: rightGripId,
                pole_hint: [-0.35, -0.75, -0.55],
                weight: {[formatSec(rampStart)]: 0, [formatSec(contactTime)]: 1, [formatSec(releaseTime)]: 1, [formatSec(fadeEnd)]: 0}
            }));
        }, 'Apply AnimCue Universal Grab preset');
    }

    function summary(clip) {
        const cfg = get(clip);
        let warpCount = 0;
        for (const list of Object.values(cfg.roleWarp)) warpCount += list.length;
        let ikCount = 0;
        for (const list of Object.values(cfg.roleIk)) ikCount += list.length;
        return {
            hasBlend: cfg.blend.in.seconds > 1e-6 || cfg.blend.out.seconds > 1e-6,
            blendIn: cfg.blend.in.seconds,
            blendOut: cfg.blend.out.seconds,
            blendOutMode: cfg.blend.out.mode,
            anchorCount: cfg.anchors.length,
            anchorIds: cfg.anchors.map(a => a.id),
            warpCount,
            ikCount,
            branchCount: cfg.branches.length,
            roleWarpCounts: Object.fromEntries(Object.entries(cfg.roleWarp).map(([k, v]) => [k, v.length])),
            roleIkCounts: Object.fromEntries(Object.entries(cfg.roleIk).map(([k, v]) => [k, v.length]))
        };
    }

    function nonNegNumber(v, fb) {
        const n = Number(v);
        return Number.isFinite(n) && n >= 0 ? n : fb;
    }

    function positiveNumber(v, fb) {
        const n = Number(v);
        return Number.isFinite(n) && n > 0 ? n : fb;
    }

    function clampNum(n, min, max, fb) {
        if (!Number.isFinite(n)) return fb;
        return Math.max(min, Math.min(max, n));
    }

    function enumVal(v, list, fb) {
        const s = String(v ?? '').trim().toLowerCase();
        return list.includes(s) ? s : fb;
    }

    function vec3OrZero(v) {
        if (Array.isArray(v) && v.length === 3 && v.every(x => Number.isFinite(Number(x)))) {
            return v.map(Number);
        }
        return [0, 0, 0];
    }

    function round6(n) {
        return Math.round(Number(n) * 1e6) / 1e6;
    }

    function formatSec(n) {
        const v = round6(n);
        return Number.isInteger(v) ? String(v) : String(v);
    }

    return {
        PROP_KEY,
        SEMANTIC_POINTS,
        WARP_MODES,
        WARP_AXES,
        COLLISION_POLICIES,
        BLEND_CURVES,
        BLEND_OUT_MODES,
        IK_TYPES,
        BRANCH_TRIGGERS,
        register,
        get,
        save,
        update,
        renameRole,
        removeRole,
        normalizeAnchor,
        normalizeWarp,
        normalizeIk,
        normalizeBranch,
        parseWeightSpec,
        formatWeightSpec,
        compileForExport,
        importFromExtension,
        applyUniversalGrabPreset,
        summary
    };
})();
