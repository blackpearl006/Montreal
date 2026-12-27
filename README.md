# Montréal in 3D — Ride a BIXI 🚲 *(Ultra-Realistic Montréal v2)*

**Live:** [https://blackpearl006.github.io/Montreal/](https://blackpearl006.github.io/Montreal/)

Land straight onto an authentic Montreal BIXI bicycle and ride through **Ultra-Realistic Montréal v2** — pairing **Poly Haven CC0 scanned PBR surface materials**, **multi-branch Sugar Maples & Mount Royal pines**, **real OpenStreetMap / Overture Maps Montreal**, and an **opt-in experimental Ville de Montréal CityGML LOD2 pipeline (`?lod2=1`)** right in your browser with Three.js, React, TypeScript, and 100% free open data (zero API keys).

![Montréal in 3D](public/og-montreal.jpg)

---

## Highlights — Ultra-Realistic Montréal v2

- **Opt-In Experimental Ville de Montréal Textured LOD2 Pipeline (`?lod2=1`)**: Offline converter (`scripts/build_lod2_chunks.py`) and lazy binary streamer (`src/world/lod2Buildings.ts`) turning *Maquette numérique 3D (Bâtiments LOD2 avec textures)* into `1,898` photographed buildings across `12` central chunks in `public/lod2/`. Excluded from the default GitHub Pages bundle to keep loads fast (~`10 MB`) and street-level facades razor-sharp with procedural Montreal architecture + Poly Haven CC0 PBR maps (2013 aerial-oblique photo slivers can smear at bike eye level).
- **10 Poly Haven Scanned PBR Material Sets (`CC0 1.0`)**: Real diffuse, OpenGL normal, and roughness maps (`public/textures/pbr/`) for Montreal asphalt, Old Montreal cobblestones, Chemin Olmsted crushed limestone, worn concrete sidewalks, leafy park grass, red brick, greystone masonry, maple & pine bark, and heritage slate roofs.
- **“Experience Real Montreal” Toggle (`R`)**: Start in calm, welcoming Montreal mode (friendly greetings, scenic streets, no cones/potholes), or flip **Real Montreal** live at the top to unleash Montreal’s orange construction cones, potholes with bunny-hop physics, and spicy Québécois banter.
- **Real Montreal Island Zone A (`7.2 km × 6.4 km`)**: 130 streamed Overture Maps chunks, **37,905** buildings with multi-tier heights & snow-capped roofs, **477** named heritage Montreal cafés & bakeries, **17,182** maples & Mount Royal conifers, **2,884** Plateau exterior staircases, and exact barycentric elevation terrain up Mount Royal (`Chemin Olmsted` crushed-limestone park trails with smooth mitered bends and zero yellow highway dashes).
- **Zero-Vibration Ride Physics, Cruise Steering & Robot-Cyclist QA**: Ride smoothly with Cruise mode while steering freely with `A`/`D` or `←`/`→` (or touch `<`/`>`), plus a gentle one-time wall bounce-back stop with zero camera vibration, Lachine Canal retaining-wall colliders, rideable arched footbridges, and automated `1,200`-frame (`20s`) robot-cyclist QA across all 6 Montreal neighborhoods (`src/world/__tests__/robotCyclist.test.ts`).
- **Lachine Canal Waterfront**: Re-aligned zero-building sapphire-teal canal waterway, emerald linear park banks, dressed Montreal greystone retaining walls, flush **Écluse Saint-Gabriel** lock gates, **Passerelle des Seigneurs** & **Passerelle Wellington** arched footbridges, bobbing kayaks & pedal boats, relocated **Marché Atwater** Art-Deco clock tower, picnic blankets, and Griffintown bistro lights.
- **“La ville aux cent clochers” & Skyline Crowns**: Notre-Dame Basilica twin neo-Gothic towers & rose window, Mary, Queen of the World Cathedral verdigris-copper dome, Christ Church Cathedral Gothic spire, St. Patrick's Basilica, Saint-Jean-Baptiste Church, Saint Joseph's Oratory, **1000 De La Gauchetière** copper pyramid crown, **Marché Bonsecours** silver ribbed dome, and **Aldred Building** Art-Deco setback tower on Place d'Armes.
- **True Montreal Culture, Wildlife & Nightlife**:
  - **46 instanced chonky Montreal squirrels** (8 draw calls total; Eastern Grey & Montreal Black morphs — including **16 legendary Bagel Squirrels** carrying toasted sesame bagels!) placed cleanly in opening sightlines across Downtown, Lachine Canal, Mount Royal, Murals, and Old Montreal.
  - **10 unoccluded hero murals** (5 lining Boulevard Saint-Laurent right from spawn) plus street-facing chunk mural filtering.
  - **AI, Computer Vision & Startup Hubs**: Palais des congrès technicolor rainbow glass facade & "Lipstick Forest" (*ALL IN AI · Computer Vision & Mila · Startupfest*) plus Old Port waterfront festival tents.
  - **Nightlife & Festivals**: Quartier des Spectacles glowing Place des Festivals light arches & concert stage, Boulevard Saint-Laurent ("The Main") & Rue Crescent neon marquees & overhead festoon lights, and Parc Jeanne-Mance Tam-Tams drummers.
  - **Spatial Soundscape & French Voices**: Spoken `fr-CA`/`fr-FR` greetings via Web Speech API, 3-species stereo birdsong (Chickadee, Robin, Sparrow), playful squirrel chittering (+ bell call-and-response), Lachine Canal water lapping, distant church chimes, warm nightlife groove, live BIXI GBFS docks, STM Metro (`1 / 2 / 4 / 5`), and Open-Meteo weather with a calm 7-minute seasonal drift.
- **5 Camera Views & 6-Screen Responsive HUD**: `Handlebars`, `Behind`, `Orbit`, `Drone`, and `Stroll` views, Apple frosted-glass UI, full iPhone Portrait & Landscape touch controls, keyboard shortcuts (`?`), WCAG 2.2 AA accessibility, and 1-click Postcard PNG export.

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
- **Ville de Montréal — Données ouvertes**: [*Maquette numérique 3D (Bâtiments LOD2)*](https://donnees.montreal.ca/) — **CC-BY 4.0** (`donnees.montreal.ca`; streamed binary LOD2 geometry via `scripts/build_lod2_chunks.py` with procedural Montreal PBR facades)
- **Overture Maps Foundation & OpenStreetMap**: [Overture Maps Foundation](https://overturemaps.org/) & [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (**ODbL**) — 3D building footprints, heights, road/REV cycling network, cafés & parks
- **Live Bike Availability**: [BIXI Montréal GBFS Open Data](https://gbfs.velobixi.com/)
- **STM Metro Network**: [Société de transport de Montréal](https://www.stm.info/) (**GTFS** open data)
- **Live Weather**: [Open-Meteo](https://open-meteo.com/) (**CC-BY 4.0**)

### Scanned PBR Textures & HDRI Skies — Poly Haven (**CC0 1.0**)
All real-world scanned PBR surface sets (`diffuse`, `normal`, `roughness`) plus the 1K HDRI sky (`kloofendal_48d_partly_cloudy_puresky`) are sourced from [Poly Haven](https://polyhaven.com/) under **CC0 1.0 Public Domain**:
- `kloofendal_48d_partly_cloudy_puresky_1k.hdr` by Greg Zaal & Jarod Guest (IBL sky reflections)
- `asphalt_02` (Montreal streets + rain puddle sheen)
- `cobblestone_floor_04` (Old Montreal cobbles)
- `rocky_trail` (Chemin Olmsted crushed limestone)
- `concrete_floor_worn_001` (urban sidewalks)
- `leafy_grass` (Mount Royal & linear parks with macro noise breakup)
- `red_brick` (Plateau & Mile End plexes)
- `rustic_stone_wall_02` (Montreal greystone & canal retaining walls)
- `bark_brown_02` (sugar maples)
- `pine_bark` (Mount Royal conifers)
- `castle_wall_slates` (heritage roofs)

### 3D Models, Crowds & Motion
- [**terminum-labs/boris-bikes**](https://github.com/terminum-labs/boris-bikes) — **MIT License** *(baked vehicle decoder & meshes, MakeHuman GPU-skinned crowd pipeline, poses, and structured credits architecture adapted for right-hand Montreal streets)*
- [**Generic passenger car pack**](https://sketchfab.com/3d-models/20f9af9b8a404d5cb022ac6fe87f21f5) by **Comrade1280** (via boris-bikes baked vehicles) — **CC-BY 4.0** *(saloon, hatchback, and SUV meshes split into paint, glass, trim, and wheels)*
- [**MakeHuman / MPFB2**](https://github.com/makehumancommunity/mpfb2) by the **MakeHuman Community** — **CC0 1.0** *(realistic adult human base meshes, body/face morph targets, and GPU skinning weights)*
- [**100STYLE Locomotion Dataset**](https://www.ianmason.com/100style/) by **Ian Mason, Sebastian Starke, Taku Komura** (*Real-Time Style Modelling of Human Locomotion*, 2022) — **CC-BY 4.0** *(stylized human walking cycles & gait variety)*
- [**majidmanzarpour/threejs-procedural-animals**](https://github.com/majidmanzarpour/threejs-procedural-animals) — **MIT License** *(procedural dog sculpting & IK locomotion reference)*
- [**Parthgit0/mumbai-darshan**](https://github.com/Parthgit0/mumbai-darshan) — **MIT License** *(road-following Dijkstra routing & guided Auto-Ride pattern)*

### Rendering, Controls & Creative Inspirations
- [**Three.js**](https://threejs.org/) — **MIT License** *(WebGL 3D engine & PBR pipeline)*
- [**yomotsu/camera-controls**](https://github.com/yomotsu/camera-controls) — **MIT License** *(SmoothDamp spring-damped camera inertia & transitions)*
- [**OpenCities**](https://github.com/william-wei-zhu/opencities) — **MIT License** *(fast 2D-outline hover picking pattern, gold highlight shell & place card UX)*
- **Montreal Landmark Reference Photographs**: [Wikimedia Commons](https://commons.wikimedia.org/) & open public Montreal references (**CC-BY 4.0**)
- [Virtua.City — Montréal](https://virtua.city/canada/montreal) *(golden-hour/blue-hour mood, seasonal Montreal palette & curated moments inspiration)*
- [ridecambridge.com](https://ridecambridge.com/) — Ride Around Cambridge *(architecture, automated robot-cyclist QA & ultra-realistic v2 inspiration)*
- [ridearoundsf.com](https://ridearoundsf.com/) — Ride Around San Francisco
- [bikenyc.netlify.app](https://bikenyc.netlify.app/) — Bike NYC
- [bangalore-metro.pages.dev](https://bangalore-metro.pages.dev/) — Bangalore Metro 3D
- [flyaroundbkk.vercel.app](https://flyaroundbkk.vercel.app/) — Fly Around Bangkok

### Deploying on Antigravity Apps (Cloud Run)
This repository includes a zero-dependency Node static server (`server.mjs`, `npm start`) and `Dockerfile` listening on `process.env.PORT || 8080`, ready for **Google Antigravity Apps** (`https://antigravity.google/docs/apps/` via Remote Agents: switch `This Computer` → `Remote` and ask it to deploy this repo to Cloud Run) in addition to automatic GitHub Pages static deployment (`dist/`).
