/**
 * YouTube Playables SDK adapter for Canopy Ricochet.
 * Enforces load-before-save safety, idempotent lifecycle signals, serialized cloud writes,
 * system audio gating, and pause/resume delegation without browser storage or alternate pause hooks.
 */

import {
  SAVE_EXIT_FLUSH_MAX_BYTES,
  SAVE_RECOMMENDED_MAX_BYTES,
  type SaveDataV1,
  computeBestTotalScore,
  createDefaultSave,
  sanitizeSaveData,
  serializeSave,
} from './save';

export interface PlayablesCallbacks {
  onSystemPause(): void;
  onSystemResume(): void;
  onAudioEnabledChange(enabled: boolean): void;
}

const DEFAULT_SAVE_DEBOUNCE_MS = 500;
const LOAD_MAX_ATTEMPTS = 2;

export class PlayablesAdapter {
  private callbacks: PlayablesCallbacks | null = null;
  private unsubscribers: Array<() => void> = [];

  private firstFrameSent = false;
  private gameReadySent = false;
  private audioEnabled = true;

  private saveInitialized = false;
  private loadPromise: Promise<SaveDataV1> | null = null;
  private memorySave: SaveDataV1 = createDefaultSave();

  private dirty = false;
  private dirtyVersion = 0;
  private dirtySnapshot: SaveDataV1 | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private saveQueue: Promise<void> = Promise.resolve();

  private lastSentBestScore = -1;

  /** Registers lifecycle and audio listeners with YouTube Playables. */
  init(callbacks: PlayablesCallbacks): void {
    this.clearListeners();
    this.callbacks = callbacks;
    this.audioEnabled = this.getAudioEnabled();

    const sdk = this.getSdk();
    if (!sdk || !this.isInPlayablesEnv()) {
      return;
    }

    const system = sdk.system;
    if (!system) {
      return;
    }

    try {
      if (typeof system.onPause === 'function') {
        const unsub = system.onPause(() => {
          this.handleSystemPause();
        });
        if (typeof unsub === 'function') {
          this.unsubscribers.push(unsub);
        }
      }
    } catch {
      this.logErrorSafe();
    }

    try {
      if (typeof system.onResume === 'function') {
        const unsub = system.onResume(() => {
          this.handleSystemResume();
        });
        if (typeof unsub === 'function') {
          this.unsubscribers.push(unsub);
        }
      }
    } catch {
      this.logErrorSafe();
    }

    try {
      if (typeof system.onAudioEnabledChange === 'function') {
        const unsub = system.onAudioEnabledChange((enabled: boolean) => {
          this.handleAudioEnabledChange(Boolean(enabled));
        });
        if (typeof unsub === 'function') {
          this.unsubscribers.push(unsub);
        }
      }
    } catch {
      this.logErrorSafe();
    }
  }

  /** Idempotently notifies YouTube that the initial loading frame is painted. */
  firstFrameReady(): void {
    if (this.firstFrameSent) {
      return;
    }
    this.firstFrameSent = true;

    const sdk = this.getSdk();
    if (!sdk || !this.isInPlayablesEnv() || typeof sdk.game?.firstFrameReady !== 'function') {
      return;
    }

    try {
      sdk.game.firstFrameReady();
    } catch {
      this.logErrorSafe();
    }
  }

  /**
   * Idempotently notifies YouTube that the game is ready for user interaction.
   * Ensures firstFrameReady() always fires first.
   */
  gameReady(): void {
    if (this.gameReadySent) {
      return;
    }
    if (!this.firstFrameSent) {
      this.firstFrameReady();
    }
    this.gameReadySent = true;

    const sdk = this.getSdk();
    if (!sdk || !this.isInPlayablesEnv() || typeof sdk.game?.gameReady !== 'function') {
      return;
    }

    try {
      sdk.game.gameReady();
    } catch {
      this.logErrorSafe();
    }
  }

  /**
   * Loads player progress from cloud storage (or memory outside Playables).
   * Retries once on transient SDK failure; leaves saveInitialized = false if both attempts fail
   * so existing cloud progress is never overwritten with defaults.
   */
  loadSave(): Promise<SaveDataV1> {
    if (this.saveInitialized) {
      return Promise.resolve(sanitizeSaveData(this.memorySave));
    }
    if (this.loadPromise !== null) {
      return this.loadPromise;
    }

    const promise = this.performLoadSave().finally(() => {
      this.loadPromise = null;
    });
    this.loadPromise = promise;
    return promise;
  }

