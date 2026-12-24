# -*- coding: utf-8 -*-
"""从漫画原图生成站点所需图片素材（头像 / 首页插图 / 分享图 / 图标）。"""
import os
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageEnhance

SRC = r"C:\Users\Administrator\.dsh\attachments\v1\objects\eb\eb5a39b00753e343a377be84a5716af29c1e4384dfb878a460a42b4aeab46c24"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMG = os.path.join(ROOT, "public", "img")
TMP = os.path.join(ROOT, "_tmp")
os.makedirs(IMG, exist_ok=True)
os.makedirs(TMP, exist_ok=True)

im = Image.open(SRC).convert("RGB")
print("source:", im.size)

# 头像：裁到人物与背包，稍微提亮，圆形使用时留出呼吸感
avatar_box = (150, 280, 470, 600)
avatar = im.crop(avatar_box).resize((512, 512), Image.LANCZOS)
avatar = avatar.filter(ImageFilter.UnsharpMask(radius=1.2, percent=60, threshold=2))
avatar = ImageEnhance.Brightness(avatar).enhance(1.14)
avatar = ImageEnhance.Contrast(avatar).enhance(1.04)
avatar.save(os.path.join(IMG, "avatar.png"), optimize=True)

# 首页插图：保留完整构图，限制体积
hero = im.resize((1080, 1080), Image.LANCZOS)
hero.save(os.path.join(IMG, "hero.jpg"), quality=88, optimize=True, progressive=True)

# 分享卡片 1200x630
W, H = 1200, 630
card = Image.new("RGB", (W, H), (24, 16, 34))
art = im.resize((H, H), Image.LANCZOS).filter(ImageFilter.GaussianBlur(0.5))
card.paste(art, (W - H, 0))

overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
od = ImageDraw.Draw(overlay)
for x in range(W):
    alpha = int(238 * max(0.0, 1 - x / (W * 0.78)))
    od.line([(x, 0), (x, H)], fill=(22, 14, 32, alpha))
card = Image.alpha_composite(card.convert("RGBA"), overlay).convert("RGB")

draw = ImageDraw.Draw(card)
font_path = r"C:\Windows\Fonts\msyhbd.ttc"
font_title = ImageFont.truetype(font_path, 96)
font_sub = ImageFont.truetype(r"C:\Windows\Fonts\msyh.ttc", 30)
font_small = ImageFont.truetype(r"C:\Windows\Fonts\msyh.ttc", 22)

draw.text((92, 208), "雨弦轻站", font=font_title, fill=(255, 250, 255))
draw.text((96, 336), "把日子写成诗，把心事记成账。", font=font_sub, fill=(232, 214, 240))
draw.line([(96, 400), (330, 400)], fill=(244, 114, 182), width=3)
draw.text((96, 432), "YUXUAN  ·  LIGHT  STATION", font=font_small, fill=(190, 168, 205))

card.save(os.path.join(IMG, "og.jpg"), quality=88, optimize=True, progressive=True)

# 候选头像拼图，便于挑选
boxes = [(200, 290, 460, 550), (170, 300, 490, 620), (235, 330, 425, 520)]
sheet = Image.new("RGB", (3 * 360, 360), (255, 255, 255))
for i, b in enumerate(boxes):
    sheet.paste(im.crop(b).resize((360, 360), Image.LANCZOS), (i * 360, 0))
sheet.save(os.path.join(TMP, "avatar-candidates.png"))

for name in ("avatar.png", "hero.jpg", "og.jpg"):
    path = os.path.join(IMG, name)
    print(name, os.path.getsize(path) // 1024, "KB")

# 圆形头像预览
mask = Image.new("L", (512, 512), 0)
ImageDraw.Draw(mask).ellipse((0, 0, 511, 511), fill=255)
circle = Image.new("RGB", (512, 512), (251, 247, 252))
circle.paste(avatar, (0, 0), mask)
circle.save(os.path.join(TMP, "avatar-circle.png"))
