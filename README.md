# Montréal in 3D — Ride a BIXI 🚲

**Live:** [https://blackpearl006.github.io/Montreal/](https://blackpearl006.github.io/Montreal/)

Land straight onto an authentic Montreal BIXI bicycle and ride through **real OpenStreetMap / Overture Maps Montreal** right in your browser — built with Three.js, React, TypeScript, and 100% free open data (zero API keys).

![Montréal in 3D](public/og-montreal.jpg)

---

## Highlights

- **“Experience Real Montreal” Toggle (`R`)**: Start in calm, welcoming Montreal mode (friendly greetings, scenic streets, no cones/potholes), or flip **Real Montreal** live at the top to unleash Montreal’s orange construction cones, potholes with bunny-hop physics, and spicy Québécois banter.
- **Real Montreal Island Zone A (`7.2 km × 6.4 km`)**: 130 streamed Overture Maps chunks, **37,905** buildings with multi-tier heights & snow-capped roofs, **477** named heritage Montreal cafés & bakeries, **17,182** maples & Mount Royal conifers, **2,884** Plateau exterior staircases, and exact barycentric elevation terrain up Mount Royal (`Chemin Olmsted` crushed-limestone park trails with smooth mitered bends and zero yellow highway dashes).
- **Zero-Vibration Ride Physics & Cruise Steering**: Ride smoothly with Cruise mode while steering freely with `A`/`D` or `←`/`→` (or touch `<`/`>`), plus a gentle one-time wall bounce-back stop with zero camera vibration, Lachine Canal retaining-wall colliders, and rideable arched footbridges.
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
npm test           # 112 Vitest unit, physics, audio & world-integrity tests
npm run build      # Production static bundle in dist/
```

---

## References & Open Data Credits

### Open Data
- **3D Buildings, Roads, Cafés & Parks**: [Overture Maps Foundation](https://overturemaps.org/) & [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL)
- **Live Bike Availability**: [BIXI Montréal GBFS Open Data](https://gbfs.velobixi.com/)
- **Live Weather**: [Open-Meteo](https://open-meteo.com/)
- **STM Metro Network**: Société de transport de Montréal open GTFS data

### Creative & Technical Inspirations
- [ridearoundsf.com](https://ridearoundsf.com/) — Ride Around San Francisco
- [bikenyc.netlify.app](https://bikenyc.netlify.app/) — Bike NYC
- [bangalore-metro.pages.dev](https://bangalore-metro.pages.dev/) — Bangalore Metro 3D
- [ridecambridge.com](https://ridecambridge.com/) — Ride Around Cambridge *(architecture & ultra-realistic v2 inspiration)*
- [flyaroundbkk.vercel.app](https://flyaroundbkk.vercel.app/) — Fly Around Bangkok
