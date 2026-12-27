// The team radio. Hold to talk. The microphone is open only while you hold the button and for a few seconds after, and nothing is kept.
import { radioLine, talkOver } from './audio';
import { Cutter, RATE, unpack } from './voice';

/** One person's transmission coming out of your radio: narrow, a bit overdriven, with static that grows with distance. */
class Line {
  private next = 0; private ends = 0; private timer = 0; private stop: (() => void) | null = null; private input: AudioNode | null = null; private fuzz: GainNode | null = null;
  constructor(private done: () => void) {}
  /** `far` is 0 for close by to 1 for the edge of range. */
  push(bytes: Uint8Array, far: number) {
    const a = radioLine(); if (!a) return; const { ctx, out, noise } = a, t = ctx.currentTime;
    if (!this.input) this.open(ctx, out, noise);
    if (this.next < t + 0.02) this.next = t + 0.16; // a short wait, so late packets don't leave gaps
    if (this.next > t + 1.5) return; // fell far behind: skip ahead
    this.fuzz!.gain.setTargetAtTime(0.09 + far * 0.17, t, 0.1);
    const s = ctx.createBufferSource(), b = ctx.createBuffer(1, bytes.length, RATE); b.getChannelData(0).set(unpack(bytes)); s.buffer = b; s.connect(this.input!); s.start(this.next); this.next += b.duration; this.ends = this.next;
    if (Math.random() < 0.05 + far * 0.2) this.crackle(ctx, out, noise, this.next - Math.random() * 0.06, 0.1 + far * 0.2);
    clearTimeout(this.timer); this.timer = window.setTimeout(() => this.close(), (this.ends - t + 0.7) * 1000); // in case the ending never arrives
  }
  end() { const a = radioLine(); if (!a || !this.input) return; clearTimeout(this.timer); this.timer = window.setTimeout(() => this.close(), Math.max(0, this.ends - a.ctx.currentTime) * 1000); }
  private crackle(ctx: AudioContext, out: AudioNode, noise: AudioBuffer, at: number, vol: number, long = 0.03) {
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = noise; f.type = 'bandpass'; f.frequency.value = 1900; f.Q.value = 0.5; g.gain.setValueAtTime(vol, at); g.gain.setValueAtTime(vol, at + long * 0.75); g.gain.linearRampToValueAtTime(0, at + long);
    s.connect(f).connect(g).connect(out); s.start(at, Math.random()); s.stop(at + long + 0.01);
  }
  private open(ctx: AudioContext, out: AudioNode, noise: AudioBuffer) {
    const filter = (type: BiquadFilterType, hz: number, q = 0.7, gain = 0) => { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = hz; f.Q.value = q; f.gain.value = gain; return f; };
    const input = filter('highpass', 420), drive = ctx.createGain(), shape = ctx.createWaveShaper(), end = ctx.createGain(), curve = new Float32Array(257); for (let i = 0; i < 257; i++) curve[i] = Math.tanh((i / 128 - 1) * 3) * 0.8;
    drive.gain.value = 2.4; shape.curve = curve; end.gain.value = 0.8;
    input.connect(filter('highpass', 380)).connect(filter('peaking', 1600, 0.9, 8)).connect(drive).connect(shape).connect(filter('lowpass', 2800, 0.9)).connect(filter('lowpass', 3000)).connect(end).connect(out);
    const s = ctx.createBufferSource(), fuzz = ctx.createGain(); s.buffer = noise; s.loop = true; fuzz.gain.value = 0.12; s.connect(filter('bandpass', 1900, 0.45)).connect(fuzz).connect(out); s.start(0, Math.random());
    this.crackle(ctx, out, noise, ctx.currentTime, 0.3, 0.09); // the squelch opening
    this.input = input; this.fuzz = fuzz; this.stop = () => { const t = ctx.currentTime; this.crackle(ctx, out, noise, t, 0.38, 0.2); fuzz.gain.cancelScheduledValues(t); fuzz.gain.setValueAtTime(0, t); s.stop(t + 0.05); setTimeout(() => { end.disconnect(); fuzz.disconnect(); }, 400); };
  }
  close() { clearTimeout(this.timer); if (!this.input) return; this.stop!(); this.input = this.fuzz = this.stop = null; this.next = 0; this.done(); }
}

