#!/usr/bin/env python3
"""立ち絵の差分（1枚絵）から、胴体・表情・腕のレイヤーを切り出す。

使い方：
    python3 tools/sprite_layers.py assets/chr_01_khalil.png 差分のフォルダ [--out assets]

差分のフォルダには、元の立ち絵と同じ大きさ（1024×1536）・同じ構図の1枚絵を置く。
    chr_01_khalil_Smile.png   … 表情差分（顔だけ変えた絵）
    chr_01_khalil_P2.png      … ポーズ差分（腕だけ変えた絵）。P1 は元の立ち絵の腕
ファイル名の「_」より後ろが表情名・ポーズ名になる（P と数字ならポーズ）。

書き出すもの（--out。既定は元の立ち絵と同じフォルダ）：
    chr_01_khalil_face_Smile.png   表情：元の絵と違う部分（顔まわり）だけ。ふちはぼかす
    chr_01_khalil_body.png         胴体：ポーズで変わる部分（すべてのポーズを合わせた範囲）を抜いた絵
    chr_01_khalil_arms_P1.png …    腕：その範囲だけ。胴体と重ねると元の1枚絵とぴったり同じになる
最後に、index.html の CHARS に書く layers の行を表示する。

差分の絵は、変えていない部分も生成で少しずつ色がずれていることがある。
小さな違い（--threshold 未満）と、小さな点（--min-area 未満）は無視する。
"""
import argparse, os, re, sys
import numpy as np
from PIL import Image
from scipy import ndimage


def load(path):
    return np.asarray(Image.open(path).convert('RGBA')).astype(np.float32)


def diff_mask(a, b, threshold, min_area):
    """a と b で違う画素。色は不透明度を掛けてから比べる（透明な画素の色の違いは無視）"""
    pa = a[..., :3] * (a[..., 3:] / 255); pb = b[..., :3] * (b[..., 3:] / 255)
    d = np.maximum(np.abs(pa - pb).max(-1), np.abs(a[..., 3] - b[..., 3]))
    m = ndimage.binary_opening(d > threshold, iterations=1)
    lab, n = ndimage.label(m)
    if n == 0: return m
    area = ndimage.sum(m, lab, range(1, n + 1))
    keep = np.zeros(n + 1, bool); keep[1:] = area >= min_area
    m = keep[lab]
    m = ndimage.binary_closing(m, iterations=6)
    return ndimage.binary_fill_holes(m)


def save(arr, path):
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), 'RGBA').save(path, optimize=True)
    print('  書き出し', path)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('default', help='元の立ち絵（Default）')
    ap.add_argument('variants', help='差分の1枚絵を置いたフォルダ')
    ap.add_argument('--out', help='書き出し先（既定：元の立ち絵と同じフォルダ）')
    ap.add_argument('--threshold', type=float, default=28, help='これより小さな色の違いは無視（0〜255）')
    ap.add_argument('--min-area', type=int, default=400, help='これより小さな違いの塊は無視（画素数）')
    ap.add_argument('--grow', type=int, default=10, help='違う部分のまわりを何画素ふくらませて切り出すか')
    ap.add_argument('--feather', type=float, default=3, help='表情のふちのぼかし（画素）')
    args = ap.parse_args()

    base_path = args.default
    stem = os.path.splitext(os.path.basename(base_path))[0]
    out = args.out or os.path.dirname(base_path) or '.'
    D = load(base_path)
    faces, poses = {}, {}
    for f in sorted(os.listdir(args.variants)):
        m = re.fullmatch(re.escape(stem) + r'_([A-Za-z0-9]+)\.png', f)
        if not m or m.group(1) in ('body', 'Default'): continue
        name = m.group(1); img = load(os.path.join(args.variants, f))
        if img.shape != D.shape:
            sys.exit(f'{f} の大きさ {img.shape[1]}×{img.shape[0]} が元の絵 {D.shape[1]}×{D.shape[0]} と違います')
        (poses if re.fullmatch(r'P\d+', name) else faces)[name] = img
    if not faces and not poses: sys.exit('差分が見つかりません（' + stem + '_表情名.png / ' + stem + '_P2.png）')

    # 表情：違う部分だけを、ふちをぼかして切り出す
    for name, V in faces.items():
        m = diff_mask(D, V, args.threshold, args.min_area)
        if not m.any(): print(f'  {name}：元の絵との違いが見つかりません'); continue
        m = ndimage.binary_dilation(m, iterations=args.grow)
        soft = ndimage.gaussian_filter(m.astype(np.float32), args.feather)
        layer = V.copy(); layer[..., 3] *= np.clip(soft * 1.6, 0, 1)
        save(layer, os.path.join(out, f'{stem}_face_{name}.png'))
        ys, xs = np.where(m); print(f'    範囲 x {xs.min()}–{xs.max()} / y {ys.min()}–{ys.max()}')

    # 腕：すべてのポーズで変わる範囲を合わせ、胴体からはその範囲を抜く（ふちはぼかさない＝重ねると元の絵と同じ）
    if poses:
        U = np.zeros(D.shape[:2], bool)
        for V in poses.values(): U |= diff_mask(D, V, args.threshold, args.min_area)
        U = ndimage.binary_dilation(U, iterations=args.grow)
        body = D.copy(); body[U, 3] = 0
        save(body, os.path.join(out, f'{stem}_body.png'))
        for name, V in [('P1', D)] + sorted(poses.items()):
            layer = V.copy(); layer[~U, 3] = 0
            save(layer, os.path.join(out, f'{stem}_arms_{name}.png'))

    print('\nindex.html の CHARS に足す（すでに layers があれば合わせる）：')
    fl = ', '.join(f"'{n}'" for n in sorted(faces)); al = ', '.join(f"'{n}'" for n in ['P1'] + sorted(poses)) if poses else ''
    print('  layers:{ ' + ', '.join(x for x in [f'faces:[{fl}]' if faces else '', f'arms:[{al}]' if poses else ''] if x) + ' }')


if __name__ == '__main__':
    main()
