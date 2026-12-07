"""
The boat's surface tiles: seamless pictures of the materials the two painted looks use (marble, walnut planks, wood
grain, plaster, canvas, the hammock's weave, brushed metal, lacquer, cloth, paper, a rug, book spines).

Every tile is periodic by construction (noise drawn in the Fourier domain, stripes on whole frequencies), so it repeats
without a seam however the model's UVs lay it. A tile either carries its own colour (marble, planks, the rug) or is a
near-white detail the material's colour multiplies (everything else) — so one tile serves both looks.

    python3 tiles.py OUT_DIR
"""
import sys, os
import numpy as np
from PIL import Image

RNG = np.random.default_rng(7)


def noise(n, m=None, beta=2.2, aniso=(1.0, 1.0), seed=None):
    """Periodic noise, n×m, with a 1/f^beta spectrum; aniso stretches it (a large y factor makes streaks along y)."""
    m = m or n
    r = np.random.default_rng(seed) if seed is not None else RNG
    fy = np.fft.fftfreq(n)[:, None] * aniso[1]
    fx = np.fft.fftfreq(m)[None, :] * aniso[0]
    f = np.sqrt(fx ** 2 + fy ** 2)
    f[0, 0] = 1
    spec = (r.normal(size=(n, m)) + 1j * r.normal(size=(n, m))) / f ** (beta / 2)
    spec[0, 0] = 0
    out = np.real(np.fft.ifft2(spec))
    out -= out.min(); out /= out.max() or 1
    return out


def lerp(a, b, t):
    return a + (b - a) * t


def rgb(*c):
    return np.array(c, dtype=np.float64)


def save(img, path, q=88):
    img = np.clip(img, 0, 1)
    Image.fromarray((img * 255 + 0.5).astype(np.uint8)).save(path, quality=q, subsampling=0 if q > 90 else 2)


def marble(n=1024):
    """White marble with grey veins and a thread of gold (the vaporwave floors and cabin)."""
    y, x = np.mgrid[0:n, 0:n] / n
    warp = (noise(n, beta=4.2) * 2 - 1) + 0.08 * (noise(n, beta=2.4) * 2 - 1)
    warp2 = (noise(n, beta=4.0) * 2 - 1) + 0.08 * (noise(n, beta=2.2) * 2 - 1)
    out = np.ones((n, n, 3)) * rgb(0.955, 0.945, 0.95)
    cloud = noise(n, beta=2.0)
    out *= (0.95 + 0.05 * cloud)[..., None]
    for k, (fx, fy, amp, w, col) in enumerate([
        (2, 1, 1.3, 0.035, rgb(0.46, 0.46, 0.50)),
        (1, 3, 1.1, 0.02, rgb(0.58, 0.58, 0.62)),
        (3, -1, 0.9, 0.012, rgb(0.76, 0.62, 0.36)),
        (1, -2, 1.5, 0.016, rgb(0.64, 0.64, 0.68)),
    ]):
        ph = 2 * np.pi * (fx * x + fy * y) + amp * (warp if k % 2 == 0 else warp2) * np.pi
        d = np.abs(np.sin(ph))
        v = np.clip(1 - d / w, 0, 1) ** 1.5
        haze = np.clip(1 - d / (w * 5), 0, 1) ** 2 * 0.35
        a = np.clip(v + haze, 0, 1)[..., None] * (0.55 + 0.45 * noise(n, beta=1.8)[..., None])
        out = lerp(out, col, a)
    return out


