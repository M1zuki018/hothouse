/* 澄んだ操作音と、墨のにじみに合わせる効果音。初回の再生時に合成し、バッファを再利用する。 */
(function(){
'use strict';

// 1音ごとの [開始秒, 基音 Hz, 余韻の長さ（秒）, 強さ]
const CHIMES = {
  tap:     [[0, 880, .16, .09]],
  advance: [[0, 739.99, .10, .056]],
  confirm: [[0, 783.99, .15, .092], [.038, 1174.66, .21, .058]],
  back:    [[0, 830.61, .11, .070], [.03, 554.37, .16, .068]],
  adjust:  [[0, 1046.50, .07, .045]],
  blocked: [[0, 587.33, .12, .065]],
  inkPick: [[0, 783.99, .17, .078]],
};
// 墨の音は [長さ（秒）, 立ち上がり（秒）, 始点 Hz, 終点 Hz, 強さ]。
const INK = {
  inkReveal: [.38, .065, 680, 450, .18],
  inkPick:   [.86, .085, 620, 235, .22],
};
const buffers = new Map();
let ctx, output, volume = 1, lastAdjust = -Infinity;

function addInk(samples, rate, [duration, attack, from, to, level]){
  const lowPass = 1 - Math.exp(-2 * Math.PI * 1550 / rate);
  const highPass = 1 - Math.exp(-2 * Math.PI * 240 / rate);
  const count = Math.ceil(duration * rate);
  let seed = 1061, low = 0, rumble = 0, phase = 0;
  for (let i = 0; i < count; i++){
    const t = i / rate, progress = t / duration;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const white = seed / 2147483648 - 1;
    low += (white - low) * lowPass;
    rumble += (low - rumble) * highPass;
    phase += 2 * Math.PI * (from + (to - from) * progress) / rate;
    const swell = (1 - Math.exp(-t / attack)) * Math.exp(-3.6 * progress);
    const tail = Math.min(1, (duration - t) / .05);
    samples[i] += level * swell * tail * (.62 * (low - rumble) + .23 * Math.sin(phase));
  }
}

function makeBuffer(cue){
  const notes = CHIMES[cue] || [], ink = INK[cue];
  const rate = ctx.sampleRate;
  const length = Math.max(ink?.[0] || 0, ...notes.map(([delay, , duration])=>delay + duration));
  const buffer = ctx.createBuffer(1, Math.ceil(length * rate), rate);
  const samples = buffer.getChannelData(0);
  if (ink) addInk(samples, rate, ink);
  for (const [delay, hz, duration, level] of notes){
    const start = Math.round(delay * rate), count = Math.floor(duration * rate);
    for (let i = 0; i < count; i++){
      const t = i / rate, phase = 2 * Math.PI * hz * t;
      const edge = Math.min(1, t / .006, (duration - t) / .016);
      // 基音を中心にし、倍音は立ち上がりにだけ淡く添える。
      const ring = .94 * Math.sin(phase) + Math.exp(-60 * t) * (.05 * Math.sin(2 * phase) + .01 * Math.sin(3 * phase));
      samples[start + i] += level * edge * Math.exp(-4 * t / duration) * ring;
    }
  }
  return buffer;
}

function resume(){
  if (ctx && ctx.state !== 'running') ctx.resume().catch(()=>{});
}
function play(cue){
  if (!volume || document.hidden) return;
  if (cue === 'adjust'){
    const now = performance.now();
    if (now - lastAdjust < 50) return; // スライダーをドラッグしても音を重ねすぎない
    lastAdjust = now;
  }
  if (!ctx){
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    try { ctx = new AudioContext(); } catch { return; }
    output = ctx.createGain();
    output.gain.value = volume;
    output.connect(ctx.destination);
  }
  resume();
  if (!buffers.has(cue)) buffers.set(cue, makeBuffer(cue));
  const source = ctx.createBufferSource();
  source.buffer = buffers.get(cue);
  source.connect(output);
  source.onended = () => source.disconnect();
  source.start();
}

// 長押しのタイマー内で再生を求めた場合も、指を離す操作で AudioContext を再開できる。
addEventListener('pointerup', resume, {capture:true});
window.HHUiSound = {
  play,
  setVolume(value){
    volume = Math.max(0, Math.min(1, value));
    if (output) output.gain.value = volume;
  },
};
})();
