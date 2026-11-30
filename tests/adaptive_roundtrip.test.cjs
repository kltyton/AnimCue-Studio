const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const repoRoot = path.resolve(__dirname, '..');
const srcFiles = [
    'src/i18n/locale.js',
    'src/compat/pal_bridge.js',
    'src/project/scene_format.js',
    'src/project/camera.js',
    'src/project/participants.js',
    'src/project/adaptive_config.js',
    'src/viewport/ik_preview.js',
    'src/viewport/adaptive_gizmos.js',
    'src/assets/vanilla.js',
    'src/animation/codec.js',
    'src/ui/state_machine_editor.js'
];

// Minimal Blockbench runtime mock sufficient to load & exercise Locale, Participants, AdaptiveConfig, and InteractionCodec.
class MockGroup {
    constructor(opts = {}) {
        this.name = opts.name || 'group';
        this.uuid = opts.uuid || ('uuid_' + Math.random().toString(36).slice(2));
        this.children = [];
        this.parent = 'root';
        this.visibility = true;
        Object.assign(this, opts);
    }
    select() {}
}
MockGroup.all = [];

class MockBoneAnimator {
    constructor(group) {
        this.group = group;
        this.position = [];
        this.rotation = [];
        this.scale = [];
        this.keyframes = [];
    }
    addKeyframe(opts) {
        const kf = {
            time: opts.time,
            channel: opts.channel,
            data_points: opts.data_points,
            interpolation: opts.interpolation || 'linear'
        };
        this[opts.channel]?.push(kf);
        this.keyframes.push(kf);
        return kf;
    }
    addToTimeline() {}
}

class MockEffectAnimator {
    constructor(clip) {
        this.clip = clip;
        this.keyframes = [];
    }
    addKeyframe(opts) {
        const kf = {time: opts.time, channel: opts.channel, data_points: opts.data_points};
        this.keyframes.push(kf);
        return kf;
    }
    addToTimeline() {}
}

class MockAnimation {
    constructor(opts = {}) {
        this.name = opts.name || 'anim';
        this.length = opts.length || 0;
        this.loop = opts.loop || 'once';
        this.snapping = opts.snapping || 20;
        this.animators = {};
    }
    add() {
        MockAnimation.all.push(this);
        return this;
    }
    select() {
        MockAnimation.selected = this;
        return this;
    }
    getBoneAnimator(group) {
        if (!this.animators[group.uuid]) this.animators[group.uuid] = new MockBoneAnimator(group);
        return this.animators[group.uuid];
    }
}
MockAnimation.all = [];
MockAnimation.selected = null;

function negMockAxis(v) {
    if (typeof v === 'number') return -v;
    if (typeof v === 'string') {
        const s = v.trim();
        return s.startsWith('-(') && s.endsWith(')') ? s.slice(2, -1).trim() : `-(${s})`;
    }
    return 0;
}

function compileMockAnimation(clip) {
    const bones = {};
    for (const anim of Object.values(clip.animators)) {
        if (!(anim instanceof MockBoneAnimator)) continue;
        const b = {};
        for (const ch of ['position', 'rotation', 'scale']) {
            if (!anim[ch].length) continue;
            const curve = {};
            for (const kf of anim[ch]) {
                const pt = kf.data_points[kf.data_points.length - 1];
                const vec = [
                    ch === 'position' ? negMockAxis(pt.x) : (ch === 'rotation' ? negMockAxis(pt.x) : pt.x),
                    ch === 'rotation' ? negMockAxis(pt.y) : pt.y,
                    pt.z
                ];
                curve[String(kf.time)] = kf.interpolation === 'catmullrom'
                    ? {post: vec, lerp_mode: 'catmullrom'} : vec;
            }
            b[ch] = curve;
        }
        if (Object.keys(b).length) bones[anim.group.name] = b;
    }
    const timeline = {};
    for (const kf of clip.animators?.effects?.keyframes ?? []) {
        if (kf.channel === 'timeline') {
            const lines = kf.data_points.map(p => p.script);
            timeline[String(kf.time)] = lines.length === 1 ? lines[0] : lines;
        }
    }
    const out = {animation_length: clip.length, bones};
    if (Object.keys(timeline).length) out.timeline = timeline;
    return out;
}

