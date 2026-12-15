"""Generate Lord of the Rings (Middle-earth, Third Age) heightmap, 2K dual-style
cartographic atlases (Living Relief + Illuminated Parchment), Tengwar Ring texture,
sculpted hero GLB models, and landmark/beacon/quest metadata.

Data attribution:
- Digital Elevation Model: bburns/Arda (ME-DEM by monks, Redrobes, & Pete Lewis)
- Vector GIS Layers: jvangeld/ME-GIS (ME-DEM team: monks, SeerBlue, Redrobes)
- Middle-earth world & lore by J.R.R. Tolkien.
"""

from __future__ import annotations

import json
import math
import struct
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from scipy.ndimage import distance_transform_edt, gaussian_filter, sobel
import trimesh

Image.MAX_IMAGE_PIXELS = None

ROOT = Path(__file__).resolve().parent.parent
CACHE_DIR = ROOT / "scripts" / "cache" / "lotr_gis"
DATA_DIR = ROOT / "public" / "data"
TEX_DIR = ROOT / "public" / "textures" / "lotr"
MODEL_DIR = ROOT / "public" / "models"

DEM_URL = "https://raw.githubusercontent.com/bburns/Arda/main/data/rasters/10k/dem.jpg"
MEGIS_BASE = "https://raw.githubusercontent.com/jvangeld/ME-GIS/master/"
HEADERS = {"User-Agent": "WorldBuilder/1.0"}

# Third Age Middle-earth crop in Arda / ME-GIS UTM Zone 31N meters
UTM_X_MIN = 150_000.0
UTM_X_MAX = 1_850_000.0
UTM_Y_MIN = 70_000.0
UTM_Y_MAX = 1_390_000.0

# World dimensions (isotropic 1:1 aspect ratio with UTM crop: 1700/1320 = 1.2879)
WORLD_W = 412.0
WORLD_H = 320.0
GRID_W = 896
GRID_H = 696
ATLAS_W = 2048
ATLAS_H = 1590

# Source DEM georeference (bburns/Arda/data/rasters/10k/dem.wld)
DEM_WLD_X0 = -900.0
DEM_WLD_Y0 = 2_001_100.0
DEM_WLD_DX = 200.1
DEM_SEA_LEVEL = 17.5


def fetch_cached(rel_name: str, url: str) -> Path:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    path = CACHE_DIR / rel_name
    if not path.exists() or path.stat().st_size < 100:
        print(f"  [fetch] {rel_name}...")
        req = urllib.request.Request(url, headers=HEADERS)
        with urllib.request.urlopen(req, timeout=45) as resp:
            path.write_bytes(resp.read())
    return path


def utm_to_world(ux: float, uy: float) -> tuple[float, float]:
    nx = (ux - UTM_X_MIN) / (UTM_X_MAX - UTM_X_MIN)
    ny = (UTM_Y_MAX - uy) / (UTM_Y_MAX - UTM_Y_MIN)
    return (nx - 0.5) * WORLD_W, (ny - 0.5) * WORLD_H


def utm_to_px(ux: float, uy: float, w: int, h: int) -> tuple[float, float]:
    px = (ux - UTM_X_MIN) / (UTM_X_MAX - UTM_X_MIN) * (w - 1)
    py = (UTM_Y_MAX - uy) / (UTM_Y_MAX - UTM_Y_MIN) * (h - 1)
    return px, py


def world_to_px(wx: float, wz: float, w: int, h: int) -> tuple[float, float]:
    px = (wx / WORLD_W + 0.5) * (w - 1)
    py = (wz / WORLD_H + 0.5) * (h - 1)
    return px, py


def parse_shapefile(layer_name: str) -> list[dict]:
    """Pure-Python ESRI Shapefile (.shp + .dbf) parser supporting Point/PolyLine/Polygon."""
    shp_bytes = fetch_cached(f"{layer_name}.shp", f"{MEGIS_BASE}{layer_name}.shp").read_bytes()
    dbf_bytes = fetch_cached(f"{layer_name}.dbf", f"{MEGIS_BASE}{layer_name}.dbf").read_bytes()

    num_rec, hdr_len, rec_len = struct.unpack("<IHH", dbf_bytes[4:12])
    fields: list[tuple[str, int]] = []
    pos = 32
    while pos < len(dbf_bytes) and dbf_bytes[pos] != 0x0D:
        fname = dbf_bytes[pos : pos + 11].split(b"\x00")[0].decode("latin1")
        flen = dbf_bytes[pos + 16]
        fields.append((fname, flen))
        pos += 32

    records: list[dict] = []
    sp = 100
    for i in range(num_rec):
        off = hdr_len + i * rec_len
        deleted = dbf_bytes[off] == 0x2A
        p = off + 1
        props: dict[str, str] = {}
        for fn, fl in fields:
            props[fn] = dbf_bytes[p : p + fl].decode("latin1", "replace").strip()
            p += fl

        if sp + 8 > len(shp_bytes):
            break
        _, rlen = struct.unpack(">II", shp_bytes[sp : sp + 8])
        content = shp_bytes[sp + 8 : sp + 8 + rlen * 2]
        sp += 8 + rlen * 2
        if deleted or len(content) < 4:
            continue

        stype = struct.unpack("<I", content[:4])[0]
        if stype == 0:
            continue
        elif stype == 1:
            x, y = struct.unpack("<2d", content[4:20])
            records.append({"props": props, "type": "Point", "coords": (x, y)})
        elif stype in (3, 5):
            nparts, npts = struct.unpack("<2I", content[36:44])
            parts = list(struct.unpack(f"<{nparts}I", content[44 : 44 + 4 * nparts]))
            pts_off = 44 + 4 * nparts
            raw_pts = struct.unpack(f"<{npts * 2}d", content[pts_off : pts_off + 16 * npts])
            pts = [(raw_pts[j * 2], raw_pts[j * 2 + 1]) for j in range(npts)]
            rings = []
            for k in range(nparts):
                start = parts[k]
                end = parts[k + 1] if k + 1 < nparts else npts
                if end - start >= 2:
                    rings.append(pts[start:end])
            records.append(
                {
                    "props": props,
                    "type": "PolyLine" if stype == 3 else "Polygon",
                    "rings": rings,
                }
            )
    return records


def ring_signed_area(pts: list[tuple[float, float]]) -> float:
    area = 0.0
    n = len(pts)
    for i in range(n):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % n]
        area += x1 * y2 - x2 * y1
    return 0.5 * area


