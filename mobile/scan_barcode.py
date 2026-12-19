"""라면 포장 바코드(EAN-13 · EAN-8 · UPC-A) 판독기. 추가 설치 없이 numpy 만 쓴다.

사진을 가로·세로로 여러 줄 훑어서 막대 폭을 읽고, 검사숫자가 맞는 결과끼리 투표한다.
"""
from collections import Counter

import numpy as np
from PIL import Image, ImageOps

# 왼쪽 L 코드의 공백-막대-공백-막대 폭. R 코드는 같은 폭(막대부터), G 코드는 뒤집은 폭.
L_CODES = {
    0: (3, 2, 1, 1), 1: (2, 2, 2, 1), 2: (2, 1, 2, 2), 3: (1, 4, 1, 1), 4: (1, 1, 3, 2),
    5: (1, 2, 3, 1), 6: (1, 1, 1, 4), 7: (1, 3, 1, 2), 8: (1, 2, 1, 3), 9: (3, 1, 1, 2),
}
G_CODES = {digit: tuple(reversed(widths)) for digit, widths in L_CODES.items()}
FIRST_DIGIT = {
    "LLLLLL": 0, "LLGLGG": 1, "LLGGLG": 2, "LLGGGL": 3, "LGLLGG": 4,
    "LGGLLG": 5, "LGGGLL": 6, "LGLGLG": 7, "LGLGGL": 8, "LGGLGL": 9,
}
MAX_DIGIT_ERROR = 1.6


def checksum_ok(code):
    digits = [int(ch) for ch in code]
    body, check = digits[:-1], digits[-1]
    total = 0
    for pos, digit in enumerate(reversed(body)):
        total += digit * (3 if pos % 2 == 0 else 1)
    return (10 - total % 10) % 10 == check


def match_digit(widths, table):
    total = float(sum(widths))
    if total <= 0:
        return None, 99.0
    scaled = [w * 7.0 / total for w in widths]
    best, best_err = None, 99.0
    for digit, pattern in table.items():
        err = sum(abs(a - b) for a, b in zip(scaled, pattern))
        if err < best_err:
            best, best_err = digit, err
    return best, best_err


def guard_ok(runs, module, tolerance=0.6):
    return all(abs(run / module - 1.0) <= tolerance for run in runs)


def decode_side(runs, start, count, allow_g):
    digits, parity = [], ""
    pos = start
    for _ in range(count):
        chunk = runs[pos:pos + 4]
        if len(chunk) < 4:
            return None, None
        digit, err = match_digit(chunk, L_CODES)
        kind = "L"
        if allow_g:
            g_digit, g_err = match_digit(chunk, G_CODES)
            if g_err < err:
                digit, err, kind = g_digit, g_err, "G"
        if digit is None or err > MAX_DIGIT_ERROR:
            return None, None
        digits.append(digit)
        parity += kind
        pos += 4
    return digits, parity


def decode_runs(runs, first_is_bar):
    """막대·공백 폭 목록에서 EAN 코드를 찾는다."""
    found = []
    n = len(runs)
    start_bar = 0 if first_is_bar else 1
    for i in range(start_bar, n - 42, 2):
        guard = runs[i:i + 3]
        module = sum(guard) / 3.0
        if module < 0.8 or not guard_ok(guard, module):
            continue
        quiet = runs[i - 1] if i > 0 else module * 10
        if quiet < module * 2.5:
            continue
        # EAN-13 / UPC-A: 가드3 + 24 + 중앙5 + 24 + 가드3 = 59
        if i + 59 <= n:
            left, parity = decode_side(runs, i + 3, 6, True)
            center = runs[i + 27:i + 32]
            if left and guard_ok(center, module, 0.7):
                right, _ = decode_side(runs, i + 32, 6, False)
                end = runs[i + 56:i + 59]
                if right and guard_ok(end, module, 0.7) and parity in FIRST_DIGIT:
                    code = str(FIRST_DIGIT[parity]) + "".join(map(str, left + right))
                    if checksum_ok(code):
                        found.append(code)
                        continue
        # EAN-8: 가드3 + 16 + 중앙5 + 16 + 가드3 = 43
        left, parity = decode_side(runs, i + 3, 4, False)
        center = runs[i + 19:i + 24]
        if left and len(center) == 5 and guard_ok(center, module, 0.7):
            right, _ = decode_side(runs, i + 24, 4, False)
            end = runs[i + 40:i + 43]
            if right and len(end) == 3 and guard_ok(end, module, 0.7):
                code = "".join(map(str, left + right))
                if checksum_ok(code):
                    found.append(code)
    return found


