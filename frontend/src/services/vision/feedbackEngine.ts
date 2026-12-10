import { VISION_CONFIG } from "./config";
import { POSITIVE_MESSAGES, TIP_RULES, type TipId, type TipRule } from "./tips";
import type { Conditions } from "./types";

export interface LiveTip {
  /** Unique per display, so the UI can animate a repeated tip. */
  key: number;
  id: TipId | "positive";
  message: string;
  tone: "tip" | "positive";
  rule?: TipRule;
  shownAt: number;
}

type FeedbackConfig = (typeof VISION_CONFIG)["feedback"];

/**
 * Decides when to show a tip. A tip appears only after its condition has lasted
 * its sustain time, never twice within the per-tip cooldown, and never sooner than
 * the minimum gap after another tip. Only conditions that are actually measured
 * (not null) can trigger anything.
 */
export class FeedbackEngine {
  private since = new Map<TipId, number>();
  private lastFalse = new Map<TipId, number>();
  private lastShown = new Map<TipId, number>();
  private lastAnyTip = -Infinity;
  private lastPositive = -Infinity;
  private problemFreeSince: number | null = null;
  private current: LiveTip | null = null;
  private counter = 0;
  shownCount = 0;

  private cfg: FeedbackConfig;
  private rules: TipRule[];
  private enabled: boolean;

  constructor(cfg: FeedbackConfig = VISION_CONFIG.feedback, rules: TipRule[] = TIP_RULES, enabled = true) {
    this.cfg = cfg;
    this.rules = rules;
    this.enabled = enabled;
  }

  setEnabled(v: boolean) {
    this.enabled = v;
    if (!v) this.current = null;
  }

  /** Forget running timers (e.g. after a pause) without resetting cooldowns. */
  resetTimers() {
    this.since.clear();
    this.lastFalse.clear();
    this.problemFreeSince = null;
  }

  update(t: number, c: Conditions): LiveTip | null {
    let anyProblem = false;
    let candidate: TipRule | null = null;
    for (const rule of this.rules) {
      const v = c[rule.condition];
      if (v === true) {
        anyProblem = true;
        this.lastFalse.delete(rule.id);
        if (!this.since.has(rule.id)) this.since.set(rule.id, t);
        const lasted = t - (this.since.get(rule.id) ?? t);
        if (!candidate && lasted >= rule.sustainMs && this.ready(rule.id, t)) candidate = rule;
      } else {
        // false or unknown: allow a short grace period before resetting the timer
        if (!this.lastFalse.has(rule.id)) this.lastFalse.set(rule.id, t);
        if (t - (this.lastFalse.get(rule.id) ?? t) >= this.cfg.graceMs) this.since.delete(rule.id);
      }
    }

    if (this.current && t - this.current.shownAt >= this.cfg.showForMs) this.current = null;
    if (!this.enabled) return null;

    if (candidate) {
      this.problemFreeSince = null;
      this.show(t, { id: candidate.id, message: candidate.message, tone: "tip", rule: candidate });
      this.lastShown.set(candidate.id, t);
      this.since.delete(candidate.id);
      return this.current;
    }

    if (anyProblem) {
      this.problemFreeSince = null;
    } else {
      this.problemFreeSince ??= t;
      if (
        t - this.problemFreeSince >= this.cfg.positiveAfterMs &&
        t - this.lastPositive >= this.cfg.positiveCooldownMs &&
        t - this.lastAnyTip >= this.cfg.minGapMs
      ) {
        const options = POSITIVE_MESSAGES.filter((p) => c[p.requires] === true);
        if (options.length > 0) {
          const pick = options[this.counter % options.length];
          this.show(t, { id: "positive", message: pick.message, tone: "positive" });
          this.lastPositive = t;
          this.problemFreeSince = t;
        }
      }
    }
    return this.current;
  }

  private ready(id: TipId, t: number) {
    const last = this.lastShown.get(id);
    return t - this.lastAnyTip >= this.cfg.minGapMs && (last === undefined || t - last >= this.cfg.perTipCooldownMs);
  }

  private show(t: number, tip: Omit<LiveTip, "key" | "shownAt">) {
    this.counter += 1;
    this.shownCount += 1;
    this.lastAnyTip = t;
    this.current = { ...tip, key: this.counter, shownAt: t };
  }
}
