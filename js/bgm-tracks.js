/* HOTHOUSE の曲（ゲームの js/bgm.js と、サントラのページ soundtrack.html が読む）
   並び順がサントラの曲順
   loopAt：次の周回を始める秒（最後の和音を鳴らしてから 2.5 秒ほど余韻を聴かせたあと）
   tail：重なった余韻を消す秒（loopAt がファイルの終わりより後なら、終わりの tail 秒で消えて、少し間があく）
   dur：ファイルの長さ */
window.HH_TRACKS = {
  main:       { file:'assets/bgm/bgm_01_main_theme.mp3', loopAt:146.65, tail:3.25, dur:147.4, title:'メインテーマ' },
  greenhouse: { file:'assets/bgm/bgm_02_black_greenhouse.mp3', loopAt:159.8, tail:4.0, dur:161.52,    title:'黒い温室' },
  town:       { file:'assets/bgm/bgm_03_renes_town.mp3', loopAt:160.6, tail:1.5, dur:159.6,  title:'ルネの街' },
  desk:       { file:'assets/bgm/bgm_04_empty_desk.mp3', loopAt:145.0, tail:1.5, dur:144.0,  title:'空いた机' },
  corridor:   { file:'assets/bgm/bgm_05_glass_corridor.mp3', loopAt:107.8, tail:1.5, dur:106.8,  title:'硝子の廊下' },
  lullaby:    { file:'assets/bgm/bgm_06_lullaby.mp3', loopAt:157.35, tail:2.11, dur:156.96, title:'子守唄' },
  summer:     { file:'assets/bgm/bgm_07_last_summer.mp3', loopAt:135.68, tail:1.5, dur:134.68,  title:'去年の夏' },
};