def runs_of(values, threshold):
    """밝기값이 문턱값을 넘는 지점을 소수점 위치로 잡아 (첫 칸이 막대인지, 폭 목록)을 돌려준다.
    막대 하나가 2~3픽셀뿐이어도 폭 비율이 덜 틀어진다."""
    if values.size == 0:
        return False, []
    diff = values - threshold
    dark = diff < 0
    idx = np.flatnonzero(dark[1:] != dark[:-1]) + 1
    a = diff[idx - 1]
    b = diff[idx]
    with np.errstate(divide="ignore", invalid="ignore"):
        frac = np.where(a == b, 0.5, a / (a - b))
    edges = idx - 1 + np.clip(frac, 0.0, 1.0) + 0.5
    bounds = np.concatenate(([0.0], edges, [float(values.size)]))
    return bool(dark[0]), np.diff(bounds).tolist()


def scan_line(values):
    """한 줄 밝기값에서 코드를 찾는다. 다듬은 값·원래 값, 두 문턱값, 양방향으로 읽는다."""
    found = []
    if values.size < 60 or values.max() - values.min() < 40:
        return found
    smooth = np.convolve(values, np.ones(3) / 3.0, mode="same")
    smooth[0] = (values[0] + values[1]) / 2.0
    smooth[-1] = (values[-1] + values[-2]) / 2.0
    window = max(15, values.size // 12) | 1
    counts = np.convolve(np.ones_like(smooth), np.ones(window), mode="same")
    local = np.convolve(smooth, np.ones(window), mode="same") / counts
    mid = (smooth.max() + smooth.min()) / 2.0
    for line in (smooth, values):
        for threshold in (mid, local):
            thr = np.broadcast_to(threshold, line.shape)
            for vals, th in ((line, thr), (line[::-1], thr[::-1])):
                first_is_bar, widths = runs_of(vals, th)
                found.extend(decode_runs(widths, first_is_bar))
    return found


def prepare(image, max_side=1400):
    source = image if isinstance(image, Image.Image) else Image.open(image)
    gray = ImageOps.grayscale(ImageOps.exif_transpose(source))
    if max(gray.size) > max_side:
        gray = gray.copy()
        gray.thumbnail((max_side, max_side))
    if max(gray.size) < 500:
        scale = 500.0 / max(gray.size)
        gray = gray.resize((int(gray.width * scale), int(gray.height * scale)), Image.BILINEAR)
    return np.asarray(gray, dtype=float)


# 진짜 바코드는 여러 줄에서 같은 숫자로 읽힌다. 한 줄에서만 나온 숫자는 우연으로 본다.
MIN_LINES = 2


def read_barcode(image, lines=48):
    """사진에서 바코드 숫자를 돌려준다. 못 읽으면 None.
    UPC-A 는 앞에 0 이 붙은 EAN-13 으로 읽힌다."""
    pixels = prepare(image)
    votes = Counter()
    for grid in (pixels, pixels.T):
        height = grid.shape[0]
        for row in np.linspace(height * 0.03, height * 0.97, lines).astype(int):
            for code in set(scan_line(grid[row])):
                votes[code] += 1
    if not votes:
        return None
    code, count = votes.most_common(1)[0]
    return code if count >= MIN_LINES else None
