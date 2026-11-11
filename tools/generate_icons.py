#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成刷题 PWA 图标：蓝色底 + 白色“刷”。"""

import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "icons")
BLUE = "#2563eb"
BLUE_DARK = "#1d4ed8"
WHITE = "#ffffff"
FONT_PATH = r"C:\Windows\Fonts\msyhbd.ttc"


def font(size):
    try:
        return ImageFont.truetype(FONT_PATH, size, index=0)
    except Exception:
        return ImageFont.load_default()


def draw_icon(size, maskable=False):
    scale = 4
    w = size * scale
    img = Image.new("RGBA", (w, w), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    if maskable:
        draw.rectangle([0, 0, w, w], fill=BLUE)
        # 安全区内加一点层次：中心圆环
        pad = int(w * 0.16)
        draw.ellipse([pad, pad, w - pad, w - pad], fill=BLUE_DARK)
    else:
        radius = int(w * 0.22)
        draw.rounded_rectangle([0, 0, w - 1, w - 1], radius=radius, fill=BLUE)
        # 下方浅色横条，增加识别度
        bar = int(w * 0.075)
        draw.rounded_rectangle(
            [int(w * 0.26), int(w * 0.78), int(w * 0.74), int(w * 0.78) + bar],
            radius=bar // 2,
            fill="#93c5fd",
        )

    text = "刷"
    f = font(int(w * (0.52 if maskable else 0.56)))
    bbox = draw.textbbox((0, 0), text, font=f)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    # 视觉中心略偏上，给底部横条留空间
    cy = int(w * (0.50 if maskable else 0.47))
    draw.text(((w - tw) / 2 - bbox[0], cy - th / 2 - bbox[1]), text, font=f, fill=WHITE)
    return img.resize((size, size), Image.Resampling.LANCZOS)


def main():
    os.makedirs(OUT, exist_ok=True)
    targets = [
        ("icon-192.png", 192, False),
        ("icon-512.png", 512, False),
        ("icon-maskable-512.png", 512, True),
        ("apple-touch-icon.png", 180, False),
        ("favicon.png", 32, False),
    ]
    for name, size, maskable in targets:
        img = draw_icon(size, maskable=maskable)
        img.save(os.path.join(OUT, name), "PNG")
        print("written", name, size)


if __name__ == "__main__":
    main()
