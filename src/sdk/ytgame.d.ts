/**
 * Ambient TypeScript declarations for the official YouTube Playables SDK (`window.ytgame`).
 * Matches the official v1 SDK contract loaded synchronously from <head>.
 */

interface YtGameScore {
  value: number;
}

interface YtGameSdkGame {
  /** Signals that the loading/splash screen frame is actively rendered. */
  firstFrameReady(): void;
  /** Signals that the game is fully ready for user interaction. */
  gameReady(): void;
  /** Retrieves the player's cloud save string (empty string for new players). */
  loadData(): Promise<string>;
  /** Persists a well-formed UTF-16 JSON string (max 3 MiB; exit flush <= 64 KiB). */
  saveData(data: string): Promise<void>;
}

interface YtGameSdkEngagement {
  /** Submits an integer best score (0 <= value <= Number.MAX_SAFE_INTEGER). */
  sendScore(score: YtGameScore): Promise<void>;
}

interface YtGameSdkSystem {
  /** Returns whether YouTube system audio is currently enabled. */
  isAudioEnabled(): boolean;
  /** Subscribes to system audio enabled state changes; returns an unsubscribe function. */
  onAudioEnabledChange(cb: (enabled: boolean) => void): () => void;
  /** Subscribes to system pause events; returns an unsubscribe function. */
  onPause(cb: () => void): () => void;
  /** Subscribes to system resume events; returns an unsubscribe function. */
  onResume(cb: () => void): () => void;
  /** Resolves to the player's BCP 47 language tag. */
  getLanguage(): Promise<string>;
}

interface YtGameSdkHealth {
  /** Reports an error event to YouTube Playables health monitoring. */
  logError(): void;
  /** Reports a warning event to YouTube Playables health monitoring. */
  logWarning(): void;
}

interface YtGame {
  /** True when executing inside the YouTube Playables runtime. */
  readonly IN_PLAYABLES_ENV: boolean;
  /** Version string of the loaded SDK. */
  readonly SDK_VERSION: string;
  readonly game: YtGameSdkGame;
  readonly engagement: YtGameSdkEngagement;
  readonly system: YtGameSdkSystem;
  readonly health: YtGameSdkHealth;
}

interface Window {
  ytgame?: YtGame;
}

declare var ytgame: YtGame | undefined;
