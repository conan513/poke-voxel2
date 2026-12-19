class SoundEngine {
  private ctx: AudioContext | null = null;
  public muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playTone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType = 'triangle',
    gainPeak = 0.12,
    delay = 0,
  ) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playStep() {
    const pitch = 110 + (Math.random() - 0.5) * 24;
    this.playTone(pitch, pitch * 0.7, 0.05, 'triangle', 0.04);
  }

  playJump() {
    this.playTone(180, 340, 0.12, 'sine', 0.08);
  }

  playBlockBreak() {
    this.playTone(160, 70, 0.09, 'square', 0.08);
    this.playTone(110, 55, 0.08, 'sawtooth', 0.05, 0.02);
  }

  playBlockPlace() {
    this.playTone(220, 140, 0.07, 'triangle', 0.09);
  }

  playBallThrow() {
    this.playTone(320, 760, 0.16, 'sine', 0.1);
  }

  playBallShake() {
    this.playTone(440, 380, 0.08, 'triangle', 0.09);
  }

  playCaptureSuccess() {
    this.playTone(523.25, 523.25, 0.12, 'triangle', 0.12, 0);
    this.playTone(659.25, 659.25, 0.12, 'triangle', 0.12, 0.11);
    this.playTone(783.99, 783.99, 0.14, 'triangle', 0.12, 0.22);
    this.playTone(1046.5, 1046.5, 0.28, 'triangle', 0.14, 0.34);
  }

  playBattleStart() {
    this.playTone(261.63, 392.0, 0.14, 'sawtooth', 0.08, 0);
    this.playTone(392.0, 523.25, 0.2, 'sawtooth', 0.09, 0.12);
  }

  playAttackHit(effectiveness = 1) {
    if (effectiveness >= 2) {
      this.playTone(220, 880, 0.15, 'sawtooth', 0.13);
      this.playTone(660, 130, 0.18, 'square', 0.09, 0.05);
    } else if (effectiveness < 1) {
      this.playTone(140, 90, 0.12, 'triangle', 0.08);
    } else {
      this.playTone(260, 110, 0.13, 'square', 0.1);
    }
  }

  playHeal() {
    this.playTone(523.25, 523.25, 0.1, 'sine', 0.1, 0);
    this.playTone(587.33, 587.33, 0.1, 'sine', 0.1, 0.1);
    this.playTone(659.25, 659.25, 0.1, 'sine', 0.1, 0.2);
    this.playTone(783.99, 783.99, 0.22, 'sine', 0.12, 0.3);
  }

  playThunder() {
    this.playTone(95, 42, 0.45, 'sawtooth', 0.09, 0);
    this.playTone(68, 34, 0.65, 'triangle', 0.11, 0.08);
  }
}

export const soundEngine = new SoundEngine();
