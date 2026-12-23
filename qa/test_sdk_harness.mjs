/**
 * Isolated Mock YouTube Playables SDK Unit & Lifecycle Verification Harness.
 * Runs strictly outside src/, public/, dist/, and package.json.
 * Bundles src/sdk/playables.ts, src/sdk/save.ts, and src/game/audio.ts into qa/.bundle/ via esbuild.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const bundleDir = path.join(__dirname, '.bundle');

fs.mkdirSync(bundleDir, { recursive: true });

function bundleTs(relEntry, outName) {
  const entryPath = path.join(projectRoot, relEntry);
  const outPath = path.join(bundleDir, outName);
  const esbuildBin = path.join(projectRoot, 'node_modules', '.bin', 'esbuild');
  execFileSync(
    esbuildBin,
    [
      entryPath,
      '--bundle',
      '--format=esm',
      '--platform=neutral',
      `--outfile=${outPath}`,
      '--log-level=error',
    ],
    { stdio: 'inherit' },
  );
  return outPath;
}

const playablesBundle = bundleTs('src/sdk/playables.ts', 'playables.mjs');
const saveBundle = bundleTs('src/sdk/save.ts', 'save.mjs');
const audioBundle = bundleTs('src/game/audio.ts', 'audio.mjs');

const { PlayablesAdapter } = await import(pathToFileURL(playablesBundle).href);
const saveMod = await import(pathToFileURL(saveBundle).href);
const {
  SAVE_EXIT_FLUSH_MAX_BYTES,
  SAVE_VERSION,
  STAGE_COUNT,
  computeBestTotalScore,
  createDefaultSave,
  sanitizeSaveData,
  serializeSave,
} = saveMod;

function createMockYtGame(options = {}) {
  const events = [];
  const calls = {
    firstFrameReady: 0,
    gameReady: 0,
    loadData: 0,
    saveData: [],
    sendScore: [],
    logError: 0,
    logWarning: 0,
    unsubPause: 0,
    unsubResume: 0,
    unsubAudio: 0,
  };

  let pauseListeners = [];
  let resumeListeners = [];
  let audioListeners = [];
  let audioEnabled = options.initialAudioEnabled ?? true;

  const mock = {
    IN_PLAYABLES_ENV: options.inPlayablesEnv ?? true,
    SDK_VERSION: '1.0.0-mock',
    game: {
      firstFrameReady() {
        calls.firstFrameReady += 1;
        events.push('firstFrameReady');
      },
      gameReady() {
        calls.gameReady += 1;
        events.push('gameReady');
      },
      async loadData() {
        calls.loadData += 1;
        events.push('loadData:start');
        if (options.loadDataImpl) {
          return options.loadDataImpl(calls.loadData);
        }
        return options.initialSave ?? '';
      },
      async saveData(data) {
        calls.saveData.push(data);
        events.push(`saveData:${Buffer.byteLength(data, 'utf8')}`);
        if (options.saveDataImpl) {
          return options.saveDataImpl(data, calls.saveData.length);
        }
      },
    },
    engagement: {
      async sendScore(score) {
        calls.sendScore.push(score);
        events.push(`sendScore:${score?.value}`);
        if (options.sendScoreImpl) {
          return options.sendScoreImpl(score);
        }
      },
    },
    system: {
      isAudioEnabled() {
        return audioEnabled;
      },
      onAudioEnabledChange(cb) {
        audioListeners.push(cb);
        return () => {
          calls.unsubAudio += 1;
          audioListeners = audioListeners.filter((fn) => fn !== cb);
        };
      },
      onPause(cb) {
        pauseListeners.push(cb);
        return () => {
          calls.unsubPause += 1;
          pauseListeners = pauseListeners.filter((fn) => fn !== cb);
        };
      },
      onResume(cb) {
        resumeListeners.push(cb);
        return () => {
          calls.unsubResume += 1;
          resumeListeners = resumeListeners.filter((fn) => fn !== cb);
        };
      },
      async getLanguage() {
        return options.language ?? 'en-US';
      },
    },
    health: {
      logError() {
        calls.logError += 1;
        events.push('logError');
      },
      logWarning() {
        calls.logWarning += 1;
        events.push('logWarning');
      },
    },
    // Test driver hooks
    _emitPause() {
      for (const cb of [...pauseListeners]) cb();
    },
    _emitResume() {
      for (const cb of [...resumeListeners]) cb();
    },
    _emitAudioEnabled(val, syncGetter = true) {
      if (syncGetter) audioEnabled = val;
      for (const cb of [...audioListeners]) cb(val);
    },
    _setAudioEnabledSilent(val) {
      audioEnabled = val;
    },
    _calls: calls,
    _events: events,
  };

  globalThis.window = { ytgame: mock };
  return mock;
}

const results = [];
const observations = [];

async function runTest(name, fn) {
  const t0 = performance.now();
  try {
    await fn();
    results.push({ name, status: 'PASS', ms: +(performance.now() - t0).toFixed(1) });
  } catch (err) {
    results.push({
      name,
      status: 'FAIL',
      ms: +(performance.now() - t0).toFixed(1),
      error: err?.stack || String(err),
    });
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// 1. firstFrameReady() before gameReady(), both idempotent
await runTest('1a. Lifecycle order: firstFrameReady() before gameReady() and idempotent', async () => {
  const mock = createMockYtGame();
  const adapter = new PlayablesAdapter();
  adapter.firstFrameReady();
  adapter.firstFrameReady();
  adapter.gameReady();
  adapter.gameReady();
  assert.equal(mock._calls.firstFrameReady, 1);
  assert.equal(mock._calls.gameReady, 1);
  assert.deepEqual(mock._events, ['firstFrameReady', 'gameReady']);
});

await runTest('1b. Lifecycle guard: gameReady() auto-fires firstFrameReady() first', async () => {
  const mock = createMockYtGame();
  const adapter = new PlayablesAdapter();
  adapter.gameReady();
  adapter.firstFrameReady();
  assert.equal(mock._calls.firstFrameReady, 1);
  assert.equal(mock._calls.gameReady, 1);
  assert.deepEqual(mock._events, ['firstFrameReady', 'gameReady']);
});

// 2. loadData() delayed by 2.5s: early saves must NEVER invoke saveData() before loadData() resolves
await runTest('2. Delayed loadData(2.5s): no saveData() or sendScore() before load resolves; coalesced load', async () => {
  let resolveLoad;
  const loadedSaveObj = createDefaultSave();
  loadedSaveObj.u = 6;
  loadedSaveObj.sb[0] = 4200;
  loadedSaveObj.st[0] = 3;
  loadedSaveObj.eb = 1500;

  let loadResolved = false;
  const mock = createMockYtGame({
    loadDataImpl: () =>
      new Promise((resolve) => {
        resolveLoad = () => {
          loadResolved = true;
          resolve(JSON.stringify(loadedSaveObj));
        };
      }),
    saveDataImpl: () => {
      if (!loadResolved) {
        throw new Error('RACE CONDITION: saveData() called before loadData() resolved!');
      }
    },
  });

  const adapter = new PlayablesAdapter();
  adapter.init({
    onSystemPause() {},
    onSystemResume() {},
    onAudioEnabledChange() {},
  });

  const p1 = adapter.loadSave();
  const p2 = adapter.loadSave(); // Should coalesce into 1 SDK call
  assert.equal(adapter.isSaveInitialized(), false);

  const earlySave = createDefaultSave();
  earlySave.cfg.music = false;

  adapter.markDirty(earlySave);
  adapter.scheduleSave(earlySave, 20);
  const earlyNowOk = await adapter.saveNow(earlySave);
  await adapter.flushIfDirty();
  await adapter.sendScoreIfBest(9999);

  assert.equal(earlyNowOk, false);
  assert.equal(mock._calls.saveData.length, 0, 'saveData() MUST NOT fire before loadData() resolves');
  assert.equal(mock._calls.sendScore.length, 0, 'sendScore() MUST NOT fire before loadData() resolves');
  assert.equal(mock._calls.loadData, 1, 'Concurrent loadSave() calls must coalesce');

  // Hold the load open for full 2500ms as requested.
  await sleep(2500);
  assert.equal(mock._calls.saveData.length, 0, 'saveData() MUST STILL not fire at t=2.5s');
  assert.equal(adapter.isSaveInitialized(), false);

  resolveLoad();
  const [loaded1, loaded2] = await Promise.all([p1, p2]);
  assert.equal(adapter.isSaveInitialized(), true);
  assert.equal(loaded1.u, 6);
  assert.equal(loaded2.sb[0], 4200);
  assert.equal(mock._calls.saveData.length, 0, 'Resolving loadData() itself should not blindly save');

  // Verify clearPendingSave() dropped any pre-load dirtySnapshot so flushIfDirty() never overwrites loaded cloud data.
  await adapter.flushIfDirty();
  assert.equal(mock._calls.saveData.length, 0, 'Pre-load dirtySnapshot must be cleared once loadData() resolves');

  // Subsequent normal save succeeds cleanly
  loaded1.sb[1] = 3000;
  const ok = await adapter.saveNow(loaded1);
  assert.equal(ok, true);
  assert.equal(mock._calls.saveData.length, 1);
  const persisted = JSON.parse(mock._calls.saveData[0]);
  assert.equal(persisted.u, 6);
  assert.equal(persisted.sb[0], 4200);
  assert.equal(persisted.sb[1], 3000);
});

// Correct assertion variant when flushIfDirty is NOT called early
await runTest('2b. Post-load saveNow() writes exact payload once loadData() finishes', async () => {
  const seed = createDefaultSave();
  seed.u = 4;
  seed.sb[0] = 2500;
  const mock = createMockYtGame({ initialSave: JSON.stringify(seed) });
  const adapter = new PlayablesAdapter();
  const loaded = await adapter.loadSave();
  loaded.sb[1] = 1800;
  const ok = await adapter.saveNow(loaded);
  assert.equal(ok, true);
  assert.equal(mock._calls.saveData.length, 1);
  const parsed = JSON.parse(mock._calls.saveData[0]);
  assert.equal(parsed.u, 4);
  assert.equal(parsed.sb[0], 2500);
  assert.equal(parsed.sb[1], 1800);
});

// 3. Double loadData() failure keeps saveInitialized = false
await runTest('3a. Double loadData() failure keeps saveInitialized=false and blocks all writes/scores', async () => {
  const mock = createMockYtGame({
    loadDataImpl: async () => {
      throw new Error('Cloud storage unavailable');
    },
  });
  const adapter = new PlayablesAdapter();
  const loaded = await adapter.loadSave();

  assert.equal(mock._calls.loadData, 2, 'Should retry exactly once (2 total attempts)');
  assert.equal(mock._calls.logError, 2, 'Should log both transient failures safely');
  assert.equal(adapter.isSaveInitialized(), false);
  assert.equal(loaded.v, SAVE_VERSION);
  assert.equal(loaded.u, 1);

  loaded.sb[0] = 9999;
  const saved = await adapter.saveNow(loaded);
  adapter.scheduleSave(loaded, 10);
  await sleep(30);
  await adapter.flushIfDirty();
  await adapter.sendScoreIfBest(9999);

  assert.equal(saved, false);
  assert.equal(mock._calls.saveData.length, 0, 'Must NEVER overwrite cloud save after double load failure');
  assert.equal(mock._calls.sendScore.length, 0, 'Must NEVER send score when saveInitialized is false');
});

await runTest('3b. Transient single loadData() failure retries and succeeds', async () => {
  const seed = createDefaultSave();
  seed.u = 9;
  seed.sb[2] = 6100;
  const mock = createMockYtGame({
    loadDataImpl: async (attempt) => {
      if (attempt === 1) throw new Error('Transient network reset');
      return JSON.stringify(seed);
    },
  });
  const adapter = new PlayablesAdapter();
  const loaded = await adapter.loadSave();
  assert.equal(mock._calls.loadData, 2);
  assert.equal(mock._calls.logError, 1);
  assert.equal(adapter.isSaveInitialized(), true);
  assert.equal(loaded.u, 9);
  assert.equal(loaded.sb[2], 6100);
});

// 4. Corrupt, empty, truncated, NaN/negative, legacy v0, future v2 payloads
await runTest('4. Malformed, empty, truncated, negative/NaN, v0, and future v2 payloads load safely', async () => {
  const cases = [
    { label: 'empty string', raw: '', expectU: 1, expectLogError: 0 },
    { label: 'whitespace', raw: '   \n\t  ', expectU: 1, expectLogError: 0 },
    { label: 'corrupt JSON', raw: '{"v":1,"u":5,"sb":[100,200', expectU: 1, expectLogError: 1 },
    { label: 'JSON null', raw: 'null', expectU: 1, expectLogError: 0 },
    { label: 'JSON array', raw: '[1,2,3]', expectU: 1, expectLogError: 0 },
    { label: 'JSON string', raw: '"corrupt"', expectU: 1, expectLogError: 0 },
    { label: 'JSON number', raw: '42', expectU: 1, expectLogError: 0 },
    {
      label: 'truncated arrays & negative/NaN/string scores',
      raw: JSON.stringify({
        v: 1,
        u: -3,
        sb: [-500, null, 'bad', '1234.9', 999.7, Number.MAX_SAFE_INTEGER + 100],
        st: [-2, 9, 2.8, '3'],
        eb: -10,
        ew: 'NaN',
        cc: 'yes',
        sp: -4,
        cfg: { music: 'false', sfx: false, haptics: 123, highContrast: true },
        stats: { banks: -1, maxChain: 5.9 },
      }),
      verify: (s) => {
        assert.equal(s.v, 1);
        assert.equal(s.u, 1);
        assert.equal(s.sb.length, STAGE_COUNT);
        assert.equal(s.st.length, STAGE_COUNT);
        assert.equal(s.sb[0], 0);
        assert.equal(s.sb[1], 0);
        assert.equal(s.sb[2], 0);
        assert.equal(s.sb[3], 1234);
        assert.equal(s.sb[4], 999);
        assert.equal(s.sb[6], 0);
        assert.equal(s.st[0], 0);
        assert.equal(s.st[1], 3);
        assert.equal(s.st[2], 2);
        assert.equal(s.st[3], 3);
        assert.equal(s.eb, 0);
        assert.equal(s.ew, 0);
        assert.equal(s.cc, false);
        assert.equal(s.sp, 0);
        assert.equal(s.cfg.music, true);
        assert.equal(s.cfg.sfx, false);
        assert.equal(s.cfg.haptics, true);
        assert.equal(s.cfg.highContrast, true);
        assert.equal(s.stats.banks, 0);
        assert.equal(s.stats.maxChain, 5);
      },
    },
    {
      label: 'legacy v0 partial payload',
      raw: JSON.stringify({ v: 0, u: 3, sb: [800, 1200] }),
      verify: (s) => {
        assert.equal(s.v, 1);
        assert.equal(s.u, 3);
        assert.equal(s.sb[0], 800);
        assert.equal(s.sb[1], 1200);
        assert.equal(s.sb.length, 40);
        assert.equal(s.sb[39], 0);
      },
    },
    {
      label: 'legacy 24-stage completed save migrates to 40 stages',
      raw: JSON.stringify({
        v: 1,
        u: 24,
        sb: Array.from({ length: 24 }, (_, i) => (i + 1) * 1000),
        st: Array.from({ length: 24 }, () => 2),
        cc: true,
        sp: 255,
      }),
      verify: (s) => {
        assert.equal(s.v, 1);
        assert.equal(s.sb.length, 40);
        assert.equal(s.st.length, 40);
        assert.equal(s.sb[23], 24000);
        assert.equal(s.sb[24], 0);
        assert.equal(s.st[23], 2);
        assert.equal(s.st[39], 0);
        assert.equal(s.u, 25);
        assert.equal(s.cc, false);
        assert.equal(s.sp, 255);
      },
    },
    {
      label: 'future schema v2 with extra keys',
      raw: JSON.stringify({
        v: 2,
        u: 99,
        sb: [1000, 2000, 3000],
        st: [1, 2, 3],
        eb: 7777,
        ew: 12,
        cc: true,
        sp: 15,
        cfg: { music: false, sfx: false, haptics: false, highContrast: true, futureSlider: 0.7 },
        stats: { banks: 42, maxChain: 7, futureStat: 999 },
        futureObject: { nested: [1, 2, 3] },
      }),
      verify: (s) => {
        assert.equal(s.v, 1);
        assert.equal(s.u, 40);
        assert.equal(s.sb.length, 40);
        assert.equal(s.sb[0], 1000);
        assert.equal(s.sb[2], 3000);
        assert.equal(s.st[2], 3);
        assert.equal(s.eb, 7777);
        assert.equal(s.ew, 12);
        assert.equal(s.cc, false);
        assert.equal(s.sp, 15);
        assert.equal(s.cfg.music, false);
        assert.equal(s.cfg.highContrast, true);
        assert.equal(s.stats.banks, 42);
        assert.equal(s.stats.maxChain, 7);
        assert.equal('futureObject' in s, false);
      },
    },
    {
      label: 'NaN/Infinity raw object in sanitizeSaveData',
      direct: { u: Infinity, sb: [NaN, Infinity, -Infinity], eb: NaN, sp: Infinity },
      verify: (s) => {
        assert.equal(s.u, 1);
        assert.deepEqual(s.sb.slice(0, 3), [0, 0, 0]);
        assert.equal(s.eb, 0);
        assert.equal(s.sp, 0);
      },
    },
  ];

  for (const c of cases) {
    if ('direct' in c) {
      const s = sanitizeSaveData(c.direct);
      c.verify(s);
      continue;
    }
    const mock = createMockYtGame({ initialSave: c.raw });
    const adapter = new PlayablesAdapter();
    const s = await adapter.loadSave();
    assert.equal(adapter.isSaveInitialized(), true, `saveInitialized for ${c.label}`);
    if (c.expectU !== undefined) assert.equal(s.u, c.expectU, c.label);
    if (c.expectLogError !== undefined) assert.equal(mock._calls.logError, c.expectLogError, `logError for ${c.label}`);
    if (c.verify) c.verify(s);
    const json = serializeSave(s, SAVE_EXIT_FLUSH_MAX_BYTES);
    assert.ok(Buffer.byteLength(json, 'utf8') <= SAVE_EXIT_FLUSH_MAX_BYTES);
  }
});

// 5. onPause() triggers onSystemPause() immediately and flushes dirty save (<= 64 KiB)
await runTest('5. onPause() synchronously calls onSystemPause(), cancels debounce, and flushes <= 64 KiB', async () => {
  const mock = createMockYtGame();
  const adapter = new PlayablesAdapter();
  const events = [];

  adapter.init({
    onSystemPause() {
      events.push('onSystemPause');
    },
    onSystemResume() {
      events.push('onSystemResume');
    },
    onAudioEnabledChange() {},
  });

  const s = await adapter.loadSave();
  s.sb[0] = 3333;
  s.st[0] = 2;
  adapter.scheduleSave(s, 5000); // Long debounce that must be canceled on pause
  assert.equal(mock._calls.saveData.length, 0);

  mock._emitPause();
  assert.deepEqual(events, ['onSystemPause'], 'onSystemPause must fire synchronously inside onPause');
  await sleep(30);
  assert.equal(mock._calls.saveData.length, 1, 'Dirty save must flush immediately on onPause');
  const payload = mock._calls.saveData[0];
  const bytes = Buffer.byteLength(payload, 'utf8');
  assert.ok(bytes <= SAVE_EXIT_FLUSH_MAX_BYTES, `Payload ${bytes} exceeds 64 KiB`);
  assert.equal(JSON.parse(payload).sb[0], 3333);

  mock._emitResume();
  assert.deepEqual(events, ['onSystemPause', 'onSystemResume']);

  // Calling init() again unsubscribes previous listeners
  adapter.init({
    onSystemPause() {},
    onSystemResume() {},
    onAudioEnabledChange() {},
  });
  assert.equal(mock._calls.unsubPause, 1);
  assert.equal(mock._calls.unsubResume, 1);
  assert.equal(mock._calls.unsubAudio, 1);
});

await runTest('5b. Throwing onSystemPause() callback still flushes dirty save', async () => {
  const mock = createMockYtGame();
  const adapter = new PlayablesAdapter();
  adapter.init({
    onSystemPause() {
      throw new Error('UI pause error');
    },
    onSystemResume() {},
    onAudioEnabledChange() {},
  });
  const s = await adapter.loadSave();
  s.eb = 777;
  adapter.markDirty(s);
  mock._emitPause();
  await sleep(20);
  assert.equal(mock._calls.saveData.length, 1);
  assert.equal(JSON.parse(mock._calls.saveData[0]).eb, 777);
  assert.equal(mock._calls.logError, 1);
});

// 6. onAudioEnabledChange(false) / isAudioEnabled() === false + SoundEngine gating
await runTest('6a. onAudioEnabledChange(false) and isAudioEnabled()===false propagate reliably', async () => {
  const mock = createMockYtGame({ initialAudioEnabled: false });
  const adapter = new PlayablesAdapter();
  const seen = [];
  adapter.init({
    onSystemPause() {},
    onSystemResume() {},
    onAudioEnabledChange(enabled) {
      seen.push(enabled);
    },
  });
  assert.equal(adapter.getAudioEnabled(), false);
  mock._emitAudioEnabled(true);
  assert.equal(adapter.getAudioEnabled(), true);
  mock._emitAudioEnabled(false);
  assert.equal(adapter.getAudioEnabled(), false);
  assert.deepEqual(seen, [true, false]);
});

await runTest('6b. SoundEngine stays completely silent when YT audio is disabled even after preference toggles', async () => {
  const mock = createMockYtGame({ initialAudioEnabled: false });
  const { playables: singletonPlayables } = await import(pathToFileURL(playablesBundle).href);
  const { SoundEngine } = await import(pathToFileURL(audioBundle).href);

  // Stub AudioContext to inspect gain targets, resume/suspend, and oscillator creation
  let resumeCalls = 0;
  let suspendCalls = 0;
  let oscCreated = 0;
  let bufSrcCreated = 0;
  let lastMasterGainTarget = null;
  let fakeState = 'suspended';

  class FakeAudioParam {
    constructor(label) {
      this.label = label;
      this.value = 0;
    }
    setValueAtTime(v) {
      this.value = v;
    }
    setTargetAtTime(v) {
      this.value = v;
      if (this.label === 'master') lastMasterGainTarget = v;
    }
    linearRampToValueAtTime(v) {
      this.value = v;
    }
    exponentialRampToValueAtTime(v) {
      this.value = v;
    }
  }
  class FakeNode {
    connect() {}
    disconnect() {}
    start() {}
    stop() {}
  }
  class FakeGain extends FakeNode {
    constructor(label) {
      super();
      this.gain = new FakeAudioParam(label);
    }
  }
  class FakeAudioContext {
    constructor() {
      this.sampleRate = 44100;
      this.currentTime = 0;
      this.destination = new FakeNode();
      this._gainCount = 0;
    }
    get state() {
      return fakeState;
    }
    createGain() {
      this._gainCount += 1;
      return new FakeGain(this._gainCount === 1 ? 'master' : 'sub');
    }
    createBuffer(ch, len) {
      return { getChannelData: () => new Float32Array(len) };
    }
    createOscillator() {
      oscCreated += 1;
      return { ...new FakeNode(), frequency: new FakeAudioParam('f'), type: 'sine', connect() {}, start() {}, stop() {} };
    }
    createBufferSource() {
      bufSrcCreated += 1;
      return { ...new FakeNode(), connect() {}, start() {}, stop() {} };
    }
    createBiquadFilter() {
      return { ...new FakeNode(), frequency: new FakeAudioParam('fq'), Q: new FakeAudioParam('q'), connect() {}, disconnect() {} };
    }
    async resume() {
      resumeCalls += 1;
      fakeState = 'running';
    }
    async suspend() {
      suspendCalls += 1;
      fakeState = 'suspended';
    }
  }

  globalThis.window.AudioContext = FakeAudioContext;
  const engine = new SoundEngine();
  singletonPlayables.init({
    onSystemPause() {},
    onSystemResume() {},
    onAudioEnabledChange(enabled) {
      engine.syncSystemAudio(enabled);
    },
  });

  // While YT audio is false: unlock + enable music/sfx + play SFX
  engine.unlock();
  engine.setGameplayActive(true);
  engine.setPreferences(true, true);
  engine.playFire();
  engine.playMatch(2, true);
  engine.playUiClick();

  assert.equal(resumeCalls, 0, 'AudioContext.resume() must NEVER be called while YT audio is disabled');
  assert.equal(oscCreated, 0, 'No oscillators may be created while YT audio is disabled');
  assert.equal(bufSrcCreated, 0, 'No noise buffers may be started while YT audio is disabled');
  assert.equal(lastMasterGainTarget, 0, 'Master gain target must be 0');

  // Enable audio -> resumes -> disable audio -> suspends and silences immediately
  mock._emitAudioEnabled(true);
  await sleep(10);
  assert.equal(resumeCalls, 1);
  assert.equal(lastMasterGainTarget, 0.9);
  engine.playFire();
  assert.ok(oscCreated > 0);

  const oscBeforeMute = oscCreated;
  mock._emitAudioEnabled(false);
  await sleep(10);
  assert.equal(suspendCalls, 1);
  assert.equal(lastMasterGainTarget, 0);
  engine.setPreferences(false, false);
  engine.setPreferences(true, true); // User clicks in-game toggles while YT muted
  engine.unlock();
  engine.playFire();
  engine.playBlast();
  assert.equal(oscCreated, oscBeforeMute, 'Zero audio nodes created after YT mute + toggling preferences');
  assert.equal(fakeState, 'suspended');
  engine.dispose();
});

// 7. sendScore() exact integer matching computeBestTotalScore(save), rejects redundant/lower calls
await runTest('7. sendScore() matches computeBestTotalScore(save) and rejects redundant/lower/invalid calls', async () => {
  const seed = createDefaultSave();
  seed.sb[0] = 1000;
  seed.sb[1] = 2000;
  seed.sb[39] = 500;
  seed.eb = 1234;
  const expectedInitial = computeBestTotalScore(seed);
  assert.equal(expectedInitial, 4734);

  const mock = createMockYtGame({ initialSave: JSON.stringify(seed) });
  const adapter = new PlayablesAdapter();
  await adapter.loadSave();

  await adapter.sendScoreIfBest(0);
  await adapter.sendScoreIfBest(-500);
  await adapter.sendScoreIfBest(NaN);
  await adapter.sendScoreIfBest(Infinity);
  await adapter.sendScoreIfBest(4733);
  await adapter.sendScoreIfBest(4734); // Equal to loaded best -> redundant
  assert.equal(mock._calls.sendScore.length, 0);

  await adapter.sendScoreIfBest(4735.9); // Floors to exact integer 4735
  assert.equal(mock._calls.sendScore.length, 1);
  assert.deepEqual(mock._calls.sendScore[0], { value: 4735 });

  await adapter.sendScoreIfBest(4735); // Redundant
  await adapter.sendScoreIfBest(4100); // Lower
  assert.equal(mock._calls.sendScore.length, 1);

  // Overflow check on computeBestTotalScore
  const maxSave = createDefaultSave();
  maxSave.sb[0] = Number.MAX_SAFE_INTEGER;
  maxSave.eb = 5000;
  assert.equal(computeBestTotalScore(maxSave), Number.MAX_SAFE_INTEGER);
});

const failed = results.filter((r) => r.status === 'FAIL');
console.log(JSON.stringify({ total: results.length, passed: results.length - failed.length, failed: failed.length, results, observations }, null, 2));
if (failed.length > 0) {
  process.exit(1);
}
