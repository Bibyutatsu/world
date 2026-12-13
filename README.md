# World — Dynamic 3D Scenes

Interactive Three.js multi-world web application with code-split scene loading, adaptive quality presets for laptop and mobile GPUs, atmosphere switching, and 6-DoF aerial exploration.

**Live Site:** https://bibyutatsu.github.io/world/

---

## Worlds Included

| Scene | Region / Theme | Atmospheres | Highlights |
| --- | --- | --- | --- |
| **Hogwarts Castle & Grounds** | Scottish Highlands | Sunny, Dusk, Night, Mist | `256×256` heightmap terrain, triplanar stone & cliff shaders, 1K Poly Haven PBR textures & 4 HDRI skies, Viaduct & Black Lake shoreline, Greenhouses & Hagrid's Hut, up to 3,600 instanced Forbidden Forest conifers, Quidditch flyers, dragons, and Acromantula spiders on collision-free `CatmullRomCurve3` paths |
| **Game of Thrones — Known World** | Westeros & Essos | Astrolabe Sun, Red Comet, Long Night, Narrow Sea | Clockwork astrolabe relief map built from `mapbox/GOT-Inspired-Map` & `Edchy/gotmap` GIS layers, `1024×1024` stepped relief heightmap, 23 landmarks, 155 mountain peaks, 1,943 forest cones, The Wall, 5 sea routes, and Poly Haven PBR/HDRI lighting |
| **Celestial Orrery (Demo)** | Dynamic Scene | — | Lightweight mechanical orbital demo for verifying scene switching and baseline performance |

---

## Controls & Quality Presets

### Aerial Flight Controls
- **Look:** Click & drag (or touch drag)
- **Fly:** `W A S D` or Arrow keys
- **Ascend / Descend:** `Space` / `Shift`
- **Speed:** Mouse wheel scroll
- **Touch Devices:** On-screen directional flight pad and altitude controls

### Render Quality Tiers (`src/core/deviceTier.js`)
- **Auto:** Automatically selects `Laptop Ultra` or `Mobile Fast` from user agent, touch capability, viewport size, CPU cores, and device memory.
- **Laptop Ultra:** Up to `1.5×` DPR, hardware MSAA, `2048px` shadow maps, `3,600` forest instances, `2,600` grass instances, `12` mist layers, `1,600` stars.
- **Mobile Fast:** Up to `1.25×` DPR, shadows disabled for frame rate, `1,400` forest instances, `800` grass instances, `5` mist layers, `550` stars.

---

## Tech Stack & Architecture

- **Frontend:** [Vite](https://vite.dev/) (`^8.4.1`) + [Three.js](https://threejs.org/) (`^0.187.0`)
- **Scene Registry:** `src/scenes/registry.js` lazily imports each world on demand so Vite code-splits scenes and isolates `three` into its own vendor chunk (`vite.config.js`).
- **Asset Pipeline:** Python (`>=3.13`) managed via [`uv`](https://docs.astral.sh/uv/) (`pyproject.toml`) using `numpy`, `pillow`, `scipy`, `trimesh`, and `networkx` to fetch CC0 textures/HDRIs and procedurally generate heightmaps, foliage cards, and `.glb` meshes.
- **Local AI Skills:** `.agents/skills/` contains local Three.js reference skills (`threejs-fundamentals`, `threejs-lighting`, `threejs-shaders`, `threejs-performance`, etc.).

```text
.
├── .github/workflows/deploy.yml   # GitHub Pages build & deploy workflow
├── index.html                     # HUD, atmosphere bar, render tier selector, touch controls
├── vite.config.js                 # Relative base ('./') and Three.js manual chunking
├── pyproject.toml                 # uv Python environment for asset generation
├── public/
│   ├── data/                      # Terrain heightmaps & GoT GIS map JSON/binary data
│   ├── env/                       # 1K HDRI environment maps
│   ├── models/                    # Sculpted .glb meshes (cliff_outcrop, dragon_body, spider_body, etc.)
│   └── textures/                  # 1K PBR albedo, normal, roughness & alpha-card textures
├── scripts/
│   ├── fetch_polyhaven_assets.py  # Downloads CC0 Poly Haven PBR maps & HDRIs for Hogwarts
│   ├── generate_assets.py         # Generates base PBR textures & Scottish Highlands heightmap
│   ├── generate_foliage_and_models.py # Builds .glb models & alpha-tested foliage cards
│   ├── fetch_got_assets.py        # Downloads CC0 Poly Haven PBR maps & HDRI for GoT
│   └── generate_got_world.py      # Compiles GoT GIS layers into 1024×1024 heightmap & JSON
└── src/
    ├── main.js                    # App bootstrap & HUD wiring
    ├── core/
    │   ├── aerialController.js    # 6-DoF flight controller, perimeter clamping & transitions
    │   ├── deviceTier.js          # Auto / Laptop Ultra / Mobile Fast presets
    │   └── sceneManager.js        # Dynamic scene lifecycle, disposal & atmosphere switching
    └── scenes/
        ├── registry.js            # Lazy-loaded scene definitions
        ├── hogwarts/              # Castle, grounds, terrain, creatures & shaders
        ├── gameOfThrones/         # Astrolabe, terrain, landmarks, shaders & scene UI
        └── celestialOrrery/       # Demo orbital scene
```

---

## Local Development

### Prerequisites
- **Node.js** `20+` and **npm**
- **uv** (optional — only needed if regenerating textures, heightmaps, or `.glb` models; prebuilt assets are already committed under `public/`)

### Run Locally
```bash
npm install
npm run dev
```

### Production Build & Preview
```bash
npm run build
npm run preview
```

### Regenerating Assets (Optional)
```bash
# Hogwarts textures, HDRIs, heightmap, foliage cards, and .glb models
uv run scripts/fetch_polyhaven_assets.py
uv run scripts/generate_assets.py
uv run scripts/generate_foliage_and_models.py

# Game of Thrones textures, HDRI, GIS heightmap, and map data
uv run scripts/fetch_got_assets.py
uv run scripts/generate_got_world.py
```

---

## Adding a New Scene

1. Create a folder under `src/scenes/<yourScene>/index.js` exporting the scene builder expected by `src/core/sceneManager.js`.
2. Register the scene in `src/scenes/registry.js` with a dynamic `loader: () => import('./<yourScene>/index.js')` so it is code-split automatically.

---

## Deployment

GitHub Pages is deployed automatically via [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) on every push to `main` (or manually via `workflow_dispatch`):

```bash
gh workflow run deploy.yml
```

---

## Credits & Attribution

- **PBR Textures & HDRIs:** [Poly Haven](https://polyhaven.com/) (CC0)
- **Game of Thrones GIS Layers:** [`mapbox/GOT-Inspired-Map`](https://github.com/mapbox/GOT-Inspired-Map) and [`Edchy/gotmap`](https://github.com/Edchy/gotmap) (CC BY-NC-SA 3.0)
- **Three.js Agent Skills:** [`CloudAI-X/threejs-skills`](https://github.com/CloudAI-X/threejs-skills)
