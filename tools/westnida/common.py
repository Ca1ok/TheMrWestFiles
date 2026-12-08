"""shared constants of the Westnida pipeline (change M here to rescale the whole map: metres per FULL-resolution source pixel)"""
import os
M = float(os.environ.get('WN_M', '1.1'))            # metres per full-res px (calibrated so a two-lane road is ~7.5 m and an interstate ~35 m wide)
REG_X, REG_Y = 10300, 7400                          # full-res origin of the island mosaic (half.raw)
OX, OY = 16544, 16176                               # full-res px that becomes world (0, 0): the middle of the island's bounding box
WORK = os.environ.get('WORK', '/home/claude/work')
def half_to_world(xh, yh): return ((REG_X + 2.0 * xh - OX) * M, (REG_Y + 2.0 * yh - OY) * M)
def quarter_to_world(xq, yq): return ((REG_X + 4.0 * xq + 2 - OX) * M, (REG_Y + 4.0 * yq + 2 - OY) * M)
