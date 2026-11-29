/**
 * Real-time game clock bound to performance.now (not frame count).
 * It only advances while running and the tab is visible.
 */
export class Clock {
  private acc = 0; // ms of game time accumulated before the current run segment
  private since: number | null = null;
  private wanted = false;

  constructor(private speed = 1) {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.halt();
      else if (this.wanted) this.go();
    });
  }

  start(offsetSeconds = 0): void {
    this.acc = offsetSeconds * 1000;
    this.since = null;
    this.wanted = true;
    if (!document.hidden) this.go();
  }

  stop(): void {
    this.halt();
    this.wanted = false;
  }

  get running(): boolean {
    return this.since !== null;
  }

  /** elapsed game seconds */
  get t(): number {
    const live = this.since === null ? 0 : (performance.now() - this.since) * this.speed;
    return (this.acc + live) / 1000;
  }

  private go(): void {
    if (this.since === null) this.since = performance.now();
  }

  private halt(): void {
    if (this.since !== null) {
      this.acc += (performance.now() - this.since) * this.speed;
      this.since = null;
    }
  }
}
