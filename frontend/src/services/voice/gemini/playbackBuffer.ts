/**
 * When to play the next piece of the coach's voice. On a good connection playback starts at once. After a gap
 * (audio arrived later than it was needed) the head start grows, so the rest doesn't stutter; it shrinks again
 * after replies without gaps.
 */
const SMALLEST = 0.03;
const LARGEST = 0.8;

export class PlaybackBuffer {
  /** When the last piece ends; null between replies. */
  private next: number | null = null;
  private headStart: number;
  private gaps = 0;

  constructor(slow = false) {
    this.headStart = slow ? 0.3 : SMALLEST;
  }

  /** Start time for a piece of `duration` seconds that arrived at `now`. */
  schedule(now: number, duration: number): number {
    let start = this.next;
    if (start === null || start < now) {
      if (start !== null) {
        // The previous piece has already ended: that was an audible gap.
        this.gaps += 1;
        this.headStart = Math.min(LARGEST, this.headStart + 0.15);
      }
      start = now + this.headStart;
    }
    this.next = start + duration;
    return start;
  }

  /** The reply is complete or was interrupted. The next one starts fresh. */
  endReply() {
    if (this.next !== null && this.gaps === 0) this.headStart = Math.max(SMALLEST, this.headStart * 0.8);
    this.gaps = 0;
    this.next = null;
  }
}
