# Montréal in 3D — Ride a BIXI 🚲

**Live:** [https://blackpearl006.github.io/Montreal/](https://blackpearl006.github.io/Montreal/)

Land straight onto an authentic Montreal BIXI bicycle and ride through **real OpenStreetMap / Overture Maps Montreal** right in your browser — built with Three.js, React, TypeScript, and 100% free open data (zero API keys).

![Montréal in 3D](public/og-montreal.jpg)

---

## Highlights

- **Real Montreal Island Zone A (`7.2 km × 6.4 km`)**: 130 streamed Overture Maps chunks, **37,905** buildings with multi-tier heights & snow-capped roofs, **477** named heritage Montreal cafés & bakeries, **17,182** maples & Mount Royal conifers, **2,884** Plateau exterior staircases, and real elevation terrain up Mount Royal.
- **Lachine Canal Waterfront**: Shimmering turquoise-blue canal waterway, dressed Montreal greystone retaining walls, Écluse Saint-Gabriel lock gates, Passerelle des Seigneurs & Passerelle Wellington arched footbridges, bobbing kayaks & pedal boats, Marché Atwater Art-Deco clock tower, picnic blankets, and Griffintown bistro lights.
- **“La ville aux cent clochers” (Iconic Churches)**: Notre-Dame Basilica twin neo-Gothic towers & rose window, Mary, Queen of the World Cathedral verdigris-copper dome, Christ Church Cathedral Gothic spire, St. Patrick's Basilica, Saint-Jean-Baptiste Church, and Saint Joseph's Oratory.
- **True Montreal Culture & Nightlife**:
  - **28 exceptionally chonky Montreal squirrels** (Eastern Grey & Montreal Black morphs — including **6 legendary Bagel Squirrels** carrying toasted sesame bagels!) across McGill, Dorchester Square, Lachine Canal, Mount Royal, and the Plateau.
  - **AI, Computer Vision & Startup Hubs**: Palais des congrès technicolor rainbow glass facade & "Lipstick Forest" (*ALL IN AI · Computer Vision & Mila · Startupfest*) plus Old Port waterfront festival tents.
  - **Nightlife & Festivals**: Quartier des Spectacles glowing Place des Festivals light arches & concert stage, Boulevard Saint-Laurent ("The Main") & Rue Crescent neon marquees & overhead festoon lights, and Parc Jeanne-Mance Tam-Tams drummers.
  - **Bilingual Québécois street life**: Orange construction cones, live BIXI GBFS dock availability, STM Metro entrances & line polylines (`1 / 2 / 4 / 5`), STM Nova Bus LFS & `BONJOUR` taxis, and real Open-Meteo Montreal weather with a calm 7-minute seasonal drift.
- **5 Camera Views & 6-Screen Responsive HUD**: `Handlebars`, `Behind`, `Orbit`, `Drone`, and `Stroll` views, Apple frosted-glass UI, full iPhone Portrait & Landscape touch controls, keyboard shortcuts (`?`), WCAG 2.2 AA accessibility, procedural Web Audio Montreal soundscape, and instant 1-click Postcard PNG export.

---

## Controls

| Action | Desktop | Mobile / Touch |
| --- | --- | --- |
| Ride / Steer | `W A S D` or Arrow keys | Left thumb `<` `>` · Right thumb `Pedal` |
| Sprint / Hop Pothole | `Shift` / `Space` | `↑` Hop button |
| Switch BIXI / E-BIXI | `E` | ⚡ E-Bike toggle |
| Cruise Mode | `C` | Cruise toggle |
| Ring BIXI Bell | `B` | 🔔 Bell button |
| Switch Camera View | `V` (`Handlebars` / `Behind` / `Orbit` / `Drone` / `Stroll`) | View pill |
| Interactive Zone A Map | `M` | Map button |
| Save Postcard PNG | `P` | Camera button |
| Keyboard Shortcuts | `?` | — |

---

## Local Development

```bash
npm install
npm run dev        # http://localhost:5173/
npm test           # 90 Vitest unit & world-integrity tests
npm run build      # Production static bundle in dist/
```

---

## Open Data Credits

- **3D Buildings, Roads, Cafés & Parks**: [Overture Maps Foundation](https://overturemaps.org/) / OpenStreetMap contributors (ODbL)
- **Live Bike Availability**: [BIXI Montréal GBFS Open Data](https://gbfs.velobixi.com/)
- **Live Weather**: [Open-Meteo](https://open-meteo.com/)
- **STM Metro Network**: Société de transport de Montréal open GTFS data
