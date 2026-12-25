import { clamp } from '../core/util.ts';

/**
 * Routes media elements through Web Audio so every clip gets its own gain
 * (volume, fades, mute) and so the same graph can feed a recorder when
 * exporting in real time. If Web Audio is unavailable it falls back to
 * `element.volume`, which still gives volume and mute.
 */
export class AudioRouter {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private dest: MediaStreamAudioDestinationNode | null = null;
  private nodes = new WeakMap<HTMLMediaElement, { src: MediaElementAudioSourceNode; gain: GainNode }>();
  private failed = false;
  private masterValue = 1;
  private readonly wantStream: boolean;
  private readonly monitor: boolean;

  /** `stream: true` also creates a MediaStream (for recording); `monitor: false` keeps the speakers silent. */
  constructor(opts: { stream?: boolean; monitor?: boolean } = {}) {
    this.wantStream = opts.stream ?? false;
    this.monitor = opts.monitor ?? true;
  }

  private ensure(): boolean {
    if (this.ctx) return true;
    if (this.failed) return false;
    try {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) throw new Error('no AudioContext');
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.masterValue;
      if (this.monitor) this.master.connect(this.ctx.destination);
      if (this.wantStream) {
        this.dest = this.ctx.createMediaStreamDestination();
        this.master.connect(this.dest);
      }
      return true;
    } catch {
      this.failed = true;
      this.ctx = null;
      return false;
    }
  }

  get stream(): MediaStream | null {
    this.ensure();
    return this.dest?.stream ?? null;
  }

  /** Must be called from a user gesture (Play) so the browser lets audio start. */
  async resume(): Promise<void> {
    if (!this.ensure()) return;
    if (this.ctx && this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        /* a blocked resume just means silence until the next gesture */
      }
    }
  }

  attach(el: HTMLMediaElement): void {
    if (this.nodes.has(el) || !this.ensure() || !this.ctx || !this.master) return;
    try {
      const src = this.ctx.createMediaElementSource(el);
      const gain = this.ctx.createGain();
      src.connect(gain);
      gain.connect(this.master);
      this.nodes.set(el, { src, gain });
    } catch {
      /* element already attached elsewhere - leave it on plain element volume */
    }
  }

  detach(el: HTMLMediaElement): void {
    const entry = this.nodes.get(el);
    if (!entry) return;
    this.nodes.delete(el);
    try {
      entry.src.disconnect();
      entry.gain.disconnect();
    } catch {
      /* ignore already-disconnected nodes */
    }
  }

  setGain(el: HTMLMediaElement, value: number): void {
    const g = this.nodes.get(el)?.gain;
    const v = Math.max(0, value);
    if (g && this.ctx) {
      g.gain.setTargetAtTime(v, this.ctx.currentTime, 0.015);
      el.volume = 1;
    } else {
      el.volume = clamp(v * this.masterValue, 0, 1);
    }
  }

  setMaster(value: number): void {
    this.masterValue = clamp(value, 0, 1);
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.masterValue, this.ctx.currentTime, 0.015);
  }

  dispose(): void {
    const ctx = this.ctx;
    this.ctx = null;
    this.master = null;
    this.dest = null;
    if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => undefined);
  }
}
