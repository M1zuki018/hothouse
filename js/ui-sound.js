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
};
// 倍音は [周波数の比, 強さ, 基音に対する追加減衰]。
const TIMBRES = {
  classic: { attack:.006, partials:[[1,.94,0], [2,.05,60], [3,.01,60]] },
  metal:   { attack:.003, partials:[[1,.70,0], [2.76,.21,25], [5.40,.07,70], [8.93,.02,125]] },
  glass:   { attack:.015, decay:3.1, partials:[[1,.90,0], [2,.075,4], [3.98,.025,25]] },
};
// 墨の音は [長さ（秒）, 立ち上がり（秒）, 始点 Hz, 終点 Hz, 強さ]。
const INK = {
  inkReveal: [.38, .047, 84, 66, .070],
  inkPick:   [.86, .058, 69, 47, .093],
  inkQuick:  [.27, .039, 76, 56, .077],
};
const buffers = new Map();
let ctx, output, volume = 1, lastAdjust = -Infinity;

function addInk(samples, rate, [duration, attack, from, to, level]){
  let phase = 0;
  for (let i = 0; i < samples.length; i++){
    const t = i / rate, progress = t / duration;
    const hz = to + (from - to) * Math.exp(-5 * progress);
    phase += 2 * Math.PI * hz / rate;
    const swell = (1 - Math.exp(-t / attack)) * Math.exp(-3.4 * progress);
    const tail = Math.min(1, (duration - t) / .055);
    // 低音に短い倍音を添え、小さなスピーカーでも立ち上がりが分かるようにする。
    const overtone = Math.exp(-2.2 * progress) * (.24 * Math.sin(2 * phase) + .12 * Math.sin(3 * phase));
    samples[i] = level * swell * tail * (.64 * Math.sin(phase) + overtone);
  }
}

function makeBuffer(cue, timbre){
  const notes = CHIMES[cue], ink = INK[cue];
  const rate = ctx.sampleRate;
  const length = ink ? ink[0] : Math.max(...notes.map(([delay, , duration])=>delay + duration));
  const buffer = ctx.createBuffer(1, Math.ceil(length * rate), rate);
  const samples = buffer.getChannelData(0);
  if (ink){
    addInk(samples, rate, ink);
    return buffer;
  }
  const {attack, decay: decayRate = 4, partials} = TIMBRES[timbre];
  for (const [delay, hz, duration, level] of notes){
    const start = Math.round(delay * rate), count = Math.floor(duration * rate);
    for (let i = 0; i < count; i++){
      const t = i / rate, phase = 2 * Math.PI * hz * t;
      const edge = Math.min(1, t / attack, (duration - t) / .016);
      let ring = 0;
      for (const [ratio, weight, decay] of partials) ring += weight * Math.exp(-decay * t) * Math.sin(ratio * phase);
      samples[start + i] += level * edge * Math.exp(-decayRate * t / duration) * ring;
    }
  }
  return buffer;
}

function resume(){
  if (ctx && ctx.state !== 'running') ctx.resume().catch(()=>{});
}
function play(cue, timbre = 'classic'){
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
  if (!Object.hasOwn(TIMBRES, timbre)) timbre = 'classic';
  const key = INK[cue] ? cue : `${timbre}:${cue}`;
  if (!buffers.has(key)) buffers.set(key, makeBuffer(cue, timbre));
  const source = ctx.createBufferSource();
  source.buffer = buffers.get(key);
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
