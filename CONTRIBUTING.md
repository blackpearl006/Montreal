# Contributing to Montréal in 3D

Pull requests are welcome — whether you want to fine-tune a neighborhood landscape, add a new Montreal landmark or café, improve shaders and physics, or refine the Python open-data pipeline.

---

## 1. Quick Start & Pull Request Workflow

```bash
npm install
npm run dev       # Start local Vite dev server (http://localhost:5173/)
npx tsc --noEmit  # TypeScript check (must be 0 errors)
npm test          # Vitest unit, physics, audio, world & robot-cyclist suite
npm run build     # Production static bundle in dist/
```

1. **Always use a feature branch and open a Pull Request against `main`.** Do not push directly to `main`.
2. **Use clear commit messages** following Conventional Commits (e.g. `feat(landmarks): add St. Viateur Park`, `fix(physics): tighten Esplanade collider`, `docs(credits): add Wikimedia attribution`).
3. **If it can be seen, include a screenshot** (desktop `1440×900` and, for UI/perf changes, mobile `390×844`) in your PR description. You can capture deterministic headless shots with `node scripts/qa/shoot.mjs`.
4. **Keep PRs focused**: one landmark, district fine-tune, shader improvement, or bug fix per PR.

---

## 2. Strict Copyright & Open-Source Licensing Policy

To keep this project 100% open-source and free from copyright or trademark claims:

- **Your code contributions** are published under the [MIT License](LICENSE).
- **Allowed third-party assets only**:
  - **Images, textures, HDRIs, audio, 3D meshes**: `Public Domain (PD)`, `CC0 1.0`, or `CC BY 2.0 / 3.0 / 4.0`.
  - **Code & shaders**: `MIT`, `BSD-2/3-Clause`, `Apache-2.0`, `ISC`, or `CC0`.
  - **Geospatial open data**: `ODbL`, `CC-BY 4.0`, or official municipal/transit open-data licenses (Ville de Montréal, STM, BIXI).
- **Strictly prohibited**:
  - **Never** add copyrighted photos, screenshots from Google Street View / Google Earth / Apple Maps / Mapbox, or assets licensed `CC-BY-NC`, `CC-BY-ND`, or "All Rights Reserved".
  - **Never** embed proprietary commercial brand logos or third-party trademarks onto 3D models (use generic civic signage or authentic public civic names).
- **Attribution in the same PR**: Whenever you add any external photo, texture, model, or dataset, you **must** add its author, license, and source URL to **both**:
  1. [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)
  2. [src/components/creditsData.ts](src/components/creditsData.ts) (displayed in the in-app Credits modal)
- **Keep private things out**: Never commit API keys, `.env` files, or absolute machine paths (e.g. `/Users/<name>/...`). Use environment variables (`MTL_LOD2_ZIP_DIR`, `MTL_RAW_DATA_DIR`, `MTL_100STYLE_DIR`) in Python scripts.

---

## 3. How to Add a New Montreal Landmark

All world coordinates use a flat-earth local meter projection centered on downtown Montreal (`public/chunks/manifest.json`):

```text
ORIGIN_LAT        = 45.5050
ORIGIN_LON        = -73.5680
METERS_PER_DEG_LAT = 111132.0
METERS_PER_DEG_LON = 78018.29013141559   # 111320 * cos(radians(45.5050))

x = (lon - ORIGIN_LON) * METERS_PER_DEG_LON
z = -(lat - ORIGIN_LAT) * METERS_PER_DEG_LAT
```

World bounds are `x ∈ [-3600, 3600]`, `z ∈ [-3600, 2800]`.

