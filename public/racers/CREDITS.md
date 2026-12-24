# Runner assets

The [MakeHuman team](https://github.com/makehumancommunity/makehuman/tree/a8bc2d54ff0ac92e78ff71431b1023eda42bf482) released the geometry, shape targets, skeleton, weights, clothes, hair and textures used here under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). See [the project's asset license](https://github.com/makehumancommunity/makehuman/blob/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/LICENSE.md) and the CC0 entries in `packs/makehuman_system_assets.json` inside the [system asset pack](https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip). The source headers credit Manuel Bastioni, Data Collection AB, Joel Palmius and Jonas Hauquier.

The runner uses the hm08 mesh, young adult male shape targets, young male skin, default skeleton and skin weights. The clothes use the fabric shading from `male_casualsuit06`, cut to shorts, and `shoes05`. Head details include low-poly eyes with brown irises, eyebrow007, short01, short02, short04 and afro01. The game combines these into a simplified rig, one skinned draw per runner, four selectable hairstyles and shared WebP atlases. Race colours, bibs, movement and mud effects are game-specific.

## Rebuilding

The committed GLB and atlases are ready to serve. To regenerate them, put the following files in one working directory, keeping just the filename of each source.

- [MakeHuman data](https://github.com/makehumancommunity/makehuman/tree/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/makehuman/data) under `3dobjs/base.obj`, `rigs/default.mhskel`, `rigs/default_weights.mhw` and `targets/macrodetails/{african-male-young,asian-male-young,caucasian-male-young,universal-male-young-maxmuscle-averageweight}.target`.
- The system asset archive linked above, saved as `mh.zip`. Its SHA-256 is `b542127a8e25547c7c29c19f2d1d2adb9a664c80396ecd694095dbc8028a0107`.

Install NumPy for Python 3. Run `npm ci` in this repository. The packer uses the system `unzip` command. From the project root, run both steps with the same path.

```sh
python3 tools/racers.py /path/to/source
node tools/racers-atlas.mjs /path/to/source
```