def load_serif_font(size: int, italic: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = [
        "/System/Library/Fonts/Supplemental/Georgia Italic.ttf" if italic else "/System/Library/Fonts/Supplemental/Georgia.ttf",
        "/System/Library/Fonts/Supplemental/Times New Roman Italic.ttf" if italic else "/System/Library/Fonts/Supplemental/Times New Roman.ttf",
        "/System/Library/Fonts/Palatino.ttc",
        "/System/Library/Fonts/Times.ttc",
    ]
    for c in candidates:
        p = Path(c)
        if p.exists():
            try:
                return ImageFont.truetype(str(p), size=size)
            except OSError:
                continue
    return ImageFont.load_default()


def periodic_fbm(h: int, w: int, octaves: int = 5, base_freq: int = 4, seed: int = 19) -> np.ndarray:
    rng = np.random.default_rng(seed)
    ay = np.linspace(0, 2 * np.pi, h, endpoint=False)
    ax = np.linspace(0, 2 * np.pi, w, endpoint=False)
    yy, xx = np.meshgrid(ay, ax, indexing="ij")
    acc = np.zeros((h, w), dtype=np.float32)
    amp = 1.0
    norm = 0.0
    for o in range(octaves):
        freq = base_freq * (2**o)
        oct_val = np.zeros((h, w), dtype=np.float32)
        for _ in range(5):
            kx = int(rng.integers(1, max(2, freq))) * (-1 if rng.random() < 0.5 else 1)
            ky = int(rng.integers(1, max(2, freq))) * (-1 if rng.random() < 0.5 else 1)
            phase = float(rng.uniform(0, 2 * np.pi))
            oct_val += np.sin(kx * xx + ky * yy + phase)
        acc += (oct_val / 5.0) * amp
        norm += amp
        amp *= 0.5
    acc /= norm
    return ((acc - acc.min()) / (acc.max() - acc.min() + 1e-8)).astype(np.float32)


def height_to_normal(height: np.ndarray, strength: float = 3.6) -> np.ndarray:
    dx = sobel(height, axis=1, mode="nearest") * strength
    dy = sobel(height, axis=0, mode="nearest") * strength
    nx, ny, nz = -dx, dy, np.ones_like(height)
    length = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-8
    rgb = np.stack([nx / length, ny / length, nz / length], axis=-1)
    return np.clip((rgb * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)


def draw_centered_text(
    draw: ImageDraw.ImageDraw,
    x: float,
    y: float,
    text: str,
    font: ImageFont.ImageFont,
    fill: tuple[int, int, int, int],
    shadow: tuple[int, int, int, int] | None = None,
    tracking: int = 0,
) -> None:
    if tracking > 0:
        spaced = (" " * tracking).join(list(text))
    else:
        spaced = text
    bbox = draw.textbbox((0, 0), spaced, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    tx, ty = x - tw * 0.5, y - th * 0.5
    if shadow is not None:
        draw.text((tx + 2, ty + 2), spaced, font=font, fill=shadow)
    draw.text((tx, ty), spaced, font=font, fill=fill)


# ---------------------------------------------------------------------------
# Canonical 24 Landmarks + 7 Gondor Beacons (ME-GIS UTM Coordinates)
# ---------------------------------------------------------------------------
LANDMARK_SPECS = [
    # 10 Hero Interactive Dioramas
    {
        "id": "minas-tirith",
        "name": "Minas Tirith",
        "region": "Gondor",
        "realm": "Kingdom of Gondor",
        "house": "White Tree & Stewards",
        "heroTier": "hero",
        "utm": (1111425.3, 621234.6),
        "sigilColors": ["#e8ecf2", "#1b2434"],
        "sigilIcon": "tree",
        "padRadius": 5.8,
        "lore": "The Seven-Level White City carved against Mount Mindolluin, crowned by the Tower of Ecthelion and the White Tree of Gondor.",
        "mechanism": "Seven concentric white-marble fortress tiers rise to the Citadel prow and White Tree courtyard.",
    },
    {
        "id": "barad-dur",
        "name": "Barad-dûr",
        "region": "Mordor",
        "realm": "Dark Land of Mordor",
        "house": "Sauron the Dark Lord",
        "heroTier": "hero",
        "utm": (1258908.1, 667520.5),
        "sigilColors": ["#ff5a1f", "#140e0d"],
        "sigilIcon": "eye",
        "padRadius": 5.2,
        "lore": "The Dark Tower on the Plateau of Gorgoroth, raised with iron, adamant, and the power of the One Ring.",
        "mechanism": "Obsidian buttress spires frame the blazing Eye of Sauron sweeping endlessly across Mordor.",
    },
    {
        "id": "mount-doom",
        "name": "Mount Doom (Orodruin)",
        "region": "Mordor",
        "realm": "Plateau of Gorgoroth",
        "house": "Cracks of Doom",
        "heroTier": "hero",
        "utm": (1230412.6, 667554.0),
        "sigilColors": ["#ff7a29", "#241310"],
        "sigilIcon": "volcano",
        "padRadius": 5.4,
        "lore": "The fiery volcano in Gorgoroth where Sauron forged the One Ring and where Frodo's Quest ended in the Sammath Naur.",
        "mechanism": "Glowing lava caldera pulses inside volcanic ash slopes beneath rising ember plumes.",
    },
    {
        "id": "hobbiton",
        "name": "The Shire & Hobbiton",
        "region": "Eriador",
        "realm": "The Shire (Westfarthing)",
        "house": "Baggins of Bag End",
        "heroTier": "hero",
        "utm": (515948.0, 1043819.5),
        "sigilColors": ["#e6b84c", "#2d5930"],
        "sigilIcon": "hobbit",
        "padRadius": 4.8,
        "lore": "Sunlit emerald downs beneath The Hill, home to Bag End's round green door, the Party Tree, and the Brandywine.",
        "mechanism": "Terraced hobbit-holes with painted round doors cluster below the golden Party Tree.",
    },
    {
        "id": "rivendell",
        "name": "Rivendell (Imladris)",
        "region": "Eriador",
        "realm": "Hidden Valley of Elrond",
        "house": "House of Elrond Half-elven",
        "heroTier": "hero",
        "utm": (884331.5, 1057786.6),
        "sigilColors": ["#cde4f0", "#223b4a"],
        "sigilIcon": "star",
        "padRadius": 4.6,
        "lore": "The Last Homely House East of the Sea, nestled in a steep waterfall gorge where the Fellowship was forged.",
        "mechanism": "Slender arched Elven bridges and gilded-roof pavilions span the Bruinen canyon.",
    },
    {
        "id": "isengard",
        "name": "Isengard (Orthanc)",
        "region": "Nan Curunír",
        "realm": "Vale of Isengard",
        "house": "Saruman / Ring of Isengard",
        "heroTier": "hero",
        "utm": (805654.8, 816465.3),
        "sigilColors": ["#e5e9ee", "#1a1b1f"],
        "sigilIcon": "tower",
        "padRadius": 5.2,
        "lore": "Ancient Gondorian ring-fortress encircling the impenetrable black four-spired pillar of Orthanc.",
        "mechanism": "Circular stone curtain wall encloses the sculpted Orthanc spire and smoking subterranean caverns.",
    },
    {
        "id": "helms-deep",
        "name": "Helm's Deep (Hornburg)",
        "region": "Rohan",
        "realm": "Westfold / White Mountains",
        "house": "House of Eorl",
        "heroTier": "hero",
        "utm": (802135.3, 751169.6),
        "sigilColors": ["#d9b452", "#26362b"],
        "sigilIcon": "horse",
        "padRadius": 4.8,
        "lore": "Impregnable gorge citadel guarding the Glittering Caves of Aglarond, defended by Théoden and the Rohirrim.",
        "mechanism": "Curved Deeping Wall spans the mountain ravine beneath the great Hornburg keep.",
    },
    {
        "id": "khazad-dum",
        "name": "Khazad-dûm (Moria)",
        "region": "Misty Mountains",
        "realm": "Caradhras & Dimrill Dale",
        "house": "Durin's Folk",
        "heroTier": "hero",
        "utm": (853482.4, 920253.5),
        "sigilColors": ["#9ee5ff", "#1e2736"],
        "sigilIcon": "gate",
        "padRadius": 4.8,
        "lore": "Ancient Dwarven realm beneath Caradhras, entered through the star-lit Ithildin Doors of Durin.",
        "mechanism": "Glowing silver Doors of Durin flank twin Misty Mountain peaks above the Bridge of Khazad-dûm.",
    },
    {
        "id": "lothlorien",
        "name": "Lothlórien (Caras Galadhon)",
        "region": "Rhovanion",
        "realm": "The Golden Wood",
        "house": "Galadriel & Celeborn",
        "heroTier": "hero",
        "utm": (959239.8, 924793.3),
        "sigilColors": ["#f6d06b", "#2f4729"],
        "sigilIcon": "leaf",
        "padRadius": 4.8,
        "lore": "Timeless forest of golden-leafed Mallorn trees along the Silverlode, guarded by the Mirror of Galadriel.",
        "mechanism": "Luminous golden Mallorn pavilions ring the glowing silver basin of Galadriel's Mirror.",
    },
    {
        "id": "argonath",
        "name": "The Argonath & Rauros",
        "region": "Anduin Gorge",
        "realm": "Pillars of the Kings",
        "house": "Isildur & Anárion",
        "heroTier": "hero",
        "utm": (1085257.4, 761931.9),
        "sigilColors": ["#dce2e8", "#2b3742"],
        "sigilIcon": "crown",
        "padRadius": 4.0,
        "lore": "Twin colossal Númenórean king statues guarding Nen Hithoel above the thunderous Falls of Rauros.",
        "mechanism": "Sculpted twin king colossi straddle the Anduin chasm above Tol Brandir island.",
    },
    {
        "id": "erebor",
        "name": "Erebor & Lake-town",
        "region": "Rhovanion",
        "realm": "Lonely Mountain & Long Lake",
        "house": "King Under the Mountain",
        "heroTier": "hero",
        "utm": (1259345.2, 1184847.7),
        "sigilColors": ["#f0c358", "#2d2825"],
        "sigilIcon": "mountain",
        "padRadius": 5.5,
        "lore": "Solitary jagged stronghold reclaimed by Thorin's Company, overlooking rebuilt Dale and stilt-built Esgaroth on Long Lake.",
        "mechanism": "Carved Dwarven Front Gate pierces the Lonely Mountain above the wooden lantern stilts of Esgaroth.",
    },
    # 13 Secondary Iconic Landmarks
    {
        "id": "edoras",
        "name": "Edoras (Meduseld)",
        "region": "Rohan",
        "realm": "Mark of Rohan",
        "house": "King Théoden",
        "heroTier": "landmark",
        "utm": (853993.3, 723854.1),
        "sigilColors": ["#e9c25b", "#304224"],
        "sigilIcon": "horse",
        "padRadius": 4.2,
        "lore": "Wind-swept hill fortress crowned by the Golden Hall of Meduseld overlooking the Snowbourn valley.",
        "mechanism": "Timber palisade rings surround the gleaming golden thatched ridge of Meduseld.",
    },
    {
        "id": "osgiliath",
        "name": "Osgiliath",
        "region": "Gondor",
        "realm": "Great River Anduin",
        "house": "Citadel of the Stars",
        "heroTier": "landmark",
        "utm": (1143409.1, 632658.4),
        "sigilColors": ["#c8cdd4", "#27303b"],
        "sigilIcon": "star",
        "padRadius": 4.0,
        "lore": "Ancient twin-bank capital of Gondor straddling the Anduin, shattered by war between Gondor and Mordor.",
        "mechanism": "Ruined marble bridge arches and dome piers flank the Great River channel.",
    },
    {
        "id": "minas-morgul",
        "name": "Minas Morgul",
        "region": "Ephel Dúath",
        "realm": "Morgul Vale",
        "house": "Witch-king of Angmar",
        "heroTier": "landmark",
        "utm": (1171649.0, 635626.9),
        "sigilColors": ["#7df7a6", "#161d1c"],
        "sigilIcon": "crown",
        "padRadius": 4.0,
        "lore": "Once Minas Ithil, Tower of the Moon, now glowing with corpse-pale emerald light above the stairs of Cirith Ungol.",
        "mechanism": "Twisted pale spires emit eerie spectral green radiance guarding the Morgul pass.",
    },
    {
        "id": "black-gate",
        "name": "The Black Gate (Morannon)",
        "region": "Mordor",
        "realm": "Cirith Gorgor",
        "house": "Mouth of Sauron",
        "heroTier": "landmark",
        "utm": (1174951.2, 718515.4),
        "sigilColors": ["#c4562a", "#171414"],
        "sigilIcon": "gate",
        "padRadius": 4.5,
        "lore": "Iron-ribbed rampart sealing the Pass of Udûn between the Teeth of Mordor, Carchost and Narchost.",
        "mechanism": "Twin spiked Tooth Towers flank the barred iron bastion guarding northern Mordor.",
    },
    {
        "id": "cirith-ungol",
        "name": "Cirith Ungol",
        "region": "Ephel Dúath",
        "realm": "Pass of the Spider",
        "house": "Watchtower of the Pass",
        "heroTier": "landmark",
        "utm": (1186420.9, 642429.3),
        "sigilColors": ["#a2b59f", "#1c181d"],
        "sigilIcon": "tower",
        "padRadius": 3.8,
        "lore": "High jagged watchtower above Torech Ungol where Samwise rescued Frodo along the secret stair into Mordor.",
        "mechanism": "Three-tiered dark basalt watchtower perches directly atop the Shadow Mountains ridge.",
    },
    {
        "id": "weathertop",
        "name": "Weathertop (Amon Sûl)",
        "region": "Eriador",
        "realm": "Weather Hills",
        "house": "Watchtower of Arnor",
        "heroTier": "landmark",
        "utm": (679202.7, 1052590.4),
        "sigilColors": ["#d6c39a", "#302b24"],
        "sigilIcon": "star",
        "padRadius": 3.8,
        "lore": "Ruined circular stone crown atop Amon Sûl beside the Great East Road, where Aragorn fended off the Nazgûl.",
        "mechanism": "Broken ring colonnade crowns the lone grassy summit above the Great East Road.",
    },
    {
        "id": "bree",
        "name": "Bree",
        "region": "Eriador",
        "realm": "Bree-land Crossroads",
        "house": "The Prancing Pony",
        "heroTier": "landmark",
        "utm": (595066.0, 1045094.6),
        "sigilColors": ["#e2a84a", "#3b291a"],
        "sigilIcon": "hobbit",
        "padRadius": 3.8,
        "lore": "Crossroads town of Men and Hobbits where Frodo first met Strider inside The Prancing Pony.",
        "mechanism": "Timbered hedge-wall gate surrounds warm lantern-lit gabled inn buildings.",
    },
    {
        "id": "grey-havens",
        "name": "Grey Havens (Mithlond)",
        "region": "Lindon",
        "realm": "Gulf of Lhûn",
        "house": "Círdan the Shipwright",
        "heroTier": "landmark",
        "utm": (358304.9, 1043882.1),
        "sigilColors": ["#eef5fb", "#24435c"],
        "sigilIcon": "ship",
        "padRadius": 4.2,
        "lore": "Silver Elven port at the mouth of the River Lhûn, from which the White Ships sail into the Uttermost West.",
        "mechanism": "Curved white marble harbour quays and beacon lighthouse shelter moored Swan-ships.",
    },
    {
        "id": "dol-amroth",
        "name": "Dol Amroth",
        "region": "Gondor",
        "realm": "Bay of Belfalas",
        "house": "Prince Imrahil (Swan-Knights)",
        "heroTier": "landmark",
        "utm": (849382.0, 536240.8),
        "sigilColors": ["#9dd2f2", "#1c334a"],
        "sigilIcon": "ship",
        "padRadius": 4.0,
        "lore": "Sea-washed coastal citadel on Belfalas headland famous for its white Sea-ward Tower and Silver Swan banners.",
        "mechanism": "White cliffside citadel and twin harbor seawalls overlook the Bay of Belfalas.",
    },
    {
        "id": "dol-guldur",
        "name": "Dol Guldur",
        "region": "Mirkwood",
        "realm": "Hill of Sorcery",
        "house": "The Necromancer",
        "heroTier": "landmark",
        "utm": (1085808.3, 929870.6),
        "sigilColors": ["#b85838", "#1d181a"],
        "sigilIcon": "eye",
        "padRadius": 4.0,
        "lore": "Dark ruined fortress atop Amon Lanc in southern Mirkwood where Sauron lingered as the Necromancer.",
        "mechanism": "Jagged ruined obsidian arches rise from dark pines beneath smoldering shadow.",
    },
    {
        "id": "thranduils-halls",
        "name": "Thranduil's Halls",
        "region": "Mirkwood",
        "realm": "Woodland Realm",
        "house": "King Thranduil",
        "heroTier": "landmark",
        "utm": (1224650.9, 1148524.1),
        "sigilColors": ["#d4b35d", "#1d3826"],
        "sigilIcon": "leaf",
        "padRadius": 4.0,
        "lore": "Great cavern-palace beneath the beech and pine hills of northern Mirkwood along the Forest River.",
        "mechanism": "Carved woodland stone bridge leads into arched Elven cavern portals.",
    },
    {
        "id": "mount-gundabad",
        "name": "Mount Gundabad",
        "region": "Misty Mountains",
        "realm": "Northern Fastness",
        "house": "Wake of Durin / Goblin Stronghold",
        "heroTier": "landmark",
        "utm": (939377.1, 1254681.2),
        "sigilColors": ["#b7c6d4", "#24272c"],
        "sigilIcon": "mountain",
        "padRadius": 4.5,
        "lore": "Triple-peaked northern fortress where Durin the Deathless awoke, later an Orc bastion at the junction of the Misty and Grey Mountains.",
        "mechanism": "Triple iron-crowned snow peaks brood over carved dark subterranean gates.",
    },
    {
        "id": "carn-dum",
        "name": "Carn Dûm",
        "region": "Angmar",
        "realm": "Mountains of Angmar",
        "house": "Witch-king's Citadel",
        "heroTier": "landmark",
        "utm": (730705.5, 1314154.7),
        "sigilColors": ["#a39bd4", "#1b1826"],
        "sigilIcon": "crown",
        "padRadius": 4.0,
        "lore": "Frozen northern fortress of the Witch-king in the Mountains of Angmar overlooking the fall of Arnor.",
        "mechanism": "Ice-rimmed basalt spires rise atop the northern ridge of Angmar.",
    },
    {
        "id": "umbar",
        "name": "Haven of Umbar",
        "region": "Harad",
        "realm": "Bay of Umbar",
        "house": "Corsairs of Umbar",
        "heroTier": "landmark",
        "utm": (987583.6, 119326.8),
        "sigilColors": ["#d6863c", "#2a1b14"],
        "sigilIcon": "ship",
        "padRadius": 4.0,
        "lore": "Fortified southern sea-citadel and Corsair anchorage along the Sunlands coast.",
        "mechanism": "Sandstone crescent breakwaters and fortified harbor beacon guard the southern sea.",
    },
]

# All 7 canonical Beacons of Gondor (East -> West ignition chain from ME-GIS)
GONDOR_BEACONS = [
    ("Amon Dîn", (1116640.2, 641009.1)),
    ("Eilenach", (1100371.0, 644706.6)),
    ("Nardol", (1078879.1, 654112.2)),
    ("Erelas", (1060576.3, 660767.8)),
    ("Min-Rimmon", (1042828.1, 666499.0)),
    ("Calenhad", (1019533.6, 676609.4)),
    ("Halifirien", (1002709.8, 679105.3)),
]

# Canonical Quest Routes (UTM waypoints tracing exact ME-GIS geography)
QUEST_SPECS = [
    {
        "id": "fellowship",
        "name": "The Fellowship & Ring-bearers",
        "color": "#ff8b2b",
        "utmPoints": [
            (515948, 1043820),  # Hobbiton / Bag End
            (558000, 1042000),  # Brandywine Bridge
            (595066, 1045095),  # Bree
            (679203, 1052590),  # Weathertop
            (827600, 1060300),  # Trollshaws
            (884331, 1057787),  # Rivendell
            (844000, 965000),   # Hollin / Eregion
            (853482, 920253),   # Khazad-dum (Moria)
            (959240, 924793),   # Caras Galadhon (Lothlorien)
            (1035000, 845000),  # Anduin River journey
            (1085257, 761932),  # Argonath / Amon Hen
            (1138789, 759159),  # Dead Marshes
            (1174951, 718515),  # Morannon (Black Gate)
            (1152000, 676000),  # Crossroads / Ithilien
            (1171649, 635627),  # Minas Morgul
            (1186421, 642429),  # Cirith Ungol
            (1230413, 667554),  # Mount Doom
        ],
    },
    {
        "id": "aragorn",
        "name": "Aragorn & The Three Hunters",
        "color": "#5ad2ff",
        "utmPoints": [
            (1085257, 761932),  # Amon Hen
            (960000, 775000),   # Plains of Rohan
            (889434, 832120),   # Fangorn Border
            (853993, 723854),   # Edoras
            (802135, 751170),   # Helm's Deep
            (880330, 678958),   # Dunharrow / Stone of Erech
            (1065860, 529715),  # Pelargir (Corsair Fleet)
            (1111425, 621235),  # Minas Tirith (Pelennor Fields)
            (1143409, 632658),  # Osgiliath
            (1174951, 718515),  # Black Gate (Last Stand)
        ],
    },
    {
        "id": "thorin",
        "name": "Thorin & Bilbo (The Hobbit)",
        "color": "#f6c952",
        "utmPoints": [
            (515948, 1043820),  # Hobbiton
            (595066, 1045095),  # Bree
            (679203, 1052590),  # Weathertop
            (884331, 1057787),  # Rivendell
            (1007034, 1096527), # Goblin Gate / High Pass
            (1055000, 1110000), # Carrock / Anduin Vale
            (1140000, 1135000), # Mirkwood Elf-path
            (1224651, 1148524), # Thranduil's Halls
            (1267470, 1127114), # Esgaroth (Lake-town)
            (1250649, 1179029), # Dale
            (1259345, 1184848), # Erebor (Lonely Mountain)
        ],
    },
]


def draw_poly_list(
    draw: ImageDraw.ImageDraw,
    records: list[dict],
    w: int,
    h: int,
    fill: int | tuple,
    outline: int | tuple | None = None,
    width: int = 1,
    hole_fill: int | tuple | None = None,
) -> None:
    for rec in records:
        if rec["type"] != "Polygon":
            continue
        rings = rec["rings"]
        if not rings:
            continue
        # Outer ring first, interior holes in opposite winding or secondary rings if hole_fill provided
        for r_idx, ring in enumerate(rings):
            if len(ring) < 3:
                continue
            pts = [utm_to_px(x, y, w, h) for x, y in ring]
            c = fill
            if r_idx > 0 and hole_fill is not None and ring_signed_area(ring) < 0:
                c = hole_fill
            draw.polygon(pts, fill=c, outline=outline if r_idx == 0 else None)
            if outline is not None and width > 1 and r_idx == 0:
                draw.line(pts + [pts[0]], fill=outline, width=width)


def draw_line_list(
    draw: ImageDraw.ImageDraw,
    records: list[dict],
    w: int,
    h: int,
    fill: int | tuple,
    width: int = 2,
    filter_fn=None,
) -> None:
    for rec in records:
        if rec["type"] != "PolyLine":
            continue
        if filter_fn is not None and not filter_fn(rec["props"]):
            continue
        for ring in rec["rings"]:
            if len(ring) < 2:
                continue
            pts = [utm_to_px(x, y, w, h) for x, y in ring]
            draw.line(pts, fill=fill, width=width, joint="curve")


def build_dem_crop() -> np.ndarray:
    """Load Arda 10K DEM and resample exact Third Age UTM crop into ATLAS_W x ATLAS_H float32 [0..255]."""
    dem_path = fetch_cached("arda_dem_10k.jpg", DEM_URL)
    img = Image.open(dem_path).convert("L")

    col0 = (UTM_X_MIN - DEM_WLD_X0) / DEM_WLD_DX
    col1 = (UTM_X_MAX - DEM_WLD_X0) / DEM_WLD_DX
    row0 = (DEM_WLD_Y0 - UTM_Y_MAX) / DEM_WLD_DX
    row1 = (DEM_WLD_Y0 - UTM_Y_MIN) / DEM_WLD_DX

    cropped = img.crop((int(round(col0)), int(round(row0)), int(round(col1)), int(round(row1))))
    resized = cropped.resize((ATLAS_W, ATLAS_H), Image.Resampling.BICUBIC)
    return np.array(resized, dtype=np.float32)


def build_world_maps(layers: dict[str, list[dict]], dem_atlas: np.ndarray):
    """Build 896x696 Float32 heightmap + 2K Living Relief & Parchment atlases + Normal map."""
    # 1. Rasterize GIS masks at ATLAS resolution (2048 x 1590)
    lake_img = Image.new("L", (ATLAS_W, ATLAS_H), 0)
    draw_poly_list(ImageDraw.Draw(lake_img), layers["Lakes"], ATLAS_W, ATLAS_H, 255, hole_fill=0)
    lake_mask = np.array(lake_img, dtype=np.float32) > 127

    river_major_img = Image.new("L", (ATLAS_W, ATLAS_H), 0)
    river_minor_img = Image.new("L", (ATLAS_W, ATLAS_H), 0)
    draw_line_list(
        ImageDraw.Draw(river_major_img),
        layers["Rivers"],
        ATLAS_W,
        ATLAS_H,
        255,
        width=5,
        filter_fn=lambda p: p.get("ORIGIN", "") == "" or "river" in p.get("TYPE", "").lower(),
    )
    draw_line_list(
        ImageDraw.Draw(river_minor_img),
        layers["Rivers"],
        ATLAS_W,
        ATLAS_H,
        255,
        width=2,
        filter_fn=lambda p: p.get("ORIGIN", "") != "" and "river" not in p.get("TYPE", "").lower(),
    )
    river_major = np.array(river_major_img, dtype=np.float32) > 90
    river_minor = np.array(river_minor_img, dtype=np.float32) > 90

    forest_img = Image.new("L", (ATLAS_W, ATLAS_H), 0)
    draw_poly_list(ImageDraw.Draw(forest_img), layers["Forests"], ATLAS_W, ATLAS_H, 255, hole_fill=0)
    forest_mask = np.array(forest_img, dtype=np.float32) > 127

    wetland_img = Image.new("L", (ATLAS_W, ATLAS_H), 0)
    draw_poly_list(ImageDraw.Draw(wetland_img), layers["Wetlands02"], ATLAS_W, ATLAS_H, 255)
    wetland_mask = np.array(wetland_img, dtype=np.float32) > 127

    vulcan_img = Image.new("L", (ATLAS_W, ATLAS_H), 0)
    draw_poly_list(ImageDraw.Draw(vulcan_img), layers["Vulcanism"], ATLAS_W, ATLAS_H, 255)
    vulcan_mask = np.array(vulcan_img, dtype=np.float32) > 127

    road_img = Image.new("L", (ATLAS_W, ATLAS_H), 0)
    draw_line_list(
        ImageDraw.Draw(road_img),
        layers["Roads"],
        ATLAS_W,
        ATLAS_H,
        255,
        width=4,
        filter_fn=lambda p: p.get("ORIGIN", "") == "" or p.get("TYPE", "") == "PRIMARY",
    )
    road_sec_img = Image.new("L", (ATLAS_W, ATLAS_H), 0)
    draw_line_list(ImageDraw.Draw(road_sec_img), layers["Roads"], ATLAS_W, ATLAS_H, 255, width=2)
    road_primary = np.array(road_img, dtype=np.float32) > 90
    road_secondary = (np.array(road_sec_img, dtype=np.float32) > 90) & (~road_primary)

    coast_img = Image.new("L", (ATLAS_W, ATLAS_H), 0)
    draw_line_list(ImageDraw.Draw(coast_img), layers["Coastline2"], ATLAS_W, ATLAS_H, 255, width=3)
    coast_mask = np.array(coast_img, dtype=np.float32) > 80

    # 2. Construct physical 3D relief heightfield at ATLAS resolution
    dem_smooth = gaussian_filter(dem_atlas, sigma=0.75)
    is_ocean = dem_smooth <= DEM_SEA_LEVEL
    land_mask = (~is_ocean) & (~lake_mask)

    # Ocean bathymetry (-2.6 .. -0.05) vs Land relief (0.18 .. 24.5)
    ocean_h = -((DEM_SEA_LEVEL - np.clip(dem_smooth, 0.0, DEM_SEA_LEVEL)) / DEM_SEA_LEVEL) * 2.5 - 0.06
    land_norm = np.clip((dem_smooth - DEM_SEA_LEVEL) / (255.0 - DEM_SEA_LEVEL), 0.0, 1.0)
    land_h = (land_norm**1.16) * 25.0 + 0.24

    height_2k = np.where(is_ocean, ocean_h, land_h).astype(np.float32)

    # Carve lakes gently (Sea of Rhun below 0 so Great Water reflects, highland lakes slightly recessed)
    height_2k = np.where(lake_mask & (dem_smooth < 28.0), -0.45, height_2k)
    height_2k = np.where(lake_mask & (dem_smooth >= 28.0), np.maximum(0.08, height_2k - 0.55), height_2k)

    # Carve major river valleys (Anduin, Brandywine, Greyflood) subtly into terrain
    river_carve = gaussian_filter(river_major.astype(np.float32), sigma=1.1)
    height_2k = np.where(land_mask, height_2k - river_carve * 0.42, height_2k)

    # Gentle foundation pad smoothing around landmark centers so citadels sit flush
    py_grid, px_grid = np.mgrid[0:ATLAS_H, 0:ATLAS_W].astype(np.float32)
    for lm in LANDMARK_SPECS:
        if lm["id"] in ("mount-doom", "mount-gundabad", "erebor", "cirith-ungol"):
            # Keep peak landmarks perched high on their natural mountain!
            continue
        lx, ly = utm_to_px(lm["utm"][0], lm["utm"][1], ATLAS_W, ATLAS_H)
        pr_px = lm["padRadius"] * (ATLAS_W / WORLD_W)
        dist = np.hypot(px_grid - lx, py_grid - ly)
        w_pad = np.clip(1.0 - dist / (pr_px * 1.65), 0.0, 1.0)
        w_pad = w_pad * w_pad * (3.0 - 2.0 * w_pad)
        cx_i = int(np.clip(round(lx), 0, ATLAS_W - 1))
        cy_i = int(np.clip(round(ly), 0, ATLAS_H - 1))
        target_h = max(0.32, float(height_2k[cy_i, cx_i]))
        height_2k = height_2k * (1.0 - w_pad * 0.82) + target_h * (w_pad * 0.82)

    # Coordinate fields in UTM for regional biome tinting
    ux_lin = np.linspace(UTM_X_MIN, UTM_X_MAX, ATLAS_W, dtype=np.float32)
    uy_lin = np.linspace(UTM_Y_MAX, UTM_Y_MIN, ATLAS_H, dtype=np.float32)
    uy_grid, ux_grid = np.meshgrid(uy_lin, ux_lin, indexing="ij")

    # 3. Build 2K Living Relief Atlas (Albedo)
    fbm_large = periodic_fbm(ATLAS_H, ATLAS_W, octaves=4, base_freq=5, seed=11)
    fbm_fine = periodic_fbm(ATLAS_H, ATLAS_W, octaves=5, base_freq=18, seed=42)

    # Base biome palette across elevation & regions
    rgb = np.zeros((ATLAS_H, ATLAS_W, 3), dtype=np.float32)
    # Seafloor silt under transparent water
    sea_col = np.array([22.0, 56.0, 68.0], dtype=np.float32)
    rgb[:] = sea_col

    # Lowland grasslands / Eriador olive-sage
    low_grass = np.array([106.0, 128.0, 74.0], dtype=np.float32)
    rich_meadow = np.array([82.0, 118.0, 60.0], dtype=np.float32)
    dry_steppe = np.array([154.0, 144.0, 96.0], dtype=np.float32)
    rock_slate = np.array([118.0, 114.0, 108.0], dtype=np.float32)
    snow_cap = np.array([232.0, 236.0, 244.0], dtype=np.float32)

    t_patch = np.clip(fbm_large * 0.65 + fbm_fine * 0.35, 0.0, 1.0)[..., None]
    land_rgb = low_grass * (1.0 - t_patch) + rich_meadow * t_patch

    # Regional biomes:
    # - The Shire (lush emerald green)
    d_shire = np.hypot((ux_grid - 516_000) / 115_000, (uy_grid - 1_035_000) / 85_000)
    w_shire = np.clip(1.0 - d_shire, 0.0, 1.0)[..., None] ** 1.4
    land_rgb = land_rgb * (1.0 - w_shire * 0.72) + np.array([76.0, 134.0, 58.0]) * (w_shire * 0.72)

    # - Rohan / Calenardhon (warm golden-green horse-steppe)
    d_rohan = np.hypot((ux_grid - 890_000) / 170_000, (uy_grid - 760_000) / 100_000)
    w_rohan = np.clip(1.0 - d_rohan, 0.0, 1.0)[..., None] ** 1.4
    land_rgb = land_rgb * (1.0 - w_rohan * 0.78) + np.array([148.0, 142.0, 82.0]) * (w_rohan * 0.78)

    # - Gondor (warm pale limestone & olive fields)
    d_gondor = np.hypot((ux_grid - 980_000) / 210_000, (uy_grid - 575_000) / 95_000)
    w_gondor = np.clip(1.0 - d_gondor, 0.0, 1.0)[..., None] ** 1.4
    land_rgb = land_rgb * (1.0 - w_gondor * 0.55) + np.array([154.0, 152.0, 128.0]) * (w_gondor * 0.55)

    # - Umbar / Harad / Khand (warm sun-baked desert ochre)
    w_south = np.clip((450_000 - uy_grid) / 290_000, 0.0, 1.0)[..., None]
    land_rgb = land_rgb * (1.0 - w_south * 0.75) + np.array([176.0, 146.0, 96.0]) * (w_south * 0.75)

    # - Rhun & Brown Lands (arid amber ochre)
    w_east = np.clip((ux_grid - 1_260_000) / 420_000, 0.0, 1.0)[..., None]
    land_rgb = land_rgb * (1.0 - w_east * 0.52) + dry_steppe * (w_east * 0.52)

    # - Mordor & Gorgoroth (charcoal basalt ash + glowing volcanic fissures)
    d_mordor = np.hypot((ux_grid - 1_285_000) / 155_000, (uy_grid - 625_000) / 105_000)
    w_mordor = np.clip(1.0 - d_mordor, 0.0, 1.0)[..., None] ** 1.15
    ash_col = np.array([56.0, 50.0, 48.0], dtype=np.float32) * (0.78 + 0.35 * fbm_fine[..., None])
    land_rgb = land_rgb * (1.0 - w_mordor * 0.92) + ash_col * (w_mordor * 0.92)

    # - Forests & Lothlorien Gold
    f_alpha = forest_mask[..., None].astype(np.float32)
    mirk_w = np.clip(1.0 - np.hypot((ux_grid - 1_140_000) / 160_000, (uy_grid - 1_050_000) / 190_000), 0.0, 1.0)[..., None]
    lorien_w = np.clip(1.0 - np.hypot((ux_grid - 958_000) / 55_000, (uy_grid - 925_000) / 55_000), 0.0, 1.0)[..., None]
    forest_col = np.array([48.0, 74.0, 42.0]) * (1.0 - mirk_w * 0.6) + np.array([28.0, 44.0, 34.0]) * (mirk_w * 0.6)
    forest_col = forest_col * (1.0 - lorien_w * 0.85) + np.array([186.0, 148.0, 56.0]) * (lorien_w * 0.85)
    land_rgb = land_rgb * (1.0 - f_alpha * 0.68) + forest_col * (f_alpha * 0.68)

    # - Wetlands (Dead Marshes / Nindalf / Midgewater)
    w_wet = wetland_mask[..., None].astype(np.float32)
    land_rgb = land_rgb * (1.0 - w_wet * 0.65) + np.array([72.0, 82.0, 62.0]) * (w_wet * 0.65)

    # - Elevation rock & snow caps + hillshade relief
    rock_t = np.clip((dem_smooth - 72.0) / 68.0, 0.0, 1.0)[..., None]
    snow_t = np.clip((dem_smooth - 142.0) / 54.0, 0.0, 1.0)[..., None]
    # Suppress snow on Mordor volcanic ridges
    snow_t = snow_t * (1.0 - w_mordor * 0.92)
    land_rgb = land_rgb * (1.0 - rock_t * 0.78) + rock_slate * (rock_t * 0.78)
    land_rgb = land_rgb * (1.0 - snow_t * 0.88) + snow_cap * (snow_t * 0.88)

    # - Vulcanism / Orodruin glowing lava cracks
    v_alpha = vulcan_mask[..., None].astype(np.float32)
    land_rgb = land_rgb * (1.0 - v_alpha * 0.75) + np.array([196.0, 74.0, 26.0]) * (v_alpha * 0.75)

    # - Subtle NW directional hillshade baked softly into atlas
    sx = sobel(dem_smooth, axis=1) * 0.24
    sy = sobel(dem_smooth, axis=0) * 0.24
    shade = np.clip(1.0 + (-sx - sy) * 0.018, 0.66, 1.24)[..., None]
    land_rgb *= shade

    # Composite land over coastal bathymetry
    shore_sand = np.array([164.0, 150.0, 118.0], dtype=np.float32)
    shore_band = coast_mask[..., None].astype(np.float32) * 0.45
    land_rgb = land_rgb * (1.0 - shore_band) + shore_sand * shore_band

    rgb = np.where(land_mask[..., None], land_rgb, sea_col)

    # Inland lakes & rivers painted crisp blue-teal
    river_col = np.array([42.0, 98.0, 126.0], dtype=np.float32)
    rgb = np.where(lake_mask[..., None], np.array([28.0, 78.0, 104.0]), rgb)
    rgb = np.where(river_minor[..., None] & land_mask[..., None], rgb * 0.45 + river_col * 0.55, rgb)
    rgb = np.where(river_major[..., None] & land_mask[..., None], river_col, rgb)

    # Roads
    road_col = np.array([176.0, 152.0, 112.0], dtype=np.float32)
    rgb = np.where(road_secondary[..., None] & land_mask[..., None], rgb * 0.5 + road_col * 0.5, rgb)
    rgb = np.where(road_primary[..., None] & land_mask[..., None], road_col, rgb)

    living_img = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8), mode="RGB")

    # 4. Build 2K Illuminated Tolkien Parchment Atlas
    vellum_base = np.zeros((ATLAS_H, ATLAS_W, 3), dtype=np.float32)
    vellum_light = np.array([228.0, 208.0, 168.0], dtype=np.float32)
    vellum_dark = np.array([196.0, 168.0, 124.0], dtype=np.float32)
    v_noise = np.clip(fbm_large * 0.7 + fbm_fine * 0.3, 0.0, 1.0)[..., None]
    vellum_base[:] = vellum_light * (1.0 - v_noise) + vellum_dark * v_noise

    # Ocean ripple crosshatch / subtle darker tea wash on water
    dist_coast = distance_transform_edt(~land_mask)
    ripple = (np.sin(dist_coast * 0.45) * 0.5 + 0.5) * np.exp(-dist_coast * 0.032)
    ocean_vellum = np.array([186.0, 168.0, 134.0], dtype=np.float32) - ripple[..., None] * 26.0
    p_rgb = np.where(land_mask[..., None], vellum_base, ocean_vellum)

    # Ink mountain hachures & hillshade
    m_ink = np.clip((np.abs(sx) + np.abs(sy)) * 0.045, 0.0, 0.65)[..., None]
    ink_col = np.array([62.0, 40.0, 22.0], dtype=np.float32)
    p_rgb = p_rgb * (1.0 - m_ink) + ink_col * m_ink

    # Forest stipple wash, dark Mordor ink, rivers, roads, crisp coastline
    p_rgb = np.where(forest_mask[..., None] & land_mask[..., None], p_rgb * 0.84 + np.array([118.0, 114.0, 74.0]) * 0.16, p_rgb)
    p_rgb = np.where(w_mordor > 0.3, p_rgb * (1.0 - w_mordor * 0.45) + np.array([76.0, 48.0, 38.0]) * (w_mordor * 0.45), p_rgb)
    p_rgb = np.where(lake_mask[..., None], np.array([154.0, 146.0, 120.0]), p_rgb)
    p_rgb = np.where(river_major[..., None] & land_mask[..., None], np.array([76.0, 56.0, 38.0]), p_rgb)
    p_rgb = np.where(road_primary[..., None] & land_mask[..., None], np.array([146.0, 52.0, 28.0]), p_rgb)
    p_rgb = np.where(coast_mask[..., None], np.array([48.0, 30.0, 18.0]), p_rgb)

    parchment_img = Image.fromarray(np.clip(p_rgb, 0, 255).astype(np.uint8), mode="RGB")

    # 5. Add Cartographic Graticule, Compass Rose & Realm / Sea Typography to both atlases
    for is_parch, img_target in [(False, living_img), (True, parchment_img)]:
        overlay = Image.new("RGBA", (ATLAS_W, ATLAS_H), (0, 0, 0, 0))
        d = ImageDraw.Draw(overlay)

        grid_col = (88, 60, 32, 48) if is_parch else (238, 214, 158, 32)
        for gx in range(128, ATLAS_W, 128):
            d.line([(gx, 0), (gx, ATLAS_H)], fill=grid_col, width=1)
        for gy in range(128, ATLAS_H, 128):
            d.line([(0, gy), (ATLAS_W, gy)], fill=grid_col, width=1)

        # Draw Compass Rose in southwest Belegaer Sea
        cx, cy = int(ATLAS_W * 0.14), int(ATLAS_H * 0.78)
        rc_col = (72, 46, 22, 175) if is_parch else (235, 202, 132, 155)
        d.ellipse([cx - 86, cy - 86, cx + 86, cy + 86], outline=rc_col, width=2)
        d.ellipse([cx - 72, cy - 72, cx + 72, cy + 72], outline=rc_col, width=1)
        for k in range(16):
            ang = k * math.pi / 8.0
            r_out = 98 if k % 4 == 0 else (76 if k % 2 == 0 else 56)
            d.line([(cx, cy), (cx + math.cos(ang) * r_out, cy + math.sin(ang) * r_out)], fill=rc_col, width=2 if k % 4 == 0 else 1)
        for lbl, dx, dy in [("N", 0, -112), ("S", 0, 112), ("E", 112, 0), ("W", -112, 0)]:
            draw_centered_text(d, cx + dx, cy + dy, lbl, load_serif_font(22), rc_col)

        # Realm & Ocean Calligraphic Map Labels
        ink_realm = (54, 34, 18, 220) if is_parch else (246, 226, 178, 195)
        ink_sea = (64, 48, 30, 175) if is_parch else (168, 214, 226, 160)
        shadow = None if is_parch else (14, 10, 6, 165)

        realm_labels = [
            ("ERIADOR", (620_000, 960_000), 32, 1),
            ("LINDON", (270_000, 1_120_000), 26, 1),
            ("THE SHIRE", (518_000, 1_010_000), 20, 0),
            ("ANGMAR", (780_000, 1_265_000), 24, 1),
            ("RHOVANION", (1_280_000, 990_000), 32, 1),
            ("MIRKWOOD", (1_135_000, 1_075_000), 24, 1),
            ("ROHAN", (895_000, 775_000), 28, 1),
            ("GONDOR", (970_000, 585_000), 30, 1),
            ("MORDOR", (1_330_000, 605_000), 30, 1),
            ("RHÛN", (1_690_000, 945_000), 28, 1),
            ("HARONDOR", (1_085_000, 425_000), 22, 1),
        ]
        for text, (ux, uy), sz, trk in realm_labels:
            px, py = utm_to_px(ux, uy, ATLAS_W, ATLAS_H)
            draw_centered_text(d, px, py, text, load_serif_font(sz), ink_realm, shadow=shadow, tracking=trk)

        sea_labels = [
            ("B E L E G A E R", (330_000, 640_000), 28),
            ("GULF OF LHÛN", (295_000, 1_025_000), 17),
            ("BAY OF BELFALAS", (825_000, 425_000), 22),
            ("SEA OF RHÛN", (1_545_000, 882_000), 18),
            ("ICEBAY OF FOROCHEL", (355_000, 1_325_000), 17),
        ]
        for text, (ux, uy), sz in sea_labels:
            px, py = utm_to_px(ux, uy, ATLAS_W, ATLAS_H)
            draw_centered_text(d, px, py, text, load_serif_font(sz, italic=True), ink_sea, shadow=shadow)

        composed = Image.alpha_composite(img_target.convert("RGBA"), overlay).convert("RGB")
        if is_parch:
            parchment_img = composed
        else:
            living_img = composed

    # 6. Normal map & downsampled heightmap (896 x 696)
    detail_h = np.clip(dem_smooth / 255.0, 0.0, 1.0)
    detail_h -= river_major.astype(np.float32) * 0.08
    detail_h -= road_primary.astype(np.float32) * 0.03
    normal_2k = height_to_normal(gaussian_filter(detail_h, sigma=0.6), strength=4.2)

    heights_img = Image.fromarray(height_2k, mode="F").resize((GRID_W, GRID_H), Image.Resampling.BILINEAR)
    heights_grid = np.array(heights_img, dtype=np.float32)

    return heights_grid, np.array(living_img), np.array(parchment_img), normal_2k, land_mask, forest_mask


def generate_tengwar_ring_texture() -> None:
    """Create 2048x256 engraved Tengwar-inspired inscription band + bump normal for overhead Ring."""
    w, h = 2048, 256
    col_img = Image.new("RGB", (w, h), (168, 128, 56))
    bump_img = Image.new("L", (w, h), 120)
    dc = ImageDraw.Draw(col_img)
    db = ImageDraw.Draw(bump_img)

    # Top and bottom chamfered ring rails
    for y0, y1 in [(0, 22), (h - 22, h)]:
        dc.rectangle([0, y0, w, y1], fill=(216, 174, 82))
        db.rectangle([0, y0, w, y1], fill=215)
    dc.line([(0, 28), (w, 28)], fill=(95, 68, 28), width=3)
    dc.line([(0, h - 28), (w, h - 28)], fill=(95, 68, 28), width=3)

    # Stylized Tengwar calligraphic strokes & star-compass glyphs along the band
    rng = np.random.default_rng(3018)
    x = 34
    glyph_idx = 0
    while x < w - 50:
        if glyph_idx % 9 == 0:
            # 8-point Star of Fëanor / Gondor divider
            cx, cy = x + 18, h // 2
            for k in range(8):
                a = k * math.pi / 4.0
                r = 34 if k % 2 == 0 else 18
                dc.line([(cx, cy), (cx + math.cos(a) * r, cy + math.sin(a) * r)], fill=(255, 224, 146), width=3)
                db.line([(cx, cy), (cx + math.cos(a) * r, cy + math.sin(a) * r)], fill=245, width=3)
            x += 58
        else:
            # Tengwar-style tall stem + curved telco/luva arcs
            stem_h = int(rng.integers(56, 98))
            up = bool(rng.random() > 0.45)
            y_top = 64 if up else 86
            y_bot = y_top + stem_h
            # Slanted italic stem
            dc.line([(x + 6, y_top), (x - 4, y_bot)], fill=(255, 224, 138), width=5)
            db.line([(x + 6, y_top), (x - 4, y_bot)], fill=240, width=5)
            # Bow / loop
            arc_r = int(rng.integers(18, 28))
            dc.arc([x - 2, 102, x + arc_r * 2, 102 + arc_r * 2], start=200, end=25, fill=(255, 224, 138), width=5)
            db.arc([x - 2, 102, x + arc_r * 2, 102 + arc_r * 2], start=200, end=25, fill=240, width=5)
            if rng.random() > 0.55:
                # Tehtar accent dot/curl above glyph
                dc.ellipse([x + 6, 48, x + 15, 57], fill=(255, 232, 165))
                db.ellipse([x + 6, 48, x + 15, 57], fill=250)
            x += int(rng.integers(32, 44))
        glyph_idx += 1

    # Subtle brushed gold micro-grain
    arr = np.array(col_img, dtype=np.float32)
    n = periodic_fbm(h, w, octaves=3, base_freq=10, seed=77)
    arr *= (0.86 + 0.22 * n)[..., None]
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode="RGB").save(TEX_DIR / "lotr_ring_tengwar.png", optimize=True)

    b_arr = gaussian_filter(np.array(bump_img, dtype=np.float32) / 255.0, sigma=0.7)
    Image.fromarray(height_to_normal(b_arr, strength=4.5), mode="RGB").save(TEX_DIR / "lotr_ring_normal.png", optimize=True)


