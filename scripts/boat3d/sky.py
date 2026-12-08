"""
The walk's scenery all round (site/assets/boat3/sky-<look>.jpg), from a clean picture of the lake with no boat:
scripts/boat3d/lake-<look>.jpg, made by Magnific (2026-12-08, free plan, « images_generate » with the look's « lake »
painting, outside-<look>.jpg, as its reference and « the same panorama with no boat »). The picture is the half ahead
of the bow (180° wide, ±45° high: the mountains come out at the paintings' scale); behind is its mirror, the sun
painted out, so both joins are seamless; above and below, the sky and the lake carried on.

    python3 scripts/boat3d/sky.py            # → site/assets/boat3/sky-vaporwave.jpg, sky-retro.jpg
"""
import sys, numpy as np, cv2
from PIL import Image

def make(src, out, sun=None):
    a = np.asarray(Image.open(src).convert('RGB').resize((1024, 512), Image.LANCZOS))
    m = a[:, ::-1].copy()
    if sun:
        cx, cy, r = sun
        # the mirror's sun is at 1024 - cx
        yy, xx = np.mgrid[0:512, 0:1024]
        disc = ((xx - (1024 - cx)) ** 2 + (yy - cy) ** 2) < (r + 6) ** 2
        # only the sky part of it: above where the mountains begin, column by column (saturated, darker than the sky)
        hsv = cv2.cvtColor(m, cv2.COLOR_RGB2HSV)
        sky = (hsv[..., 1] < 95) | ((m[..., 0] > 200) & (m[..., 1] > 170))
        top = np.full(1024, 512)
        for x in range(1024):
            col = ~sky[150:280, x]
            idx = np.argmax(col) if col.any() else 130
            top[x] = 150 + idx
        mask = (disc & (yy < top[None, :] - 2)).astype(np.uint8) * 255
        mask = cv2.dilate(mask, np.ones((7, 7), np.uint8))
        m = cv2.inpaint(m, mask, 25, cv2.INPAINT_TELEA)
        m = cv2.GaussianBlur(m, (0, 0), 1.0) * (mask[..., None] > 0) + m * (mask[..., None] == 0)
        m = m.astype(np.uint8)
    W, H = 2048, 1024
    pano = np.zeros((H, W, 3), np.float64)
    pano[256:768, 512:1536] = a
    pano[256:768, 0:512] = m[:, 512:1024]
    pano[256:768, 1536:2048] = m[:, 0:512]
    # above: the strip's top row, softened, fading to the zenith's colour
    toprow = cv2.GaussianBlur(pano[256:262].mean(0, keepdims=True).astype(np.float32), (0, 0), 25)[0]
    zen = toprow.mean(0) * 0.92
    for y in range(256):
        t = (256 - y) / 256.0
        pano[y] = toprow * (1 - t ** 0.8) + zen * t ** 0.8
    botrow = cv2.GaussianBlur(pano[762:768].mean(0, keepdims=True).astype(np.float32), (0, 0), 25)[0]
    for y in range(768, H):
        pano[y] = botrow
    Image.fromarray(np.clip(pano, 0, 255).astype(np.uint8)).save(out, quality=90)

if __name__ == '__main__':
    import os
    here = os.path.dirname(os.path.abspath(__file__))
    out = os.path.join(here, '..', '..', 'site', 'assets', 'boat3')
    # the vaporwave sun: its centre and radius in the 1024 × 512 picture
    make(os.path.join(here, 'lake-vaporwave.jpg'), os.path.join(out, 'sky-vaporwave.jpg'), sun=(555, 232, 176))
    make(os.path.join(here, 'lake-retro.jpg'), os.path.join(out, 'sky-retro.jpg'))
