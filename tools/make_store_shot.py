#!/usr/bin/env python3
"""把一张整窗截图变成商店可用的 1280x800 图：按矩形打码（马赛克+模糊），裁掉桌面任务栏，等比缩放居中铺底。

用法：
  python tools/make_store_shot.py --src full.png --dst store.png \
      --crop-bottom 1486 \
      --rect 0,0,2559,118 --rect 397,311,858,43 \
      --rect 294,508,1422,215 --rect 294,832,1430,654

  --rect x,y,w,h 按原图像素，可重复；--block 控制马赛克块大小（默认 26，越大越模糊）
  --pad 铺底颜色，默认 242,243,246

依赖：Pillow
"""
import argparse

from PIL import Image, ImageFilter


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True)
    ap.add_argument("--dst", required=True)
    ap.add_argument("--rect", action="append", default=[])
    ap.add_argument("--crop-bottom", type=int, default=0, help="裁到该 y 坐标（去掉下方任务栏），0 表示不裁")
    ap.add_argument("--block", type=int, default=26)
    ap.add_argument("--pad", default="242,243,246")
    ap.add_argument("--size", default="1280x800")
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

    scale = min(tw / img.width, th / img.height)
    size = (max(1, int(img.width * scale)), max(1, int(img.height * scale)))
    canvas = Image.new("RGB", (tw, th), tuple(int(v) for v in args.pad.split(",")))
    canvas.paste(img.resize(size, Image.LANCZOS), ((tw - size[0]) // 2, (th - size[1]) // 2))
    canvas.save(args.dst, "PNG")
    print(f"saved {args.dst} {tw}x{th} (content {size[0]}x{size[1]})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
