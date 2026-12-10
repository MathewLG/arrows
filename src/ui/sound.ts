/**
 * Optional sound, off by default. Everything is synthesised with Web Audio, so there are
 * no audio files to download or cache: it works offline and adds no weight.
 *
 * The palette is quiet on purpose: a soft pen stroke when an arrow leaves, a muted knock
 * on a bounce, and two calm notes when the board is empty.
 */
export class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  enabled = false;

  /**
   * Browsers only allow audio after a user gesture, so the context is created lazily on
   * the first sound that plays while enabled (which is always inside a tap or key press).
   */
  private ready(): AudioContext | null {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
      this.noise = makeNoise(this.ctx);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  /** Pen on paper: filtered noise that sweeps up as the arrow speeds away. */
  exit(distance: number): void {
    const ctx = this.ready();
    if (!ctx || !this.master || !this.noise) return;
    const t = ctx.currentTime;
    const dur = Math.min(0.45, 0.18 + 0.03 * distance);
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 1.4;
    band.frequency.setValueAtTime(900, t);
    band.frequency.exponentialRampToValueAtTime(2600, t + dur);
    const gain = envelope(ctx, t, 0.02, dur, 0.22);
    src.connect(band).connect(gain).connect(this.master);
    src.start(t);
    src.stop(t + dur + 0.05);
  }

  /** A muted knock, like a pencil tapping wood. */
  bump(): void {
    const ctx = this.ready();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(190, t);
    osc.frequency.exponentialRampToValueAtTime(110, t + 0.12);
    const gain = envelope(ctx, t, 0.005, 0.14, 0.35);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.2);
  }

  /** Two soft notes a fifth apart. */
  win(): void {
    const ctx = this.ready();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;
    [523.25, 783.99].forEach((freq, i) => {
      const start = t + i * 0.16;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const gain = envelope(ctx, start, 0.02, 0.9, 0.18);
      osc.connect(gain).connect(this.master!);
      osc.start(start);
      osc.stop(start + 1);
    });
  }
}

/** Attack then exponential decay, so no sound ever clicks on or off. */
function envelope(ctx: AudioContext, t: number, attack: number, length: number, peak: number): GainNode {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + length);
  return g;
}

function makeNoise(ctx: AudioContext): AudioBuffer {
  const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}
