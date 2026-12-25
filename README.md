# Cooper’s Hill Cheese Rolling

[Play on GitHub Pages](https://markleary.github.io/cheese-rolling/)

Race 15 computer-controlled runners down Cooper’s Hill in Gloucestershire. You wear the red shirt with bib **27**. The Double Gloucester gets a one-second head start. Cross the finish line first to win the cheese, even if you tumble over the line.

When you cross the line, the winner of that heat raises the cheese to the cheering crowd. You’ll see the winning bib and time for five seconds if you win or three seconds if a computer runner wins. Select **Results**, press Esc, or tap A on a controller to skip ahead. Your time is recorded at the line.

![The chase camera above Cooper’s Hill](docs/race.jpg)

### Play on the same device

Choose **Multiplayer**, enter two or more different names in running order, and select **Start match**. Each person races the same cheese release and starting field against 15 computer runners. Pass the controls after the finish and let the next player select **Start next turn**. The first runner sets the time to beat. Every turn counts once, including after a replay.

From the second turn, a translucent blue ghost repeats the fastest run in this match, including jumps and tumbles. You can run straight through it. Follow the blue marker on the course bar or check the gap at the top right to see how many metres you’re ahead or behind down the slope. If the ghost finishes first, the gap switches to seconds.

The fastest time in this match wins. Ties to the hundredth share a place and the first player to set that time keeps the ghost. **Rematch** clears the ghost, keeps the running order and generates a new race for the group. A controller can start a match using the default names. Use the keyboard to edit them.

**Players & records** lets you choose a name for solo racing and see everyone's personal bests. Solo and multiplayer runs count toward the same named record. The original guest record stays separate. Names, times, the last lineup and settings are stored in this browser on this site. Reloading ends a match in progress. With storage disabled, records last only until you leave the page.

### Controls

| Action | Keyboard | Mouse | Standard controller |
|---|---|---|---|
| Run | W or ↑ | Hold left | Left stick forward |
| Steer | A/D or ←/→ | Drag sideways | Left stick sideways |
| Sprint | Hold Shift while running | Hold right | RT / R2 |
| Jump | Space | Middle click | A / Cross |
| Brake or recover | S or ↓ | Release to slow | LT / L2 |
| Switch chase and wide cameras | C | Settings | Y / Triangle |
| Pause | Esc or P | Pause icon | Menu |
| Mute or unmute | M | Speaker icon | Settings |
| Select / back | Enter / Esc | Click | A / B |

Use short bursts of speed. Keep an eye on the balance bar, especially when turning or landing on the steep middle section. Mud cuts traction. Ease off before the bar runs out. If you fall, braking helps you stand sooner.

Listen for a snap or a heavier crunch when you or a nearby rival hit the turf particularly hard. You’ll hear each tumble crack at most once. Rival impacts come from the side of the hill where they land and fade with distance. These sounds have no effect on recovery time or scoring.

A replay rebuilds your last heat from its random seed and recorded inputs at a slower speed, with a wheel camera, sideline cameras, a close tracking shot during tumbles and a finish view. Replays are silent and available for heats under two minutes. Use Settings to lower the graphics cost or disable camera shake. A browser may require a click or keypress before it allows sound.

### Course and race research

The [local race archive](https://www.cheese-rolling.co.uk/where.html) gives a horizontal distance of about 90 metres. [The Guardian’s course graphic](https://interactive.guim.co.uk/uploader/embed/2025/05/cheese-hillmap/giv-32554IJhefcz6PjkU/) shows that distance and a 54 m drop. [Tradfolk’s account](https://tradfolk.co/customs/coopers-hill-cheese-rolling/) describes the release and prize. [A view from the valley](https://www.independent.co.uk/news/uk/home-news/cheese-rolling-race-unconscious-gloucestershire-b2348228.html) and [sideline photographs](https://note.com/world_yuri519/n/n03005c80c099) informed the shape of the clearing, crowd barriers, cottage roofs and woodland. The photographs are reference material only.

The game samples the [Environment Agency 1 m terrain model](https://www.data.gov.uk/dataset/01b3ee39-da3f-47b6-83da-dc98e73a461f/lidar-composite-digital-terrain-model-dtm-1m) from British National Grid tile SO81se. The first-return surface model shows where the trees end. Following that opening gives an estimated course from E389209 N214705 to E389226 N214793.38, about 10.9° east of grid north. Along this line the elevation falls from 249.513 m to 195.047 m. Ground distance is approximately 106.06 m. Mean inclination is 31.18° and the steepest five-metre section approaches 40°. The race alignment, fence positions, vegetation, buildings and distant view are reconstructions.

![Elevation and tree canopy survey](docs/hill-profile.png)

Recreate the 81 × 141 sample grid in `src/elevation.json` with `python3 tools/elevation.py` using rasterio, NumPy and SciPy. You can also pass a local SO81se_DTM_1m.tif path. Terrain and first-return surface files were supplied through [Rebalance Earth on Source Cooperative](https://source.coop/rebalance-earth/ea-dem), converted to cloud-optimised GeoTIFF by Robin Wilson. Environment Agency copyright and/or database right 2022. All rights reserved. Contains public sector information licensed under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).

### Simulation and limitations

- Rapier steps at 120 Hz with gravity of 9.81 m/s². Its half-metre ground triangles follow the interpolated survey and small procedural divots. The course has two collision meshes for the orange netting.
- The wheel is a 4 kg rounded cylinder with continuous collision detection, initial spin and surface-dependent friction and restitution. Published dimensions vary. The game uses a [30 cm diameter](https://www.agsmovers.com/news/fun-fact-cheese-rolling-on-coopers-hill/) and an estimated 7.6 cm thickness. Race speed, grip, impacts and recovery times are game tuning choices.
- The player and all 15 opponents use the same fall physics. Each runner switches from a motor-controlled capsule to 15 dynamic bodies joined at the waist, neck, shoulders, elbows, wrists, hips, knees and ankles. The current stride and speed set the initial pose and momentum. Hands and feet collide with the turf, other runners and the nets. Rapier drives the skeleton until the runner starts getting up.
- Joint ranges, muscle damping and body shapes approximate human motion. While the runner gets up, animation blends the last simulated pose into a crouch and the next stride. A terrain check lifts limbs that would pass through the slope. Minor clipping can still occur on rough ground or when runners pile up.
- This version models one men’s downhill heat. The runners share one skinned base with variations in build, hair, complexion, kit, posture and bib. The crowd and trees use layered camera-facing images, with some repeated poses. The title artwork and distant panorama are illustrative.

### Development

Use Node 24 and a desktop browser with WebGL 2.

```sh
npm ci
npm run dev -- --port 5197
```

```sh
npm test
npm run test:physics -- 100
npm run build
npx playwright install chromium
npm run test:rig
npm run playtest -- http://127.0.0.1:5197/
npm run test:multiplayer -- http://127.0.0.1:5197/
```

The browser tests save images in `.artifacts/playtest/` and `.artifacts/multiplayer-check/`. For a locally installed Chromium, set `CHROME_PATH` for the playtest and `CHROMIUM_PATH` for the rig check. Use `METAL=1` on a compatible Mac to exercise GPU rendering. The production build uses relative URLs. GitHub Actions runs the match and simulation suites and builds on pull requests, then deploys the contents of `dist/` on pushes to main.

### Assets and audio

- [MakeHuman rig, clothing, textures and rebuild instructions](public/racers/CREDITS.md) under CC0.
- Poly Haven’s [Leafy Grass](https://polyhaven.com/a/leafy_grass), [Brown Mud 02](https://polyhaven.com/a/brown_mud_02) and [Spaichingen Hill](https://polyhaven.com/a/spaichingen_hill) under CC0. The latter supplies lighting and the surrounding sky. Original generated assets supply the cover, spectator strip, beech and distant valley.
- Three.js, Rapier, Anton, Barlow and Barlow Condensed licences are in [public/licenses](public/licenses).
- ElevenLabs generated 11 spoken clips with Eldrin (Crisp British Baritone) and 11 effects, including the three-shout “Cheese!” chant and two hard-landing sounds. Only the pre-rendered MP3s are needed for play. The optional `npm run audio:generate` script uses FFmpeg, FFprobe and a local `ELEVENLABS_API_KEY` in `.env`. It skips existing files and can spend credits for missing clips. The site and deployment workflow require no API credentials.