const sandbox = {
    console,
    Math,
    Number,
    Object,
    Array,
    Map,
    Set,
    String,
    Boolean,
    JSON,
    Error,
    RegExp,
    structuredClone,
    Group: MockGroup,
    Animation: MockAnimation,
    EffectAnimator: MockEffectAnimator,
    Outliner: {root: [], selected: []},
    Property: class { constructor() {} delete() {} },
    Modes: {options: {animate: {select() {}}, edit: {select() {}}}, animate: false, edit: true},
    Animator: {preview() {}},
    StudioPanel: {refresh() {}},
    Blockbench: {showQuickMessage() {}, showMessageBox() {}, on() {}, removeListener() {}},
    AnimationCodec: {codecs: {bedrock: {compileAnimation: compileMockAnimation}}},
    Language: {
        code: 'en',
        translations: {},
        addTranslations(lang, table) { this.translations[lang] = table; }
    },
    Formats: {free: {}},
    Codecs: {project: {}},
    Project: {name: 'test_scene', saved: true},
    Timeline: {time: 0, playing: false}
};
sandbox.globalThis = sandbox;

const combined = srcFiles.map(f => fs.readFileSync(path.join(repoRoot, f), 'utf8')).join('\n')
    + '\nthis.__exports = { Locale, Participants, AdaptiveConfig, InteractionCodec, IkPreview, AdaptiveGizmos, StateMachineEditor };\n';
vm.runInNewContext(combined, sandbox, {filename: 'animcue_studio_test_bundle.js'});

const {Locale, Participants, AdaptiveConfig, InteractionCodec, IkPreview, AdaptiveGizmos, StateMachineEditor} = sandbox.__exports;
Locale.register();

// 1. Test Locale key parity across en / zh / zh_tw
const enKeys = Object.keys(sandbox.Language.translations.en).sort();
const zhKeys = Object.keys(sandbox.Language.translations.zh).sort();
const twKeys = Object.keys(sandbox.Language.translations.zh_tw).sort();
assert.deepEqual(enKeys, zhKeys, 'en and zh locale keys must match 100%');
assert.deepEqual(enKeys, twKeys, 'en and zh_tw locale keys must match 100%');
console.log(`PASS LocaleParity keys=${enKeys.length}`);

// 2. Build mock scene with attacker & victim actors
function makeActor(role, id, boneNames) {
    const root = new MockGroup({name: role, [Participants.slotKey]: {role, type: 'entity', id, rigMode: 'generic'}});
    MockGroup.all.push(root);
    sandbox.Outliner.root.push(root);
    for (const b of boneNames) {
        const child = new MockGroup({name: `${role}_${b}`, [Participants.boneKey]: b, parent: root});
        root.children.push(child);
        MockGroup.all.push(child);
    }
    return root;
}
const attackerRoot = makeActor('attacker', 'minecraft:player', ['head', 'torso', 'left_arm', 'right_arm']);
const victimRoot = makeActor('victim', 'minecraft:zombie', ['head', 'body', 'left_arm', 'right_arm']);

// 3. Round-trip the REAL universal_grab.animation.json from kltyton/AnimCue!
const grabExamplePath = path.resolve(repoRoot, '../26.2/互动动画/examples/universal-grab/universal_grab.animation.json');
const originalGrab = JSON.parse(fs.readFileSync(grabExamplePath, 'utf8'));
const importRes = InteractionCodec.importSceneDocument(originalGrab, {fileName: 'universal_grab.animation.json'});
assert.equal(importRes.clipsCreated, 2, 'Should import both grab and grab_escape clips');
assert.equal(importRes.unmatchedRoles.length, 0, 'All roles should match');

const exported = InteractionCodec.buildDocument(MockAnimation.all, Participants.roots(), {includeStaticVisible: true});
const extGrab = exported.document['interactive_animation:interactions']['animation.universal.grab'];
assert.ok(extGrab, 'Exported document must contain animation.universal.grab interaction');
assert.equal(extGrab.blend.in.seconds, 0.15);
assert.equal(extGrab.blend.out.seconds, 0.2);
assert.equal(extGrab.blend.out.mode, 'post_release');
assert.equal(Object.keys(extGrab.anchors).length, 4, 'All 4 dynamic anchors preserved');
assert.equal(extGrab.anchors.victim_stand.clearance, true);
assert.equal(extGrab.anchors.victim_stand.ground_snap, true);
assert.equal(extGrab.branches.length, 1, 'Branch rule preserved');
assert.equal(extGrab.branches[0].id, 'counter_escape');
assert.equal(extGrab.branches[0].marker, 'check_escape');

