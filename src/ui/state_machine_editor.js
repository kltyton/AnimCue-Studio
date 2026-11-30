const StateMachineEditor = (() => {
    const SYNC_PATH_STORAGE_KEY = 'animcue_studio_quick_sync_path';

    function openStateMachineDialog(clip) {
        if (!clip) {
            Blockbench.showQuickMessage(Locale.t('err_no_animation'), 2200);
            return;
        }
        const cfg = AdaptiveConfig.get(clip);
        const existing = cfg.state_machine || {
            initial_state: 'grab_start',
            states: {
                grab_start: {scene: clip.name, playback_mode: 'once', max_loops: 0, max_duration: 0, qte_windows: [], transitions: []}
            }
        };
        const stateNames = Object.keys(existing.states || {});
        const svgPreview = renderGraphSvg(existing);
        const dialog = new Dialog({
            id: 'animcue_state_machine_dialog',
            title: Locale.t('dialog_fsm_title'),
            width: 720,
            component: {
                data() {
                    return {
                        jsonText: JSON.stringify(existing, null, 2),
                        svgHtml: svgPreview,
                        errorText: '',
                        stateCount: stateNames.length
                    };
                },
                methods: {
                    updatePreview() {
                        try {
                            const parsed = JSON.parse(this.jsonText);
                            this.svgHtml = renderGraphSvg(parsed);
                            this.stateCount = Object.keys(parsed.states || {}).length;
                            this.errorText = '';
                        } catch (e) {
                            this.errorText = String(e.message || e);
                        }
                    },
                    insertQteTemplate() {
                        const tpl = {
                            initial_state: 'grab_start',
                            states: {
                                grab_start: {
                                    scene: clip.name,
                                    playback_mode: 'once',
                                    max_loops: 0,
                                    max_duration: 0,
                                    qte_windows: [],
                                    transitions: [{trigger: 'on_end', target_state: 'struggle_loop', crossfade_seconds: 0.15}]
                                },
                                struggle_loop: {
                                    scene: clip.name,
                                    playback_mode: 'looping',
                                    max_loops: 3,
                                    max_duration: 4.5,
                                    qte_windows: [{
                                        id: 'break_free',
                                        input_key: 'struggle',
                                        mode: 'mash_count',
                                        start: 0.1,
                                        end: 1.0,
                                        target_value: 5,
                                        success_state: 'escape_out',
                                        fail_state: 'finisher_end',
                                        crossfade_seconds: 0.15
                                    }],
                                    transitions: [{trigger: 'on_timeout', target_state: 'finisher_end', crossfade_seconds: 0.15}]
                                },
                                escape_out: {scene: clip.name, playback_mode: 'once', max_loops: 0, max_duration: 0, qte_windows: [], transitions: []},
                                finisher_end: {scene: clip.name, playback_mode: 'once', max_loops: 0, max_duration: 0, qte_windows: [], transitions: []}
                            }
                        };
                        this.jsonText = JSON.stringify(tpl, null, 2);
                        this.updatePreview();
                    }
                },
                template: `
                    <div style="display:flex;flex-direction:column;gap:8px;">
                        <div style="display:flex;justify-content:space-between;align-items:center;">
                            <span>{{ stateCount }} states</span>
                            <button type="button" @click="insertQteTemplate">${Locale.t('btn_fsm_qte_template')}</button>
                        </div>
                        <div style="border:1px solid var(--color-border);border-radius:4px;background:var(--color-back);padding:6px;overflow:auto;" v-html="svgHtml"></div>
                        <textarea v-model="jsonText" @input="updatePreview" rows="12" style="width:100%;font-family:monospace;font-size:11.5px;"></textarea>
                        <div v-if="errorText" style="color:#f87171;font-size:11.5px;">{{ errorText }}</div>
                    </div>
                `
            },
            onConfirm() {
                try {
                    const parsed = JSON.parse(this.content_vue.jsonText);
                    AdaptiveConfig.update(clip, c => {
                        c.state_machine = AdaptiveConfig.normalizeStateMachine(parsed);
                    }, 'Edit AnimCue state machine');
                    Blockbench.showQuickMessage(Locale.t('msg_saved_adaptive'), 2000);
                    StudioPanel.refresh();
                } catch (e) {
                    Blockbench.showQuickMessage(String(e.message || e), 3000);
                    return false;
                }
            }
        });
        dialog.show();
    }

    function renderGraphSvg(sm) {
        if (!sm || !sm.states || typeof sm.states !== 'object') {
            return '<svg width="660" height="80"><text x="16" y="42" fill="#9ca3af" font-size="12">No states</text></svg>';
        }
        const names = Object.keys(sm.states);
        const cols = Math.max(1, Math.min(4, names.length));
        const nodeW = 140;
        const nodeH = 44;
        const gapX = 28;
        const gapY = 48;
        const pos = {};
        names.forEach((n, idx) => {
            const col = idx % cols;
            const row = Math.floor(idx / cols);
            pos[n] = {x: 16 + col * (nodeW + gapX), y: 20 + row * (nodeH + gapY)};
        });
        const rows = Math.max(1, Math.ceil(names.length / cols));
        const width = Math.max(660, 32 + cols * (nodeW + gapX));
        const height = Math.max(120, 44 + rows * (nodeH + gapY));
        const edges = [];
        for (const [from, st] of Object.entries(sm.states)) {
            for (const tr of st.transitions || []) {
                if (tr.target_state && pos[tr.target_state]) {
                    edges.push({from, to: tr.target_state, color: '#60a5fa', label: tr.trigger || ''});
                }
            }
            for (const q of st.qte_windows || []) {
                if (q.success_state && pos[q.success_state]) {
                    edges.push({from, to: q.success_state, color: '#34d399', label: 'QTE OK'});
                }
                if (q.fail_state && pos[q.fail_state]) {
                    edges.push({from, to: q.fail_state, color: '#f87171', label: 'QTE FAIL'});
                }
            }
        }
        let svg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">`;
        for (const e of edges) {
            const a = pos[e.from];
            const b = pos[e.to];
            const x1 = a.x + nodeW / 2;
            const y1 = a.y + nodeH / 2;
            const x2 = b.x + nodeW / 2;
            const y2 = b.y + nodeH / 2;
            const mx = (x1 + x2) / 2;
            const my = (y1 + y2) / 2 - 14;
            svg += `<path d="M ${x1} ${y1} Q ${mx} ${my} ${x2} ${y2}" stroke="${e.color}" stroke-width="1.6" fill="none" opacity="0.85"/>`;
        }
        for (const name of names) {
            const st = sm.states[name] || {};
            const p = pos[name];
            const isInit = sm.initial_state === name;
            const isLoop = st.playback_mode === 'looping';
            const stroke = isInit ? '#22d3ee' : (isLoop ? '#f59e0b' : '#64748b');
            const badge = isLoop ? ' [LOOP]' : '';
            const safeName = String(name).replace(/[<>&"]/g, '');
            svg += `<rect x="${p.x}" y="${p.y}" width="${nodeW}" height="${nodeH}" rx="6" fill="#1e293b" stroke="${stroke}" stroke-width="2"/>`;
            svg += `<text x="${p.x + 8}" y="${p.y + 19}" fill="#f8fafc" font-size="11.5" font-weight="600">${safeName}${badge}</text>`;
            svg += `<text x="${p.x + 8}" y="${p.y + 34}" fill="#94a3b8" font-size="10">QTE:${(st.qte_windows || []).length} · TR:${(st.transitions || []).length}</text>`;
        }
        svg += '</svg>';
        return svg;
    }

    function openMatcherDialog(clip) {
        if (!clip) return;
        const cfg = AdaptiveConfig.get(clip);
        const m = cfg.match || AdaptiveConfig.emptyMatch();
        new Dialog({
            id: 'animcue_matcher_dialog',
            title: Locale.t('dialog_matcher_title'),
            form: {
                enabled: {label: Locale.t('field_match_enabled'), type: 'checkbox', value: Boolean(cfg.match)},
                sector: {label: Locale.t('field_match_sector'), type: 'select', value: m.sector || 'any', options: {
                    any: 'ANY', front: 'FRONT', back: 'BACK', left: 'LEFT', right: 'RIGHT'
                }},
                min_dist: {label: Locale.t('field_match_min_dist'), type: 'number', value: m.distance ? m.distance[0] : 0, min: 0, step: 0.1},
                max_dist: {label: Locale.t('field_match_max_dist'), type: 'number', value: m.distance ? m.distance[1] : 4, min: 0, step: 0.1},
                min_height: {label: Locale.t('field_match_min_height'), type: 'number', value: m.target_height ? m.target_height[0] : 0.4, min: 0, step: 0.1},
                max_height: {label: Locale.t('field_match_max_height'), type: 'number', value: m.target_height ? m.target_height[1] : 3.5, min: 0, step: 0.1},
                require_env: {label: Locale.t('field_match_req_env'), type: 'text', value: (m.require_environment || []).join(', ')},
                priority: {label: Locale.t('field_branch_priority'), type: 'number', value: m.priority || 0, step: 1}
            },
            onConfirm(form) {
                AdaptiveConfig.update(clip, c => {
                    if (!form.enabled) {
                        c.match = null;
                    } else {
                        c.match = AdaptiveConfig.normalizeMatch({
                            sector: form.sector,
                            distance: [Number(form.min_dist), Number(form.max_dist)],
                            target_height: [Number(form.min_height), Number(form.max_height)],
                            require_environment: String(form.require_env || '').split(',').map(s => s.trim()).filter(Boolean),
                            priority: Number(form.priority) || 0,
                            weight: 1.0
                        });
                    }
                }, 'Edit AnimCue dynamic matcher');
                Blockbench.showQuickMessage(Locale.t('msg_saved_adaptive'), 2000);
                StudioPanel.refresh();
            }
        }).show();
    }

    function openSocketsDialog(clip) {
        if (!clip) return;
        const cfg = AdaptiveConfig.get(clip);
        new Dialog({
            id: 'animcue_sockets_dialog',
            title: Locale.t('dialog_sockets_title'),
            form: {
                sockets_json: {
                    label: Locale.t('field_sockets_json'),
                    type: 'textarea',
                    value: JSON.stringify(cfg.sockets || [], null, 2)
                }
            },
            onConfirm(form) {
                try {
                    const arr = JSON.parse(form.sockets_json || '[]');
                    if (!Array.isArray(arr)) throw new Error('Expected JSON array');
                    AdaptiveConfig.update(clip, c => {
                        c.sockets = arr.map(AdaptiveConfig.normalizeSocket).filter(Boolean);
                    }, 'Edit AnimCue sockets');
                    AdaptiveGizmos.refresh();
                    StudioPanel.refresh();
                } catch (e) {
                    Blockbench.showQuickMessage(String(e.message || e), 3000);
                    return false;
                }
            }
        }).show();
    }

    function quickSyncExport(clip) {
        if (typeof InteractionCodec === 'undefined') return;
        let savedPath = '';
        try { savedPath = localStorage.getItem(SYNC_PATH_STORAGE_KEY) || ''; } catch (_ignore) {}
        if (!savedPath && typeof Blockbench !== 'undefined' && Blockbench.isWeb) {
            InteractionCodec.exportDialog();
            return;
        }
        new Dialog({
            id: 'animcue_quick_sync_dialog',
            title: Locale.t('dialog_quick_sync_title'),
            form: {
                target_path: {label: Locale.t('field_quick_sync_path'), type: 'text', value: savedPath}
            },
            onConfirm(form) {
                const target = String(form.target_path || '').trim();
                if (!target) return;
                try { localStorage.setItem(SYNC_PATH_STORAGE_KEY, target); } catch (_ignore) {}
                const compiled = InteractionCodec.compile([clip || Animation.selected].filter(Boolean), {includeCamera: true});
                if (typeof Blockbench !== 'undefined' && Blockbench.writeFile) {
                    Blockbench.writeFile(target, {content: JSON.stringify(compiled.document, null, 2)});
                    Blockbench.showQuickMessage(Locale.t('msg_quick_synced', {path: target}), 2400);
                }
            }
        }).show();
    }

    return {
        openStateMachineDialog,
        openMatcherDialog,
        openSocketsDialog,
        quickSyncExport,
        renderGraphSvg
    };
})();
