"""Recreate the game grid from the Environment Agency 1 m SO81se DTM.
Run from the repository root with NumPy, rasterio and SciPy installed.
"""
import json
import sys
from pathlib import Path

import numpy as np
import rasterio
from scipy.ndimage import map_coordinates

source = sys.argv[1] if len(sys.argv) > 1 else (
    'https://data.source.coop/rebalance-earth/ea-dem/DTM/DEFLATE/SO81se_DTM_1m.tif'
)
with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR'):
    with rasterio.open(source) as tile:
        assert tile.crs.to_epsg() == 27700 and tile.res == (1, 1)
        area = tile.window(389100, 214600, 389400, 214900)
        heights = tile.read(1, window=area)[::-1]
distance, x = np.mgrid[-15:126, -40:41]
sine = 17 / 90
cosine = np.sqrt(1 - sine**2)
east = 389209 + x * cosine + distance * sine
north = 214705 + distance * cosine - x * sine
# The first cell centre is half a metre from the southwest corner.
sample = map_coordinates(heights, [north-214600.5, east-389100.5], order=1)
values = sample.astype(float).round(3)
assert values.min() > 0
drop = values[15, 40] - values[105, 40]
length = np.hypot(1, np.diff(values[15:106, 40])).sum()
print(f'{drop:.3f} m drop, {length:.2f} m along centreline')
Path('src/elevation.json').write_text(json.dumps(values.tolist(), separators=(',', ':')))