const TAP = `registerProcessor('tag-mic', class extends AudioWorkletProcessor { constructor() { super(); this.b = new Float32Array(1024); this.i = 0; } process(a) { const c = a[0][0]; if (c) for (const v of c) { this.b[this.i++] = v; if (this.i === 1024) { this.port.postMessage(this.b.slice()); this.i = 0; } } return true; } })`;
let tapUrl = '';
export class Radio {
  state: 'off' | 'waiting' | 'talking' = 'off';
  private lines = new Map<string, Line>(); private mic: MediaStream | null = null; private node: AudioWorkletNode | null = null; private src: MediaStreamAudioSourceNode | null = null; private cut: Cutter | null = null; private rest = 0; private to: ((b: Uint8Array | null) => void) | null = null;
  constructor(private changed: () => void, private failed: (why: string) => void) {}
  /** Who you can hear right now. */
  get heard() { return [...this.lines.keys()]; }
  hear(id: string, bytes: Uint8Array | null, far: number) {
    let l = this.lines.get(id); if (!bytes) { l?.end(); return; }
    if (!l) { l = new Line(() => { this.lines.delete(id); this.changed(); }); this.lines.set(id, l); this.changed(); }
    l.push(bytes, Math.max(0, Math.min(1, far)));
  }
  /** Starts talking. Packets go to `to`, then null when you let go. */
  async press(to: (b: Uint8Array | null) => void) {
    if (this.state !== 'off') return; this.state = 'waiting'; this.to = to; this.changed(); clearTimeout(this.rest);
    try { await this.open(); } catch (e) {
      this.shut(); this.state = 'off'; this.to = null; this.changed();
      this.failed((e as Error)?.name === 'NotAllowedError' ? 'The radio needs the microphone. Allow it for this site in your browser’s settings' : 'No microphone found for the radio'); return;
    }
    if (this.state !== 'waiting') { this.idle(); return; } // let go while the phone was asking
    this.state = 'talking'; talkOver(true); this.changed();
  }
  release() {
    if (this.state === 'off') return; const was = this.state, to = this.to; this.state = 'off'; this.to = null;
    if (was === 'talking') { const last = this.cut?.rest(); if (last) to?.(last); to?.(null); talkOver(false); this.idle(); }
    this.changed();
  }
  private idle() { clearTimeout(this.rest); this.rest = window.setTimeout(() => this.shut(), 8000); }
  private async open() {
    if (this.mic?.getAudioTracks().some((t) => t.readyState === 'live')) return; this.shut();
    const a = radioLine(); if (!a || !navigator.mediaDevices) throw new Error('sound');
    const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } });
    this.mic = mic; tapUrl ||= URL.createObjectURL(new Blob([TAP], { type: 'text/javascript' }));
    if (!added.has(a.ctx)) { await a.ctx.audioWorklet.addModule(tapUrl); added.add(a.ctx); }
    this.cut = new Cutter(a.ctx.sampleRate); this.src = a.ctx.createMediaStreamSource(mic); this.node = new AudioWorkletNode(a.ctx, 'tag-mic'); const mute = a.ctx.createGain(); mute.gain.value = 0;
    this.node.port.onmessage = (e) => { if (this.state === 'talking') for (const b of this.cut!.feed(e.data)) this.to?.(b); }; this.src.connect(this.node).connect(mute).connect(a.ctx.destination);
  }
  private shut() { clearTimeout(this.rest); this.mic?.getTracks().forEach((t) => t.stop()); this.src?.disconnect(); this.node?.disconnect(); this.mic = this.node = this.src = this.cut = null; }
  /** Leaving, or the phone was put away: microphone off, everybody quiet. */
  close() { this.release(); this.shut(); for (const l of [...this.lines.values()]) l.close(); }
}
const added = new WeakSet<AudioContext>();