  /** Records a sanitized in-memory snapshot needing persistence. */
  markDirty(data: SaveDataV1): void {
    const snapshot = sanitizeSaveData(data);
    this.memorySave = snapshot;
    this.dirtySnapshot = snapshot;
    this.dirty = true;
    this.dirtyVersion += 1;
  }

  /** Cancels any pending debounce timer and immediately saves the provided snapshot. */
  saveNow(data: SaveDataV1): Promise<boolean> {
    this.clearSaveTimer();
    this.markDirty(data);
    return this.enqueueSave(SAVE_RECOMMENDED_MAX_BYTES);
  }

  /** Marks data dirty and schedules a debounced save (default 500 ms). */
  scheduleSave(data: SaveDataV1, delayMs: number = DEFAULT_SAVE_DEBOUNCE_MS): void {
    this.markDirty(data);
    this.clearSaveTimer();

    const safeDelay = Number.isFinite(delayMs)
      ? Math.max(0, Math.floor(delayMs))
      : DEFAULT_SAVE_DEBOUNCE_MS;

    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.flushIfDirty();
    }, safeDelay);
  }

  /** Best-effort immediate flush (<= 64 KiB cap) if unsaved changes are pending. */
  async flushIfDirty(): Promise<void> {
    this.clearSaveTimer();
    if (!this.dirty || this.dirtySnapshot === null) {
      await this.saveQueue;
      return;
    }
    await this.enqueueSave(SAVE_EXIT_FLUSH_MAX_BYTES);
  }

  /**
   * Sends the player's integer best total score only when it strictly exceeds
   * the highest score loaded from cloud save or previously sent this session.
   */
  async sendScoreIfBest(totalScore: number): Promise<void> {
    if (!Number.isFinite(totalScore)) {
      return;
    }
    const value = Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.floor(totalScore)));
    if (value <= 0 || value <= this.lastSentBestScore) {
      return;
    }

    const sdk = this.getSdk();
    if (!sdk || !this.isInPlayablesEnv()) {
      this.lastSentBestScore = value;
      return;
    }

    if (!this.saveInitialized) {
      return;
    }

    if (typeof sdk.engagement?.sendScore !== 'function') {
      return;
    }

    try {
      await sdk.engagement.sendScore({ value });
      this.lastSentBestScore = Math.max(this.lastSentBestScore, value);
    } catch {
      this.logErrorSafe();
    }
  }

  /** Returns the current YouTube system audio enabled state (defaults to true outside Playables). */
  getAudioEnabled(): boolean {
    const sdk = this.getSdk();
    if (sdk && this.isInPlayablesEnv() && typeof sdk.system?.isAudioEnabled === 'function') {
      try {
        this.audioEnabled = Boolean(sdk.system.isAudioEnabled());
      } catch {
        this.logErrorSafe();
      }
    }
    return this.audioEnabled;
  }

  /** Resolves the player's BCP 47 language code, falling back safely to 'en'. */
  async getLanguage(): Promise<string> {
    const sdk = this.getSdk();
    if (!sdk || !this.isInPlayablesEnv() || typeof sdk.system?.getLanguage !== 'function') {
      return 'en';
    }

    try {
      const language = await sdk.system.getLanguage();
      if (typeof language === 'string') {
        const trimmed = language.trim();
        if (trimmed.length > 0) {
          return trimmed;
        }
      }
    } catch {
      this.logErrorSafe();
    }
    return 'en';
  }

  /** Returns true when executing inside the official YouTube Playables environment. */
  isInPlayablesEnv(): boolean {
    try {
      return Boolean(this.getSdk()?.IN_PLAYABLES_ENV);
    } catch {
      return false;
    }
  }

  /** Returns true only after initial load completed without SDK failure. */
  isSaveInitialized(): boolean {
    return this.saveInitialized;
  }

  /** Safely reports an error to YouTube Playables health telemetry without throwing. */
  logErrorSafe(): void {
    try {
      const sdk = this.getSdk();
      if (sdk?.IN_PLAYABLES_ENV && typeof sdk.health?.logError === 'function') {
        sdk.health.logError();
      }
    } catch {
      // Telemetry failures must never disrupt gameplay.
    }
  }

  private getSdk(): YtGame | null {
    if (typeof window === 'undefined') {
      return null;
    }
    const sdk = window.ytgame;
    if (!sdk || typeof sdk !== 'object') {
      return null;
    }
    return sdk;
  }

  private clearListeners(): void {
    const active = this.unsubscribers;
    this.unsubscribers = [];
    for (let i = 0; i < active.length; i += 1) {
      try {
        active[i]();
      } catch {
        this.logErrorSafe();
      }
    }
  }

  private clearSaveTimer(): void {
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
  }

  private clearPendingSave(): void {
    this.clearSaveTimer();
    this.dirty = false;
    this.dirtySnapshot = null;
  }

  private handleSystemPause(): void {
    try {
      this.callbacks?.onSystemPause();
    } catch {
      this.logErrorSafe();
    }
    void this.flushIfDirty();
  }

  private handleSystemResume(): void {
    try {
      this.callbacks?.onSystemResume();
    } catch {
      this.logErrorSafe();
    }
  }

  private handleAudioEnabledChange(enabled: boolean): void {
    this.audioEnabled = enabled;
    try {
      this.callbacks?.onAudioEnabledChange(enabled);
    } catch {
      this.logErrorSafe();
    }
  }

  private async performLoadSave(): Promise<SaveDataV1> {
    const sdk = this.getSdk();
    if (!sdk || !this.isInPlayablesEnv()) {
      const clean = sanitizeSaveData(this.memorySave);
      this.memorySave = clean;
      this.saveInitialized = true;
      this.lastSentBestScore = computeBestTotalScore(clean);
      return sanitizeSaveData(clean);
    }

    if (typeof sdk.game?.loadData !== 'function') {
      this.saveInitialized = false;
      this.memorySave = createDefaultSave();
      return createDefaultSave();
    }

    for (let attempt = 0; attempt < LOAD_MAX_ATTEMPTS; attempt += 1) {
      try {
        const raw = await sdk.game.loadData();
        const loaded = this.parseLoadedPayload(raw);
        this.memorySave = loaded;
        this.saveInitialized = true;
        this.clearPendingSave();
        this.lastSentBestScore = computeBestTotalScore(loaded);
        return sanitizeSaveData(loaded);
      } catch {
        this.logErrorSafe();
      }
    }

    // Both load attempts failed: leave saveInitialized false to avoid overwriting cloud saves.
    this.saveInitialized = false;
    this.memorySave = createDefaultSave();
    return createDefaultSave();
  }

  private parseLoadedPayload(raw: unknown): SaveDataV1 {
    if (typeof raw !== 'string' || raw.trim() === '') {
      return createDefaultSave();
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      return sanitizeSaveData(parsed);
    } catch {
      this.logErrorSafe();
      return createDefaultSave();
    }
  }

  private enqueueSave(maxBytes: number): Promise<boolean> {
    let result = false;
    const task = this.saveQueue.then(async () => {
      result = await this.writeLatestSnapshot(maxBytes);
    });
    this.saveQueue = task.then(
      () => undefined,
      () => undefined,
    );
    return task.then(() => result);
  }

  private async writeLatestSnapshot(maxBytes: number): Promise<boolean> {
    if (!this.dirty || this.dirtySnapshot === null) {
      return this.saveInitialized;
    }

    const snapshot = this.dirtySnapshot;
    const version = this.dirtyVersion;

    if (!this.saveInitialized) {
      return false;
    }

    const sdk = this.getSdk();
    if (!sdk || !this.isInPlayablesEnv()) {
      this.memorySave = sanitizeSaveData(snapshot);
      if (this.dirtyVersion === version) {
        this.dirty = false;
        this.dirtySnapshot = null;
      }
      return true;
    }

    if (typeof sdk.game?.saveData !== 'function') {
      return false;
    }

    try {
      const payload = serializeSave(snapshot, maxBytes);
      await sdk.game.saveData(payload);
      this.memorySave = sanitizeSaveData(snapshot);
      if (this.dirtyVersion === version) {
        this.dirty = false;
        this.dirtySnapshot = null;
      }
      return true;
    } catch {
      this.logErrorSafe();
      return false;
    }
  }
}

export const playables = new PlayablesAdapter();
