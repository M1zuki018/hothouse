/* HOTHOUSE BGM（HHBgm）
   ・曲は最後まで流し、最後の和音の余韻に重ねて頭から流し直す（loopAt で次の周回を始め、tail 秒で余韻を消す）
   ・選曲は @phase ごとの表（SCENE_BGM）で決める。表にない場面は前の曲を続ける
   ・場面の途中で変えたいときは GameCommand の「bgm 曲名 [秒]」「bgm stop [秒]」
       原稿なら @cmd bgm lullaby 3、演出トラック（js/stage-cues.js）なら 'bgm lullaby 3'
     上書きは次の @phase で表の曲に戻る
   ・M キーで消音。音量はタイトル右上の設定かデバッグ「BGM」タブ（localStorage に保存）。設定の「全体」が掛かる
   ・音は Web Audio で鳴らすので、http(s) で開いたときに鳴る（file:// では鳴らない）
   ・ゲーム中に流れた曲は hothouse.heard に覚える（EXTRA の音楽で聴ける。メインテーマは最初から）
   ・タブが裏に回ったら止め、戻ったら続きから鳴らす
   ・場面の曲が替わるときは、前の曲を消してから少し間をあけて次を鳴らす（重ねない）
   ・暗転（#fader）の濃さに合わせて音も沈む。同じ曲が続く場面でも、暗転の間は一緒に暗くなる
   ・干渉の声（@voice）の最初の一言で曲を消し、砂嵐（bgm hiss）を鳴らしはじめる。曲も砂嵐も次の @phase で戻る／消える
   ・タイトルとゲームを行き来したら、同じ曲でも頭から流し直す。ゲームの最初（@phase の前）は無音 */
