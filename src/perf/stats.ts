/** Estatísticas de frame time (anel fixo, sem alocação por frame). */
export class FrameStats {
  private buf: Float32Array; private n = 0; private i = 0;
  constructor(size = 600) { this.buf = new Float32Array(size); }
  push(ms: number): void { this.buf[this.i] = ms; this.i = (this.i + 1) % this.buf.length; if (this.n < this.buf.length) this.n++; }
  get count(): number { return this.n; }
  reset(): void { this.n = 0; this.i = 0; }
  private sorted(): Float32Array { return this.buf.slice(0, this.n).sort(); }
  percentile(p: number): number {
    if (!this.n) return 0; const s = this.sorted();
    return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
  }
  median(): number { return this.percentile(50); }
  p95(): number { return this.percentile(95); }
  mean(): number { let t = 0; for (let k = 0; k < this.n; k++) t += this.buf[k]; return this.n ? t / this.n : 0; }
}
