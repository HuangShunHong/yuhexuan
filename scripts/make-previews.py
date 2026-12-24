# -*- coding: utf-8 -*-
"""把关键页面截图压成 README 用的预览图。"""
import os
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(ROOT, "_tmp", "shots")
DOCS = os.path.join(ROOT, "docs")
os.makedirs(DOCS, exist_ok=True)

ITEMS = [
    ("home.png", "preview-home.jpg", 1400),
    ("home-dark.png", "preview-home-dark.jpg", 1400),
    ("post.png", "preview-post.jpg", 1200),
    ("ledger.png", "preview-ledger.jpg", 1400),
    ("admin.png", "preview-admin.jpg", 1400),
    ("login-guest.png", "preview-login.jpg", 1200),
    ("home-mobile.png", "preview-mobile.jpg", 420),
]

for src, dst, width in ITEMS:
    path = os.path.join(SHOTS, src)
    if not os.path.exists(path):
        print("skip", src)
        continue
    im = Image.open(path).convert("RGB")
    ratio = width / im.width
    im = im.resize((width, max(1, int(im.height * ratio))), Image.LANCZOS)
    out = os.path.join(DOCS, dst)
    im.save(out, quality=82, optimize=True, progressive=True)
    print(dst, os.path.getsize(out) // 1024, "KB")
