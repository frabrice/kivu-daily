"""Retouches the company's own car photos for the presentations.
   node scripts/presentations/decal.mjs && python scripts/presentations/photos.py
Takes off the scrambled door lettering and the number plates, puts the real
sticker and a KIVU RIDE show plate in the same place and angle, then evens the
light. Needs Pillow and numpy. Originals: scripts/presentations/photos-src."""
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
SRC, OUT = 'scripts/presentations/photos-src/', 'public/presentations/img/'
art = Image.open(SRC + 'decal.jpg').convert('RGB')
DECAL, PLATE = art.crop((0, 0, 1100, 500)), art.crop((0, 500, 1100, 780))
rng = np.random.default_rng(6023)

def erase(a, quad, grow, light=False, t=14):
    """Fill lettering inside quad with the smooth paint around it."""
    q = np.array(quad, float); c = q.mean(0); q = c + (q - c) * grow
    m = Image.new('L', (a.shape[1], a.shape[0]), 0); ImageDraw.Draw(m).polygon([tuple(p) for p in q], fill=255)
    box = m.getbbox(); x0, y0, x1, y1 = box; sub = a[y0:y1, x0:x1].astype(float); inside = np.array(m.crop(box)) > 0
    yy, xx = np.mgrid[0:y1 - y0, 0:x1 - x0]; u, v = xx / (x1 - x0) - .5, yy / (y1 - y0) - .5
    basis = np.stack([np.ones_like(u), u, v, u * v, u * u, v * v], -1); lum = sub.mean(-1); good = inside.copy()
    for _ in range(6):  # keep only the paint, a little tighter each time
        k = np.linalg.lstsq(basis[good], lum[good], rcond=None)[0]; d = lum - basis @ k
        good = inside & ((d < t) if light else (d > -t))
    bad = Image.fromarray(((inside & ~good) * 255).astype('uint8')).filter(ImageFilter.MaxFilter(7))
    good = inside & (np.array(bad) == 0); soft = np.array(bad.filter(ImageFilter.GaussianBlur(1.2)))[..., None] / 255
    fill = np.stack([basis @ np.linalg.lstsq(basis[good], sub[good][:, i], rcond=None)[0] for i in range(3)], -1) + rng.normal(0, 1.2, sub.shape[:2])[..., None]
    a[y0:y1, x0:x1] = np.clip(sub * (1 - soft) + fill * soft, 0, 255).astype('uint8')

def place(im, picture, quad):
    """Print the picture on the paint, at the same angle, keeping the paint's own light."""
    w, h = picture.size; A, B = [], []
    for (x, y), (u, v) in zip(quad, [(0, 0), (w, 0), (w, h), (0, h)]):
        A += [[x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]]; B += [u, v]
    k = np.linalg.solve(np.array(A, float), np.array(B, float))
    small = picture.filter(ImageFilter.GaussianBlur(w / (quad[1][0] - quad[0][0]) * .45))
    ink = np.asarray(small.transform(im.size, Image.PERSPECTIVE, k, Image.BICUBIC, fillcolor=(255, 255, 255)), float) / 255
    return Image.fromarray(np.clip(np.asarray(im, float) * (ink * .95 + .05), 0, 255).astype('uint8'))

def two(im): return im.resize((im.width * 2, im.height * 2), Image.LANCZOS)
def x2(q): return [(x * 2, y * 2) for x, y in q]

def finish(im, name, width=2000, sat=1.0, lift=0.0, warm=0.0):
    a = np.asarray(im.resize((width, round(im.height * width / im.width)), Image.LANCZOS).filter(ImageFilter.UnsharpMask(1.6, 45, 2)), float) / 255
    g = a.mean(-1, keepdims=True); a = g + (a - g) * sat
    a = a + lift * np.sin(np.pi * np.clip(a, 0, 1)) * (1 - a); a = a * np.array([1 + warm, 1, 1 - warm])
    a += rng.normal(0, .008, a.shape[:2])[..., None]  # camera grain, so enlarged areas do not look like plastic
    Image.fromarray((np.clip(a, 0, 1) * 255).astype('uint8')).save(f'{OUT}photo/{name}.jpg', quality=84, optimize=True, progressive=True)

def car(file, doors, plate, alpha=False):
    src = Image.open(SRC + file); al = src.getchannel('A') if alpha else None
    a = np.array(src.convert('RGB'))
    for d in doors: erase(a, d, 1.16)
    erase(a, plate, .985, t=30)
    im = two(Image.fromarray(a))
    for d in doors: im = place(im, DECAL, x2(d))
    im = place(im, PLATE, x2(plate))
    if alpha: im.putalpha(two(al))
    return im

if __name__ == '__main__':
    street = car('street.webp', [[(502, 368), (664, 383), (673, 471), (511, 456)]], [(1324, 468), (1411, 430), (1411, 475), (1326, 514)])
    finish(street, 'street', 2200, sat=.88, lift=.03)
    finish(street.crop((840, 230, 1900, 1422)), 'door', 1060, sat=.88, lift=.03)
    cut = car('car.png', [[(329, 317), (486, 333), (497, 412), (340, 396)]], [(1177, 415), (1261, 378), (1261, 424), (1177, 463)], alpha=True)
    cut.resize((1600, round(1600 * cut.height / cut.width)), Image.LANCZOS).save(OUT + 'brand/car.png', optimize=True)
    front = car('front.webp', [[(227, 467), (397, 474), (403, 548), (233, 541)], [(1174, 427), (1352, 398), (1354, 476), (1176, 505)]], [(672, 626), (878, 617), (880, 668), (674, 677)])
    finish(front, 'front', 2200, sat=.86, lift=.03)
    a = np.array(Image.open(SRC + 'silver.jpg').convert('RGB')); erase(a, [(748, 128), (777, 128), (777, 174), (748, 174)], 1.0, light=True)
    finish(two(Image.fromarray(a).crop((48, 0, 1080, 607))), 'silver', 1900, sat=1.04, lift=.1)
    finish(two(Image.open(SRC + 'cabin.jpg').convert('RGB')), 'cabin', 1800, sat=1.02, lift=.06)
    a = np.array(Image.open(SRC + 'seat.jpg').convert('RGB')); a[10:58, 758:858] = np.linspace(a[10:58, 752:757].mean(1), a[10:58, 859:864].mean(1), 100, axis=1) + rng.normal(0, 1, (48, 100, 1))
    finish(two(Image.fromarray(a)), 'seat', 1800, sat=1.02, lift=.04)
    finish(two(Image.open(SRC + 'drive.jpg').convert('RGB')), 'drive', 1800, sat=1.0, lift=.08)
