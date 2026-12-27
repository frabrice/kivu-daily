# Contact sheet of a presentation's slides, to check them at a glance: python sheet.py out.jpg id [id...]
import sys, glob
from PIL import Image
out, ids = sys.argv[1], sys.argv[2:]
fs = [f'public/presentations/{i}/{n}.jpg' for i in ids for n in range(1, len(glob.glob(f'public/presentations/{i}/*.jpg')) + 1)]
W, w, h = 2, 960, 540
im = Image.new('RGB', (W * w + 8, (len(fs) + 1) // W * (h + 8)), 'red')
for k, f in enumerate(fs): im.paste(Image.open(f).resize((w, h)), (k % W * (w + 8), k // W * (h + 8)))
im.save(out, quality=85)
