#!/usr/bin/env python3
"""立ち絵の差分（1枚絵）から、胴体・表情・腕のレイヤーを切り出す。

使い方：
    python3 tools/sprite_layers.py assets/chr_01_khalil.png 差分のフォルダ [--out assets]

差分のフォルダには、元の立ち絵と同じ大きさ（1024×1536）・同じ構図の1枚絵を置く。
    chr_01_khalil_Smile.png   … 表情差分（顔まわりだけ変えた絵）
    chr_01_khalil_P2.png      … ポーズ差分（腕まわりだけ変えた絵）。P1 は元の立ち絵の腕
ファイル名の「_」より後ろが表情名・ポーズ名になる（P と数字ならポーズ）。

書き出すもの（--out。既定は元の立ち絵と同じフォルダ）：
    chr_01_khalil_body.png         胴体：表情で変わる範囲と、ポーズで変わる範囲を抜いた絵
    chr_01_khalil_face_Default.png 表情：表情で変わる範囲（すべての表情を合わせた範囲）だけ。Default は元の絵
    chr_01_khalil_face_Smile.png …
    chr_01_khalil_arms_P1.png …    腕：ポーズで変わる範囲だけ。P1 は元の絵
胴体・表情・腕を重ねると、差分の1枚絵とぴったり同じになる（ふちはぼかさない）。

生成ツールの差分は、目・口などが離れた小さな塊になったり、髪の流れまで少し変わったりする。
違う画素を大きくつないで（--close）ひとかたまりの範囲にし、その範囲をまるごと差し替える。
体に残る小さな色のずれ（--threshold 未満・--min-area 未満）は無視する。

すでに書き出したレイヤーがあれば、そこから前の差分を組み立て直して、新しい差分と一緒に切り出し直す
（範囲が広がっても、前の表情・ポーズがずれない）。差分の元の1枚絵を取っておく必要はない。
"""
import argparse, os, re, sys
import numpy as np
from PIL import Image
from scipy import ndimage


def load(path):
    return np.asarray(Image.open(path).convert('RGBA')).astype(np.float32)


def diff_mask(a, b, threshold, min_area, close):
    """a と b で違う範囲。色は不透明度を掛けてから比べる。細い髪の違いもつないでひとかたまりにする"""
    pa = a[..., :3] * (a[..., 3:] / 255); pb = b[..., :3] * (b[..., 3:] / 255)
    d = np.maximum(np.abs(pa - pb).max(-1), np.abs(a[..., 3] - b[..., 3])) > threshold
    m = ndimage.binary_closing(d, iterations=close)
    m = ndimage.binary_fill_holes(m)
    lab, n = ndimage.label(m)
    if n == 0: return m
    area = ndimage.sum(m, lab, range(1, n + 1))
    keep = np.zeros(n + 1, bool); keep[1:] = area >= min_area
    return keep[lab]


def save(arr, path):
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), 'RGBA').save(path, optimize=True)
    print('  書き出し', path)


def rebuild(out, stem, D):
    """書き出し済みのレイヤーから、前の差分の1枚絵を組み立て直す。
    その種類の範囲 ＝ 既定のレイヤー（face_Default / arms_P1）に絵がある画素（元の絵が不透明な範囲）
                   ＋ このレイヤーに絵がある画素（元の絵が透明なところにはみ出した髪など）"""
    faces, poses = {}, {}
    for kind, first, dst in (('face', 'Default', faces), ('arms', 'P1', poses)):
        fp = os.path.join(out, f'{stem}_{kind}_{first}.png')
        if not os.path.exists(fp): continue
        base = load(fp)[..., 3] > 0
        for f in os.listdir(out):
            m = re.fullmatch(re.escape(stem) + '_' + kind + r'_([A-Za-z0-9]+)\.png', f)
            if not m or m.group(1) == first: continue
            L = load(os.path.join(out, f)); r = base | (L[..., 3] > 0)
            V = D.copy(); V[r] = L[r]; dst[m.group(1)] = V
    return faces, poses


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('default', help='元の立ち絵（Default）')
    ap.add_argument('variants', help='差分の1枚絵を置いたフォルダ')
    ap.add_argument('--out', help='書き出し先（既定：元の立ち絵と同じフォルダ）')
    ap.add_argument('--threshold', type=float, default=28, help='これより小さな色の違いは無視（0〜255）')
    ap.add_argument('--min-area', type=int, default=300, help='これより小さな違いの塊は無視（画素数）')
    ap.add_argument('--close', type=int, default=14, help='違う画素を何画素の幅までつないでひとかたまりにするか')
    ap.add_argument('--grow', type=int, default=6, help='違う部分のまわりを何画素ふくらませて切り出すか')
    args = ap.parse_args()

    base_path = args.default
    stem = os.path.splitext(os.path.basename(base_path))[0]
    out = args.out or os.path.dirname(base_path) or '.'
    D = load(base_path)
    faces, poses = rebuild(out, stem, D)
    if faces or poses: print('前のレイヤーから組み立て直した差分：', ', '.join(sorted(faces) + sorted(poses)))
    for f in sorted(os.listdir(args.variants)):
        m = re.fullmatch(re.escape(stem) + r'_([A-Za-z0-9]+)\.png', f)
        if not m or m.group(1) in ('body', 'Default'): continue
        name = m.group(1); img = load(os.path.join(args.variants, f))
        if img.shape != D.shape:
            sys.exit(f'{f} の大きさ {img.shape[1]}×{img.shape[0]} が元の絵 {D.shape[1]}×{D.shape[0]} と違います')
        (poses if re.fullmatch(r'P\d+', name) else faces)[name] = img
    if not faces and not poses: sys.exit('差分が見つかりません（' + stem + '_表情名.png / ' + stem + '_P2.png）')

    def region(vs):
        U = np.zeros(D.shape[:2], bool)
        for name, V in vs.items():
            m = diff_mask(D, V, args.threshold, args.min_area, args.close)
            if not m.any(): print(f'  {name}：元の絵との違いが見つかりません'); continue
            ys, xs = np.where(m); print(f'  {name}：範囲 x {xs.min()}–{xs.max()} / y {ys.min()}–{ys.max()}')
            U |= m
        return ndimage.binary_dilation(U, iterations=args.grow) if U.any() else U
    UF, UA = region(faces), region(poses)
    if (UF & UA).any(): print('  注意：表情の範囲と腕の範囲が重なっています（重なったところは腕が上に来る）')

    body = D.copy(); body[UF | UA, 3] = 0
    save(body, os.path.join(out, f'{stem}_body.png'))
    for kind, U, vs, first in (('face', UF, faces, 'Default'), ('arms', UA, poses, 'P1')):
        if not vs: continue
        for name, V in [(first, D)] + sorted(vs.items()):
            layer = V.copy(); layer[~U, 3] = 0
            save(layer, os.path.join(out, f'{stem}_{kind}_{name}.png'))

    print('\nindex.html の CHARS に書く：')
    parts = []
    if faces: parts.append('faces:[' + ', '.join(f"'{n}'" for n in ['Default'] + sorted(faces)) + ']')
    if poses: parts.append('arms:[' + ', '.join(f"'{n}'" for n in ['P1'] + sorted(poses)) + ']')
    print('  layers:{ ' + ', '.join(parts) + ' }')


if __name__ == '__main__':
    main()
