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
    'src/assets/vanilla.js',
    'src/animation/codec.js'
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
                    ch === 'position' ? -pt.x : (ch === 'rotation' ? -pt.x : pt.x),
                    ch === 'rotation' ? -pt.y : pt.y,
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
    + '\nthis.__exports = { Locale, Participants, AdaptiveConfig, InteractionCodec };\n';
vm.runInNewContext(combined, sandbox, {filename: 'animcue_studio_test_bundle.js'});

const {Locale, Participants, AdaptiveConfig, InteractionCodec} = sandbox.__exports;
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
console.log('ALL_STUDIO_TESTS_PASSED');
