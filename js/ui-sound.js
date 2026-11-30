/* 硝子を軽く叩いたような、短い操作音。初回の入力で合成し、以後はバッファを再利用する。 */
(function(){
'use strict';

// 1音ごとの [開始秒, 基音 Hz, 余韻の長さ（秒）, 強さ]
const CUES = {
  tap:     [[0, 740, .085, .11]],
  advance: [[0, 560, .060, .063]],
  confirm: [[0, 620, .108, .11], [.035, 930, .17, .085]],
  back:    [[0, 670, .075, .085], [.026, 460, .115, .075]],
  adjust:  [[0, 840, .045, .064]],
  blocked: [[0, 300, .095, .085]],
};
// すぐに減衰する非整数倍音を重ね、硬い電子音にならないようにする。
const PARTIALS = [[1, .76, 1], [2.32, .19, 2.1], [3.63, .05, 3.4]];
const buffers = new Map();
let ctx, output, volume = 1, lastAdjust = -Infinity;

function makeBuffer(notes){
  const rate = ctx.sampleRate;
  const length = Math.max(...notes.map(([delay, , duration])=>delay + duration));
  const buffer = ctx.createBuffer(1, Math.ceil(length * rate), rate);
  const samples = buffer.getChannelData(0);
  for (const [delay, hz, duration, level] of notes){
    const start = Math.round(delay * rate), count = Math.floor(duration * rate);
    for (let i = 0; i < count; i++){
      const t = i / rate;
      const edge = Math.min(1, t / .003, (duration - t) / .012);
      let sample = 0;
      for (const [ratio, weight, decay] of PARTIALS){
        sample += weight * Math.sin(2 * Math.PI * hz * ratio * t) * Math.exp(-4 * decay * t / duration);
      }
      samples[start + i] += sample * edge * level;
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
  if (!buffers.has(cue)) buffers.set(cue, makeBuffer(CUES[cue]));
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
