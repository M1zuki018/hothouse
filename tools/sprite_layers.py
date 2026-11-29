#!/usr/bin/env python3
"""立ち絵の差分（1枚絵）から、表情とポーズのレイヤーを作る。

使い方：
    python3 tools/sprite_layers.py assets/chr_01_khalil.png 差分のフォルダ [--out assets]

差分のフォルダには、元の立ち絵と同じ構図の1枚絵を置く（大きさが1〜2px違っても合わせる）。
    chr_01_khalil_Cold.png   … 表情差分
    chr_01_khalil_P2.png     … ポーズ差分（P と数字）
ファイル名の「_」より後ろが表情名・ポーズ名になる。

生成ツールの差分は、顔だけと頼んでも体や髪まで少しずつ描き直されている。なので：
  表情：顔の範囲（tools/sprite_faces.json に書いた楕円）だけを、頭の位置を合わせて切り出し、ふちをぼかす
        → chr_01_khalil_face_Cold.png（元の絵と同じ大きさ。顔のまわり以外は透明）
  ポーズ：絵をまるごと胴体として使う。元の絵とくらべた頭のずれ（dx, dy）を測って sprite_faces.json に残す
        → chr_01_khalil_pose_P2.png
ゲームは「胴体（元の絵 か ポーズの絵）」の上に「表情」を、ポーズの頭のずれだけ動かして重ねる。
最後に、index.html の CHARS に書く layers を表示する（前に作った表情・ポーズも出力先から拾って含める）。
"""
import argparse, json, os, re, sys
import numpy as np
from PIL import Image
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))


def load(path, size=None):
    im = Image.open(path).convert('RGBA')
    if size and im.size != size: im = im.resize(size, Image.LANCZOS)
    return np.asarray(im).astype(np.float32)


def edges(a):
    g = a[..., :3].mean(-1) * a[..., 3] / 255
    return np.hypot(ndimage.sobel(g, 0), ndimage.sobel(g, 1))


def head_shift(D, V, face, r):
    """顔の範囲で、V の頭が D の頭からどれだけずれているか（輪郭の重なりがいちばん大きい位置）"""
    cx, cy, rx, ry = face
    y0, y1, x0, x1 = cy - ry, cy + ry, cx - rx, cx + rx
    a = edges(D)[y0:y1, x0:x1]; b = edges(V); best = (0, 0, -1.0)
    na = np.sqrt((a * a).sum()) + 1e-9
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            w = b[y0 + dy:y1 + dy, x0 + dx:x1 + dx]
            if w.shape != a.shape: continue
            c = float((a * w).sum() / (na * (np.sqrt((w * w).sum()) + 1e-9)))
            if c > best[2]: best = (dx, dy, c)
    return best


def ellipse(shape, face, feather):
    cx, cy, rx, ry = face
    yy, xx = np.mgrid[:shape[0], :shape[1]]
    m = ((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2 <= 1
    return np.clip(ndimage.gaussian_filter(m.astype(np.float32), feather), 0, 1)


def save(arr, path):
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), 'RGBA').save(path, optimize=True)
    print('  書き出し', path)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('default', help='元の立ち絵（Default）')
    ap.add_argument('variants', nargs='?', help='差分の1枚絵を置いたフォルダ（省略すると layers の行だけ表示）')
    ap.add_argument('--out', help='書き出し先（既定：元の立ち絵と同じフォルダ）')
    ap.add_argument('--feather', type=float, default=14, help='表情のふちのぼかし（画素）')
    ap.add_argument('--search', type=int, default=24, help='頭のずれを探す範囲（画素）')
    args = ap.parse_args()

    stem = os.path.splitext(os.path.basename(args.default))[0]
    out = args.out or os.path.dirname(args.default) or '.'
    cfg_path = os.path.join(HERE, 'sprite_faces.json')
    cfg = json.load(open(cfg_path, encoding='utf-8'))
    if stem not in cfg: sys.exit(f'{cfg_path} に {stem} の顔の範囲（face: [中心x, 中心y, 横の半径, 縦の半径]）を書いてください')
    face = cfg[stem]['face']
    poses = cfg[stem].setdefault('poses', {})
    D = load(args.default); size = (D.shape[1], D.shape[0])

    for f in sorted(os.listdir(args.variants)) if args.variants else []:
        m = re.fullmatch(re.escape(stem) + r'_([A-Za-z0-9]+)\.png', f)
        if not m or m.group(1) == 'Default': continue
        name = m.group(1); V = load(os.path.join(args.variants, f), size)
        dx, dy, c = head_shift(D, V, face, args.search)
        if re.fullmatch(r'P\d+', name):
            save(V, os.path.join(out, f'{stem}_pose_{name}.png'))
            poses[name] = [dx, dy]
            print(f'    頭のずれ dx={dx} dy={dy}（一致度 {c:.2f}）')
        else:
            Vs = np.roll(np.roll(V, -dy, 0), -dx, 1)
            layer = Vs.copy(); layer[..., 3] *= ellipse(D.shape[:2], face, args.feather)
            save(layer, os.path.join(out, f'{stem}_face_{name}.png'))
            print(f'    頭を合わせた量 dx={dx} dy={dy}（一致度 {c:.2f}）' + ('　※一致度が低い。顔の向きが元の絵と違うかもしれない' if c < .45 else ''))
    with open(cfg_path, 'w', encoding='utf-8') as fp: json.dump(cfg, fp, ensure_ascii=False, indent=1)

    pat = re.escape(stem) + r'_face_([A-Za-z0-9]+)\.png'
    faces = sorted(re.fullmatch(pat, f).group(1) for f in os.listdir(out) if re.fullmatch(pat, f))
    have = {n: poses[n] for n in sorted(poses) if os.path.exists(os.path.join(out, f'{stem}_pose_{n}.png'))}
    parts = []
    if faces: parts.append('faces:[' + ','.join(f"'{n}'" for n in faces) + ']')
    if have: parts.append('poses:{' + ','.join(f'{n}:[{v[0]},{v[1]}]' for n, v in have.items()) + '}')
    print('\nindex.html の CHARS（' + stem + '）に書く：\n  layers:{' + ', '.join(parts) + '}')


if __name__ == '__main__':
    main()
