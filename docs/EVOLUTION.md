# Evolution from First Commit to Live City

## What Was in the Very First Commit

The repository started on December 25, 2026 with commit `1d0b968` (*Initial release: Montréal in 3D — Ride a BIXI*). It already contained 57 TypeScript files (31,161 lines), 9 test files covering 90 Vitest checks, and 2 Python offline data scripts (`scripts/prepare_data.py` and `scripts/build_world_chunks.py`). Runtime dependencies numbered five packages: `react`, `react-dom`, `three`, `earcut`, and `lucide-react`.

That first build proved the core loop quickly. It streamed 130 Overture Maps chunks with 37,905 flat extruded buildings, 477 cafés, 17,182 primitive trees, and 2,884 Plateau staircases. It included the Lachine Canal, six churches, five camera views, live BIXI and Open-Meteo feeds, procedural canvas facades, and 28 chonky squirrels assembled from stacked spheres. Every visual surface still looked stylized. Buildings lacked pitched roofs, lighting lacked HDRI reflections or ambient occlusion, and people relied on primitive geometry.

## How Each Milestone Changed the City

Across 70 commits between December 25 and December 27, 2026, each pass attacked a concrete weakness uncovered by visual inspection, automated tests, or profiling.

| Commit | Date | Focus | Measurable Change |
| --- | --- | --- | --- |
| `1d0b968` | Dec 25 | Initial playable city | 57 TS files (31,161 lines), 9 test files, 130 Overture chunks, primitive assets |
| `8d5af07` | Dec 26 | Physics, Real Montréal toggle, roads, sound | 61 TS files (41,120 lines), 11 test files, wall-stop physics, Cruise steering, 46 squirrels, French voices |
| `d72d131` | Dec 26 | First scanned PBR and robot-cyclist pass | 64 TS files (45,565 lines), 12 test files, 28 Poly Haven `512px` maps, branching trees, robot-cyclist QA |
| `7afdf2f` | Dec 26 | Hero zones, MakeHuman, baked cars, nav | 82 TS files (67,696 lines), 13 test files, traffic signals, road navigation, initial baked assets |
| `8bd9914` | Dec 27 | Correctness pass across roads and crowd | Grounded Jacques-Cartier ends, fixed 23° hero rotation, cut road dead ends (726 to ~233), zero-slip walking |
| `ca77863` | Dec 27 | Cleanup and LOD2 geometry decision | Removed unused assets and `yuka`; dropped blurry aerial CityGML wall atlases; kept LOD2 geometry |
| `ff511f7` | Dec 27 | Curb-snapped BIXI, UI, and landmarks | 139 curb-snapped BIXI docks with offline fallback, minimal frosted HUD, rebuilt Biosphère and Clock Tower |
| `0dcd2f7` | Dec 27 | Parallel realism overhaul (15 subsystems) | 97 TS files (88,537 lines), 15 test files (161 tests), 25,805 LOD2 buildings, 2K HDRIs, N8AO, 100STYLE gaits, 50 MakeHuman people |
| `d2247ce` | Dec 27 | Perf, landmarks, gameplay, and mobile UX | Killed `transmission` double-pass, fixed `N8AO` Proxy bug, split chunks, restored murals, white Grande Roue spokes, hill grades, landscape UI |
| `5958179` | Dec 27 | Post-QA deck grounding fix | 98 TS files (94,461 lines), 15 test files (171 tests), exact raised Bonsecours Island and footbridge elevation |

The biggest visual leap came from refusing to patch weak foundations. After `d72d131`, we audited the city honestly and saw flat canvas windows, primitive bodies, and floating intersections. The correctness pass (`8bd9914`) repaired structural bugs before adding new art. It fixed the 23° rotation error around McGill Roddick Gates. It locked pedestrian stride cycles to travel distance to end 4–8× foot sliding. STM buses began stopping at shelters, and `?spot=` deep links resolved before engine boot.

