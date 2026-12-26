# 앱 photoPrint()(js/app.js)와 같은 사진 지문: 가운데 76%를 24×24로 줄여 색 막대(28칸)와 밝기 격자(8×8)를 만든다.
from PIL import Image

def photo_print(im):
    im = im.convert("RGB"); W, H = im.size
    box = (W * 0.12, H * 0.12, W * 0.88, H * 0.88)
    N = 24
    p = im.resize((N, N), Image.BOX, box=box).load()
    hist = [0] * 28; lum = [0.0] * 64; cnt = [0] * 64
    for k in range(N * N):
        y, x = divmod(k, N)
        r, g, b = (v / 255 for v in p[x, y])
        mx = max(r, g, b); d = mx - min(r, g, b); s = d / mx if mx else 0
        if s > 0.25 and mx > 0.2:
            h = ((g - b) / d + 6) % 6 if mx == r else (b - r) / d + 2 if mx == g else (r - g) / d + 4
            hist[min(11, int(h * 2)) * 2 + (1 if s > 0.6 else 0)] += 1
        else:
            hist[24 + min(3, int(mx * 4))] += 1
        gi = (y // 3) * 8 + (x // 3)
        lum[gi] += 0.299 * r + 0.587 * g + 0.114 * b; cnt[gi] += 1
    return {"h": [round(v / (N * N) * 1000) for v in hist], "g": [round(v / cnt[i] * 255) for i, v in enumerate(lum)]}
