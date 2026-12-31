"""textures.tar (ambientCG, CC0) -> os/realworld/vic/detail.jpg: brick, concrete, asphalt, grass as grey detail, 256 px each, stacked."""
import sys, io, tarfile, zipfile
import numpy as np
from PIL import Image
tar = tarfile.open(sys.argv[1]); names = sorted(tar.getnames())
out = Image.new('L', (256, 1024))
for i, want in enumerate(['Bricks105', 'Concrete034', 'Asphalt031', 'Grass001']):
    n = next((x for x in names if want in x), None) or next(x for x in names if want.rstrip('0123456789') in x)
    z = zipfile.ZipFile(io.BytesIO(tar.extractfile(n).read()))
    a = np.asarray(Image.open(z.open(next(f for f in z.namelist() if f.endswith('_Color.jpg')))).convert('L').resize((256, 256), Image.LANCZOS), float)
    a = np.clip(128 + (a - a.mean()) * min(1.6, 26 / max(a.std(), 1)), 0, 255)       # same mean and strength for every layer
    out.paste(Image.fromarray(a.astype(np.uint8)), (0, 256 * i))
out.convert('RGB').save('os/realworld/vic/detail.jpg', quality=82)
