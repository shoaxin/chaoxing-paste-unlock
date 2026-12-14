"""生成扩展图标：绿色圆角底 + 白色剪贴板 + 对勾。
输出 icons/icon16.png / icon32.png / icon48.png / icon128.png / icon256.png（商店用）
"""
import os
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "icons")
os.makedirs(OUT, exist_ok=True)

S = 1024  # 超采样后缩小，边缘更干净
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))

# 竖向渐变底
grad = Image.new("RGBA", (S, S))
gdraw = ImageDraw.Draw(grad)
top = (47, 163, 106)
bot = (24, 96, 63)
for y in range(S):
    t = y / (S - 1)
    gdraw.line(
        [(0, y), (S, y)],
        fill=(
            int(top[0] + (bot[0] - top[0]) * t),
            int(top[1] + (bot[1] - top[1]) * t),
            int(top[2] + (bot[2] - top[2]) * t),
            255,
        ),
    )

mask = Image.new("L", (S, S), 0)
md = ImageDraw.Draw(mask)
r = int(S * 0.225)
md.rounded_rectangle([0, 0, S - 1, S - 1], radius=r, fill=255)
img.paste(grad, (0, 0), mask)

d = ImageDraw.Draw(img)

# 剪贴板板面（白色圆角矩形，留出内边距）
pad = int(S * 0.235)
board = [pad, int(S * 0.20), S - pad, S - int(S * 0.17)]
d.rounded_rectangle(board, radius=int(S * 0.075), fill=(255, 255, 255, 255))

# 顶部夹子
clip_w, clip_h = int(S * 0.30), int(S * 0.115)
clip_x = (S - clip_w) // 2
d.rounded_rectangle(
    [clip_x, int(S * 0.145), clip_x + clip_w, int(S * 0.145) + clip_h],
    radius=int(clip_h * 0.42),
    fill=(31, 111, 63, 255),
)

# 对勾（粗折线，两端圆润）
w = int(S * 0.085)
pts = [
    (int(S * 0.375), int(S * 0.545)),
    (int(S * 0.465), int(S * 0.640)),
    (int(S * 0.645), int(S * 0.415)),
]
d.line(pts, fill=(31, 111, 63, 255), width=w, joint="curve")
for p in pts:
    d.ellipse([p[0] - w // 2, p[1] - w // 2, p[0] + w // 2, p[1] + w // 2], fill=(31, 111, 63, 255))

for size in (16, 32, 48, 128, 256):
    small = img.resize((size, size), Image.LANCZOS)
    path = os.path.join(OUT, f"icon{size}.png")
    small.save(path, "PNG", optimize=True)
    print(f"{path}  {os.path.getsize(path)} B")

# 预览拼板：16/32/48/128 放大到统一高度，便于肉眼检查
sheet = Image.new("RGBA", (760, 200), (245, 245, 247, 255))
x = 20
for size in (16, 32, 48, 128):
    ic = Image.open(os.path.join(OUT, f"icon{size}.png"))
    scale = 128 // size if size < 128 else 1
    if scale > 1:
        ic = ic.resize((128, 128), Image.NEAREST)  # 最近邻放大，看小尺寸糊不糊
    sheet.alpha_composite(ic, (x, 36))
    x += max(ic.width, 128) + 30
sheet.save(os.path.join(OUT, "_preview.png"))
print("preview:", os.path.join(OUT, "_preview.png"))
