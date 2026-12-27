# Montréal in 3D — Ride a BIXI 🚲

**Live:** [https://blackpearl006.github.io/Montreal/](https://blackpearl006.github.io/Montreal/)

Land straight onto an authentic Montreal BIXI bicycle and ride through a **photorealistic 3D Montréal** — pairing **25,805 real Ville de Montréal LOD2 buildings**, **3D interior-mapping facades & 2K Poly Haven CC0 PBR materials**, **4 mood-matched 2K HDRI skies + N8AO contact shadows**, **50 diverse MakeHuman pedestrians driven by 100STYLE motion capture**, **botanical Sugar Maples & Mount Royal Eastern White Pines**, and **100% free open data** (zero API keys) right in your browser with Three.js, React, and TypeScript.

![Montréal in 3D](public/og-montreal.jpg)

---

## Highlights

- **Real Ville de Montréal LOD2 Architecture (`106` Chunks · `25,805` Buildings)**: Streamed geometry-only CityGML LOD2 roofs, mansards, dormers, and stepped towers (`scripts/build_lod2_chunks.py`, `src/world/lod2Buildings.ts`, default-on with `?lod2=0` opt-out) paired with **3D raycasted interior-mapping windows**, recessed reveals, curtains/blinds, warm dusk/night apartment & storefront lighting, and 2K Poly Haven CC0 brick, greystone, limestone & slate PBR (`src/world/facades/`).
- **Mood-Matched 2K HDRIs, Photographed Sky Domes & Desktop N8AO/Bloom**: 4 lazy-loaded 2K Poly Haven Pure Sky `.hdr` IBL maps (`day`, `golden`, `night`, `overcast`), 5 photographed upper-hemisphere sky domes with Mie horizon haze, rider-focused `2048×2048` texel-snapped shadows, and tier-gated `EffectComposer` (`N8AOPass` contact ambient occlusion → mood-adaptive `UnrealBloomPass` → `SMAAPass` → ACESFilmic `OutputPass`, with crisp direct-render fallback on mobile).
- **Diverse Montreal Cast (`50` Pedestrians), Realistic Adult Rider & 100STYLE Locomotion**: 24 women + 26 men (`1024px` MakeHuman/MPFB2 GPU-skinned meshes with varied ages, ancestries, and winter outerwear; mobile-safe 512px/16-body progressive pool), driven by **15 extracted 100STYLE BVH motion-capture clips** with zero-foot-slip IK. Plus a realistic adult MakeHuman player rider in black turtleneck + arched piano-black acoustic-electric guitar, first-person sculpted gripping hands in Handlebars view, and realistic adult MakeHuman NPC BIXI cyclists.
- **Photorealistic Roads, Automotive Clearcoat Traffic & Authentic Montréal Civic Props**: 2K/1K CC0 asphalt & jointed concrete sidewalks with granite curb reveals, cast-iron manholes & storm grates, muted REV bike lanes & dark weathered Lachine Canal paths, clearcoat metallic cars with panel gaps, reactive brake lights & grounded contact shadows, STM Nova Bus LFS (`80 DU PARC`, `24 SHERBROOKE`, `55 ST-LAURENT`, `747 YUL`) dwelling at glazed STM shelters (`abribus`), modernist STM Metro `édicules`, horizontal/vertical Québec traffic signals with live pedestrian countdowns, and curb-snapped BIXI stations.
- **Organic Botanical Trees, Park Lawns, St. Lawrence Water & Sculpted Wildlife**: Pipe-model Sugar Maples & Mount Royal Eastern White Pines with 2K botanical leaf/needle sheets, tilt normals, backlit translucency & gust wind; 2K park turf with GPU-instanced 3D grass tufts & fallen autumn maple leaves; shoreline-depth St. Lawrence River & Lachine Canal Fresnel ripples; 8 articulated Montréal dog breeds (led by a sculpted Golden Retriever with 4-bone flexible spine & 2-segment leg IK); chonky Eastern Grey & Black Montréal **Bagel Squirrels** with fluffy two-joint tails, iridescent Rock Pigeons, and soaring Ring-billed Gulls.
- **“Experience Real Montreal” Toggle (`R`)**: Start in calm, welcoming Montreal mode (friendly greetings, scenic streets, no cones/potholes), or flip **Real Montreal** live at the top to unleash Montreal’s orange construction cones, potholes with bunny-hop physics, and spicy Québécois banter.
- **Real Montreal Island Zone A (`7.2 km × 6.4 km`)**: 130 streamed Overture Maps chunks, exact barycentric elevation terrain up Mount Royal (`Chemin Olmsted` crushed-limestone park trails), Lachine Canal waterfront (`Écluse Saint-Gabriel`, arched footbridges, `Marché Atwater`), curated Montréal skyline landmarks (*Notre-Dame*, *Mary, Queen of the World*, *McGill Roddick Gates*, *Concordia*, *Biosphère*, *Habitat 67*, *La Grande Roue*, *Place des Arts*, *1000 De La Gauchetière*, *Marché Bonsecours*), **5 camera views**, Apple frosted-glass desktop & mobile HUD with zero overlap, spatial soundscape + `fr-CA` greetings, and automated robot-cyclist QA (`src/world/__tests__/robotCyclist.test.ts`).

---

## Controls

| Action | Desktop | Mobile / Touch |
| --- | --- | --- |
| Ride / Steer | `W A S D` or Arrow keys | Left thumb `<` `>` · Right thumb `Pedal` |
| Sprint / Hop Pothole | `Shift` / `Space` | `↑` Hop button |
| Switch BIXI / E-BIXI | `E` | ⚡ E-Bike toggle |
| Cruise Mode | `C` *(steer freely with `A`/`D` or `←`/`→`)* | Cruise toggle |
| Real Montreal Mode | `R` *(cones, potholes & spicy banter)* | `Real Montreal` switch |
| Ring BIXI Bell | `B` | 🔔 Bell button |
| Switch Camera View | `V` (`1–5` direct views) | View pill |
| Interactive Zone A Map | `M` | Map button |
| Save Postcard PNG | `P` | Camera button |
| Keyboard Shortcuts | `?` | — |

---

## Local Development

```bash
npm install
npm run dev        # http://localhost:5173/
npm test           # Vitest unit, physics, audio, world-integrity & robot-cyclist QA tests
npm run build      # Production static bundle in dist/
```

---

## References, Open Data & Attribution

### Open Data & 3D City Models
- **Ville de Montréal — Données ouvertes**: [*Maquette numérique 3D (Bâtiments LOD2 CityGML)*](https://donnees.montreal.ca/) — **CC-BY 4.0** (`donnees.montreal.ca`; 25,805 real Montréal buildings converted into 106 streamed geometry-only chunks with split `WallSurface`/`RoofSurface` and procedural Montreal PBR + 3D interior-mapping facades; default-on with `?lod2=0` opt-out)
- **Overture Maps Foundation & OpenStreetMap**: [Overture Maps Foundation](https://overturemaps.org/) & [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (**ODbL**) — 3D building footprints, heights, road/REV cycling network, cafés & parks
- **Live Bike Availability**: [BIXI Montréal GBFS Open Data](https://gbfs.velobixi.com/)
- **STM Metro Network**: [Société de transport de Montréal](https://www.stm.info/) (**GTFS** open data)
- **Live Weather**: [Open-Meteo](https://open-meteo.com/) (**CC-BY 4.0**)

### Scanned PBR Textures & 2K HDRI Skies — Poly Haven (**CC0 1.0**)
All real-world scanned PBR surface maps (`diffuse`, `normal`, `roughness`), 2K mood HDRIs (`public/textures/hdri/`), and photographed upper-hemisphere sky domes (`public/data/boris/sky/`) are sourced from [Poly Haven](https://polyhaven.com/) under **CC0 1.0 Public Domain**:
- **2K HDRI Skies & Photographed Sky Domes**:
  - `kloofendal_48d_partly_cloudy_puresky`, `kloofendal_38d_partly_cloudy_puresky` & `kloppenheim_07_puresky` by **Greg Zaal & Jarod Guest**
  - `evening_road_01_puresky` & `overcast_soil_puresky` by **Jarod Guest & Sergej Majboroda**
- **Roads, Sidewalks & Trails (2K/1K)**: `asphalt_01` (Charlotte Baglioni & Dario Barresi), `concrete_pavement` (Charlotte Baglioni), `asphalt_02` (Rob Tuytel), `cobblestone_floor_04`, `rocky_trail`, `concrete_floor_worn_001`
- **Montreal Masonry & Roofs (2K)**: `red_bricks_04`, `red_brick`, `stone_block_wall`, `rustic_stone_wall_02`, `sandstone_blocks_04`, `roof_slates_03`, `castle_wall_slates`
- **Parks, Ground & Bark (2K)**: `leafy_grass`, `forest_leaves_02`, `park_dirt`, `bark_brown_02`, `pine_bark`

### 3D Models, Crowds & Motion
- [**terminum-labs/boris-bikes**](https://github.com/terminum-labs/boris-bikes) — **MIT License** *(ported/adapted for Montréal with zero London data: 3D interior-mapping/relief/lived facade shaders [`src/facade/{shader,relief,lived,layout}.js`], organic pipe-model tree growth & foliage mipmaps [`src/green/{grow,mat,forest}.js`, `tools/green-{paint,bake}`], lawn breakup & scrolling-wave water [`src/ground.js`, `src/green/lawn.js`, `src/road/water.js`], road anti-tiling & manhole/gully relief [`src/road/{shade,stone,decals/covers}.js`], photographed sky domes & shadow texel snapping [`src/sky.js`, `src/light/chunks.js`], 30-bone pose/cycling IK & `hero-grip` first-person hands [`src/people/{pose,crowd}.js`, `src/rider.js`, `src/hero/{skin,wet}.js`, `tools/people/*`], baked `.car.json` decoder/meshes [`src/models/_car.js`, `src/kit.js`], organic animal lofting & shaders [`src/models/{squirrel,pigeon,gull,red_fox}.js`], street-furniture detailing [`src/clutter/*`, `src/models/{street_lamp,traffic_light,bus_stop,litter_bin,bike_stand,park_bench}.js`], and structured credits layout [`src/credits.js`])*
- [**Generic passenger car pack**](https://sketchfab.com/3d-models/20f9af9b8a404d5cb022ac6fe87f21f5) by **Comrade1280** (via boris-bikes baked vehicles) — **CC-BY 4.0** *(saloon, hatchback, and SUV meshes split into clearcoat paint, panel gaps, tinted glass, alloy rims & lamps)*
- [**MakeHuman / MPFB2**](https://github.com/makehumancommunity/mpfb2) by the **MakeHuman Community** — **CC0 1.0** *(51 realistic adult human base meshes — 50 diverse Montreal pedestrians plus player & NPC BIXI cyclists — with body/face morph targets, 1024px atlases, and GPU skinning weights)*
- [**100STYLE Motion Capture Dataset**](https://www.ianmason.com/100style/) by **Ian Mason, Sebastian Starke, Taku Komura** (*Real-Time Style Modelling of Human Locomotion*, I3D 2022) — **CC-BY 4.0** *(15 extracted BVH locomotion & idle clips in `public/data/gaits/100style.json` calibrated to our 30-bone rig with zero-foot-slip IK)*
- [**majidmanzarpour/threejs-procedural-animals**](https://github.com/majidmanzarpour/threejs-procedural-animals) — **MIT License** *(procedural dog sculpting & IK locomotion reference)*
- [**Parthgit0/mumbai-darshan**](https://github.com/Parthgit0/mumbai-darshan) — **MIT License** *(road-following Dijkstra routing & guided Auto-Ride pattern)*

### Rendering, Post-Processing, Controls & Creative Inspirations
- [**Three.js**](https://threejs.org/) — **MIT License** *(WebGL 3D engine, `EffectComposer`, `UnrealBloomPass`, `SMAAPass`, `OutputPass` & PBR pipeline)*
- [**N8AO**](https://github.com/N8python/n8ao) by **N8python** (`n8ao@^2.1.2`) — **CC0 1.0** *(high-tier desktop half-resolution contact ambient occlusion pass)*
- [**yomotsu/camera-controls**](https://github.com/yomotsu/camera-controls) — **MIT License** *(SmoothDamp spring-damped camera inertia & transitions)*
- [**OpenCities**](https://github.com/william-wei-zhu/opencities) — **MIT License** *(fast 2D-outline hover picking pattern, gold highlight shell & place card UX)*
- **Montreal Landmark Reference Photographs**: [Wikimedia Commons](https://commons.wikimedia.org/) & open public Montreal references (**CC-BY 4.0**)
- [Virtua.City — Montréal](https://virtua.city/canada/montreal) *(golden-hour/blue-hour mood, seasonal Montreal palette & curated moments inspiration)*
- [ridecambridge.com](https://ridecambridge.com/) — Ride Around Cambridge *(architecture, automated robot-cyclist QA & photorealistic city inspiration)*
- [ridearoundsf.com](https://ridearoundsf.com/) — Ride Around San Francisco
- [bikenyc.netlify.app](https://bikenyc.netlify.app/) — Bike NYC
- [bangalore-metro.pages.dev](https://bangalore-metro.pages.dev/) — Bangalore Metro 3D
- [flyaroundbkk.vercel.app](https://flyaroundbkk.vercel.app/) — Fly Around Bangkok

### Deploying on Antigravity Apps (Cloud Run)
This repository includes a zero-dependency Node static server (`server.mjs`, `npm start`) and `Dockerfile` listening on `process.env.PORT || 8080`, ready for **Google Antigravity Apps** (`https://antigravity.google/docs/apps/` via Remote Agents: switch `This Computer` → `Remote` and ask it to deploy this repo to Cloud Run) in addition to automatic GitHub Pages static deployment (`dist/`).
