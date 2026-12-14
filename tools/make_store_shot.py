#!/usr/bin/env python3
"""把一张整窗截图变成商店可用的 1280x800 图：按矩形打码（马赛克+模糊），可选叠加徽标贴图，裁掉桌面任务栏，等比缩放居中铺底。

用法：
  python tools/make_store_shot.py --src full.png --dst store.png \
      --crop-bottom 1486 \
      --rect 0,0,2559,118 --rect 397,311,858,43 \
      --rect 294,508,1422,215 --rect 294,832,1430,654 \
      --badge assets/badge-v1.4.2.png --badge-left 15 --badge-bottom 15

  --rect x,y,w,h 按原图像素，可重复；--block 控制马赛克块大小（默认 26，越大越模糊）
  --pad 铺底颜色，默认 242,243,246
  --badge 徽标 PNG（透明底），按扩展实际样式渲染；--badge-left/--badge-bottom 是徽标绿底左上角距
          画面左边/下边的像素（对应 content.js 的 left:10px / bottom:10px，按截图缩放比换算）

依赖：Pillow
"""
import argparse

from PIL import Image, ImageFilter


def badge_anchor(path):
    """返回 (图像, 绿底左上角在当前图像内的偏移)，偏移用来对齐 content.js 的 left/bottom。"""
    badge = Image.open(path).convert("RGBA")
    px = badge.load()
    min_x = min_y = 10 ** 9
    for y in range(badge.height):
        for x in range(badge.width):
            r, g, b, a = px[x, y]
            if a > 200 and g > r + 20 and g > b + 20:
                min_x, min_y = min(min_x, x), min(min_y, y)
    if min_x == 10 ** 9:
        raise SystemExit("badge 图里找不到绿色徽标主体，检查 --badge 文件")
    return badge, (min_x, min_y)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True)
    ap.add_argument("--dst", required=True)
    ap.add_argument("--rect", action="append", default=[])
    ap.add_argument("--crop-bottom", type=int, default=0, help="裁到该 y 坐标（去掉下方任务栏），0 表示不裁")
    ap.add_argument("--block", type=int, default=26)
    ap.add_argument("--pad", default="242,243,246")
    ap.add_argument("--size", default="1280x800")
    ap.add_argument("--badge", default="", help="透明底徽标 PNG；给定则叠加到画面左下角")
    ap.add_argument("--badge-left", type=int, default=15, help="徽标绿底左边距（原图像素）")
    ap.add_argument("--badge-bottom", type=int, default=15, help="徽标绿底下边距（原图像素）")
    args = ap.parse_args()

    tw, th = (int(v) for v in args.size.lower().split("x"))
    img = Image.open(args.src).convert("RGB")
    if args.crop_bottom:
        img = img.crop((0, 0, img.width, min(args.crop_bottom, img.height)))

    for spec in args.rect:
        x, y, w, h = (int(v) for v in spec.split(","))
        box = (x, y, min(x + w, img.width), min(y + h, img.height))
        if box[2] <= box[0] or box[3] <= box[1]:
            continue
        crop = img.crop(box)
        small = crop.resize((max(1, crop.width // args.block), max(1, crop.height // args.block)), Image.BILINEAR)
        img.paste(small.resize(crop.size, Image.NEAREST).filter(ImageFilter.GaussianBlur(3)), box)
        print(f"mask {box}")

    if args.badge:
        badge, (gx, gy) = badge_anchor(args.badge)
        left = args.badge_left
        top = img.height - args.badge_bottom - (badge.height - gy)
        layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
        layer.paste(badge, (left - gx, top))
        img = Image.alpha_composite(img.convert("RGBA"), layer).convert("RGB")
        print(f"badge {badge.width}x{badge.height} -> green anchor at ({left},{img.height - args.badge_bottom})")

    scale = min(tw / img.width, th / img.height)
    size = (max(1, int(img.width * scale)), max(1, int(img.height * scale)))
    canvas = Image.new("RGB", (tw, th), tuple(int(v) for v in args.pad.split(",")))
    canvas.paste(img.resize(size, Image.LANCZOS), ((tw - size[0]) // 2, (th - size[1]) // 2))
    canvas.save(args.dst, "PNG")
    print(f"saved {args.dst} {tw}x{th} (content {size[0]}x{size[1]})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