(function(){
'use strict';

/* ---------- 1. 曲 ----------
   loopAt：次の周回を始める秒（最後の和音を鳴らしてから 2.5 秒ほど余韻を聴かせたあと）
   tail：重なった余韻を消す秒（loopAt がファイルの終わりより後なら、終わりの tail 秒で消えて、少し間があく）
   dur：ファイルの長さ */
const TRACKS = {
  main:       { file:'assets/bgm/bgm_01_main_theme.mp3', loopAt:146.65, tail:3.25, dur:147.4, title:'メインテーマ' },
  greenhouse: { file:'assets/bgm/bgm_02_black_greenhouse.mp3', loopAt:159.8, tail:4.0, dur:161.52,    title:'黒い温室' },
  town:       { file:'assets/bgm/bgm_03_renes_town.mp3', loopAt:160.6, tail:1.5, dur:159.6,  title:'ルネの街' },
  desk:       { file:'assets/bgm/bgm_04_empty_desk.mp3', loopAt:145.0, tail:1.5, dur:144.0,  title:'空いた机' },
  corridor:   { file:'assets/bgm/bgm_05_glass_corridor.mp3', loopAt:107.8, tail:1.5, dur:106.8,  title:'硝子の廊下' },
  lullaby:    { file:'assets/bgm/bgm_06_lullaby.mp3', loopAt:157.35, tail:2.11, dur:156.96, title:'子守唄' },
  summer:     { file:'assets/bgm/bgm_07_last_summer.mp3', loopAt:135.68, tail:1.5, dur:134.68,  title:'去年の夏' },
};

/* ---------- 2. 選曲表（@phase → 曲。'' は無音） ---------- */
const TITLE_BGM = 'main';
const SCENE_BGM = {
  'プロローグ|坂道':'main',      'プロローグ|流れ星の夜':'main',
  // 研究室|目覚め：暗転の間は無音。@bg lab で黒い温室（演出トラック js/stage-cues.js）
  '研究室|目覚め':'',            '研究室|最初の観測':'desk',    '研究室|硝子の扉':'greenhouse',
  '第1章|空いた机':'desk',       '第1章|朝':'town',             '第1章|教室':'desk',          '第1章|校門':'desk',
  '回想|去年の夏':'summer',      '第1章|早退':'town',           '第1章|夕方':'desk',          '第1章|研究室':'greenhouse',
  '第2章|煤':'corridor',         '第2章|硝子の廊下':'corridor', '第2章|ある夜':'corridor',    '第2章|研究室':'greenhouse',
  '第3章|海峡':'lullaby',        '第3章|作戦会議':'town',       '第3章|朝ごはん':'town',      '第3章|坂道':'town',
  '第3章|教室':'town',           '第3章|校庭':'town',           '第3章|公園':'town',          '第3章|夕方':'lullaby',
  '第3章|子守唄':'lullaby',      '第3章|夢':'summer',           '第3章|研究室':'greenhouse',  '第3章|島':'lullaby',
  '第3章|弟':'lullaby',          '第3章|硝子の廊下':'lullaby',  '第3章|星の下':'greenhouse',
  '第4章|協力':'corridor',       '第4章|置物':'corridor',       '第4章|二番目':'desk',        '第4章|君の扉':'greenhouse',
  '第4章|流れ星の夜':'main',     '第4章|博士':'greenhouse',
  '最終章|ルネ':'main',          '最終章|一週間後':'desk',
  '結末|温室':'greenhouse',      '結末|海峡':'lullaby',         '結末|流れ星の夜':'main',     '結末|家':'town',
  '結末|研究室':'greenhouse',    '結末|診療所':'lullaby',       '結末|開花':'main',           '結末|割れた花':'',
  '追加章|丘':'main',
};

/* ---------- 3. 再生 ---------- */
const LS_VOL = 'hh.bgm.volume', LS_MUTE = 'hh.bgm.mute';
let ctx = null, master = null, duck = null, api = null, masterScale = 1;   // duck：暗転に合わせて沈める   // masterScale：タイトルの設定「全体」
let volume = num(localStorage.getItem(LS_VOL), .55), muted = localStorage.getItem(LS_MUTE) === '1';
const raw = {}, decoded = new Map();          // 圧縮データは全部、展開済みは直近 3 曲だけ持つ
let cur = null;                                // { name, bus, sources:[], nextAt, iterStart, timer }
let want = '', override = null, lastPhase = null, lastInGame = null, hold = false;   // hold：タイトルを出るところで消したまま待つ
/* 曲の替わり方（秒）。out：前の曲を消す／gap：無音の間／in：次の曲が立ち上がる */
const MOVE = {
  scene:  { out:1.8, gap:.5, in:2.5 },   // @phase で曲が替わる
  enter:  { out:1.4, gap:.3, in:2.5 },   // タイトル → ゲーム（新しく始めたときは最初の @phase まで無音。ロードしたらその場面の曲）
  leave:  { out:.8,  gap:.6, in:2.5 },   // ゲーム → タイトル
};
function num(v, d){ const n = Number(v); return v === null || v === undefined || v === '' || isNaN(n) ? d : n; }
const skipK = () => (api && api.S.skip) ? .1 : 1;

function ensureCtx(){
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
  ctx = new AC(); master = ctx.createGain(); master.connect(ctx.destination); applyVolume();
  duck = ctx.createGain(); duck.connect(master);
  return ctx;
}
function applyVolume(){ if (master) master.gain.setTargetAtTime(muted ? 0 : volume*volume*masterScale*masterScale, ctx.currentTime, .05); }
// 自動再生の制限：最初の操作で鳴らしはじめる
const unlock = () => { if (!ensureCtx()) return; if (ctx.state !== 'running') ctx.resume().then(()=>apply(true)); else apply(true); preloadAll(); };
addEventListener('pointerdown', unlock, { capture:true });
addEventListener('keydown', unlock, { capture:true });

function fetchRaw(name){
  return raw[name] || (raw[name] = fetch(TRACKS[name].file).then(r=>{ if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
    .catch(e=>{ delete raw[name]; throw e; }));
}
let preloaded = false;
function preloadAll(){ if (preloaded) return; preloaded = true; let p = Promise.resolve();
  for (const n of Object.keys(TRACKS)) p = p.then(()=>fetchRaw(n)).catch(()=>{}); }
function buffer(name){
  if (decoded.has(name)){ const b = decoded.get(name); decoded.delete(name); decoded.set(name, b); return b; }
  const b = fetchRaw(name).then(ab=>new Promise((ok, ng)=>ctx.decodeAudioData(ab.slice(0), ok, ng)));
  decoded.set(name, b);
  while (decoded.size > 3) decoded.delete(decoded.keys().next().value);
  return b;
}

function startIteration(track, buf, when){
  const T = TRACKS[track.name];
  const src = ctx.createBufferSource(), g = ctx.createGain();
  src.buffer = buf; src.connect(g); g.connect(track.bus);
  src.start(when);
  // 次の周回が重なったら、この周回の余韻を消す。ファイルが先に終わるなら、終わりに向けて消す
  const fadeAt = when + T.loopAt, fadeEnd = Math.min(fadeAt + T.tail, when + T.dur), fadeStart = Math.max(fadeEnd - T.tail, Math.min(fadeAt, fadeEnd - 1));
  g.gain.setValueAtTime(1, fadeStart); g.gain.linearRampToValueAtTime(0, fadeEnd);
  src.stop(fadeEnd + .05);
  src.onended = () => { const i = track.sources.indexOf(src); if (i >= 0) track.sources.splice(i, 1); };
  track.sources.push(src);
  track.nextAt = fadeAt;
}
function tick(track){
  if (cur !== track) return;
  if (ctx.currentTime > track.nextAt - 3) startIteration(track, track.buf, track.nextAt);
  track.timer = setTimeout(()=>tick(track), 1000);
}
/* 聴いた曲の記録 */
const LS_HEARD = 'hothouse.heard';
let heard = {};
try { heard = JSON.parse(localStorage.getItem(LS_HEARD) || '{}') || {}; } catch(e){}
function markHeard(name){ if (!name || heard[name]) return; heard[name] = 1; try { localStorage.setItem(LS_HEARD, JSON.stringify(heard)); } catch(e){} }
// mv：{ out, gap, in }（秒）。restart なら同じ曲でも頭から
function play(name, mv = MOVE.scene, restart = false){
  if (!ensureCtx() || ctx.state !== 'running') return;
  if (cur && cur.name === name && !restart) return;
  if (name && api && !document.getElementById('game').classList.contains('hidden')) markHeard(name);
  const hadPrev = !!cur;
  stopCurrent(mv.out);
  if (!name || !TRACKS[name]) return;
  const track = cur = { name, bus: ctx.createGain(), sources: [], nextAt: 0, timer: 0, buf: null };
  track.bus.gain.value = 0;
  track.bus.connect(duck);
  // 前の曲が消えて、間をあけてから鳴らす
  const startAt = ctx.currentTime + (hadPrev ? Math.max(.05, mv.out*skipK()*.8) : .05) + mv.gap*skipK();
  buffer(name).then(buf=>{
    if (cur !== track) return;
    track.buf = buf;
    const t = Math.max(ctx.currentTime + .05, startAt);
    track.bus.gain.setValueAtTime(0, t); track.bus.gain.linearRampToValueAtTime(1, t + Math.max(.05, mv.in*skipK()));
    startIteration(track, buf, t);
    tick(track);
  }).catch(e=>console.warn('[HHBgm] 読めませんでした', TRACKS[name].file, e));
}
function stopCurrent(fade = 2){
  const old = cur; cur = null; if (!old) return;
  clearTimeout(old.timer);
  const t = ctx.currentTime, d = Math.max(.05, fade*skipK());
  old.bus.gain.cancelScheduledValues(t); old.bus.gain.setValueAtTime(old.bus.gain.value, t); old.bus.gain.linearRampToValueAtTime(0, t + d);
  setTimeout(()=>{ for (const s of old.sources) try { s.stop(); } catch(e){} old.bus.disconnect(); }, (d + .2)*1000);
}

/* ---------- 4. 場面に合わせる ---------- */
function apply(force){
  if (!api || !ctx || ctx.state !== 'running') return;
  const inGame = !document.getElementById('game').classList.contains('hidden');
  const ph = inGame ? (api.S.phase || '').replace(/｜/g, '|') : '';   // 画面用の全角の区切りを表のキーにそろえる
  const moved = lastInGame !== null && inGame !== lastInGame;   // タイトルとゲームを行き来した
  if (ph !== lastPhase || inGame !== lastInGame){
    const fromNothing = lastInGame === null;
    lastPhase = ph; lastInGame = inGame; override = null;
    hiss(0, .8);   // 砂嵐は場面が変わったら消す
    if (inGame) hold = false;
    if (!inGame) want = TITLE_BGM;
    else if (ph in SCENE_BGM) want = SCENE_BGM[ph];
    else if (moved || fromNothing) want = '';   // ゲームの最初（@phase の前）は無音
  }
  const target = hold ? '' : (override !== null ? override.name : want);
  if (moved){ play(target, inGame ? MOVE.enter : MOVE.leave, true); return; }
  if (force || (cur ? cur.name : '') !== target) play(target, override ? override.mv : MOVE.scene);
}
setInterval(()=>apply(false), 300);
// 暗転の濃さに合わせて沈める（真っ暗で 35%）
setInterval(()=>{
  if (!duck || ctx.state !== 'running') return;
  const game = !document.getElementById('game').classList.contains('hidden');
  const f = game ? Math.min(1, Math.max(0, parseFloat(document.getElementById('fader').style.opacity) || 0)) : 0;
  duck.gain.setTargetAtTime(1 - .65*f, ctx.currentTime, .12);
}, 100);

// 砂嵐の音（ざっ、という短いノイズ）。ファイルを使わずに作る。assets/se/voice.mp3 がないときの代わり
function noise(sec = .35, vol = .5){
  if (!ctx || ctx.state !== 'running' || muted) return;
  const n = Math.ceil(ctx.sampleRate * sec), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++){ const k = i / n; d[i] = (Math.random()*2-1) * (k < .04 ? k/.04 : Math.pow(1-k, 1.6)) * (Math.random() < .03 ? 2.2 : 1); }
  const src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
  bp.type = 'bandpass'; bp.frequency.value = 1800 + Math.random()*1400; bp.Q.value = .7; g.gain.value = vol * .35;
  src.buffer = buf; src.connect(bp); bp.connect(g); g.connect(master); src.start();
}
/* 砂嵐の床（サーっと鳴り続けるノイズ）。bgm hiss 大きさ(0〜1) 秒。0 で消える。場面が変わると自動で消える
   ・ゆっくり波打ち、ときどきぷつっと鳴る。干渉の声の行では 1、その後は小さく鳴り続ける */
let hissBus = null, hissSrc = null, hissOff = 0;
function hiss(level = .5, sec = 1){
  if (!ctx || ctx.state !== 'running'){ return; }
  const t = ctx.currentTime, tau = Math.max(.02, sec * skipK() / 3);
  if (level <= 0){ if (!hissBus) return; hissBus.gain.setTargetAtTime(0, t, tau); clearTimeout(hissOff);
    const src = hissSrc, bus = hissBus; hissOff = setTimeout(()=>{ try { src.stop(); } catch(e){} bus.disconnect(); if (hissBus === bus){ hissBus = hissSrc = null; } }, (tau*6 + .1)*1000); return; }
  clearTimeout(hissOff);
  if (!hissBus){
    const n = ctx.sampleRate * 4, buf = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++){ const d = buf.getChannelData(ch); let w = 0;
      for (let i = 0; i < n; i++){ const k = i / n;
        const swell = .75 + .25*Math.sin(k*Math.PI*2*3 + ch) * Math.sin(k*Math.PI*2*.5);   // ゆっくり波打つ（4 秒でつながる）
        w = w*.55 + (Math.random()*2-1)*.45; d[i] = w * swell;
        if (Math.random() < .00012){ const len = 60 + (Math.random()*240|0); for (let j = 0; j < len && i+j < n; j++) d[i+j] = (Math.random()*2-1) * (1 - j/len) * 1.6; i += len; } } }   // ぷつっ
    hissSrc = ctx.createBufferSource(); hissSrc.buffer = buf; hissSrc.loop = true;
    const hp = ctx.createBiquadFilter(), lp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 350; lp.type = 'lowpass'; lp.frequency.value = 7000;
    hissBus = ctx.createGain(); hissBus.gain.value = 0;
    hissSrc.connect(hp); hp.connect(lp); lp.connect(hissBus); hissBus.connect(master); hissSrc.start();
  }
  hissBus.gain.setTargetAtTime(Math.min(1, level) * .09, t, tau);
}
function runBgm(line){
  const [a, b, c] = line.trim().split(/\s+/);
  if (a === 'hiss'){ hiss(num(b, .5), num(c, 1)); return; }
  if (a === 'noise'){ noise(num(b, .35), num(c, .5)); return; }
  apply(false);    // 同じ群の @phase を先に反映
  const f = num(b, 2), mv = { out:f, gap:.3, in:f };
  if (a === 'stop' || a === 'off'){ override = { name:'', mv }; }
  else if (TRACKS[a]){ override = { name:a, mv }; }
  else { console.warn('[HHBgm] 知らない曲', line); return; }
  apply(false);
}

function setVolume(v){ volume = Math.max(0, Math.min(1, v)); localStorage.setItem(LS_VOL, volume); applyVolume(); }
// 裏に回ったら止める（ctx を止めれば、次の周回の予定もそのまま後ろにずれる）
document.addEventListener('visibilitychange', ()=>{ if (!ctx) return; if (document.hidden) ctx.suspend(); else if (ctx.state === 'suspended') ctx.resume(); });
const HHBgm = window.HHBgm = { TRACKS, SCENE_BGM, play:runBgm, noise, hiss,
  release(){ if (override !== null){ override = null; apply(false); } },
  // タイトルを出るとき：今の曲を sec 秒で消して、ゲームの最初の @phase まで無音で待つ
  leaveTitle(sec = MOVE.enter.out){ hold = true; if (ctx && ctx.state === 'running') play('', { out:sec, gap:0, in:0 }); },   // play で上書きした曲をやめ、場面（タイトル）の曲に戻す
  heard: name => name === TITLE_BGM || !!heard[name],
  heardAll(){ for (const k of Object.keys(TRACKS)) heard[k] = 1; try { localStorage.setItem(LS_HEARD, JSON.stringify(heard)); } catch(e){} },
  heardReset(){ heard = {}; try { localStorage.removeItem(LS_HEARD); } catch(e){} },
  getVolume:()=>volume, setVolume, setMaster:v=>{ masterScale = Math.max(0, Math.min(1, v)); applyVolume(); }, now:()=>cur ? cur.name : '', ready:()=>!!(cur && cur.buf),
  state:()=>cur && ctx ? { name:cur.name, playing:cur.sources.length, nextAt:+cur.nextAt.toFixed(2), t:+ctx.currentTime.toFixed(2) } : null };
HHBgm.install = function(a){
  api = a;
  const sink = a.GameCommandSink, orig = sink.exec.bind(sink);
  sink.exec = cmd => {
    const rest = [];
    for (const line of String(cmd).split(';')){ const t = line.trim(); if (t.startsWith('bgm ')) runBgm(t.slice(4)); else if (t) rest.push(t); }
    const r = rest.length ? orig(rest.join('; ')) : undefined;
    if (rest.some(t=>/^phase\s/.test(t))){ lastPhase = null; apply(false); }   // 同じ場面から再生し直したとき
    return r;
  };
  addEventListener('keydown', e=>{
    if ((e.key === 'm' || e.key === 'M') && !e.target.closest('input,textarea') && !e.ctrlKey && !e.metaKey){
      muted = !muted; localStorage.setItem(LS_MUTE, muted ? '1' : '0'); applyVolume(); a.toast && a.toast(muted ? 'BGM：消音' : 'BGM：オン');
    }
  });
  if (a.DebugService && a.DebugService.isAvailable) registerDebug(a.DebugService);
};

function registerDebug(D){
  const C = 'BGM';
  D.string(C, '今の曲', ()=>cur ? `${TRACKS[cur.name].title}（${cur.name}）` : (ctx && ctx.state === 'running' ? '無音' : 'まだ鳴らしていない（画面を一度クリック）'), null, {order:0});
  D.int(C, '音量（%）', ()=>Math.round(volume*100), v=>setVolume(v/100), {min:0, max:100, order:1});
  D.toggle(C, '消音（M キー）', ()=>muted, v=>{ muted = v; localStorage.setItem(LS_MUTE, v ? '1' : '0'); applyVolume(); }, {order:2});
  D.group(C, '試聴', {order:10});
  Object.entries(TRACKS).forEach(([k, t], i)=>D.button(C, t.title, ()=>{ unlock(); override = { name:k, mv:{ out:1, gap:.2, in:1 } }; apply(false); }, {buttonText:'鳴らす', order:11+i, note:k}));
  D.button(C, '周回のつなぎ目を聴く', ()=>{ if (!cur || !cur.buf) return; const T = TRACKS[cur.name]; const name = cur.name;
    stopCurrent(.3); const track = cur = { name, bus: ctx.createGain(), sources: [], nextAt:0, timer:0, buf:null }; track.bus.connect(duck);
    buffer(name).then(buf=>{ track.buf = buf; const t = ctx.currentTime + .05; track.bus.gain.setValueAtTime(1, t);
      // つなぎ目の 8 秒前から鳴らす
      const off = Math.max(0, T.loopAt - 8);
      const src = ctx.createBufferSource(), g = ctx.createGain(); src.buffer = buf; src.connect(g); g.connect(track.bus);
      src.start(t, off); const fe = Math.min(t + 8 + T.tail, t + T.dur - off); g.gain.setValueAtTime(1, Math.max(fe - T.tail, Math.min(t + 8, fe - 1))); g.gain.linearRampToValueAtTime(0, fe); src.stop(fe + .05);
      track.sources.push(src); track.nextAt = t + 8; startIteration(track, buf, track.nextAt); tick(track); });
  }, {buttonText:'聴く', order:20, note:'今の曲の終わり 8 秒から、頭に戻るところまで'});
  D.button(C, '止める', ()=>{ override = { name:'', mv:{ out:1, gap:0, in:0 } }; apply(false); }, {buttonText:'止める', order:21});
}
})();