# ---------------------------------------------------------------------------
# Sculpted Hero GLB Silhouettes via trimesh
# ---------------------------------------------------------------------------
def create_lofted_mesh(rings: list[tuple[np.ndarray, float, float]], sections: int = 12) -> trimesh.Trimesh:
    angles = np.linspace(0, 2 * math.pi, sections, endpoint=False)
    verts, faces = [], []
    for center, rx, ry in rings:
        cx, cy, cz = center
        for a in angles:
            verts.append([cx + math.cos(a) * rx, cy, cz + math.sin(a) * ry])
    for r in range(len(rings) - 1):
        b0, b1 = r * sections, (r + 1) * sections
        for k in range(sections):
            kn = (k + 1) % sections
            faces.append([b0 + k, b1 + k, b1 + kn])
            faces.append([b0 + k, b1 + kn, b0 + kn])
    f_idx, l_idx = len(verts), len(verts) + 1
    verts.append(list(rings[0][0]))
    verts.append(list(rings[-1][0]))
    last_b = (len(rings) - 1) * sections
    for k in range(sections):
        kn = (k + 1) % sections
        faces.append([f_idx, kn, k])
        faces.append([l_idx, last_b + k, last_b + kn])
    m = trimesh.Trimesh(vertices=np.array(verts), faces=np.array(faces), process=True)
    m.fix_normals()
    return m