**Checklist to add a landmark cleanly:**
1. **Verify exact WGS84 `(lat, lon)`** (via OpenStreetMap / Wikidata) and compute `(x, z)`.
2. **Add a free-license photo** (`Public Domain`, `CC0`, or `CC BY 2.0/3.0/4.0`, resized to `800px` wide JPEG, `<= 85 KB`) at `public/data/landmark-photos/<slug>.jpg` and record its provenance in `THIRD_PARTY_LICENSES.md` and `src/components/creditsData.ts`.
3. **Register metadata & 3D geometry** in `src/world/landmarksCatalog30.ts`:
   - Merge geometries by material so each landmark stays at **`<= 4` draw calls**.
   - Ground onto `sampleTerrainY(x, z)` with a `-2.5 m` foundation skirt so nothing floats on slopes.
   - Add a solid footprint collider to `getColliders()` so cyclists bounce cleanly instead of riding through walls.
   - Add distance culling (`950 m`) in `updateVisibility(camX, camZ)`.
   - Never set `transmission > 0` on `MeshPhysicalMaterial` (it doubles full-scene opaque render passes).
4. **Exclude overlapping generic buildings** by adding the landmark's footprint AABB to **both**:
   - `HERO_EXCLUSION_AABBS` in `src/world/workers/chunkBuffers.ts` (Overture buildings)
   - `EXCLUDE_AABBS` in `scripts/build_lod2_chunks.py` (Ville de Montréal LOD2 chunks; regenerate only the overlapping `public/lod2/*.bin` chunks)
5. **Wire discovery** in `src/world/engine/BuildingPicker.ts` and (optionally) `src/world/data/guidebookData.ts`.

---

## 4. How to Fine-Tune a Landscape, District, or Café

- **District plazas & hero streetscapes** (Esplanade Tranquille, Place des Arts, McGill, Concordia, Place Jacques-Cartier, Grande Roue): edit `src/world/heroDistricts.ts`. Whenever you add a wall, pavilion, or railing, register an oriented collider via `makeOrientedRectCollider(...)` in `getColliders()`.
- **Waterfront & Old Port**: edit `src/world/oldPort.ts` (and keep `sampleOldPortSurfaceY` aligned if changing deck heights).
- **Classic landmarks & Mount Royal**: edit `src/world/landmarks.ts` (keep `sampleKondiaronkDeckY` in `src/world/MontrealWorldEngine.ts` synchronized if adjusting the Kondiaronk ramp or terrace).
- **Quick-jump spots & featured cafés**: add entries to `MONTREAL_SPOTS` or `FEATURED_MONTREAL_CAFES` in `src/world/types.ts` (verify spawn coordinates land on a road/plaza outside building colliders).
- **Terrain, grass, water & roads**: edit `src/world/terrain.ts` and `src/world/roadMaterials.ts`.
- **Street furniture & PBR weathering**: edit `src/world/streetFurniture.ts` and `src/world/pbrWeathering.ts` (use `InstancedMesh` + `computeBoundingSphere()` to keep chunk draw calls flat).

---

## 5. Python Open-Data & Asset Pipeline Conventions

Offline data scripts live in `scripts/` (`build_world_chunks.py`, `build_lod2_chunks.py`, `prepare_data.py`, `fetch_polyhaven_pbr.py`, `assets/`):

- Follow **PEP 8** style and **PEP 257** docstrings with type annotations (`from __future__ import annotations`).
- Keep scripts deterministic, idempotent, and free of hardcoded user paths (use CLI arguments or environment variables with sensible relative defaults).
- Never commit `scripts/__pycache__/` or raw `> 90 MB` archives (GitHub Pages / Git limit).

---

## 6. Performance & Quality Guardrails

Every PR must preserve:
- `npx tsc --noEmit` — **0 errors**
- `npm test` — **100% passing** (including the 1,200-frame `robotCyclist.test.ts` QA ride)
- `npm run build` — **clean build**; `postfx-vendor` and `ColorGradingPass` remain lazy-loaded desktop-only chunks (`0` mobile fetches)
- **Desktop `1440×900`**: `>= 50 fps` steady, `0` console errors
- **Mobile `390×844`**: `>= 50 fps`, `0` console errors, `planarReflectionsActive === false`
- **Node/Vitest SSR safety**: all world modules must safely handle `typeof document === 'undefined'` and `typeof window === 'undefined'`.
