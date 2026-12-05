from PIL import Image, ImageDraw, ImageFilter
import math

S = 1024

def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))

# 深空底 + 极光
img = Image.new('RGB', (S, S), (7, 10, 20))
d = ImageDraw.Draw(img)
for y in range(S):
    t = y / S
    d.line([(0, y), (S, y)], fill=lerp((20, 28, 62), (7, 10, 20), min(1, t * 1.5)))

glow = Image.new('RGB', (S, S), (0, 0, 0))
gd = ImageDraw.Draw(glow)
gd.ellipse([-int(S*0.25), -int(S*0.3), int(S*0.62), int(S*0.42)], fill=(110, 84, 255))
gd.ellipse([int(S*0.45), -int(S*0.1), int(S*1.2), int(S*0.5)], fill=(30, 170, 195))
gd.ellipse([int(S*0.18), int(S*0.62), int(S*0.95), int(S*1.15)], fill=(70, 130, 60))
glow = glow.filter(ImageFilter.GaussianBlur(S * 0.09))
img = Image.blend(img, Image.new('RGB', (S, S), (0, 0, 0)), 0.0)
img = Image.composite(img, img, Image.new('L', (S, S), 255))
img = Image.blend(img, glow, 0.30)

d = ImageDraw.Draw(img, 'RGBA')

# 圆角玻璃方框
pad = int(S * 0.17)
box = [pad, pad, S - pad, S - pad]
d.rounded_rectangle(box, radius=int(S * 0.115), fill=(255, 255, 255, 20),
                    outline=(255, 255, 255, 70), width=int(S * 0.008))

# 字母 E（粗几何）
cx, cy = S / 2, S / 2
w = int(S * 0.30)
h = int(S * 0.36)
th = int(S * 0.072)
left = cx - w / 2
top = cy - h / 2
bar = int(S * 0.215)
for (x0, y0, x1, y1) in [
    (left, top, left + th, top + h),                 # 竖
    (left, top, left + bar, top + th),               # 上横
    (left, cy - th / 2, left + bar * 0.78, cy + th / 2),  # 中横
    (left, top + h - th, left + bar, top + h),        # 下横
]:
    d.rounded_rectangle([x0, y0, x1, y1], radius=int(th * 0.34), fill=(246, 249, 255, 255))

# 音波点（右下角，暗示"说"）
for i, r in enumerate([0.028, 0.043, 0.058]):
    a = 170 - i * 45
    rr = S * r
    ox = int(S * 0.735)
    oy = int(S * 0.735)
    d.ellipse([ox - rr, oy - rr, ox + rr, oy + rr], outline=(53, 214, 232, a), width=int(S * 0.011))

img.save(r'D:\项目\echo-companion\web\public\icon-512.png', 'PNG')
img.resize((192, 192), Image.LANCZOS).save(r'D:\项目\echo-companion\web\public\icon-192.png', 'PNG')
print('icons written')