const expAttacker = extGrab.participants.find(p => p.role === 'attacker');
assert.ok(expAttacker, 'attacker participant present');
assert.equal(expAttacker.motion_warping.length, 1, 'Motion Warping window preserved');
assert.equal(expAttacker.motion_warping[0].mode, 'hybrid_approach');
assert.equal(expAttacker.ik.length, 3, 'All 3 IK constraints preserved');
assert.equal(expAttacker.ik.find(i => i.id === 'aim_upper_body').type, 'aim');
assert.equal(expAttacker.ik.find(i => i.id === 'right_hand_grip').type, 'two_bone');
assert.equal(exported.stats.anchorCount, 4);
assert.equal(exported.stats.warpCount, 1);
assert.equal(exported.stats.ikCount, 3);
assert.equal(exported.stats.branchCount, 1);
console.log('PASS UniversalGrabRoundTrip');

// Optionally emit round-tripped JSON for cross-runtime Java SceneReader verification
if (process.env.ANIMCUE_ROUNDTRIP_OUT) {
    fs.writeFileSync(process.env.ANIMCUE_ROUNDTRIP_OUT, JSON.stringify(exported.document, null, 2) + '\n', 'utf8');
}

// 4. Test Universal Grab Preset + Role Rename Synchronization
const freshClip = new MockAnimation({name: 'animation.preset.test', length: 1.0}).add();
AdaptiveConfig.applyUniversalGrabPreset(freshClip, 'attacker', 'victim', {contactTime: 0.3, releaseTime: 0.85});
const presetSummary = AdaptiveConfig.summary(freshClip);
assert.equal(presetSummary.hasBlend, true);
assert.equal(presetSummary.anchorCount, 4);
assert.equal(presetSummary.warpCount, 1);
assert.equal(presetSummary.ikCount, 3);

AdaptiveConfig.renameRole('victim', 'target_mob');
const afterRename = AdaptiveConfig.get(freshClip);
assert.ok(afterRename.anchors.every(a => a.role === 'target_mob'), 'Role rename must update anchor role refs');
console.log('PASS UniversalGrabPresetAndRoleSync');

// 5. Validation counter-examples
const badClip = new MockAnimation({name: 'animation.bad', length: 1.0}).add();
badClip[AdaptiveConfig.PROP_KEY] = {
    anchors: [{id: 'dup', role: 'victim'}, {id: 'dup', role: 'victim'}],
    branches: [], roleWarp: {}, roleIk: {}
};
assert.throws(() => AdaptiveConfig.compileForExport(badClip, new Set(['attacker', 'victim'])),
    /Duplicate anchor/, 'Duplicate anchor ID must fail validation');

assert.throws(() => AdaptiveConfig.parseWeightSpec('not_a_curve'),
    /Weight curve/, 'Invalid weight curve string must throw');
console.log('PASS AdaptiveValidationCounterExamples');