def export_glb(mesh: trimesh.Trimesh, filename: str) -> None:
    v = mesh.vertices
    uv = np.stack([v[:, 0] * 0.4 + v[:, 2] * 0.3, v[:, 1] * 0.45], axis=-1)
    mesh.visual = trimesh.visual.TextureVisuals(uv=uv)
    _ = mesh.vertex_normals
    mesh.export(MODEL_DIR / filename, include_normals=True)


def generate_sculpted_glbs() -> None:
    MODEL_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Argonath King Colossus (single king sculpted facing -Z, placed mirrored on both banks)
    k_parts = []
    pedestal = trimesh.creation.box(extents=[1.6, 1.4, 1.4])
    pedestal.apply_translation([0.0, 0.7, 0.0])
    robes = create_lofted_mesh(
        [
            (np.array([0.0, 1.4, 0.0]), 0.65, 0.55),
            (np.array([0.0, 2.8, 0.0]), 0.55, 0.46),
            (np.array([0.0, 4.1, 0.0]), 0.72, 0.50),
            (np.array([0.0, 4.5, 0.0]), 0.32, 0.30),
        ],
        sections=12,
    )
    head = trimesh.creation.cylinder(radius=0.28, height=0.65, sections=10)
    head.apply_translation([0.0, 4.92, 0.0])
    crown = trimesh.creation.cone(radius=0.33, height=0.55, sections=6)
    crown.apply_translation([0.0, 5.45, 0.0])
    # Outstretched halting left arm pointing forward (-Z)
    halt_arm = trimesh.creation.cylinder(radius=0.14, height=1.55, sections=8)
    halt_arm.apply_transform(trimesh.transformations.rotation_matrix(1.38, [1, 0, 0]))
    halt_arm.apply_translation([-0.68, 4.15, -0.72])
    palm = trimesh.creation.box(extents=[0.26, 0.42, 0.14])
    palm.apply_translation([-0.68, 4.35, -1.48])
    # Right arm holding great Gondorian axe
    axe_arm = trimesh.creation.cylinder(radius=0.14, height=1.35, sections=8)
    axe_arm.apply_transform(trimesh.transformations.rotation_matrix(-0.35, [0, 0, 1]))
    axe_arm.apply_translation([0.75, 3.65, -0.1])
    axe_haft = trimesh.creation.cylinder(radius=0.06, height=2.5, sections=6)
    axe_haft.apply_translation([0.92, 3.45, -0.25])
    axe_blade = trimesh.creation.box(extents=[0.10, 0.65, 0.55])
    axe_blade.apply_translation([0.92, 4.55, -0.38])
    k_parts.extend([pedestal, robes, head, crown, halt_arm, palm, axe_arm, axe_haft, axe_blade])
    export_glb(trimesh.util.concatenate(k_parts), "argonath.glb")

    # 2. Great Eagle of the Misty Mountains (facing -Z, cambered spread wings + fan tail)
    e_parts = []
    body = create_lofted_mesh(
        [
            (np.array([0.0, 0.0, 1.15]), 0.08, 0.08),
            (np.array([0.0, 0.05, 0.45]), 0.28, 0.24),
            (np.array([0.0, 0.10, -0.25]), 0.34, 0.28),
            (np.array([0.0, 0.16, -0.95]), 0.18, 0.16),
            (np.array([0.0, 0.18, -1.35]), 0.04, 0.04),
        ],
        sections=10,
    )
    beak = trimesh.creation.cone(radius=0.09, height=0.35, sections=6)
    beak.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [1, 0, 0]))
    beak.apply_translation([0.0, 0.14, -1.52])
    tail = trimesh.creation.box(extents=[0.95, 0.05, 0.95])
    tail.apply_transform(trimesh.transformations.rotation_matrix(0.18, [1, 0, 0]))
    tail.apply_translation([0.0, 0.02, 1.45])
    e_parts.extend([body, beak, tail])
    for side in (-1, 1):
        inner_wing = trimesh.creation.box(extents=[1.65, 0.08, 0.95])
        inner_wing.apply_transform(trimesh.transformations.rotation_matrix(side * 0.16, [0, 0, 1]))
        inner_wing.apply_translation([side * 0.98, 0.22, -0.15])
        outer_wing = trimesh.creation.box(extents=[1.85, 0.06, 0.68])
        outer_wing.apply_transform(trimesh.transformations.rotation_matrix(side * -0.12, [0, 0, 1]))
        outer_wing.apply_transform(trimesh.transformations.rotation_matrix(side * 0.24, [0, 1, 0]))
        outer_wing.apply_translation([side * 2.52, 0.26, 0.12])
        e_parts.extend([inner_wing, outer_wing])
    export_glb(trimesh.util.concatenate(e_parts), "great_eagle.glb")

    # 3. Elven Swan-Ship (facing -Z, curved swan-neck prow & arched white sail)
    s_parts = []
    hull = create_lofted_mesh(
        [
            (np.array([0.0, 0.05, 1.2]), 0.18, 0.18),
            (np.array([0.0, 0.15, 0.4]), 0.42, 0.28),
            (np.array([0.0, 0.15, -0.4]), 0.40, 0.28),
            (np.array([0.0, 0.35, -1.3]), 0.12, 0.14),
        ],
        sections=10,
    )
    swan_neck = create_lofted_mesh(
        [
            (np.array([0.0, 0.35, -1.25]), 0.11, 0.12),
            (np.array([0.0, 0.95, -1.45]), 0.08, 0.09),
            (np.array([0.0, 1.35, -1.25]), 0.07, 0.08),
            (np.array([0.0, 1.42, -1.55]), 0.05, 0.05),
        ],
        sections=8,
    )
    mast = trimesh.creation.cylinder(radius=0.05, height=2.2, sections=8)
    mast.apply_translation([0.0, 1.25, -0.05])
    sail = trimesh.creation.box(extents=[1.45, 1.35, 0.07])
    sail.apply_translation([0.0, 1.38, -0.14])
    s_parts.extend([hull, swan_neck, mast, sail])
    export_glb(trimesh.util.concatenate(s_parts), "elven_ship.glb")

    # 4. Orthanc Pinnacle Spire of Isengard (4-pronged fluted obsidian tower)
    o_parts = []
    base_shaft = create_lofted_mesh(
        [
            (np.array([0.0, 0.0, 0.0]), 1.35, 1.35),
            (np.array([0.0, 2.2, 0.0]), 0.96, 0.96),
            (np.array([0.0, 5.4, 0.0]), 0.68, 0.68),
            (np.array([0.0, 7.6, 0.0]), 0.56, 0.56),
        ],
        sections=8,
    )
    o_parts.append(base_shaft)
    for k in range(4):
        ang = k * math.pi / 2.0 + math.pi / 4.0
        horn = create_lofted_mesh(
            [
                (np.array([math.cos(ang) * 0.44, 7.2, math.sin(ang) * 0.44]), 0.24, 0.24),
                (np.array([math.cos(ang) * 0.62, 8.8, math.sin(ang) * 0.62]), 0.14, 0.14),
                (np.array([math.cos(ang) * 0.52, 10.2, math.sin(ang) * 0.52]), 0.03, 0.03),
            ],
            sections=6,
        )
        o_parts.append(horn)
    export_glb(trimesh.util.concatenate(o_parts), "orthanc_tower.glb")


