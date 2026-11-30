const AdaptiveDialogs = (() => {
    const guard = StudioDialogs.guard;

    function requireClip() {
        if (!StudioDialogs.ready()) throw new Error(Locale.t('err_no_project'));
        return Animation.selected || Participants.ensureDefaultAnimation();
    }

    function roleOptions(includeEmpty = false) {
        const opts = includeEmpty ? {'': '—'} : {};
        for (const root of Participants.roots()) {
            const r = root[Participants.slotKey]?.role;
            if (r) opts[r] = r;
        }
        return opts;
    }

    function enumOptions(values, includeEmpty = false) {
        const opts = includeEmpty ? {'': '—'} : {};
        for (const v of values) opts[v] = v;
        return opts;
    }

    function currentSelectedBone() {
        const g = Group.first_selected;
        if (!g) return {role: '', bone: ''};
        const root = Participants.rootOf(g);
        const role = root?.[Participants.slotKey]?.role || '';
        const bone = g === root ? '' : (g[Participants.boneKey] || g.name || '');
        return {role, bone};
    }

    function openListManager({id, title, items, onAdd, onEdit, onDelete}) {
        const dialog = new Dialog({
            id,
            title,
            buttons: [Locale.t('btn_add_item'), Locale.t('btn_close')],
            confirmIndex: 1,
            cancelIndex: 1,
            component: {
                data() {
                    return {items};
                },
                methods: {
                    t: (key, params) => Locale.t(key, params),
                    editItem(idx) {
                        dialog.hide();
                        onEdit(idx);
                    },
                    deleteItem(idx) {
                        dialog.hide();
                        onDelete(idx);
                    }
                },
                template: `
                    <div style="display:flex;flex-direction:column;gap:6px;min-width:340px;">
                        <div v-if="!items.length" style="padding:14px;text-align:center;opacity:0.7;border:1px dashed var(--color-border);border-radius:4px;">
                            —
                        </div>
                        <div v-else style="max-height:280px;overflow-y:auto;display:flex;flex-direction:column;gap:5px;">
                            <div v-for="(item, idx) in items" :key="item.key"
                                 style="display:flex;align-items:center;gap:8px;padding:6px 8px;border:1px solid var(--color-border);border-radius:4px;background:var(--color-back);">
                                <div style="flex:1;min-width:0;">
                                    <div style="font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">{{ item.title }}</div>
                                    <div style="font-size:11px;opacity:0.75;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">{{ item.sub }}</div>
                                </div>
                                <button type="button" style="min-width:0;padding:2px 8px;" @click="editItem(idx)">{{ t('btn_edit_item') }}</button>
                                <button type="button" style="min-width:0;padding:2px 8px;" @click="deleteItem(idx)">{{ t('btn_delete_item') }}</button>
                            </div>
                        </div>
                    </div>
                `
            },
            onButton(index) {
                if (index === 0) {
                    dialog.hide();
                    onAdd();
                    return false;
                }
            }
        });
        dialog.show();
    }

    function editBlend(clipArg) {
        const clip = clipArg || requireClip();
        const cfg = AdaptiveConfig.get(clip);
        new Dialog({
            id: 'animcue_blend_dialog',
            title: Locale.t('dialog_blend_title'),
            form: {
                inSeconds: {label: Locale.t('field_blend_in'), type: 'number', value: cfg.blend.in.seconds, min: 0, step: 0.05},
                inCurve: {label: Locale.t('field_blend_in_curve'), type: 'select', options: enumOptions(AdaptiveConfig.BLEND_CURVES), value: cfg.blend.in.curve},
                outSeconds: {label: Locale.t('field_blend_out'), type: 'number', value: cfg.blend.out.seconds, min: 0, step: 0.05},
                outCurve: {label: Locale.t('field_blend_out_curve'), type: 'select', options: enumOptions(AdaptiveConfig.BLEND_CURVES), value: cfg.blend.out.curve},
                outMode: {label: Locale.t('field_blend_out_mode'), type: 'select', options: enumOptions(AdaptiveConfig.BLEND_OUT_MODES), value: cfg.blend.out.mode},
                blendRoot: {label: Locale.t('field_blend_root'), type: 'checkbox', value: cfg.blend.in.root},
                blendBones: {label: Locale.t('field_blend_bones'), type: 'checkbox', value: cfg.blend.in.bones},
                blendCamera: {label: Locale.t('field_blend_camera'), type: 'checkbox', value: cfg.blend.in.camera}
            },
            onConfirm: guard(res => {
                AdaptiveConfig.update(clip, next => {
                    next.blend.in = {
                        seconds: Number(res.inSeconds) || 0,
                        curve: res.inCurve,
                        root: Boolean(res.blendRoot),
                        bones: Boolean(res.blendBones),
                        camera: Boolean(res.blendCamera)
                    };
                    next.blend.out = {
                        seconds: Number(res.outSeconds) || 0,
                        curve: res.outCurve,
                        mode: res.outMode,
                        root: Boolean(res.blendRoot),
                        bones: Boolean(res.blendBones),
                        camera: Boolean(res.blendCamera)
                    };
                }, 'Edit AnimCue scene blend');
                Blockbench.showQuickMessage(Locale.t('msg_saved_adaptive'), 2200);
            })
        }).show();
    }

    function manageAnchors(clipArg) {
        const clip = clipArg || requireClip();
        const cfg = AdaptiveConfig.get(clip);
        const items = cfg.anchors.map((a, idx) => ({
            key: `${a.id}_${idx}`,
            title: a.id,
            sub: [a.role, a.bone ? `bone:${a.bone}` : '', a.semantic || a.fallback, a.clearance ? `clearance+${a.margin}` : ''].filter(Boolean).join(' · ')
        }));
        openListManager({
            id: 'animcue_anchors_mgr',
            title: Locale.t('dialog_anchors_title', {clip: clip.name}),
            items,
            onAdd: () => editAnchor(clip, -1),
            onEdit: idx => editAnchor(clip, idx),
            onDelete: idx => {
                AdaptiveConfig.update(clip, next => { next.anchors.splice(idx, 1); }, 'Delete AnimCue anchor');
                manageAnchors(clip);
            }
        });
    }

    function editAnchor(clip, index) {
        const cfg = AdaptiveConfig.get(clip);
        const sel = currentSelectedBone();
        const existing = index >= 0 ? cfg.anchors[index] : {
            id: sel.role ? `${sel.role}_${sel.bone || 'anchor'}` : `anchor_${cfg.anchors.length + 1}`,
            role: sel.role || Participants.roots()[0]?.[Participants.slotKey]?.role || '',
            bone: sel.bone || '',
            offset: [0, 0, 0],
            semantic: '',
            fallback: 'chest',
            clearance: false,
            margin: 0.12,
            ground_snap: false
        };
        new Dialog({
            id: 'animcue_anchor_edit',
            title: Locale.t('dialog_anchor_edit'),
            form: {
                id: {label: Locale.t('field_anchor_id'), type: 'text', value: existing.id},
                role: {label: Locale.t('field_anchor_role'), type: 'select', options: roleOptions(true), value: existing.role},
                bone: {label: Locale.t('field_anchor_bone'), type: 'text', value: existing.bone},
                offset: {label: Locale.t('field_anchor_offset'), type: 'vector', value: existing.offset},
                semantic: {label: Locale.t('field_anchor_semantic'), type: 'select', options: enumOptions(AdaptiveConfig.SEMANTIC_POINTS, true), value: existing.semantic},
                fallback: {label: Locale.t('field_anchor_fallback'), type: 'select', options: enumOptions(AdaptiveConfig.SEMANTIC_POINTS), value: existing.fallback || 'chest'},
                clearance: {label: Locale.t('field_anchor_clearance'), type: 'checkbox', value: existing.clearance},
                margin: {label: Locale.t('field_anchor_margin'), type: 'number', value: existing.margin, min: 0, step: 0.02},
                ground_snap: {label: Locale.t('field_anchor_ground_snap'), type: 'checkbox', value: existing.ground_snap}
            },
            onConfirm: guard(res => {
                const entry = AdaptiveConfig.normalizeAnchor({
                    id: res.id,
                    role: res.role,
                    bone: res.bone,
                    offset: res.offset,
                    semantic: res.semantic,
                    fallback: res.fallback,
                    clearance: Boolean(res.clearance),
                    margin: Number(res.margin) || 0,
                    ground_snap: Boolean(res.ground_snap)
                });
                if (!entry) throw new Error(Locale.t('err_anchor_needs_role_or_pos', {id: res.id || ''}));
                AdaptiveConfig.update(clip, next => {
                    if (index >= 0) next.anchors[index] = entry;
                    else next.anchors.push(entry);
                }, 'Edit AnimCue target anchor');
                manageAnchors(clip);
            })
        }).show();
    }

    function resolveRole(roleArg) {
        if (roleArg) return roleArg;
        const selected = Participants.rootOf(Group.first_selected ?? Outliner.selected[0]);
        if (selected?.[Participants.slotKey]?.role) return selected[Participants.slotKey].role;
        const first = Participants.roots()[0]?.[Participants.slotKey]?.role;
        if (!first) throw new Error(Locale.t('err_select_participant'));
        return first;
    }

    function manageWarp(roleArg, clipArg) {
        const clip = clipArg || requireClip();
        const role = resolveRole(roleArg);
        const list = AdaptiveConfig.get(clip).roleWarp[role] || [];
        const items = list.map((w, idx) => ({
            key: `${w.id}_${idx}`,
            title: `${w.id} (${w.start}s → ${w.end}s)`,
            sub: `${w.mode} · target:${w.target} · ${w.axes}${w.warp_yaw ? ' + yaw' : ''}`
        }));
        openListManager({
            id: 'animcue_warp_mgr',
            title: Locale.t('dialog_warp_title', {role}),
            items,
            onAdd: () => editWarp(clip, role, -1),
            onEdit: idx => editWarp(clip, role, idx),
            onDelete: idx => {
                AdaptiveConfig.update(clip, next => {
                    next.roleWarp[role]?.splice(idx, 1);
                }, 'Delete AnimCue warp window');
                manageWarp(role, clip);
            }
        });
    }

    function editWarp(clip, role, index) {
        const cfg = AdaptiveConfig.get(clip);
        const list = cfg.roleWarp[role] || [];
        const now = Math.round((typeof Timeline !== 'undefined' ? (Timeline.time || 0) : 0) * 1000) / 1000;
        const existing = index >= 0 ? list[index] : {
            id: `warp_${list.length + 1}`,
            start: now,
            end: Math.round((now + 0.35) * 1000) / 1000,
            target: cfg.anchors[0]?.id || '',
            mode: 'hybrid_approach',
            axes: 'xz',
            warp_yaw: true,
            arc_length_weighted: true,
            max_distance: 6.0,
            collision: 'slide'
        };
        new Dialog({
            id: 'animcue_warp_edit',
            title: Locale.t('dialog_warp_edit'),
            form: {
                id: {label: Locale.t('field_warp_id'), type: 'text', value: existing.id},
                start: {label: Locale.t('field_warp_start'), type: 'number', value: existing.start, min: 0, step: 0.05},
                end: {label: Locale.t('field_warp_end'), type: 'number', value: existing.end, min: 0.05, step: 0.05},
                target: {label: Locale.t('field_warp_target'), type: 'text', value: existing.target},
                mode: {label: Locale.t('field_warp_mode'), type: 'select', options: enumOptions(AdaptiveConfig.WARP_MODES), value: existing.mode},
                axes: {label: Locale.t('field_warp_axes'), type: 'select', options: enumOptions(AdaptiveConfig.WARP_AXES), value: existing.axes},
                warp_yaw: {label: Locale.t('field_warp_yaw'), type: 'checkbox', value: existing.warp_yaw},
                arc_length_weighted: {label: Locale.t('field_warp_arc'), type: 'checkbox', value: existing.arc_length_weighted},
                max_distance: {label: Locale.t('field_warp_max_dist'), type: 'number', value: existing.max_distance, min: 0.25, step: 0.5},
                collision: {label: Locale.t('field_warp_collision'), type: 'select', options: enumOptions(AdaptiveConfig.COLLISION_POLICIES), value: existing.collision}
            },
            onConfirm: guard(res => {
                if (Number(res.end) <= Number(res.start)) throw new Error(Locale.t('err_invalid_window', {id: res.id || ''}));
                const entry = AdaptiveConfig.normalizeWarp(res);
                if (!entry) throw new Error(Locale.t('err_invalid_window', {id: res.id || ''}));
                AdaptiveConfig.update(clip, next => {
                    next.roleWarp[role] ??= [];
                    if (index >= 0) next.roleWarp[role][index] = entry;
                    else next.roleWarp[role].push(entry);
                }, 'Edit AnimCue motion warping');
                manageWarp(role, clip);
            })
        }).show();
    }

    function manageIk(roleArg, clipArg) {
        const clip = clipArg || requireClip();
        const role = resolveRole(roleArg);
        const list = AdaptiveConfig.get(clip).roleIk[role] || [];
        const items = list.map((ik, idx) => ({
            key: `${ik.id}_${idx}`,
            title: `${ik.id} [${ik.type}]`,
            sub: `${ik.chain.join(' → ')} · target:${ik.target} · w:${AdaptiveConfig.formatWeightSpec(ik.weight)}`
        }));
        openListManager({
            id: 'animcue_ik_mgr',
            title: Locale.t('dialog_ik_title', {role}),
            items,
            onAdd: () => editIk(clip, role, -1),
            onEdit: idx => editIk(clip, role, idx),
            onDelete: idx => {
                AdaptiveConfig.update(clip, next => {
                    next.roleIk[role]?.splice(idx, 1);
                }, 'Delete AnimCue IK constraint');
                manageIk(role, clip);
            }
        });
    }

    function editIk(clip, role, index) {
        const cfg = AdaptiveConfig.get(clip);
        const list = cfg.roleIk[role] || [];
        const sel = currentSelectedBone();
        const existing = index >= 0 ? list[index] : {
            id: `ik_${list.length + 1}`,
            type: 'two_bone',
            chain: [sel.role === role && sel.bone ? sel.bone : 'right_arm'],
            weights: [],
            target: cfg.anchors[0]?.id || '',
            pole_hint: [0, -0.35, -1],
            weight: 1.0,
            max_yaw: 75,
            max_pitch: 60,
            max_iterations: 8
        };
        new Dialog({
            id: 'animcue_ik_edit',
            title: Locale.t('dialog_ik_edit'),
            form: {
                id: {label: Locale.t('field_ik_id'), type: 'text', value: existing.id},
                type: {label: Locale.t('field_ik_type'), type: 'select', options: enumOptions(AdaptiveConfig.IK_TYPES), value: existing.type},
                chain: {label: Locale.t('field_ik_chain'), type: 'text', value: existing.chain.join(', ')},
                weights: {label: Locale.t('field_ik_weights'), type: 'text', value: existing.weights.join(', ')},
                target: {label: Locale.t('field_ik_target'), type: 'text', value: existing.target},
                pole_hint: {label: Locale.t('field_ik_pole'), type: 'vector', value: existing.pole_hint},
                weight: {label: Locale.t('field_ik_weight'), type: 'text', value: AdaptiveConfig.formatWeightSpec(existing.weight)},
                max_yaw: {label: Locale.t('field_ik_max_yaw'), type: 'number', value: existing.max_yaw, min: 0, max: 180, step: 5},
                max_pitch: {label: Locale.t('field_ik_max_pitch'), type: 'number', value: existing.max_pitch, min: 0, max: 180, step: 5},
                max_iterations: {label: Locale.t('field_ik_iterations'), type: 'number', value: existing.max_iterations, min: 1, max: 32, step: 1}
            },
            onConfirm: guard(res => {
                const entry = AdaptiveConfig.normalizeIk({
                    ...res,
                    weight: AdaptiveConfig.parseWeightSpec(res.weight, 1.0)
                });
                if (!entry) throw new Error(Locale.t('err_invalid_window', {id: res.id || ''}));
                AdaptiveConfig.update(clip, next => {
                    next.roleIk[role] ??= [];
                    if (index >= 0) next.roleIk[role][index] = entry;
                    else next.roleIk[role].push(entry);
                }, 'Edit AnimCue IK constraint');
                manageIk(role, clip);
            })
        }).show();
    }

    function manageBranches(clipArg) {
        const clip = clipArg || requireClip();
        const list = AdaptiveConfig.get(clip).branches;
        const items = list.map((b, idx) => ({
            key: `${b.id}_${idx}`,
            title: `${b.id} (${b.trigger}${b.trigger === 'marker' ? ':' + b.marker : (b.trigger === 'window' ? ` ${b.start}–${b.end}s` : '')})`,
            sub: `if ${b.condition} → ${b.target} (fade ${b.blend_seconds}s, p=${b.priority})`
        }));
        openListManager({
            id: 'animcue_branches_mgr',
            title: Locale.t('dialog_branches_title', {clip: clip.name}),
            items,
            onAdd: () => editBranch(clip, -1),
            onEdit: idx => editBranch(clip, idx),
            onDelete: idx => {
                AdaptiveConfig.update(clip, next => { next.branches.splice(idx, 1); }, 'Delete AnimCue branch');
                manageBranches(clip);
            }
        });
    }

    function editBranch(clip, index) {
        const list = AdaptiveConfig.get(clip).branches;
        const otherClip = (Animation.all ?? []).find(a => a !== clip)?.name || '';
        const existing = index >= 0 ? list[index] : {
            id: `branch_${list.length + 1}`,
            trigger: 'marker',
            marker: '',
            start: 0,
            end: Math.min(Number(clip.length) || 1, 0.5),
            condition: '',
            target: otherClip,
            blend_seconds: 0.18,
            priority: 10
        };
        new Dialog({
            id: 'animcue_branch_edit',
            title: Locale.t('dialog_branch_edit'),
            form: {
                id: {label: Locale.t('field_branch_id'), type: 'text', value: existing.id},
                trigger: {label: Locale.t('field_branch_trigger'), type: 'select', options: enumOptions(AdaptiveConfig.BRANCH_TRIGGERS), value: existing.trigger},
                marker: {label: Locale.t('field_branch_marker'), type: 'text', value: existing.marker},
                start: {label: Locale.t('field_branch_start'), type: 'number', value: existing.start, min: 0, step: 0.05},
                end: {label: Locale.t('field_branch_end'), type: 'number', value: existing.end, min: 0, step: 0.05},
                condition: {label: Locale.t('field_branch_condition'), type: 'text', value: existing.condition},
                target: {label: Locale.t('field_branch_target'), type: 'text', value: existing.target},
                blend_seconds: {label: Locale.t('field_branch_blend'), type: 'number', value: existing.blend_seconds, min: 0, step: 0.05},
                priority: {label: Locale.t('field_branch_priority'), type: 'number', value: existing.priority, step: 1}
            },
            onConfirm: guard(res => {
                if (res.trigger === 'marker' && !String(res.marker || '').trim()) {
                    throw new Error(Locale.t('err_branch_needs_marker', {id: res.id || ''}));
                }
                const entry = AdaptiveConfig.normalizeBranch(res);
                if (!entry) throw new Error(Locale.t('err_invalid_window', {id: res.id || ''}));
                AdaptiveConfig.update(clip, next => {
                    if (index >= 0) next.branches[index] = entry;
                    else next.branches.push(entry);
                }, 'Edit AnimCue branch rule');
                manageBranches(clip);
            })
        }).show();
    }

    function universalGrabPreset(clipArg) {
        const clip = clipArg || requireClip();
        const roots = Participants.roots();
        if (roots.length < 2) throw new Error(Locale.t('err_preset_distinct_roles'));
        const roleOpts = roleOptions(false);
        const roleNames = Object.keys(roleOpts);
        new Dialog({
            id: 'animcue_preset_grab',
            title: Locale.t('dialog_preset_grab_title'),
            form: {
                attacker: {label: Locale.t('field_preset_attacker'), type: 'select', options: roleOpts, value: roleNames[0]},
                victim: {label: Locale.t('field_preset_victim'), type: 'select', options: roleOpts, value: roleNames[1]},
                contactTime: {label: Locale.t('field_preset_contact'), type: 'number', value: 0.35, min: 0.05, step: 0.05},
                releaseTime: {label: Locale.t('field_preset_release'), type: 'number', value: 0.9, min: 0.1, step: 0.05}
            },
            onConfirm: guard(res => {
                AdaptiveConfig.applyUniversalGrabPreset(clip, res.attacker, res.victim, {
                    contactTime: Number(res.contactTime),
                    releaseTime: Number(res.releaseTime)
                });
                Blockbench.showQuickMessage(Locale.t('msg_preset_grab_applied', {
                    attacker: res.attacker,
                    victim: res.victim
                }), 3200);
            })
        }).show();
    }

    return {
        editBlend,
        manageAnchors,
        manageWarp,
        manageIk,
        manageBranches,
        universalGrabPreset
    };
})();
