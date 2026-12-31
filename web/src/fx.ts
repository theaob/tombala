/** Sound, speech and confetti. Nothing in here affects the game. */

// ---- Sound -----------------------------------------------------------------

let audio: AudioContext | null = null;

function note(ctx: AudioContext, type: OscillatorType, freq: number, start: number, length: number, volume: number) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const t = ctx.currentTime + start;
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(volume, t + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + length);
}

export type Sound = 'draw' | 'mark' | 'win' | 'tombala' | 'wrong';

export function playSound(sound: Sound) {
  try {
    audio ??= new AudioContext();
    void audio.resume();
    const ctx = audio;
    if (sound === 'draw') {
      // Wooden discs knocking together in the bag, then one on the table.
      for (let i = 0; i < 5; i++) note(ctx, 'triangle', 500 + Math.random() * 500, i * 0.06, 0.05, 0.12);
      note(ctx, 'triangle', 320, 0.55, 0.14, 0.3);
    } else if (sound === 'mark') {
      note(ctx, 'triangle', 660, 0, 0.07, 0.2);
    } else if (sound === 'wrong') {
      note(ctx, 'sawtooth', 190, 0, 0.18, 0.12);
      note(ctx, 'sawtooth', 140, 0.2, 0.35, 0.12);
    } else {
      const tune = sound === 'win' ? [523, 659, 784] : [523, 659, 784, 1047, 784, 1047, 1319];
      tune.forEach((f, i) => note(ctx, 'triangle', f, i * 0.13, 0.4, 0.22));
    }
  } catch {
    // No audio available: play on silently.
  }
}

export function speakNumber(n: number) {
  if (!('speechSynthesis' in window)) return;
  const words = new SpeechSynthesisUtterance(String(n));
  words.lang = 'tr-TR';
  words.rate = 0.95;
  const voice = speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith('tr'));
  if (voice) words.voice = voice;
  speechSynthesis.cancel();
  setTimeout(() => speechSynthesis.speak(words), 600);
}

// ---- Confetti --------------------------------------------------------------

const COLORS = ['#e33b4e', '#ffd23f', '#3fa7ff', '#4ecb71', '#ff8a3d', '#ffffff', '#e879c0'];

export function confetti(count: number) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const scale = Math.min(2, devicePixelRatio);
  const w = innerWidth;
  const h = innerHeight;
  canvas.width = w * scale;
  canvas.height = h * scale;
  canvas.className = 'confetti';
  document.body.append(canvas);
  ctx.scale(scale, scale);

  // Two cannons in the lower corners.
  const pieces = Array.from({ length: count }, (_, i) => {
    const left = i % 2 === 0;
    const angle = (left ? -Math.PI / 3 : (-Math.PI * 2) / 3) + (Math.random() - 0.5) * 0.8;
    const speed = Math.sqrt(h) * (22 + Math.random() * 26);
    return {
      x: left ? -10 : w + 10,
      y: h * 0.8,
      vx: Math.cos(angle) * speed * Math.min(1, w / 700 + 0.25),
      vy: Math.sin(angle) * speed,
      size: 6 + Math.random() * 7,
      spin: Math.random() * 12 - 6,
      color: COLORS[i % COLORS.length]!,
    };
  });

  const started = performance.now();
  let last = started;
  const frame = (now: number) => {
    const dt = Math.min(0.04, (now - last) / 1000);
    const age = now - started;
    last = now;
    ctx.clearRect(0, 0, w, h);
    ctx.globalAlpha = Math.min(1, Math.max(0, (4_200 - age) / 800));
    for (const p of pieces) {
      p.vx *= 1 - 1.1 * dt;
      p.vy = p.vy * (1 - 1.1 * dt) + 900 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const turn = (age / 1000) * p.spin;
      ctx.setTransform(scale, 0, 0, scale, p.x * scale, p.y * scale);
      ctx.rotate(turn);
      ctx.scale(1, Math.cos(turn * 1.7));
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size / 1.5);
    }
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    if (age < 4_200) requestAnimationFrame(frame);
    else canvas.remove();
  };
  requestAnimationFrame(frame);
}
