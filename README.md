# Montréal in 3D — Ride a BIXI

**Live:** [https://blackpearl006.github.io/Montreal/](https://blackpearl006.github.io/Montreal/)

Open the page and you land on a Montreal BIXI bicycle ready to ride. You pedal across a 3D map that covers 7.2 km by 6.4 km of real Montreal streets, parks, brick triplexes, and waterfront quays with zero API keys.

![McGill University Roddick Gates and autumn Sugar Maples](docs/media/mcgill.jpg)

![Riding Boulevard Saint-Laurent past the Leonard Cohen mural and Schwartz's](docs/media/ride-st-laurent.gif)

---

## What You Can Ride

You ride across 130 streamed city chunks built from Overture Maps roads, parks, and cycling paths. Real Ville de Montréal LOD2 CityGML meshes replace 25,805 flat extrusions with pitched roofs, mansards, dormers, and stepped towers. Each close building uses 2K Poly Haven brick, greystone, limestone, or slate maps. A raycasted interior-mapping window shader adds room depth, curtains, and warm evening lighting.

Four lazy-loaded 2K Poly Haven HDRI maps and five photographed sky domes drive reflections and ambient light across daylight, golden hour, overcast, and blue-hour moods. On desktop browsers, a lazy-loaded post-processing pipeline adds half-resolution N8AO contact ambient occlusion, mood-tuned bloom, and SMAA antialiasing. Phones skip that heavy bundle entirely and render cleanly with crisp shadows and adaptive quality scaling.

Fifty diverse adult pedestrians built from MakeHuman meshes walk between multi-block sidewalk goals. Fifteen extracted 100STYLE motion-capture clips drive their stride. Ground speed locks the gait phase so feet hold firm on concrete slabs. You ride as an adult cyclist in a black turtleneck with an arched piano-black guitar. Gripping hands appear in Handlebars view.

Cars roll with clearcoat metallic paint, panel gaps, Fresnel glass, reactive brake lights, and contact shadows. STM Nova Bus LFS coaches dwell at glazed shelters on arterial avenues, while narrow Old Montréal cobbles remain free of bus traffic. Curb-snapped BIXI stations mirror live GBFS dock counts, and an offline snapshot keeps all 139 stations visible when the network fails.

Organic Sugar Maples and Mount Royal Eastern White Pines use pipe-model branching, 2K foliage sheets, and gentle wind sway. GPU-instanced grass blades and fallen maple leaves carpet the banks of Mount Royal and the Lachine Canal beside Fresnel-rippled water. Eight articulated dog breeds, plump bagel squirrels, iridescent Rock Pigeons, and soaring Ring-billed Gulls fill parks and plazas.

Flip the **Real Montréal** switch (`R`) at any time. Off leaves calm streets, polite French greetings, and smooth pavement. On spawns orange construction cones, potholes that you can hop, and sharp Québécois banter from `fr-CA` voices.

---

## Live Ride Clips

| McGill Roddick Gates | Mount Royal (`Chemin Olmsted`) |
| :---: | :---: |
| ![Riding through McGill Roddick Gates onto the granite campus drive](docs/media/ride-mcgill.gif) | ![Cruising Mount Royal along Chemin Olmsted](docs/media/ride-mount-royal.gif) |
| Riding straight through the open gates onto the granite drive under autumn Sugar Maples. | Climbing and cruising gravel park trails with a live grade badge and skyline views. |

| Old Port and La Grande Roue | Real Montréal Mode on the Plateau |
| :---: | :---: |
| ![Riding toward La Grande Roue across the Old Port plaza](docs/media/ride-old-port.gif) | ![Toggling Real Montréal mode on the Plateau](docs/media/ride-real-montreal.gif) |
| Rolling along the slate west plaza toward the white steel wheel and seawall railing. | Orange cones appear, the bell triggers Québécois banter, and the bike hops potholes. |

---

## Desktop and Phone Gallery

| Boulevard Saint-Laurent | Old Port · La Grande Roue |
| :---: | :---: |
| ![Boulevard Saint-Laurent with Leonard Cohen mural and Schwartz's](docs/media/st-laurent.jpg) | ![La Grande Roue west harbor plaza in daylight](docs/media/grande-roue.jpg) |
| Leonard Cohen mural ("Tower of Song"), brick triplexes, and classic storefronts. | Daylight white steel spokes, continuous seawall coping, and wire-mesh railing. |

| Old Port · Science Centre | Old Montréal · Rue Saint-Paul |
| :---: | :---: |
| ![Montreal Science Centre and Old Port promenade](docs/media/old-port.jpg) | ![Old Montréal cobblestone street and greystone buildings](docs/media/old-montreal.jpg) |
| IMAX®TELUS blue glass, Bonsecours dome, and the Jacques-Cartier Bridge beyond. | Terrain-hugging cobblestones, coursed greystone ashlar, and acorn streetlamps. |

| Lachine Canal | Plateau Mont-Royal |
| :---: | :---: |
| ![Lachine Canal multi-use path, arched bridge, and picnic bank](docs/media/lachine-canal.jpg) | ![Plateau Mont-Royal with murals and STM 747 bus](docs/media/plateau.jpg) |
| Dark asphalt path, gingham picnic blanket, bagel squirrels, and arched footbridge. | Painterly brick murals, STM Nova Bus LFS, St-Viateur Bagel, and glass shelter. |

### iPhone Portrait and Landscape

| Portrait · Grande Roue | Portrait · Plateau | Landscape · Plateau | Landscape · Grande Roue |
| :---: | :---: | :---: | :---: |
| ![iPhone Portrait at La Grande Roue](docs/media/mobile-portrait-grande-roue.jpg) | ![iPhone Portrait on the Plateau](docs/media/mobile-portrait-plateau.jpg) | ![iPhone Landscape on the Plateau](docs/media/mobile-landscape-plateau.jpg) | ![iPhone Landscape at La Grande Roue](docs/media/mobile-landscape-grande-roue.jpg) |

---

## Controls

| Action | Desktop | Mobile and Touch |
| --- | --- | --- |
| Ride and Steer | `W A S D` or Arrow keys | Left thumb `<` `>` · Right thumb `Pedal` |
| Brake / Reverse | `S` or Down Arrow | Down arrow button on right pad |
| Sprint / Bunny-Hop | `Shift` / `Space` | `↑` Hop button |
| Switch BIXI / E-BIXI | `E` | Lightning toggle |
| Cruise Mode | `C` *(steer freely with `A`/`D` or `←`/`→`)* | Cruise toggle |
| Auto-Ride Route | Pick a place on the map (`M`) | Auto-Ride button |
| Real Montréal Mode | `R` *(cones, potholes, and banter)* | `Real Montréal` switch |
| Ring BIXI Bell | `B` | Bell button |
| Switch Camera View | `V` (`1–5` direct views) | View pill |
| Interactive Zone A Map | `M` | Map button |
| Save Postcard PNG | `P` | Camera button |
| Keyboard Shortcuts | `?` | — |

---

## Local Development and Deployment

```bash
npm install
npm run dev        # Start local Vite dev server (http://localhost:5173/)
npm test           # Run Vitest unit, physics, audio, world, and robot-cyclist tests
npm run build      # Typecheck and build production static bundle in dist/
```

GitHub Actions builds and publishes `dist/` automatically to GitHub Pages. This repository also includes a zero-dependency Node static server (`server.mjs`, `npm start`) and a `Dockerfile` that listen on `process.env.PORT || 8080` for containerized deployment on Google Antigravity Apps (Cloud Run).

---

## Engineering Notes

Three companion documents explain the architecture, the commit history, and the workflow that helped a faster model produce strong results.

- [Approach and Architecture](docs/APPROACH.md): design constraints, data pipeline, rendering choices, and verification harness.
- [Evolution from First Commit](docs/EVOLUTION.md): commit-by-commit growth, concrete bugs that verification caught, visual before-and-after frames, and current metrics.
- [Narrowing the Model Gap](docs/MODEL_GAP.md): how single-subsystem isolation, mechanical checks, and reference photos helped Gemini Neon approach frontier coding results.

---

## Contributing and Licensing

Pull requests are welcome! See [CONTRIBUTING.md](CONTRIBUTING.md) for how to add a new Montreal landmark, fine-tune a neighborhood landscape or café, run local QA, and follow our strict **no-copyright** asset policy (`Public Domain`, `CC0`, or `CC BY 2.0–4.0` only).

- **Code License:** [MIT License](LICENSE)
- **Full Third-Party & Photo Attribution Ledger:** [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)

---

## References and Credits

### Open Data and 3D City Models

- **Ville de Montréal — Données ouvertes**: [*Maquette numérique 3D (Bâtiments LOD2 CityGML)*](https://donnees.montreal.ca/) (**CC-BY 4.0**), converted into 106 geometry-only chunks covering 25,805 real buildings with split wall and roof surfaces (`?lod2=0` opts out).
- **Overture Maps Foundation and OpenStreetMap**: [Overture Maps Foundation](https://overturemaps.org/) and [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (**ODbL**) for footprints, heights, roads, cycling lanes, cafés, and parks.
- **BIXI Montréal**: [GBFS live dock availability feed](https://gbfs.velobixi.com/).
- **Société de transport de Montréal (STM)**: [GTFS open data](https://www.stm.info/) for Metro lines and station metadata.
- **Open-Meteo**: [Live Montréal weather API](https://open-meteo.com/) (**CC-BY 4.0**).

### Scanned PBR Textures and 2K HDRI Skies

All scanned diffuse, normal, and roughness maps, 2K mood HDRIs (`public/textures/hdri/`), and photographed upper-hemisphere sky domes (`public/data/boris/sky/`) come from [Poly Haven](https://polyhaven.com/) under **CC0 1.0 Public Domain**:

- **Sky HDRIs and domes**: `kloofendal_48d_partly_cloudy_puresky`, `kloofendal_38d_partly_cloudy_puresky`, and `kloppenheim_07_puresky` by **Greg Zaal and Jarod Guest**; `evening_road_01_puresky` and `overcast_soil_puresky` by **Jarod Guest and Sergej Majboroda**.
- **Roads, sidewalks, and trails**: `asphalt_01` (Charlotte Baglioni and Dario Barresi), `concrete_pavement` (Charlotte Baglioni), `asphalt_02` (Rob Tuytel), `cobblestone_floor_04`, `rocky_trail`, and `concrete_floor_worn_001`.
- **Masonry and roofs**: `red_bricks_04`, `red_brick`, `stone_block_wall`, `rustic_stone_wall_02`, `sandstone_blocks_04`, `roof_slates_03`, and `castle_wall_slates`.
- **Parks, ground, and bark**: `leafy_grass`, `forest_leaves_02`, `park_dirt`, `bark_brown_02`, and `pine_bark`.

### 3D Models, Crowds, and Motion Capture

- [**terminum-labs/boris-bikes**](https://github.com/terminum-labs/boris-bikes) (**MIT License**): ported and adapted for Montréal with zero London assets, covering interior-mapping facade shaders, pipe-model tree growth, lawn breakup, scrolling-wave water, road anti-tiling and ironwork, sky domes, shadow texel snapping, 30-bone pose and cycling IK, first-person gripping hands, baked car decoding, animal lofting, street furniture, and structured credits.
- [**Generic passenger car pack**](https://sketchfab.com/3d-models/20f9af9b8a404d5cb022ac6fe87f21f5) by **Comrade1280** (**CC-BY 4.0**), adapted into clearcoat paint, panel seams, glass, alloy rims, and lamps.
- [**MakeHuman / MPFB2**](https://github.com/makehumancommunity/mpfb2) by the **MakeHuman Community** (**CC0 1.0**): 51 adult human meshes (50 pedestrians plus player and NPC BIXI cyclists) with morph targets, 1024px atlases, and GPU skinning weights.
- [**100STYLE Motion Capture Dataset**](https://www.ianmason.com/100style/) by **Ian Mason, Sebastian Starke, and Taku Komura** (*Real-Time Style Modelling of Human Locomotion*, I3D 2022, **CC-BY 4.0**): 15 extracted BVH locomotion and idle clips calibrated to our 30-bone rig.
- [**majidmanzarpour/threejs-procedural-animals**](https://github.com/majidmanzarpour/threejs-procedural-animals) (**MIT License**): procedural dog sculpting and IK reference.
- [**Parthgit0/mumbai-darshan**](https://github.com/Parthgit0/mumbai-darshan) (**MIT License**): road-following Dijkstra routing and guided Auto-Ride pattern.

### Rendering Libraries and Inspirations

- [**Three.js**](https://threejs.org/) (**MIT License**), [**N8AO**](https://github.com/N8python/n8ao) by **N8python** (**CC0 1.0**), [**yomotsu/camera-controls**](https://github.com/yomotsu/camera-controls) (**MIT License**), and [**OpenCities**](https://github.com/william-wei-zhu/opencities) (**MIT License**).
- **Reference photographs**: [Wikimedia Commons](https://commons.wikimedia.org/) and open public Montréal references (**CC-BY 4.0**).
- **Interactive web city inspirations**: [Virtua.City — Montréal](https://virtua.city/canada/montreal), [ridecambridge.com](https://ridecambridge.com/), [ridearoundsf.com](https://ridearoundsf.com/), [bikenyc.netlify.app](https://bikenyc.netlify.app/), [bangalore-metro.pages.dev](https://bangalore-metro.pages.dev/), and [flyaroundbkk.vercel.app](https://flyaroundbkk.vercel.app/).
