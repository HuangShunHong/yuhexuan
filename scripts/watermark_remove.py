# -*- coding: utf-8 -*-
"""去除用户涂抹区域（水印/杂物），可选高清增强。

用法：
  python3 watermark_remove.py input.jpg mask.png output.jpg [0|1]

mask 为白底区域（白色=需要修复），输入输出均为文件路径。
"""
import sys
import cv2
import numpy as np
from PIL import Image


def main():
    if len(sys.argv) < 5:
        print('usage: watermark_remove.py input mask output enhance', file=sys.stderr)
        return 2

    input_path, mask_path, output_path = sys.argv[1:4]
    enhance = sys.argv[4] == '1'

    # 先读图片头，避免超大尺寸图片在解码时撑爆内存
    try:
        with Image.open(input_path) as probe:
            probe_w, probe_h = probe.size
        if probe_w * probe_h > 16_000_000:
            print('image too large', file=sys.stderr)
            return 2
        with Image.open(mask_path) as probe:
            mask_w, mask_h = probe.size
        if mask_w * mask_h > 16_000_000:
            print('mask too large', file=sys.stderr)
            return 2
    except Exception as exc:
        print('image header decode failed: %s' % exc, file=sys.stderr)
        return 2

    image = cv2.imdecode(np.fromfile(input_path, dtype=np.uint8), cv2.IMREAD_COLOR)
    mask = cv2.imdecode(np.fromfile(mask_path, dtype=np.uint8), cv2.IMREAD_GRAYSCALE)
    if image is None:
        print('image decode failed', file=sys.stderr)
        return 2
    if mask is None:
        print('mask decode failed', file=sys.stderr)
        return 2

    h, w = image.shape[:2]
    if h * w > 16_000_000:
        print('image too large', file=sys.stderr)
        return 2
    if mask.shape[:2] != (h, w):
        mask = cv2.resize(mask, (w, h), interpolation=cv2.INTER_NEAREST)

    _, mask = cv2.threshold(mask, 10, 255, cv2.THRESH_BINARY)
    if cv2.countNonZero(mask) == 0:
        print('empty mask', file=sys.stderr)
        return 3

    # 稍微扩一圈，盖住水印边缘的半透明像素
    mask = cv2.dilate(mask, np.ones((9, 9), np.uint8), iterations=1)
    result = cv2.inpaint(image, mask, 3, cv2.INPAINT_TELEA)

    if enhance:
        scale = 2.0 if max(h, w) <= 1800 else 1.5
        target_w = int(round(w * scale))
        target_h = int(round(h * scale))
        if max(target_w, target_h) > 4200:
            ratio = 4200.0 / max(target_w, target_h)
            target_w = int(round(target_w * ratio))
            target_h = int(round(target_h * ratio))
        result = cv2.resize(result, (target_w, target_h), interpolation=cv2.INTER_LANCZOS4)

        # 轻量锐化 + 局部对比度，避免过度失真
        blur = cv2.GaussianBlur(result, (0, 0), 1.2)
        result = cv2.addWeighted(result, 1.28, blur, -0.28, 0)
        lab = cv2.cvtColor(result, cv2.COLOR_BGR2LAB)
        l, a, b = cv2.split(lab)
        l = cv2.createCLAHE(clipLimit=1.25, tileGridSize=(8, 8)).apply(l)
        result = cv2.cvtColor(cv2.merge((l, a, b)), cv2.COLOR_LAB2BGR)

    ok, encoded = cv2.imencode('.jpg', result, [int(cv2.IMWRITE_JPEG_QUALITY), 92])
    if not ok:
        print('encode failed', file=sys.stderr)
        return 2
    encoded.tofile(output_path)
    print('ok')
    return 0


if __name__ == '__main__':
    sys.exit(main())

