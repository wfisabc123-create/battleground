import { WeaponId } from './types';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private masterGain: GainNode | null = null;
  private muted = false;
  private volume = 0.55;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;
      this.masterGain.connect(this.ctx.destination);
      this.createNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public setMuted(m: boolean): void {
    this.muted = m;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.03);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private createNoiseBuffer(): void {
    if (!this.ctx) return;
    const sampleRate = this.ctx.sampleRate;
    const length = sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
  }

  public playGunshot(weaponId: WeaponId, distance = 0): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const maxDist = weaponId === 'awm' || weaponId === 'kar98k' ? 280 : 180;
    if (distance > maxDist) return;

    const atten = Math.max(0.03, Math.pow(1 - distance / maxDist, 1.8));
    const now = this.ctx.currentTime;

    if (weaponId === 'fists') {
      this.playWhoosh(atten * 0.45);
      return;
    }

    // Main noise burst (gunpowder crack)
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = distance > 45 ? 'lowpass' : 'bandpass';

    const gain = this.ctx.createGain();
    let duration = 0.14;
    let baseFreq = 1200;
    let punchFreq = 135;
    let punchGain = 0.45;

    switch (weaponId) {
      case 'awm':
        duration = 0.42;
        baseFreq = 750;
        punchFreq = 82;
        punchGain = 0.95;
        break;
      case 'kar98k':
        duration = 0.34;
        baseFreq = 900;
        punchFreq = 95;
        punchGain = 0.8;
        break;
      case 's12k':
        duration = 0.28;
        baseFreq = 650;
        punchFreq = 78;
        punchGain = 0.85;
        break;
      case 'akm':
        duration = 0.19;
        baseFreq = 950;
        punchFreq = 115;
        punchGain = 0.65;
        break;
      case 'groza':
        duration = 0.15;
        baseFreq = 1150;
        punchFreq = 125;
        punchGain = 0.58;
        break;
      case 'm416':
        duration = 0.15;
        baseFreq = 1400;
        punchFreq = 145;
        punchGain = 0.52;
        break;
      case 'ump45':
        duration = 0.11;
        baseFreq = 1650;
        punchFreq = 170;
        punchGain = 0.42;
        break;
      case 'p92':
        duration = 0.1;
        baseFreq = 1900;
        punchFreq = 190;
        punchGain = 0.35;
        break;
    }

    const distCutoff = distance > 45 ? Math.max(380, baseFreq * (1 - distance / (maxDist * 1.15))) : baseFreq;
    filter.frequency.setValueAtTime(distCutoff, now);
    filter.Q.value = distance > 45 ? 0.7 : 0.9;

    gain.gain.setValueAtTime(0.62 * atten, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + duration + 0.02);

    // Low-end mechanical punch
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(punchFreq * (0.95 + Math.random() * 0.1), now);
    osc.frequency.exponentialRampToValueAtTime(32, now + Math.min(0.16, duration));

    const oscGain = this.ctx.createGain();
    oscGain.gain.setValueAtTime(punchGain * atten, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + Math.min(0.18, duration));

    osc.connect(oscGain);
    oscGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + Math.min(0.2, duration) + 0.02);
  }

  private playWhoosh(vol: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(550, now);
    filter.frequency.exponentialRampToValueAtTime(180, now + 0.12);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.14);
  }

  public playHitMarker(headshot: boolean): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = headshot ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(headshot ? 1480 : 540, now);
    osc.frequency.exponentialRampToValueAtTime(headshot ? 2100 : 280, now + (headshot ? 0.11 : 0.06));
    gain.gain.setValueAtTime(headshot ? 0.34 : 0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (headshot ? 0.13 : 0.07));
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  public playDamageTaken(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.14);
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  public playReload(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    [0, 0.22].forEach((offset, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(idx === 0 ? 420 : 680, now + offset);
      osc.frequency.exponentialRampToValueAtTime(idx === 0 ? 220 : 960, now + offset + 0.06);
      gain.gain.setValueAtTime(0.11, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.07);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + offset);
      osc.stop(now + offset + 0.08);
    });
  }

  public playLoot(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.setValueAtTime(880, now + 0.045);
    gain.gain.setValueAtTime(0.15, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  public playFootstep(sprinting: boolean): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = sprinting ? 480 : 340;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(sprinting ? 0.1 : 0.055, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.07);
  }

  public playExplosion(distance = 0): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const maxDist = 220;
    if (distance > maxDist) return;
    const atten = Math.max(0.06, Math.pow(1 - distance / maxDist, 1.5));
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(65, now + 0.9);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.95 * atten, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.05);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 1.1);

    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(90, now);
    sub.frequency.exponentialRampToValueAtTime(22, now + 0.7);
    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.75 * atten, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.75);
    sub.connect(subGain);
    subGain.connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 0.8);
  }

  public playSmokeHiss(distance = 0): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    if (distance > 110) return;
    const atten = Math.max(0.05, 1 - distance / 110);
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 1800;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.24 * atten, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.85);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.9);
  }

  public playParachuteOpen(): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    this.playWhoosh(0.45);
  }

  public playHealComplete(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.06);
      gain.gain.setValueAtTime(0.14, now + i * 0.06);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.06 + 0.22);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + i * 0.06);
      osc.stop(now + i * 0.06 + 0.24);
    });
  }

  public playVictory(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const notes = [392.0, 523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + i * 0.11;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.22, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.6);
    });
  }
}

export const sound = new SoundEngine();