def planks(n=1024, boards=16):
    """Walnut deck planks along v: a shade per board, grain, dark seams, staggered butt joints (the retro floors)."""
    out = np.zeros((n, n, 3))
    bw = n // boards
    grain = noise(n, beta=1.6, aniso=(0.04, 1.0))
    fine = noise(n, beta=1.0, aniso=(0.1, 1.0))
    knots = noise(n, beta=3.0)
    base = [rgb(0.42, 0.26, 0.15), rgb(0.50, 0.32, 0.19), rgb(0.36, 0.22, 0.13), rgb(0.47, 0.30, 0.18), rgb(0.55, 0.36, 0.22)]
    y = np.arange(n)
    for b in range(boards):
        x0, x1 = b * bw, (b + 1) * bw
        joints = sorted(RNG.choice(np.arange(n // 8, n), size=1, replace=False).tolist())
        segs = [0] + joints + [n]
        for s in range(len(segs) - 1):
            c = base[RNG.integers(len(base))] * (0.9 + 0.2 * RNG.random())
            seg = slice(segs[s], segs[s + 1])
            g = grain[seg, x0:x1]
            f = fine[seg, x0:x1]
            shade = 0.78 + 0.35 * g + 0.12 * f
            out[seg, x0:x1] = c * shade[..., None]
        for j in joints:
            out[max(j - 1, 0):j + 1, x0:x1] *= 0.45
        out[:, x0:x0 + 2] *= 0.35
        out[:, x1 - 1:x1] *= 0.6
    out *= (0.92 + 0.1 * knots)[..., None]
    return out


def wood(n=512):
    """Neutral wood grain along v; the material's colour makes it walnut, mahogany, oak or pine."""
    g = noise(n, beta=1.5, aniso=(0.03, 1.0))
    rings = np.abs(np.sin((noise(n, beta=2.4, aniso=(0.08, 1.0)) * 9) * np.pi))
    v = 0.74 + 0.2 * g + 0.08 * (1 - rings ** 0.5)
    return np.repeat(v[..., None], 3, 2) * rgb(1.0, 0.97, 0.94)


def plaster(n=512):
    v = 0.92 + 0.06 * noise(n, beta=2.2) + 0.03 * noise(n, beta=0.8)
    return np.repeat(v[..., None], 3, 2)


def canvas(n=512, threads=64):
    y, x = np.mgrid[0:n, 0:n] / n
    a = 0.5 + 0.5 * np.sin(2 * np.pi * threads * x)
    b = 0.5 + 0.5 * np.sin(2 * np.pi * threads * y)
    check = (np.floor(threads * x) + np.floor(threads * y)) % 2
    weave = np.where(check > 0, a, b)
    v = 0.86 + 0.1 * weave + 0.05 * noise(n, beta=1.6)
    return np.repeat(v[..., None], 3, 2)


def woven(n=512, cells=12):
    """The hammock: a loose basket weave with gaps darker."""
    y, x = np.mgrid[0:n, 0:n] / n
    cx, cy = (x * cells) % 1, (y * cells) % 1
    check = (np.floor(x * cells) + np.floor(y * cells)) % 2
    strand = np.where(check > 0, np.sin(np.pi * cx), np.sin(np.pi * cy))
    gap = np.minimum(np.sin(np.pi * cx), np.sin(np.pi * cy))
    v = 0.6 + 0.38 * strand ** 0.6
    v *= 0.75 + 0.25 * np.clip(gap * 4, 0, 1)
    v *= 0.94 + 0.06 * noise(n, beta=1.2)
    return np.repeat(v[..., None], 3, 2)


def metal(n=512):
    """Brushed metal, streaks along u."""
    s = noise(n, beta=1.2, aniso=(0.02, 1.0))
    v = 0.86 + 0.12 * s + 0.02 * noise(n, beta=2.5)
    return np.repeat(v[..., None], 3, 2)


def lacquer(n=512):
    v = 0.95 + 0.05 * noise(n, beta=2.8)
    return np.repeat(v[..., None], 3, 2)


def cloth(n=512, threads=128):
    y, x = np.mgrid[0:n, 0:n] / n
    w = 0.5 + 0.25 * (np.sin(2 * np.pi * threads * x) + np.sin(2 * np.pi * threads * y))
    v = 0.82 + 0.1 * w + 0.08 * noise(n, beta=1.4)
    return np.repeat(v[..., None], 3, 2)


def paper(n=512):
    v = 0.93 + 0.05 * noise(n, beta=1.0) + 0.02 * noise(n, beta=2.5)
    return np.repeat(v[..., None], 3, 2)


def plain(n=256):
    v = 0.96 + 0.04 * noise(n, beta=2.0)
    return np.repeat(v[..., None], 3, 2)


def spine(w=128, h=512):
    """A book's spine, laid once over each book: cloth, two gilt bands near the ends, a label between."""
    y, x = np.mgrid[0:h, 0:w]
    v = y / h
    out = np.ones((h, w)) * 0.74
    out += 0.06 * noise(h, w, beta=1.4)
    for c, hw in [(0.09, 0.012), (0.13, 0.006), (0.87, 0.006), (0.91, 0.012)]:
        out = np.where(np.abs(v - c) < hw, 1.0, out)
    label = (np.abs(v - 0.5) < 0.12) & (np.abs(x / w - 0.5) < 0.32)
    out = np.where(label, 0.97, out)
    return np.repeat(out[..., None], 3, 2)


def rug(w=1024, h=768):
    """A small Persian-like rug, laid once over each rug: a red field, a navy border, cream and gold motifs."""
    y, x = np.mgrid[0:h, 0:w]
    u, v = x / w, y / h
    edge = np.minimum(np.minimum(u, 1 - u) * w / h, np.minimum(v, 1 - v))
    field = rgb(0.62, 0.12, 0.12)
    navy = rgb(0.12, 0.14, 0.30)
    cream = rgb(0.92, 0.84, 0.66)
    gold = rgb(0.80, 0.58, 0.24)
    out = np.ones((h, w, 3)) * field
    out = np.where((edge < 0.13)[..., None], navy, out)
    out = np.where(((edge > 0.035) & (edge < 0.05))[..., None], cream, out)
    out = np.where(((edge > 0.105) & (edge < 0.118))[..., None], gold, out)
    zig = (np.abs(((u * 40) % 1) - 0.5) < 0.18) & (edge > 0.065) & (edge < 0.09)
    out = np.where(zig[..., None], gold, out)
    cu, cv = (u - 0.5) * w / h, v - 0.5
    d = np.abs(cu) + np.abs(cv) * 1.3
    out = np.where(((d > 0.12) & (d < 0.14))[..., None] & (edge > 0.13)[..., None], cream, out)
    out = np.where((d < 0.07)[..., None], navy, out)
    out = np.where(((d > 0.025) & (d < 0.04))[..., None], gold, out)
    lat = (np.abs(np.sin(u * np.pi * 18) * np.sin(v * np.pi * 14)) > 0.93) & (edge > 0.16) & (d > 0.18)
    out = np.where(lat[..., None], lerp(field, cream, 0.5), out)
    out *= (0.88 + 0.12 * noise(h, w, beta=1.2))[..., None]
    return out


TILES = {
    'marble': marble, 'planks': planks, 'wood': wood, 'plaster': plaster, 'canvas': canvas, 'woven': woven,
    'metal': metal, 'lacquer': lacquer, 'cloth': cloth, 'paper': paper, 'plain': plain, 'spine': spine, 'rug': rug,
}

if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else 'tiles'
    os.makedirs(out, exist_ok=True)
    for name, fn in TILES.items():
        save(fn(), os.path.join(out, f'{name}.jpg'), q=90 if name in ('marble', 'planks', 'rug') else 86)
        print(name)