def sample_forests_and_peaks(land_mask: np.ndarray, forest_mask: np.ndarray, dem_atlas: np.ndarray) -> dict:
    rng = np.random.default_rng(3019)
    lm_world = [utm_to_world(lm["utm"][0], lm["utm"][1]) for lm in LANDMARK_SPECS]

    ux_lin = np.linspace(UTM_X_MIN, UTM_X_MAX, ATLAS_W, dtype=np.float32)
    uy_lin = np.linspace(UTM_Y_MAX, UTM_Y_MIN, ATLAS_H, dtype=np.float32)

    pines, mirkwood, mallorns = [], [], []
    # Cluster golden Mallorns directly around Lothlorien (Caras Galadhon)
    for _ in range(900):
        if len(mallorns) >= 220:
            break
        px = int(rng.integers(int(ATLAS_W * 0.42), int(ATLAS_W * 0.54)))
        py = int(rng.integers(int(ATLAS_H * 0.30), int(ATLAS_H * 0.42)))
        if not land_mask[py, px]:
            continue
        ux, uy = float(ux_lin[px]), float(uy_lin[py])
        if math.hypot(ux - 958_000, uy - 925_000) > 48_000:
            continue
        wx, wz = utm_to_world(ux, uy)
        if any(math.hypot(wx - lx, wz - lz) < 4.2 for lx, lz in lm_world):
            continue
        mallorns.append([round(wx, 2), round(wz, 2), round(float(rng.uniform(0.85, 1.45)), 2)])

    # Pines & Dark Mirkwood conifers inside ME-GIS Forests polygons
    for _ in range(110000):
        if len(pines) >= 2100 and len(mirkwood) >= 1350:
            break
        px = int(rng.integers(24, ATLAS_W - 24))
        py = int(rng.integers(24, ATLAS_H - 24))
        if not (land_mask[py, px] and forest_mask[py, px]):
            continue
        if dem_atlas[py, px] > 118.0:
            continue
        ux, uy = float(ux_lin[px]), float(uy_lin[py])
        if math.hypot(ux - 958_000, uy - 925_000) < 46_000:
            continue
        wx, wz = utm_to_world(ux, uy)
        if any(math.hypot(wx - lx, wz - lz) < 6.0 for lx, lz in lm_world):
            continue
        is_mirk = (1_020_000 <= ux <= 1_265_000) and (875_000 <= uy <= 1_215_000)
        entry = [round(wx, 2), round(wz, 2), round(float(rng.uniform(0.7, 1.35)), 2)]
        if is_mirk:
            if len(mirkwood) < 1350:
                mirkwood.append(entry)
        else:
            if len(pines) < 2100:
                pines.append(entry)

    return {"pines": pines, "mirkwood": mirkwood, "mallorns": mallorns}