// 6. Test 0.5.0 Schema (match, sockets, props, state_machine, sync_points, detour)
const v030Clip = new MockAnimation({name: 'animation.combat.suite', length: 2.0}).add();
v030Clip[AdaptiveConfig.PROP_KEY] = AdaptiveConfig.normalizeConfig({
    anchors: [{id: 'gun_foregrip', role: 'attacker', socket: 'foregrip'}],
    sockets: [{id: 'door_handle_left', role: 'victim', bone: 'body', offset: [8, 4, 2], rotation: [0, 90, 0]}],
    props: [{id: 'keycard', type: 'item', asset: 'minecraft:paper', attach_role: 'attacker', attach_socket: 'right_hand'}],
    match: {sector: 'back', distance: [0.5, 2.8], target_height: [0.9, 2.2], require_environment: ['on_ground'], priority: 10, weight: 1.5},
    state_machine: {
        initial_state: 'grab',
        states: {
            grab: {scene: 'animation.combat.suite', playback_mode: 'once', transitions: [{trigger: 'on_end', target_state: 'struggle', crossfade_seconds: 0.15}]},
            struggle: {
                scene: 'animation.combat.suite', playback_mode: 'looping', max_loops: 3,
                qte_windows: [{id: 'qte_escape', input_key: 'struggle', mode: 'mash_count', start: 0.1, end: 1.0, target_value: 4, success_state: 'escape', fail_state: 'finish'}]
            },
            escape: {scene: 'animation.combat.suite', playback_mode: 'once'},
            finish: {scene: 'animation.combat.suite', playback_mode: 'once'}
        }
    },
    roleWarp: {
        attacker: [{
            id: 'multi_step_approach', start: 0, end: 0.8, target: 'gun_foregrip',
            mode: 'hybrid_approach', collision: 'detour', align_to_slope: true,
            sync_points: [{time: 0.4, target: 'gun_foregrip', offset: [0, 0.2, 0], align_yaw: true}]
        }]
    }
});
const compiled030 = AdaptiveConfig.compileForExport(v030Clip, new Set(['attacker', 'victim']));
assert.equal(compiled030.anchors.gun_foregrip.socket, 'foregrip');
assert.equal(compiled030.sockets.door_handle_left.role, 'victim');
assert.equal(compiled030.props.length, 1);
assert.equal(compiled030.match.sector, 'back');
assert.equal(compiled030.state_machine.initial_state, 'grab');
assert.equal(compiled030.warpByRole.get('attacker')[0].collision, 'detour');
assert.equal(compiled030.warpByRole.get('attacker')[0].sync_points.length, 1);
console.log('PASS Studio050SchemaRoundTrip');

// 7. Test JS IK Solver mathematical parity & SVG FSM renderer
const twoBone = IkPreview.solveTwoBone([0, 1.375, 0], 0.375, 0.375, [0, 1.2, 0.55], [0, -0.35, -1]);
assert.ok(Math.hypot(twoBone.endPos[0] - 0, twoBone.endPos[1] - 1.2, twoBone.endPos[2] - 0.55) < 0.02, 'TwoBone IK must reach target');
assert.ok(twoBone.elbowBendRad > 0.1, 'TwoBone IK must produce non-zero elbow bend');
const fabrik = IkPreview.solveFabrik([[0, 0, 0], [0, -0.5, 0], [0, -1.0, 0], [0, -1.5, 0]], [0.6, -0.7, 0.4], [0, 0, -1], 16);
assert.ok(fabrik.residualError < 0.01, 'FABRIK must converge tightly');
const aim = IkPreview.solveAim(['body', 'head'], [0.35, 0.65], [0, 1.5, 0], [0, 0.8, 1.2], 75, 60);
assert.equal(aim.length, 2);
assert.ok(aim[1].rotationDeltaDeg[0] > 0, 'Looking downward must produce positive pitch');
const svg = StateMachineEditor.renderGraphSvg(compiled030.state_machine);
assert.ok(svg.includes('<svg') && svg.includes('struggle [LOOP]') && svg.includes('<path'), 'FSM SVG graph must render nodes and edges');
console.log('PASS JsIkSolverAndFsmGraphSvg');