The next big leap (`0dcd2f7`) used 15 isolated git worktrees to replace primitive parts with real assets. Those assets drew from `terminum-labs/boris-bikes` (MIT), MakeHuman/MPFB2, 100STYLE, and Poly Haven 2K scans. That overhaul grew the codebase to 88,537 lines of TypeScript and lifted visual realism sharply. It also left heavy Mount Royal draw calls (8,794 dc, 26.7 fps), a 1.24 MB engine bundle, neon daytime spokes, and hidden hero murals.

The final performance and polish pass (`d2247ce` and `5958179`) fixed every one of those regressions. Removing `transmission: 0.72` on the BIXI headlamp killed a double global render pass. Fixing the `N8AOPass` Proxy call disabled hidden transparency detection. Merging landmark, shop, and parked-car meshes with distance culling cut Mount Royal draw calls by 90.3 percent. Restoring `heroMuralGroup.visible` brought back Leonard Cohen and nine other Saint-Laurent murals. Live mobile and landscape captures then revealed that riders sank 0.81 m into the raised Bonsecours Island wooden deck. Commit `5958179` exported `sampleOldPortSurfaceY` so riders, pedestrians, cyclists, and birds rest cleanly above the planks.

## Visual Before and After

| Location | Earlier Baseline | Current Live Build |
| --- | :---: | :---: |
| **McGill (`?spot=mcgill`)** | ![Earlier McGill deep link landing on empty grass](media/evolution/before-mcgill.jpg) | ![Current McGill deep link facing Roddick Gates](media/mcgill.jpg) |
| **Old Montréal** | ![Earlier Old Montréal baseline](media/evolution/before-old-montreal.jpg) | ![Current Old Montréal with greystone and cobbles](media/old-montreal.jpg) |
| **Lachine Canal** | ![Earlier Lachine Canal baseline](media/evolution/before-lachine-canal.jpg) | ![Current Lachine Canal with dark path and wildlife](media/lachine-canal.jpg) |
| **Mount Royal** | ![Earlier Mount Royal baseline](media/evolution/before-mount-royal.jpg) | ![Current Mount Royal with pines and skyline](media/mount-royal.jpg) |

## How the App Is Doing Now

Quiet-machine verification on `main` confirmed 11 of 11 desktop spots between 59.9 and 61.7 fps with zero console errors. Live GitHub Pages captures (`https://blackpearl006.github.io/Montreal/`) verified zero console errors and zero 404 responses on lazy-loaded chunks under `/Montreal/`.

| Metric | Before Final Perf Pass (`0dcd2f7`) | Current (`5958179`) | Change |
| --- | ---: | ---: | ---: |
| Mount Royal (desktop) | 8,794 dc · 26.7 fps | **855 dc · 61.7 fps** | −90.3% dc · +131% fps |
| Lachine Canal (desktop) | 5,890 dc · 40.1 fps | **1,043 dc · 59.9 fps** | −82.3% dc · +49.4% fps |
| All 11 desktop spots | 26.7–54.6 fps | **59.9–61.7 fps** (`441–1,043 dc`) | 0 errors |
| Mobile portrait (`390×844`) | 45.4–56.5 fps | **58.2–60.5 fps** | 0 `postfx-vendor` fetches |
| Mobile landscape (`844×390`) | untested | **56.6–60.1 fps** | 0 `postfx-vendor` fetches |
| `MontrealWorldEngine` chunk | 1,244 kB | **550.74 kB** (172.28 kB gz) | −55.7% |
| `index` chunk | 441 kB | **311.62 kB** (94.67 kB gz) | −29.3% |
| Automated test suite | 15/15 · 161 tests | **15/15 · 171 tests** | +10 tests |
| `public/` size · largest file | 195 MB · 5.45 MB | **195 MB · 5.20 MB** | Within budgets |

Three small limits remain honest targets for future work. The automated robot-cyclist test logs one recovered wall hit at `la-grande-roue` when riding straight east into the island support and pavilion collider. Rider and pedestrian meshes use rigid 30-bone GPU skinning without cloth simulation. Vite also prints one non-circular informational notice because `chunkBuffers.ts` has both a static import and a dynamic fallback import.
