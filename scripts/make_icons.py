#!/usr/bin/env python3
"""アイコン（192・512・apple-touch-icon 180）を標準ライブラリだけで書き出す。

ピンクの地に白い星。角は丸めない（iOS とホーム画面が丸める）。DanceSongList の make_icons.py と同じ作り。
使い方: python3 scripts/make_icons.py   （PerformanceLog のフォルダで）
"""
import math
import os
import struct
import zlib

BG_TOP = (255, 55, 95)     # iOS のピンク寄り
BG_BOTTOM = (220, 40, 90)
FG = (255, 255, 255)

# 星の頂点（中心 0.5, 0.52・外の半径 0.30・内の半径 0.13）
STAR = []
for i in range(10):
    r = 0.30 if i % 2 == 0 else 0.13
    a = -math.pi / 2 + i * math.pi / 5
    STAR.append((0.5 + r * math.cos(a), 0.52 + r * math.sin(a)))


def inside_star(x, y):
    inside = False
    j = len(STAR) - 1
    for i in range(len(STAR)):
        xi, yi = STAR[i]
        xj, yj = STAR[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


def make_png(size, path, ss=3):
    rows = []
    for py in range(size):
        g = py / max(1, size - 1)
        bg = tuple(round(BG_TOP[i] * (1 - g) + BG_BOTTOM[i] * g) for i in range(3))
        row = bytearray([0])  # フィルタなし
        for px in range(size):
            hits = 0
            for sy in range(ss):
                for sx in range(ss):
                    x = (px + (sx + 0.5) / ss) / size
                    y = (py + (sy + 0.5) / ss) / size
                    if inside_star(x, y):
                        hits += 1
            a = hits / (ss * ss)
            row += bytes(round(bg[i] * (1 - a) + FG[i] * a) for i in range(3))
        rows.append(bytes(row))
    raw = b"".join(rows)

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(raw, 9))
    png += chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


if __name__ == "__main__":
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    out = os.path.join(here, "icons")
    os.makedirs(out, exist_ok=True)
    for size, name in [(192, "icon-192.png"), (512, "icon-512.png"), (180, "apple-touch-icon.png")]:
        make_png(size, os.path.join(out, name))
        print("wrote", os.path.join("icons", name))