// 8. Test full MoLang round-trip across bones, root, camera, timeline, branches, FSM, IK weight, and effects
const molangDoc = {
    format_version: '1.8.0',
    animations: {
        'animation.molang.demo': {
            animation_length: 1.5,
            loop: false,
            bones: {},
            timeline: {
                '0.0': 'v.charge = 1; v.power = math.clamp(q.health / 20, 0.25, 1.0);',
                '0.5': 'v.charge = v.charge + 1;'
            },
            sound_effects: {
                '0.2': {
                    effect: 'minecraft:entity.player.attack.sweep',
                    volume: '0.5 + v.power * 0.5',
                    pitch: '0.9 + math.sin(q.anim_time * 180) * 0.2',
                    condition: 'v.charge >= 1',
                    pre_effect_script: 'v.played = 1;'
                }
            },
            particle_effects: {
                '0.4': {
                    effect: 'minecraft:crit',
                    locator: 'right_hand',
                    count: 'math.floor(4 + v.charge * 3)',
                    speed: '0.15 * v.power',
                    offset: ['math.cos(q.anim_time * 360) * 0.2', '0.5', 0],
                    condition: 'q.is_alive && v.charge > 0',
                    pre_effect_script: 'v.burst = 1;'
                }
            }
        }
    },
    'interactive_animation:interactions': {
        'animation.molang.demo': {
            participants: [
                {
                    role: 'attacker',
                    type: 'entity',
                    id: 'minecraft:player',
                    bones: {
                        'interactive_animation:root': {
                            position: {'0': ['math.sin(q.anim_time * 180) * 4', 0, 'q.anim_time * 8']}
                        },
                        right_arm: {
                            rotation: {'0': ['math.sin(q.anim_time * 360) * 30', 0, 'v.power * 15']}
                        }
                    },
                    ik: [
                        {
                            id: 'molang_ik',
                            type: 'two_bone',
                            chain: ['right_arm'],
                            target: 'victim_head',
                            weight: 'math.ease_out_quad(math.clamp(q.anim_time, 0, 1))'
                        }
                    ]
                },
                {
                    role: 'victim',
                    type: 'entity',
                    id: 'minecraft:zombie',
                    bones: {
                        head: {
                            rotation: {'0': [0, 'q.head_y_rotation * 0.5', 0]}
                        }
                    }
                }
            ],
            anchors: {
                victim_head: {role: 'victim', bone: 'head', fallback: 'eye'}
            },
            branches: [
                {
                    id: 'molang_branch',
                    trigger: 'window',
                    start: 0.2,
                    end: 1.0,
                    condition: 'v.charge >= 2 && q.health > 5',
                    target: 'animation.universal.grab'
                }
            ],
            state_machine: {
                initial_state: 'swing',
                states: {
                    swing: {
                        scene: 'animation.molang.demo',
                        playback_mode: 'once',
                        transitions: [
                            {trigger: 'on_condition', condition: 'v.charge >= 2', target_state: 'finish'}
                        ]
                    },
                    finish: {scene: 'animation.molang.demo', playback_mode: 'once'}
                }
            }
        }
    }
};
const molangImport = InteractionCodec.importSceneDocument(molangDoc, {fileName: 'molang_demo.animation.json'});
assert.equal(molangImport.clipsCreated, 1);
const molangClip = MockAnimation.all.find(a => a.name === 'animation.molang.demo');
assert.ok(molangClip, 'MoLang clip should be imported');
const molangExported = InteractionCodec.buildDocument([molangClip], Participants.roots(), {includeStaticVisible: true});
const outAnim = molangExported.document.animations['animation.molang.demo'];
const outExt = molangExported.document['interactive_animation:interactions']['animation.molang.demo'];
assert.equal(outAnim.timeline['0'], 'v.charge = 1; v.power = math.clamp(q.health / 20, 0.25, 1.0);');
assert.equal(outAnim.sound_effects['0.2'].volume, '0.5 + v.power * 0.5');
assert.equal(outAnim.sound_effects['0.2'].pitch, '0.9 + math.sin(q.anim_time * 180) * 0.2');
assert.equal(outAnim.sound_effects['0.2'].condition, 'v.charge >= 1');
assert.equal(outAnim.sound_effects['0.2'].pre_effect_script, 'v.played = 1;');
assert.equal(outAnim.particle_effects['0.4'].count, 'math.floor(4 + v.charge * 3)');
assert.equal(outAnim.particle_effects['0.4'].speed, '0.15 * v.power');
assert.deepEqual(outAnim.particle_effects['0.4'].offset, ['math.cos(q.anim_time * 360) * 0.2', 0.5, 0]);
assert.equal(outAnim.particle_effects['0.4'].condition, 'q.is_alive && v.charge > 0');
const outAttacker = outExt.participants.find(p => p.role === 'attacker');
assert.deepEqual(outAttacker.bones['interactive_animation:root'].position['0'], ['math.sin(q.anim_time * 180) * 4', 0, 'q.anim_time * 8']);
assert.deepEqual(outAttacker.bones.right_arm.rotation['0'], ['math.sin(q.anim_time * 360) * 30', 0, 'v.power * 15']);
assert.equal(outAttacker.ik[0].weight, 'math.ease_out_quad(math.clamp(q.anim_time, 0, 1))');
assert.equal(outExt.branches[0].condition, 'v.charge >= 2 && q.health > 5');
assert.equal(outExt.state_machine.states.swing.transitions[0].condition, 'v.charge >= 2');
console.log('PASS MolangFullRoundTrip');
console.log('ALL_STUDIO_TESTS_PASSED');
