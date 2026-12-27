# How We Approached the Problem

## Design Constraints

Building a believable 3D Montréal inside a web browser forced three hard constraints. First, the entire city had to come from free, open datasets and open-license assets with zero paid API keys. Second, phone visitors had to land straight on a rideable bicycle. They could not wait through a splash page or crash mobile GPU memory. Third, desktop frames needed smooth 60 fps responsiveness while carrying dense architecture, foliage, traffic, and crowds across a 7.2 km by 6.4 km slice of the island.

Every technical choice followed those three limits. We split the world into spatial chunks that stream around the rider as position changes. We moved heavy geometry generation into Web Workers and separated desktop-only post-processing into a lazy chunk that phones never fetch. We also replaced static visual guesswork with real reference photos, automated tests, and headless Chromium captures.

## Real Data Over Synthetic Layouts

A handmade blockout rarely feels like Montréal. We started with Overture Maps and OpenStreetMap extracts processed into 130 lightweight JSON chunks (`public/chunks/`, 6.0 MB). Those chunks supply road centerlines, REV cycling corridors, park polygons, 477 named cafés and bakeries, 17,182 tree coordinates, 2,884 Plateau exterior staircases, and 37,905 building footprints.

Flat polygonal extrusions still break realism at street level, because Montréal depends on mansards, gables, dormers, and stepped towers. Ville de Montréal publishes official CityGML LOD2 models across 40 neighborhood archives. Early tests showed that the bundled 2013 aerial-oblique orthophoto atlases smeared vertical walls into blurry dark streaks at bicycle height. We kept the exact 3D LOD2 geometry and dropped the blurry aerial wall slivers. Each mesh splits into separate wall and roof surfaces across 106 binary chunks covering 25,805 buildings (`public/lod2/`, 123.8 MB).

![Montreal Science Centre and Old Port promenade](media/old-port.jpg)

Elevation accuracy matters just as much as roofs. A coarse height grid makes roads float, curbs sink, or wheels clip beneath park paths. We built an exact barycentric heightfield (`src/world/terrain.ts`) across the island slope and Mount Royal. Raised Old Port decks and arched Lachine Canal footbridges share exported height helpers. Riders, pedestrians, cyclists, dogs, and birds rest cleanly on the same surface elevation.

## Photorealistic Shading Within WebGL Budgets

High-resolution photographs alone cannot fix flat lighting. We paired 2K Poly Haven CC0 scanned materials (`diffuse`, `normal`, and `roughness`) with four lazy-loaded 2K Pure Sky HDRI environment maps and five photographed upper-hemisphere sky domes. That single pairing gives wet asphalt, car clearcoat, metallic BIXI paint, and curtain-wall glass believable specular reflections across every weather mood.

To avoid flat painted rectangles on thousands of windows, we adapted an interior-mapping GLSL shader from `terminum-labs/boris-bikes` (MIT). Raycasted rooms appear behind reflective glass with curtains, blinds, sill plants, and warm evening illumination. Three camera-distance tiers control shader cost. Full hero detail runs within 58 m, skipped normals and parallax run from 58 m to 115 m, and zero extra fetches run beyond 115 m.

| Subsystem | Key Optimization | Runtime Result |
| --- | --- | --- |
| LOD2 Architecture | Geometry-only `.bin` chunks + 3-tier distance shading | 25,805 real buildings in 123.8 MB |
| Foliage | Pipe-model Sugar Maples (452 tris) and pines (512 tris) | `<= 4` draw calls per chunk |
| Post-Processing | Lazy desktop-only `postfx-vendor` chunk (`N8AO` + Bloom + `SMAA`) | 0 requests on iPhone viewports |
| People and Gaits | 50 `1024px` MakeHuman meshes; mobile 16-body / `512px` pool | Zero foot slip with 100STYLE mocap |
| Landmarks and Shops | Merged static geometry + 600 m / 900 m / 220 m culling | Mount Royal cut from 8,794 to 855 draw calls |
| Code Splitting | `manualChunks` separating world, landmarks, life, audio, and post-FX | `MontrealWorldEngine` down from 1,244 kB to 550.74 kB |

Two single-line rendering bugs dominated early frame times until profiling isolated them. A headlamp lens material on the BIXI bike used `transmission: 0.72`. That single property forced Three.js to draw the entire opaque scene twice per frame on desktop and mobile. In parallel, `N8AOPass` exposed a Proxy configuration object that silently ignored `transparencyAware = false` and left `autoDetectTransparency` enabled. Fixing both issues and merging static landmark geometry brought every desktop view to roughly 60 fps.

![Lachine Canal multi-use path and arched footbridge](media/lachine-canal.jpg)

## Street Life, Motion, and Physics

Realistic humans expose fake animation faster than any building facade. We baked 50 diverse Montréal pedestrians plus the player cyclist from MakeHuman/MPFB2 CC0 meshes with 30-bone GPU skinning. We extracted 15 locomotion and idle clips from the 100STYLE BVH motion-capture dataset into a 213 KB JSON table (`public/data/gaits/100style.json`) with 64 samples per cycle. Locking `walkPhase` directly to `speed * dt / stride` along a multi-segment sidewalk graph stopped feet from sliding across pavement.

Vehicle and bike physics follow real city constraints. STM Nova Bus LFS coaches run strictly on arterial roads (`kind <= 1`) and dwell at right-hand glazed shelters with flashing hazards. Curb-snapped BIXI stations align to road segments within 0.5 m. Mount Royal grades slow Cruise mode uphill, accelerate manual coasting downhill, and display the live slope percentage beside the neighborhood pill.

![Mount Royal Chemin Olmsted with live hill-grade pill and skyline](media/mount-royal.jpg)

## Verification Harness

Visual polish in a 3D app collapses without repeatable checks. We paired Vitest tests with a zero-dependency headless Chrome CDP script (`scripts/qa/shoot.mjs`) that uses Metal GPU acceleration. A query flag (`?qa=1`) exposes `window.__mtlQA` to inspect draw calls, triangle counts, frame rate, and pedestrian foot slip. The same snapshot checks active buses, BIXI station count, and `N8AO` state across 11 desktop spots, portrait phones (`390×844`), landscape phones (`844×390`), and `?spot=mcgill`.

A headless robot cyclist (`src/world/__tests__/robotCyclist.test.ts`) rides 1,200 simulated frames from six landmark spawns during every `npm test` run. It fails immediately on `NaN` states, water falls, prolonged wall vibration, or broken bridge elevations. Together with visual inspection against `landmark-refs/` photos, those checks kept rapid multi-agent changes grounded in measured behavior.
