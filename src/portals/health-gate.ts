import type {
  PortalAdapter,
  PortalGate,
  SafeDetailsResult,
  SafeSearchResult,
} from "./types.js";
import type { SearchCriteria, SourceWarning } from "../domain/types.js";

export type GateOptions =
  | {
      trip: "one_shot";
      envOverride?: "off" | "force";
      now?: () => Date;
    }
  | {
      trip: "time_window";
      /** Window length in ms during which threshold events are counted. */
      windowMs: number;
      /** Number of failure events within the window required to trip. */
      thresholdEvents: number;
      /** Cooldown durations in ms, indexed by trip count. Last entry caps. */
      cooldownsMs: number[];
      envOverride?: "off" | "force";
      now?: () => Date;
    };

type GateState = {
  enabled: boolean;
  lastReason?: SourceWarning["reason"];
  disabledSince?: string;
  failureTimestamps: number[];
  cooldownIndex: number;
  cooldownUntilMs?: number;
  halfOpen: boolean;
};

export async function createPortalHealthGate(
  adapter: PortalAdapter,
  opts: GateOptions,
): Promise<PortalGate> {
  const now = opts.now ?? (() => new Date());
  const state: GateState = {
    enabled: opts.envOverride !== "off",
    failureTimestamps: [],
    cooldownIndex: 0,
    halfOpen: false,
  };

  function tripOneShot(reason: SourceWarning["reason"]): void {
    state.enabled = false;
    state.lastReason = reason;
    state.disabledSince = now().toISOString();
  }

  function tripTimeWindow(reason: SourceWarning["reason"]): void {
    if (opts.trip !== "time_window") return;
    state.enabled = false;
    state.lastReason = reason;
    state.disabledSince = now().toISOString();
    const cooldown = opts.cooldownsMs[Math.min(state.cooldownIndex, opts.cooldownsMs.length - 1)]!;
    state.cooldownUntilMs = now().getTime() + cooldown;
    state.cooldownIndex = Math.min(state.cooldownIndex + 1, opts.cooldownsMs.length - 1);
  }

  function recordFailureForTimeWindow(reason: SourceWarning["reason"]): void {
    if (opts.trip !== "time_window") return;
    const t = now().getTime();
    state.failureTimestamps = state.failureTimestamps.filter((ts) => t - ts < opts.windowMs);
    state.failureTimestamps.push(t);
    if (state.failureTimestamps.length >= opts.thresholdEvents) {
      tripTimeWindow(reason);
      state.failureTimestamps = [];
    }
  }

  function maybeReopenAfterCooldown(): void {
    if (opts.trip !== "time_window") return;
    if (state.enabled) return;
    if (state.cooldownUntilMs === undefined) return;
    if (now().getTime() >= state.cooldownUntilMs) {
      // Half-open: reopen and let the next request through as a probe.
      state.enabled = true;
      state.halfOpen = true;
      delete state.cooldownUntilMs;
    }
  }

  // Startup health check (both modes)
  if (opts.envOverride === "off") {
    state.lastReason = "disabled";
  } else if (opts.envOverride !== "force" && state.enabled) {
    const health = await adapter.healthCheck();
    if (!health.ok) {
      if (opts.trip === "one_shot") tripOneShot("fetch_failed");
      else tripTimeWindow("fetch_failed");
    }
  }

  function buildWarning(reason?: SourceWarning["reason"]): SourceWarning {
    const w: SourceWarning = {
      portal: adapter.name,
      reason: reason ?? (state.lastReason === "disabled" ? "disabled" : "circuit_open"),
    };
    if (state.disabledSince) w.since = state.disabledSince;
    return w;
  }

  return {
    name: adapter.name,

    isEnabled(): boolean {
      maybeReopenAfterCooldown();
      return state.enabled;
    },

    async searchSafe(criteria: SearchCriteria): Promise<SafeSearchResult> {
      maybeReopenAfterCooldown();
      if (!state.enabled) {
        return { listings: [], total_estimated: 0, warning: buildWarning() };
      }
      const wasHalfOpen = state.halfOpen;
      try {
        const r = await adapter.search(criteria);
        if (opts.trip === "time_window") {
          state.cooldownIndex = 0;
          state.failureTimestamps = [];
          state.halfOpen = false;
        }
        return r;
      } catch {
        if (opts.trip === "one_shot") {
          tripOneShot("fetch_failed");
        } else if (wasHalfOpen) {
          // Failed half-open probe: trip immediately without counting.
          state.halfOpen = false;
          tripTimeWindow("fetch_failed");
        } else {
          recordFailureForTimeWindow("fetch_failed");
        }
        return { listings: [], total_estimated: 0, warning: buildWarning("fetch_failed") };
      }
    },

    async getDetailsSafe(nativeId: string): Promise<SafeDetailsResult> {
      maybeReopenAfterCooldown();
      if (!state.enabled) return { warning: buildWarning() };
      const wasHalfOpen = state.halfOpen;
      try {
        const details = await adapter.getDetails(nativeId);
        if (opts.trip === "time_window") {
          state.cooldownIndex = 0;
          state.failureTimestamps = [];
          state.halfOpen = false;
        }
        return { details };
      } catch {
        if (opts.trip === "one_shot") {
          tripOneShot("fetch_failed");
        } else if (wasHalfOpen) {
          // Failed half-open probe: trip immediately without counting.
          state.halfOpen = false;
          tripTimeWindow("fetch_failed");
        } else {
          recordFailureForTimeWindow("fetch_failed");
        }
        return { warning: buildWarning("fetch_failed") };
      }
    },
  };
}
