/**
 * Cloud save schema, validation, scoring, and serialization for Canopy Ricochet.
 * Matches docs/GDD.md Section 8.1 & 8.2 strictly.
 */

export const SAVE_VERSION = 1 as const;
export const STAGE_COUNT = 40;
export const SAVE_RECOMMENDED_MAX_BYTES = 500 * 1024;
export const SAVE_EXIT_FLUSH_MAX_BYTES = 64 * 1024;
export const SAVE_HARD_MAX_BYTES = 3 * 1024 * 1024;

export interface SaveDataV1 {
  /** Schema version integer for forward migrations. */
  v: 1;
  /** Highest stage number unlocked (1..40). Starts at 1. */
  u: number;
  /** 40-element array of integer best scores for Stages 1..40 (index 0 = Stage 1). */
  sb: number[];
  /** 40-element array of stars earned (0..3) for Stages 1..40. */
  st: number[];
  /** Best single-run Endless Score-Attack integer score (0 if unplayed). */
  eb: number;
  /** Highest Endless wave reached (0 if unplayed). */
  ew: number;
  /** True once Stage 40 has been cleared at least once. */
  cc: boolean;
  /**
   * Bitmask of seen power-up micro-badges (prevents re-showing 2-word toast):
   * 1=BLAST, 2=FREEZE 5s, 4=REWIND, 8=WILD ORB, 16=PIERCE, 32=CONVERT, 64=COLOR ZAP, 128=BOLT 5
   */
  sp: number;
  /** Granular preferences (NO overall mute toggle — YT native handles master mute). */
  cfg: {
    music: boolean;
    sfx: boolean;
    haptics: boolean;
    highContrast: boolean;
  };
  /** Lifetime stats for completion badge flavor. */
  stats: {
    banks: number;
    maxChain: number;
  };
}

const MAX_BITMASK_INT = 0x7fffffff;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toNonNegativeInt(value: unknown, fallback = 0): number {
  if (typeof value !== 'number' && typeof value !== 'string') {
    return fallback;
  }
  if (typeof value === 'string' && value.trim() === '') {
    return fallback;
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.floor(parsed)));
}

function toBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function isWellFormedUtf16(str: string): boolean {
  const maybeWellFormed = (str as { isWellFormed?: () => boolean }).isWellFormed;
  if (typeof maybeWellFormed === 'function') {
    return maybeWellFormed.call(str);
  }
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < str.length ? str.charCodeAt(i + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) {
        return false;
      }
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return false;
    }
  }
  return true;
}

function getUtf8ByteLength(str: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).byteLength;
  }
  let bytes = 0;
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

/** Creates a fresh default V1 save record. */
export function createDefaultSave(): SaveDataV1 {
  return {
    v: SAVE_VERSION,
    u: 1,
    sb: new Array<number>(STAGE_COUNT).fill(0),
    st: new Array<number>(STAGE_COUNT).fill(0),
    eb: 0,
    ew: 0,
    cc: false,
    sp: 0,
    cfg: {
      music: true,
      sfx: true,
      haptics: true,
      highContrast: false,
    },
    stats: {
      banks: 0,
      maxChain: 0,
    },
  };
}

/**
 * Validates and normalizes untrusted save payloads into a safe SaveDataV1 copy.
 * Resilient to missing fields, corrupt entries, and higher/future schema versions
 * by preserving every compatible field without throwing.
 */
export function sanitizeSaveData(raw: unknown): SaveDataV1 {
  const defaults = createDefaultSave();
  if (!isRecord(raw)) {
    return defaults;
  }

  // Forward/backward resilience: ignore unknown version-specific keys and preserve compatible fields.
  const rawSb = Array.isArray(raw.sb) ? raw.sb : [];
  const rawSt = Array.isArray(raw.st) ? raw.st : [];
  const rawCfg = isRecord(raw.cfg) ? raw.cfg : {};
  const rawStats = isRecord(raw.stats) ? raw.stats : {};

  const sb = new Array<number>(STAGE_COUNT);
  const st = new Array<number>(STAGE_COUNT);
  for (let i = 0; i < STAGE_COUNT; i += 1) {
    sb[i] = toNonNegativeInt(rawSb[i], 0);
    st[i] = Math.min(3, toNonNegativeInt(rawSt[i], 0));
  }

  let u = Math.min(STAGE_COUNT, Math.max(1, toNonNegativeInt(raw.u, 1)));
  if (STAGE_COUNT > 24 && (st[23] > 0 || raw.cc === true) && u === 24) {
    u = 25;
  }
  const sp = Math.min(MAX_BITMASK_INT, toNonNegativeInt(raw.sp, 0));
  const cc = st[STAGE_COUNT - 1] > 0 || (toBoolean(raw.cc, false) && rawSb.length >= STAGE_COUNT);

  return {
    v: SAVE_VERSION,
    u,
    sb,
    st,
    eb: toNonNegativeInt(raw.eb, 0),
    ew: toNonNegativeInt(raw.ew, 0),
    cc,
    sp,
    cfg: {
      music: toBoolean(rawCfg.music, defaults.cfg.music),
      sfx: toBoolean(rawCfg.sfx, defaults.cfg.sfx),
      haptics: toBoolean(rawCfg.haptics, defaults.cfg.haptics),
      highContrast: toBoolean(rawCfg.highContrast, defaults.cfg.highContrast),
    },
    stats: {
      banks: toNonNegativeInt(rawStats.banks, 0),
      maxChain: toNonNegativeInt(rawStats.maxChain, 0),
    },
  };
}

/**
 * Computes the single-dimension leaderboard score matching persisted SaveDataV1 totals:
 * sum of all 40 stage best scores plus best Endless score, clamped to safe integers.
 */
export function computeBestTotalScore(s: SaveDataV1): number {
  const scores = Array.isArray(s.sb) ? s.sb : [];
  let total = 0;
  for (let i = 0; i < STAGE_COUNT; i += 1) {
    const val = scores[i];
    const safeVal = Number.isFinite(val) ? Math.max(0, Math.floor(val)) : 0;
    if (safeVal >= Number.MAX_SAFE_INTEGER - total) {
      return Number.MAX_SAFE_INTEGER;
    }
    total += safeVal;
  }
  const endlessBest = Number.isFinite(s.eb) ? Math.max(0, Math.floor(s.eb)) : 0;
  if (endlessBest >= Number.MAX_SAFE_INTEGER - total) {
    return Number.MAX_SAFE_INTEGER;
  }
  return Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.floor(total + endlessBest)));
}

/**
 * Serializes a sanitized SaveDataV1 payload into a well-formed UTF-16 JSON string.
 * Enforces UTF-16 well-formedness, < 500 KiB budget, and the <= 64 KiB flush cap by default.
 */
export function serializeSave(
  s: SaveDataV1,
  maxBytes: number = SAVE_EXIT_FLUSH_MAX_BYTES,
): string {
  const clean = sanitizeSaveData(s);
  const json = JSON.stringify(clean);

  if (!isWellFormedUtf16(json)) {
    throw new Error('Serialized save payload is not well-formed UTF-16.');
  }

  const effectiveCap = Math.min(
    Number.isFinite(maxBytes) && maxBytes > 0 ? Math.floor(maxBytes) : SAVE_EXIT_FLUSH_MAX_BYTES,
    SAVE_HARD_MAX_BYTES,
  );
  const byteLength = getUtf8ByteLength(json);
  if (byteLength >= SAVE_RECOMMENDED_MAX_BYTES || byteLength > effectiveCap) {
    throw new Error(`Serialized save payload exceeds size cap (${byteLength} bytes).`);
  }

  return json;
}
