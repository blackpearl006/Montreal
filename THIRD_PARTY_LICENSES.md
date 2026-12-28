# Third-Party Licenses & Attribution Ledger

This project is released under the [MIT License](LICENSE). All bundled third-party code, open geospatial datasets, PBR textures, 3D models, motion-capture clips, and reference photographs are used under permissive open licenses (`MIT`, `CC0 1.0`, `Public Domain`, `CC BY 2.0/3.0/4.0`, `ODbL`, or official municipal Open Data). No copyrighted, `CC-BY-NC`, or `CC-BY-ND` assets are included.

Keep this file in sync with [src/components/creditsData.ts](src/components/creditsData.ts) whenever adding or replacing assets.

---

## 1. Open-Source Code & Shaders

| Project | Author / Maintainer | License | Usage / Adaptation |
| --- | --- | --- | --- |
| [Three.js](https://threejs.org/) | Three.js contributors | MIT | Core WebGL2 3D rendering engine |
| [N8AO](https://github.com/N8python/n8ao) | N8python | CC0 1.0 | Desktop half-resolution contact ambient occlusion |
| [terminum-labs/boris-bikes](https://github.com/terminum-labs/boris-bikes) | Boris Bikes contributors | MIT | Ported/adapted shaders & systems for Montréal (zero London assets): interior-mapping facades, pipe-model trees, road anti-tiling & ironwork, photographed sky domes, shadow texel snapping, 30-bone cycling IK & gripping hands, baked car decoder, animal lofting, credits structure |
| [Parthgit0/mumbai-darshan](https://github.com/Parthgit0/mumbai-darshan) | Parthgit0 | MIT | Road-following Dijkstra routing & Auto-Ride navigation pattern |
| [majidmanzarpour/threejs-procedural-animals](https://github.com/majidmanzarpour/threejs-procedural-animals) | Majid Manzarpour | MIT | Procedural dog sculpting & IK reference |
| [OpenCities](https://github.com/william-wei-zhu/opencities) | William Wei Zhu | MIT | Fast extruded-footprint ray picking (`BuildingPicker.ts`) |
| [yomotsu/camera-controls](https://github.com/yomotsu/camera-controls) | yomotsu | MIT | Camera damping & orbit ergonomics reference |

---

## 2. Open Geospatial & Municipal Data

| Dataset | Provider | License | Notes |
| --- | --- | --- | --- |
| [Maquette numérique 3D (Bâtiments LOD2 CityGML)](https://donnees.montreal.ca/) | Ville de Montréal — Données ouvertes | CC-BY 4.0 | 25,805 LOD2 building meshes converted to geometry-only `.bin` chunks |
| [Overture Maps Foundation](https://overturemaps.org/) & [OpenStreetMap](https://www.openstreetmap.org/copyright) | Overture Maps & OSM contributors | ODbL | Building footprints, road & REV cycling network, cafés, trees, parks |
| [BIXI Montréal GBFS](https://gbfs.velobixi.com/) | BIXI Montréal | Open Data | Live & fallback bike dock station locations and availability |
| [STM GTFS](https://www.stm.info/en/about/developers) | Société de transport de Montréal | Open Data | Metro station locations and line metadata |
| [Open-Meteo](https://open-meteo.com/) | Open-Meteo | CC-BY 4.0 | Live Montréal weather conditions |
| [AWS Open Data Terrarium DEM](https://registry.opendata.aws/terrain-tiles/) | Mapzen / AWS Open Data | Public Domain / Open Data | Mount Royal & Island elevation heightfield |

---

## 3. PBR Textures, HDRI Skies, 3D Models & Motion Capture

| Asset Set | Author(s) | License | Source |
| --- | --- | --- | --- |
| 5 Pure Sky 2K HDRIs & photographed sky domes (`kloofendal_48d`, `kloofendal_38d`, `kloppenheim_07`, `evening_road_01`, `overcast_soil`) | Greg Zaal, Jarod Guest, Sergej Majboroda | CC0 1.0 | https://polyhaven.com/hdris |
| Road, sidewalk, masonry, roof, grass & bark PBR scans (`asphalt_01/02`, `concrete_pavement`, `cobblestone_floor_04`, `rocky_trail`, `concrete_floor_worn_001`, `red_bricks_04`, `red_brick`, `stone_block_wall`, `rustic_stone_wall_02`, `sandstone_blocks_04`, `roof_slates_03`, `castle_wall_slates`, `leafy_grass`, `forest_leaves_02`, `park_dirt`, `bark_brown_02`, `pine_bark`) | Charlotte Baglioni, Dario Barresi, Rob Tuytel & Poly Haven artists | CC0 1.0 | https://polyhaven.com/textures |
| MakeHuman / MPFB2 Base Meshes & Rig Weights | MakeHuman Community | CC0 1.0 | https://github.com/makehumancommunity/mpfb2 |
| Generic Passenger Car Pack | Comrade1280 (via boris-bikes baked cars) | CC-BY 4.0 | https://sketchfab.com/3d-models/20f9af9b8a404d5cb022ac6fe87f21f5 |
| 100STYLE Motion Capture Dataset (15 BVH clips) | Ian Mason, Sebastian Starke, Taku Komura (I3D 2022) | CC-BY 4.0 | https://www.ianmason.com/100style/ |

---

## 4. Landmark Reference Photographs (`public/data/landmark-photos/`)

All 30 primary landmark photographs were sourced via the Wikimedia Commons API and verified to be `Public domain`, `CC0`, or `CC BY 2.0 / 3.0 / 4.0` (zero copyrighted, zero `NC`, zero `ND`):

| File | Landmark | License | Author | Source URL |
| --- | --- | --- | --- | --- |
| `notre-dame.jpg` | Notre-Dame Basilica | CC0 | Annie Spratt | https://commons.wikimedia.org/wiki/File:Basilique_Notre_Dame_de_Montr%C3%A9al,_Canada.jpg |
| `marche-bonsecours.jpg` | Marché Bonsecours | Public domain | Daderot | https://commons.wikimedia.org/wiki/File:Bonsecours_Market_-_Montreal,_Canada_-_DSC07015.jpg |
| `grande-roue.jpg` | La Grande Roue de Montréal | CC0 | Wilfredo Rodríguez (Wilfredor) | https://commons.wikimedia.org/wiki/File:La_Grande_Roue_de_Montr%C3%A9al_from_the_Bonsecours_Basin_footbridge.jpg |
| `clock-tower.jpg` | Tour de l'Horloge / Clock Tower | CC0 | Daderot | https://commons.wikimedia.org/wiki/File:Montreal_Clock_Tower_-_Montreal,_Canada_-_DSC07325.jpg |
| `science-imax.jpg` | Montreal Science Centre & IMAX | CC BY 2.0 | Tony Webster | https://commons.wikimedia.org/wiki/File:Centre_des_Sciences_de_Montreal_(14623944070).jpg |
| `place-jc.jpg` | Place Jacques-Cartier & Nelson's Column | CC0 | Stefano Vigorelli | https://commons.wikimedia.org/wiki/File:Place_Jacques_Cartier,_Montr%C3%A9al_CAN(5).jpg |
| `city-hall.jpg` | Montréal City Hall / Hôtel de Ville | Public domain | Daderot | https://commons.wikimedia.org/wiki/File:Montreal_City_Hall_-_Montreal,_Canada_-_DSC07004.jpg |
| `chateau-ramezay.jpg` | Château Ramezay | Public domain | Daderot | https://commons.wikimedia.org/wiki/File:Ch%C3%A2teau_Ramezay_-_Montreal,_Canada_-_DSC07372.jpg |
| `habitat-67.jpg` | Habitat 67 | CC0 | Wilfredo Rodríguez (Wilfredor) | https://commons.wikimedia.org/wiki/File:Habitat_67_seen_across_the_harbour,_Montreal.jpg |
| `biosphere.jpg` | La Biosphère | CC BY 4.0 | Hayden Soloviev | https://commons.wikimedia.org/wiki/File:The_Biosphere_and_Montreal.jpg |
| `place-ville-marie.jpg` | Place Ville Marie & The Ring | CC0 | Emile Séguin (`emileseguin`) | https://commons.wikimedia.org/wiki/File:Place_Ville-Marie_(Unsplash).jpg |
| `1000-dlg.jpg` | 1000 De La Gauchetière | CC0 | CanadianPhotographer | https://commons.wikimedia.org/wiki/File:1000_de_la_Gaucheti%C3%A8re_Vue_A%C3%A9rienne.jpg |
| `sun-life.jpg` | Sun Life Building / Édifice Sun Life | CC BY 2.0 | Guilhem Vellut | https://commons.wikimedia.org/wiki/File:Sun_Life_Building_@_Downtown_@_Montreal_(30300611072).jpg |
| `mary-queen.jpg` | Mary, Queen of the World Cathedral | CC BY 2.0 | Boris Kasimov | https://commons.wikimedia.org/wiki/File:BRK3168_Mary,_Queen_of_the_World_Cathedral_(9825026175).jpg |
| `christ-church.jpg` | Christ Church Cathedral | CC BY 3.0 | Jiaqian AirplaneFan | https://commons.wikimedia.org/wiki/File:The_Anglican_Cathedral_-_panoramio.jpg |
| `st-patricks.jpg` | St. Patrick's Basilica | CC BY 2.0 | Alejandro | https://commons.wikimedia.org/wiki/File:Montr%C3%A9al,_Canada_(29705775781).jpg |
| `palais-congres.jpg` | Palais des congrès de Montréal | CC0 | Jonathan Denney (`jdenney`) | https://commons.wikimedia.org/wiki/File:Palais_des_congr%C3%A8s_de_Montr%C3%A9al,_Montr%C3%A9al,_Canada_(Unsplash).jpg |
| `aldred.jpg` | Aldred Building / Édifice Aldred | CC0 | Wilfredo Rodríguez (Wilfredor) | https://commons.wikimedia.org/wiki/File:Aldred_Building_in_black_and_white,_Montreal.jpg |
| `windsor-station.jpg` | Windsor Station / Gare Windsor | CC BY 2.0 | Guilhem Vellut | https://commons.wikimedia.org/wiki/File:Windsor_Station_@_Montreal_(29774562874).jpg |
| `bell-centre.jpg` | Bell Centre / Centre Bell | CC BY 2.0 | duluoz cats | https://commons.wikimedia.org/wiki/File:Centre_Bell_Montreal.jpg |
| `mount-royal-cross.jpg` | Mount Royal Cross / Croix du mont Royal | CC0 | Z3lvs | https://commons.wikimedia.org/wiki/File:Croix_du_mont_Royal_above_the_trees_at_dusk,_Montreal.jpg |
| `kondiaronk.jpg` | Chalet du Mont-Royal & Kondiaronk Belvedere | CC0 | Pierre-Olivier Bourgeois | https://commons.wikimedia.org/wiki/File:Chalet_du_Mont-Royal,_Montreal,_Canada.jpg |
| `st-joseph-oratory.jpg` | Saint Joseph's Oratory / Oratoire Saint-Joseph | CC0 | MallardTV | https://commons.wikimedia.org/wiki/File:Saint_Joseph%27s_Oratory_of_Mount_Royal_2024.jpg |
| `mcgill.jpg` | McGill University Arts Building & Roddick Gates | CC0 | D. Benjamin Miller | https://commons.wikimedia.org/wiki/File:Roddick_Gates_closed,_McGill_University,_July_17,_2024.jpg |
| `concordia-hall.jpg` | Concordia University Hall, EV & JMSB | Public domain | MTLskyline | https://commons.wikimedia.org/wiki/File:JMSB.jpg |
| `mbam.jpg` | Montreal Museum of Fine Arts (Hornstein Pavilion) | CC BY 4.0 | Acediscovery | https://commons.wikimedia.org/wiki/File:Montreal-Museum-of-Fine-Arts-May-2024.jpg |
| `place-des-arts.jpg` | Place des Arts & Complexe Desjardins | CC0 | D. Benjamin Miller | https://commons.wikimedia.org/wiki/File:Pedestrian_area_and_entrance_to_Complexe_Desjardins,_Aug_31_2022.jpg |
| `jacques-cartier.jpg` | Jacques-Cartier Bridge / Pont Jacques-Cartier | CC0 | Wilfredo Rodríguez (Wilfredor) | https://commons.wikimedia.org/wiki/File:Jacques-Cartier_Bridge_and_eastern_Montreal_in_winter.jpg |
| `farine-five-roses.jpg` | Farine Five Roses Sign & Grain Silo | CC BY 2.0 | abdallahh | https://commons.wikimedia.org/wiki/File:Farine_Five_Roses_Montreal_July_2011.jpg |
| `marche-atwater.jpg` | Marché Atwater / Atwater Market | CC0 | boklm | https://commons.wikimedia.org/wiki/File:Atwater_Market_-_Montreal_-_2017-10_-_48.jpg |

Legacy district reference thumbnails (`clock-tower-beach.jpg`, `concordia.jpg`, `desjardins.jpg`, `old-montreal.jpg`, `old-port-promenade.jpg`) originate from open street-level Montréal photography (Mapillary / CC-BY-SA 4.0) retained for backward compatibility with existing tests.
