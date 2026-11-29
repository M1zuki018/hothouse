# BGM

`js/bgm.js`。曲は `assets/bgm/`（Suno で作ったピアノソロ7曲。ラウドネスを -20 LUFS にそろえて MP3 にしたもの）。

## ループのしかた

Suno の曲は前奏と終わりのある「1曲」なので、切り取ってループさせずに、**最後まで流してから、最後の和音の余韻に重ねて頭から流し直す**。

- `loopAt`：次の周回を始める秒（最後の和音が鳴ったあと）
- `tail`：重なった前の周回の余韻を消す秒

どちらも波形から自動で決めた値。つなぎ目が気になる曲は `TRACKS` の数字を直す。
デバッグ（Tab）の「BGM」タブ →「周回のつなぎ目を聴く」で、今の曲の終わり8秒から頭に戻るところまでを聴ける。

## 選曲

| 曲名 | ファイル | 主な場面 |
|---|---|---|
| main | bgm_01_main_theme | タイトル、プロローグ、流れ星の夜、結末 |
| greenhouse | bgm_02_black_greenhouse | 研究室、カリル |
| town | bgm_03_renes_town | 朝、学校、台所、公園などの日常 |
| desk | bgm_04_empty_desk | 喪失、教会、泣く場面 |
| corridor | bgm_05_glass_corridor | フィルウ、夜の廊下、火事、路地裏 |
| lullaby | bgm_06_lullaby | リヴとレイフ、冬の海峡、診療所 |
| summer | bgm_07_last_summer | 回想、夢 |

- 場面ごとの曲は `SCENE_BGM`（`@phase` → 曲名。`''` は無音）。表にない場面は前の曲を続ける。同じ曲が続く場面では頭から流し直さない
- 場面の途中で変えるときは `@cmd bgm lullaby 3` ／ `@cmd bgm stop 2`（演出トラック `js/stage-cues.js` なら `'bgm lullaby 3'`）。次の `@phase` で表の曲に戻る
- M キーで消音。音量はデバッグ「BGM」タブ（ブラウザに保存）
- Web Audio で鳴らすので、http(s) で開いたときに鳴る。ブラウザの制限で、最初のクリックかキー入力から鳴りはじめる