def main() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    TEX_DIR.mkdir(parents=True, exist_ok=True)
    MODEL_DIR.mkdir(parents=True, exist_ok=True)

    print("Loading Arda 10K DEM & ME-GIS shapefiles...")
    dem_atlas = build_dem_crop()
    layer_names = ["Coastline2", "Rivers", "Lakes", "Forests", "Roads", "Wetlands02", "Vulcanism"]
    layers = {name: parse_shapefile(name) for name in layer_names}

    print("Building 896x696 heightmap + 2K Living Relief & Parchment atlases...")
    heights_grid, living_rgb, parchment_rgb, normal_2k, land_mask, forest_mask = build_world_maps(layers, dem_atlas)

    heights_grid.astype(np.float32).tofile(DATA_DIR / "lotr_terrain_heights.bin")
    Image.fromarray(living_rgb, mode="RGB").save(TEX_DIR / "lotr_atlas_albedo.jpg", quality=90, optimize=True)
    Image.fromarray(parchment_rgb, mode="RGB").save(TEX_DIR / "lotr_parchment_albedo.jpg", quality=89, optimize=True)
    Image.fromarray(normal_2k, mode="RGB").save(TEX_DIR / "lotr_atlas_normal.jpg", quality=88, optimize=True)

    print("Generating Tengwar Ring band & sculpted GLB models...")
    generate_tengwar_ring_texture()
    generate_sculpted_glbs()

    print("Sampling biome forests, beacons, quests, and landmark heights...")
    forests = sample_forests_and_peaks(land_mask, forest_mask, dem_atlas)

    cell_x = WORLD_W / (GRID_W - 1)
    cell_z = WORLD_H / (GRID_H - 1)

    def sample_h(wx: float, wz: float) -> float:
        gx = min(max((wx + WORLD_W * 0.5) / cell_x, 0.0), GRID_W - 1.001)
        gz = min(max((wz + WORLD_H * 0.5) / cell_z, 0.0), GRID_H - 1.001)
        return float(heights_grid[int(gz), int(gx)])

    landmarks_out = []
    for lm in LANDMARK_SPECS:
        wx, wz = utm_to_world(lm["utm"][0], lm["utm"][1])
        entry = {k: v for k, v in lm.items() if k != "utm"}
        entry["x"] = round(wx, 2)
        entry["z"] = round(wz, 2)
        entry["baseY"] = round(max(0.28, sample_h(wx, wz)), 3)
        landmarks_out.append(entry)

    beacons_out = []
    for order, (bname, (ux, uy)) in enumerate(GONDOR_BEACONS):
        wx, wz = utm_to_world(ux, uy)
        beacons_out.append(
            {
                "order": order,
                "name": bname,
                "x": round(wx, 2),
                "z": round(wz, 2),
                "baseY": round(max(0.4, sample_h(wx, wz)), 3),
            }
        )

    quests_out = []
    for q in QUEST_SPECS:
        pts = []
        for ux, uy in q["utmPoints"]:
            wx, wz = utm_to_world(ux, uy)
            pts.append([round(wx, 2), round(max(0.5, sample_h(wx, wz)) + 1.35, 2), round(wz, 2)])
        quests_out.append(
            {
                "id": q["id"],
                "name": q["name"],
                "color": q["color"],
                "points": pts,
            }
        )

    # Collision-free soaring Great Eagle patrol loops (well above Misty Mountains & Gorgoroth)
    eagle_routes = [
        [
            [round(utm_to_world(ux, uy)[0], 2), 34.0, round(utm_to_world(ux, uy)[1], 2)]
            for ux, uy in [
                (875_000, 1_080_000),
                (960_000, 1_120_000),
                (1_010_000, 1_010_000),
                (930_000, 915_000),
                (850_000, 955_000),
            ]
        ],
        [
            [round(utm_to_world(ux, uy)[0], 2), 32.0, round(utm_to_world(ux, uy)[1], 2)]
            for ux, uy in [
                (1_175_000, 690_000),
                (1_240_000, 705_000),
                (1_285_000, 650_000),
                (1_215_000, 610_000),
                (1_140_000, 640_000),
            ]
        ],
    ]

    # Sea & Bay shipping routes (Grey Havens, Belfalas, Umbar, Sea of Rhun)
    ship_routes = [
        [list(utm_to_world(ux, uy)) for ux, uy in [(350_000, 1_042_000), (265_000, 1_025_000), (195_000, 985_000), (275_000, 995_000)]],
        [list(utm_to_world(ux, uy)) for ux, uy in [(845_000, 515_000), (960_000, 445_000), (1_045_000, 495_000), (930_000, 505_000)]],
        [list(utm_to_world(ux, uy)) for ux, uy in [(975_000, 130_000), (885_000, 175_000), (835_000, 290_000), (935_000, 240_000)]],
        [list(utm_to_world(ux, uy)) for ux, uy in [(1_540_000, 865_000), (1_595_000, 840_000), (1_580_000, 795_000), (1_520_000, 825_000)]],
    ]
    ship_routes = [[[round(x, 2), round(z, 2)] for x, z in r] for r in ship_routes]

    meta = {
        "worldW": WORLD_W,
        "worldH": WORLD_H,
        "gridW": GRID_W,
        "gridH": GRID_H,
        "waterLevel": 0.0,
        "attribution": "DEM by bburns/Arda (ME-DEM) · GIS vectors by jvangeld/ME-GIS · Middle-earth by J.R.R. Tolkien.",
        "landmarks": landmarks_out,
        "beacons": beacons_out,
        "quests": quests_out,
        "forests": forests,
        "eagleRoutes": eagle_routes,
        "shipRoutes": ship_routes,
    }
    (DATA_DIR / "lotr_map.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(
        f"Done! Wrote {GRID_W}x{GRID_H} heightmap, 2K Living/Parchment atlases, "
        f"{len(landmarks_out)} landmarks, {len(beacons_out)} beacons, {len(quests_out)} quests, "
        f"{len(forests['pines']) + len(forests['mirkwood']) + len(forests['mallorns'])} trees."
    )


if __name__ == "__main__":
    main()
