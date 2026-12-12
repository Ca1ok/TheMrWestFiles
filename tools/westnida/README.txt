Westnida data pipeline  (python3, numpy, scipy, scikit-image, opencv, skan; libvips for the first step)
0. Turn the 32768 px reference map into a half-resolution mosaic of the island (6250 x 8750, raw RGB):
     vips tiffsave "Leonida_day_z15.jpg[access=sequential]" big.tif --tile --tile-width 1024 --tile-height 1024 --compression deflate --predictor horizontal
     vips extract_area big.tif reg.tif 10300 7400 12500 17500 && vips shrink reg.tif half.tif 2 2 && vips rawsave half.tif half.raw
   (the 1 GB JPEG does not fit in 4 GB of RAM in one piece; libvips streams it)
1. python3 stage1_masks.py        pixel classes -> work/*.npy
2. python3 stage2_roads.py        road graph    -> work/roads.json
2b. python3 stage6_mask_roads.py [mask.png]   the owner's road mask replaces stage 2's network (uses half2mask.npy, the mask<->map transform), classifies the two airports -> work/roads.json, airports.json
    python3 stage7_airports.py        runways -> work/runways.json
3. python3 stage3_terrain.py      coast / lakes / elevation estimate -> work/terrain.npz
4. python3 stage4_export.py       -> os/realworld/westnida-data.js        (needs /tmp/old2new16.npy for the region names, optional)
5. python3 stage5_buildings.py    analysis only -> out/buildings-summary.json
   python3 make_verification.py <dir>   road overlay pictures to verify the extraction
Scale: WN_M env var = metres per full-resolution source pixel (default 1.1; common.py). Freeway-coloured roads are scaled x1.9 in stage 4 (the map draws them only ~1.3x wider than ordinary roads).


BUILDINGS (v8): stage11_buildings.py -> work/bld11.json (every footprint: position, size, angle, shade, density), stage12_pack.py -> os/realworld/westnida-bld.js.
  Needs work/{urb,bld,apron,water,road}.npy from stage1 and half.raw. Heights / styles are decided at run time (os/realworld/westbuild.js describe), not here.
