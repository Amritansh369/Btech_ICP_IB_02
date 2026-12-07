// Small synthesized sounds (Web Audio) so no audio files are needed. Mute is remembered.
const KEY = 'gambit-muted';
let ctx = null;

export function isMuted() {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function setMuted(m) {
  try {
    localStorage.setItem(KEY, m ? '1' : '0');
  } catch {
    /* ignore */
  }
}

function tone(freq, ms, { type = 'sine', gain = 0.08, delay = 0 } = {}) {
  if (isMuted()) return;
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    const t = ctx.currentTime + delay / 1000;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + ms / 1000);
  } catch {
    /* audio not available */
  }
}

export const sounds = {
  move: () => tone(520, 70, { type: 'triangle' }),
  capture: () => tone(300, 110, { type: 'square', gain: 0.05 }),
  check: () => {
    tone(880, 90, { type: 'triangle' });
    tone(660, 120, { type: 'triangle', delay: 90 });
  },
  lowTime: () => tone(1200, 60, { gain: 0.05 }),
  end: () => {
    tone(523, 150);
    tone(659, 150, { delay: 150 });
    tone(784, 260, { delay: 300 });
  },
  notify: () => tone(740, 120, { type: 'triangle' }),
};

export function soundForSan(san) {
  if (!san) return;
  if (san.includes('#') || san.includes('+')) sounds.check();
  else if (san.includes('x')) sounds.capture();
  else sounds.move();
}
