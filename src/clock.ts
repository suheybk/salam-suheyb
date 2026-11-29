/**
 * Real-time game clock bound to performance.now (not frame count).
 * It only advances while running, the tab is visible and nobody is holding the screen
 * (press-and-hold pause). Pauses never count toward the 123 seconds.
 */
export class Clock {
  private acc = 0; // ms of game time accumulated before the current run segment
  private since: number | null = null;
  private wanted = false;
  private held = false;

  constructor(private speed = 1) {
    document.addEventListener('visibilitychange', () => this.sync());
  }

  start(offsetSeconds = 0): void {
    this.acc = offsetSeconds * 1000;
    this.since = null;
    this.wanted = true;
    this.held = false;
    this.sync();
  }

  stop(): void {
    this.wanted = false;
    this.sync();
  }

  /** press-and-hold pause; same path as a hidden tab */
  hold(on: boolean): void {
    this.held = on;
    this.sync();
  }

  get isHeld(): boolean {
    return this.held;
  }

  get running(): boolean {
    return this.since !== null;
  }

  /** elapsed game seconds */
  get t(): number {
    const live = this.since === null ? 0 : (performance.now() - this.since) * this.speed;
    return (this.acc + live) / 1000;
  }

  private sync(): void {
    const run = this.wanted && !this.held && !document.hidden;
    if (run && this.since === null) this.since = performance.now();
    else if (!run && this.since !== null) {
      this.acc += (performance.now() - this.since) * this.speed;
      this.since = null;
    }
  }
}
