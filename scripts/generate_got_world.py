"""Generate Game of Thrones GIS heightmap, 2K cartographic wood-atlas textures,
astrolabe historical relief maps, sculpted GLB models, and landmark metadata.

GIS attribution: Derived from mapbox/GOT-Inspired-Map & Edchy/gotmap (based on
cartography by cadaei, theMountainGoat, Tear, Werthead; world by George R.R. Martin,
CC BY-NC-SA 3.0).
"""

from __future__ import annotations

import json
import math
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from scipy.ndimage import distance_transform_edt, gaussian_filter, sobel
import trimesh

ROOT = Path(__file__).resolve().parent.parent
CACHE_DIR = ROOT / "scripts" / "cache" / "got_gis"
DATA_DIR = ROOT / "public" / "data"
TEX_DIR = ROOT / "public" / "textures" / "got"
MODEL_DIR = ROOT / "public" / "models"

GIS_BASE = "https://raw.githubusercontent.com/mapbox/GOT-Inspired-Map/master/GoTRelease/"
EDCHY_PLACES_URL = "https://raw.githubusercontent.com/Edchy/gotmap/main/public/data/places.geojson"
HEADERS = {"User-Agent": "WorldBuilder/1.0"}

# World projection parameters (1:1 degree aspect ratio, centered around Narrow Sea / West Essos)
WORLD_SIZE = 440.0
HEIGHT_RES = 1024
ATLAS_RES = 2048
CENTER_LON = 45.0
CENTER_LAT = 1.5
DEG_SCALE = 3.5
DISH_RADIUS = 212.0
DISH_LIFT = 14.0


def fetch_gis(name: str, url: str) -> dict:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    path = CACHE_DIR / f"{name}.geojson"
    if not path.exists():
        req = urllib.request.Request(url, headers=HEADERS)
        with urllib.request.urlopen(req, timeout=25) as resp:
            path.write_bytes(resp.read())
    return json.loads(path.read_text(encoding="utf-8"))


def lonlat_to_world(lon: float, lat: float) -> tuple[float, float]:
    x = (lon - CENTER_LON) * DEG_SCALE
    z = (CENTER_LAT - lat) * DEG_SCALE
    return x, z


def world_to_px(x: float, z: float, res: int) -> tuple[float, float]:
    px = (x / WORLD_SIZE + 0.5) * (res - 1)
    py = (z / WORLD_SIZE + 0.5) * (res - 1)
    return px, py


def lonlat_to_px(lon: float, lat: float, res: int) -> tuple[float, float]:
    x, z = lonlat_to_world(lon, lat)
    return world_to_px(x, z, res)


def load_serif_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = [
        "/System/Library/Fonts/Supplemental/Cinzel-Regular.ttf",
        "/System/Library/Fonts/Supplemental/Times New Roman.ttf",
        "/System/Library/Fonts/Times.ttc",
        "/System/Library/Fonts/Supplemental/Georgia.ttf",
    ]
    for c in candidates:
        p = Path(c)
        if p.exists():
            try:
                return ImageFont.truetype(str(p), size=size)
            except OSError:
                continue
    return ImageFont.load_default()


def draw_geojson_polys(
    draw: ImageDraw.ImageDraw,
    features: list[dict],
    res: int,
    fill: int | tuple[int, int, int],
    outline: int | tuple[int, int, int] | None = None,
    width: int = 1,
) -> None:
    for feat in features:
        geom = feat.get("geometry")
        if not geom:
            continue
        gtype = geom["type"]
        coords = geom["coordinates"]
        polys = [coords] if gtype == "Polygon" else coords if gtype == "MultiPolygon" else []
        for poly in polys:
            if not poly or len(poly[0]) < 3:
                continue
            pts = [lonlat_to_px(p[0], p[1], res) for p in poly[0]]
            draw.polygon(pts, fill=fill, outline=outline)
            if outline is not None and width > 1:
                draw.line(pts + [pts[0]], fill=outline, width=width)


def draw_geojson_lines(
    draw: ImageDraw.ImageDraw,
    features: list[dict],
    res: int,
    fill: int | tuple[int, int, int],
    width: int = 2,
) -> None:
    for feat in features:
        geom = feat.get("geometry")
        if not geom:
            continue
        gtype = geom["type"]
        coords = geom["coordinates"]
        lines = [coords] if gtype == "LineString" else coords if gtype == "MultiLineString" else []
        for line in lines:
            if len(line) < 2:
                continue
            pts = [lonlat_to_px(p[0], p[1], res) for p in line]
            draw.line(pts, fill=fill, width=width, joint="curve")


def periodic_fbm(size: int, octaves: int = 5, base_freq: int = 4, seed: int = 7) -> np.ndarray:
    rng = np.random.default_rng(seed)
    axis = np.linspace(0, 2 * np.pi, size, endpoint=False)
    yy, xx = np.meshgrid(axis, axis, indexing="ij")
    acc = np.zeros((size, size), dtype=np.float32)
    amp = 1.0
    norm = 0.0
    for o in range(octaves):
        freq = base_freq * (2**o)
        oct_val = np.zeros((size, size), dtype=np.float32)
        for _ in range(6):
            kx = int(rng.integers(1, max(2, freq))) * (-1 if rng.random() < 0.5 else 1)
            ky = int(rng.integers(1, max(2, freq))) * (-1 if rng.random() < 0.5 else 1)
            phase = float(rng.uniform(0, 2 * np.pi))
            oct_val += np.sin(kx * xx + ky * yy + phase)
        acc += (oct_val / 6.0) * amp
        norm += amp
        amp *= 0.5
    acc /= norm
    return ((acc - acc.min()) / (acc.max() - acc.min() + 1e-8)).astype(np.float32)


def height_to_normal(height: np.ndarray, strength: float = 3.2) -> np.ndarray:
    dx = sobel(height, axis=1, mode="nearest") * strength
    dy = sobel(height, axis=0, mode="nearest") * strength
    nx, ny, nz = -dx, dy, np.ones_like(height)
    length = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-8
    rgb = np.stack([nx / length, ny / length, nz / length], axis=-1)
    return np.clip((rgb * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)


def create_mountain_ridge_mask(lon_grid: np.ndarray, lat_grid: np.ndarray) -> np.ndarray:
    """Canonical Westeros & Essos mountain ranges for stepped wood relief + origami peaks."""
    ridges = [
        # (lon0, lat0, lon1, lat1, width_deg, height)
        (9.0, 38.0, 14.5, 42.5, 3.6, 1.0),   # Frostfangs
        (17.5, 11.0, 23.0, 15.0, 3.2, 0.95), # Mountains of the Moon (Vale)
        (8.0, -4.5, 17.0, -6.5, 2.5, 0.85),  # Red Mountains (Dorne)
        (7.5, 4.0, 10.5, 9.0, 2.2, 0.65),    # Westerlands Hills
        (41.0, 9.0, 44.5, 12.5, 2.5, 0.72),  # Hills of Norvos
        (60.0, 1.5, 68.5, 3.0, 3.0, 0.92),   # Painted Mountains / Mother of Mountains
        (77.5, -24.0, 81.5, 11.0, 3.8, 1.0), # Bone Mountains spine
        (53.0, -24.0, 58.0, -18.0, 2.8, 0.75)# Fourteen Flames (Valyria volcanic peaks)
    ]
    acc = np.zeros_like(lon_grid, dtype=np.float32)
    for x0, y0, x1, y1, w, h in ridges:
        dx = x1 - x0
        dy = y1 - y0
        len2 = dx * dx + dy * dy + 1e-8
        t = np.clip(((lon_grid - x0) * dx + (lat_grid - y0) * dy) / len2, 0.0, 1.0)
        px = x0 + t * dx
        py = y0 + t * dy
        d = np.sqrt((lon_grid - px) ** 2 + (lat_grid - py) ** 2)
        val = np.exp(-((d / w) ** 2)) * h
        acc = np.maximum(acc, val)
    return acc


def build_terrain_and_atlas(layers: dict[str, dict]) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Build 1024 heightmap + 2048 cartographic albedo & normal maps."""
    # 1. Rasterize land, lakes, rivers, roads, forests, mountains at 2048x2048
    land_img = Image.new("L", (ATLAS_RES, ATLAS_RES), 0)
    draw_land = ImageDraw.Draw(land_img)
    draw_geojson_polys(draw_land, layers["got_continents"]["features"], ATLAS_RES, 255)
    draw_geojson_polys(draw_land, layers["got_islands"]["features"], ATLAS_RES, 255)

    lake_img = Image.new("L", (ATLAS_RES, ATLAS_RES), 0)
    draw_geojson_polys(ImageDraw.Draw(lake_img), layers["got_lakes"]["features"], ATLAS_RES, 255)

    river_img = Image.new("L", (ATLAS_RES, ATLAS_RES), 0)
    draw_river = ImageDraw.Draw(river_img)
    for feat in layers["got_rivers"]["features"]:
        sz = int(feat.get("properties", {}).get("size") or 1)
        draw_geojson_lines(draw_river, [feat], ATLAS_RES, 255, width=max(2, sz + 2))

    road_img = Image.new("L", (ATLAS_RES, ATLAS_RES), 0)
    draw_geojson_lines(ImageDraw.Draw(road_img), layers["got_roads"]["features"], ATLAS_RES, 255, width=6)
    road_core_img = Image.new("L", (ATLAS_RES, ATLAS_RES), 0)
    draw_geojson_lines(ImageDraw.Draw(road_core_img), layers["got_roads"]["features"], ATLAS_RES, 255, width=2)

    forest_img = Image.new("L", (ATLAS_RES, ATLAS_RES), 0)
    mount_img = Image.new("L", (ATLAS_RES, ATLAS_RES), 0)
    stepp_img = Image.new("L", (ATLAS_RES, ATLAS_RES), 0)
    for feat in layers["got_landscape"]["features"]:
        t = (feat.get("properties", {}).get("type") or "").lower()
        if "forest" in t:
            draw_geojson_polys(ImageDraw.Draw(forest_img), [feat], ATLAS_RES, 255)
        elif "mount" in t:
            draw_geojson_polys(ImageDraw.Draw(mount_img), [feat], ATLAS_RES, 255)
        elif "stepp" in t:
            draw_geojson_polys(ImageDraw.Draw(stepp_img), [feat], ATLAS_RES, 255)

    # Coordinate grids at 2048
    coords_lin = np.linspace(-WORLD_SIZE * 0.5, WORLD_SIZE * 0.5, ATLAS_RES, dtype=np.float32)
    zz, xx = np.meshgrid(coords_lin, coords_lin, indexing="ij")
    lon = xx / DEG_SCALE + CENTER_LON
    lat = CENTER_LAT - zz / DEG_SCALE
    radial = np.sqrt(xx * xx + zz * zz)

    noise_hi = periodic_fbm(ATLAS_RES, octaves=5, base_freq=10, seed=31)
    noise_lo = periodic_fbm(ATLAS_RES, octaves=4, base_freq=4, seed=19)

    # Organic coastal cleanup of square GIS bounds at north edge (lat>40), east cut (lon>84), south Sothoryos (lat<-37)
    raw_land = np.array(land_img, dtype=np.float32) / 255.0
    edge_erode = np.ones_like(raw_land)
    # Carve organic Jade Sea bays along eastern Essos edge while keeping Qarth peninsula intact
    qarth_keep = np.exp(-(((lon - 87.98) / 3.8) ** 2 + ((lat + 34.59) / 3.2) ** 2))
    east_cut = np.clip((lon - 81.2 + (noise_lo - 0.5) * 7.5 + (noise_hi - 0.5) * 2.8) / 4.5, 0.0, 1.0)
    edge_erode *= np.clip(1.0 - east_cut * (1.0 - qarth_keep), 0.0, 1.0)

    # Organic northern coastline above Haunted Forest / Land of Always Winter
    north_cut = np.clip((lat - 39.5 + (noise_lo - 0.5) * 5.5 + (noise_hi - 0.5) * 2.2) / 5.0, 0.0, 1.0)
    edge_erode *= np.clip(1.0 - north_cut, 0.0, 1.0)

    # Organic southern coastline for Sothoryos
    south_cut = np.clip((-37.0 - lat + (noise_lo - 0.5) * 4.5 + (noise_hi - 0.5) * 2.0) / 4.0, 0.0, 1.0)
    edge_erode *= np.clip(1.0 - south_cut, 0.0, 1.0)

    # Circular astrolabe medallion boundary (inside R = 207)
    rim_fade = np.clip((DISH_RADIUS - 4.0 - radial) / 6.0, 0.0, 1.0)
    land_mask = (raw_land * edge_erode * rim_fade) > 0.45

    lakes_mask = (np.array(lake_img, dtype=np.float32) / 255.0) > 0.4
    rivers_mask = (np.array(river_img, dtype=np.float32) / 255.0) > 0.35
    roads_mask = (np.array(road_img, dtype=np.float32) / 255.0) > 0.35
    road_core_mask = (np.array(road_core_img, dtype=np.float32) / 255.0) > 0.45
    forest_mask = (np.array(forest_img, dtype=np.float32) / 255.0) > 0.4
    gis_mount_mask = (np.array(mount_img, dtype=np.float32) / 255.0) > 0.4

    # Distance from ocean shoreline inside land
    land_dist = distance_transform_edt(land_mask).astype(np.float32)
    # Distance from ocean + lakes + wide rivers
    water_cut = (~land_mask) | lakes_mask

    ridge_val = create_mountain_ridge_mask(lon, lat)
    ridge_val = np.maximum(ridge_val, gis_mount_mask.astype(np.float32) * 0.75)

    # Continuous relief elevation (0 in sea, 0.6..12.5 on land)
    cont_elev = np.zeros((ATLAS_RES, ATLAS_RES), dtype=np.float32)
    inland_t = np.clip(land_dist / 52.0, 0.0, 1.0)
    cont_elev = np.where(
        land_mask,
        0.55 + inland_t * 2.15 + noise_lo * 1.45 + ridge_val * (6.2 + 3.2 * noise_hi),
        -0.35,
    )

    # Elastic-style stepped wooden contour terraces!
    step_size = 0.78
    q_idx = cont_elev / step_size
    q_floor = np.floor(q_idx)
    q_frac = q_idx - q_floor
    # Crisp steep riser (first 16% of step) + flat wooden shelf (84%)
    bevel = np.clip(q_frac / 0.16, 0.0, 1.0)
    bevel = bevel * bevel * (3.0 - 2.0 * bevel)
    stepped_elev = np.where(land_mask, (q_floor + 0.15 + 0.85 * bevel) * step_size, -0.38)

    # Carve lakes & rivers slightly recessed into the wood plates
    stepped_elev = np.where(lakes_mask & land_mask, -0.18, stepped_elev)
    stepped_elev = np.where(rivers_mask & land_mask, np.maximum(0.12, stepped_elev - 0.34), stepped_elev)
    # Slight road inset groove
    stepped_elev = np.where(roads_mask & land_mask, stepped_elev - 0.08, stepped_elev)

    # Smooth slightly so 1024 grid vertices don't alias
    height_2048 = gaussian_filter(stepped_elev, sigma=1.15)
    # Re-pin ocean flat at -0.35
    height_2048 = np.where(water_cut, -0.35, height_2048)

    # Downsample to 1024x1024 binary heightmap
    h_img = Image.fromarray(height_2048, mode="F").resize((HEIGHT_RES, HEIGHT_RES), Image.Resampling.BILINEAR)
    heights_1024 = np.array(h_img, dtype=np.float32)

    # =========================================================================
    # Build 2048x2048 Elastic-style Engraved Wood & Parchment Atlas Albedo
    # =========================================================================
    albedo = np.zeros((ATLAS_RES, ATLAS_RES, 3), dtype=np.float32)

    # Sea color (rich dark brushed slate-teal, brightened slightly near coastlines)
    sea_dist = distance_transform_edt(~water_cut).astype(np.float32)
    coast_glow = np.exp(-sea_dist / 11.0)
    albedo[..., 0] = 20.0 + coast_glow * 24.0 + (noise_hi - 0.5) * 10.0
    albedo[..., 1] = 43.0 + coast_glow * 34.0 + (noise_hi - 0.5) * 12.0
    albedo[..., 2] = 52.0 + coast_glow * 32.0 + (noise_hi - 0.5) * 12.0

    # Regional wood-stain palette matching Art of the Title map (`aott_got_map`)
    westeros_mask = lon < 27.2
    land_rgb = np.zeros((ATLAS_RES, ATLAS_RES, 3), dtype=np.float32)

    # Default Essos warm olive-umber wood
    land_rgb[..., 0] = 158.0
    land_rgb[..., 1] = 136.0
    land_rgb[..., 2] = 96.0

    def tint_region(mask: np.ndarray, rgb: tuple[float, float, float], weight: float = 0.88) -> None:
        for ch in range(3):
            land_rgb[..., ch] = np.where(mask, land_rgb[..., ch] * (1 - weight) + rgb[ch] * weight, land_rgb[..., ch])

    # Westeros kingdoms (smooth soft transitions via noisy latitude/lon masks)
    jit = (noise_lo - 0.5) * 2.4
    tint_region(westeros_mask & (lat + jit > 18.5), (192, 184, 160), 0.92)                          # The North
    tint_region(westeros_mask & (lat + jit > 34.2), (222, 224, 218), 0.92)                          # Beyond the Wall
    tint_region(westeros_mask & (lon > 17.5) & (lat + jit > 8.5) & (lat + jit <= 18.5), (144, 162, 148), 0.9) # Vale
    tint_region(westeros_mask & (lon <= 12.0) & (lat + jit > 2.0) & (lat + jit <= 11.0), (178, 122, 88), 0.88) # Westerlands
    tint_region(westeros_mask & (lon > 12.0) & (lat + jit > 2.5) & (lat + jit <= 18.5), (208, 188, 146), 0.86) # Riverlands/Crownlands
    tint_region(westeros_mask & (lon <= 17.5) & (lat + jit > -5.0) & (lat + jit <= 2.5), (145, 154, 102), 0.88) # Reach
    tint_region(westeros_mask & (lon > 17.5) & (lat + jit > -4.2) & (lat + jit <= 3.5), (184, 152, 92), 0.88)   # Stormlands
    tint_region(westeros_mask & (lat + jit <= -4.5), (206, 174, 110), 0.92)                         # Dorne

    # Essos & Sothoryos regions
    tint_region((~westeros_mask) & (lon > 51.0) & (lat > -8.0), (172, 146, 94), 0.84)               # Dothraki Sea
    tint_region((~westeros_mask) & (lon > 58.0) & (lat <= -6.0), (192, 156, 102), 0.88)             # Slaver's Bay & Red Waste
    tint_region((~westeros_mask) & (lon > 49.0) & (lon < 62.0) & (lat < -14.0), (92, 78, 70), 0.88) # Valyria ashlands
    tint_region(lat < -32.0, (112, 126, 86), 0.78)                                                  # Sothoryos

    # Subtle wood grain modulation + forest floor moss darkening + mountain peak highlights
    grain = np.sin(xx * 0.65 + noise_hi * 4.5) * 0.5 + 0.5
    land_rgb *= (0.86 + 0.18 * noise_hi + 0.08 * grain)[..., None]
    land_rgb = np.where(forest_mask[..., None], land_rgb * 0.78 + np.array([32, 46, 28]) * 0.22, land_rgb)
    mount_tint = np.clip((cont_elev - 4.0) / 6.0, 0.0, 1.0)[..., None]
    land_rgb = land_rgb * (1.0 - mount_tint * 0.45) + np.array([224, 212, 188]) * (mount_tint * 0.45)

    # Dark laser-cut bevel edge darkening on step risers & coastlines
    riser_edge = np.clip(1.0 - np.abs(q_frac - 0.08) / 0.10, 0.0, 1.0)
    coast_edge = np.exp(-land_dist / 2.2)
    land_rgb *= (1.0 - 0.36 * riser_edge - 0.42 * coast_edge)[..., None]

    albedo = np.where(land_mask[..., None], land_rgb, albedo)

    # Engraved cartographic square grid across the entire basin!
    grid_step = 32
    gy, gx = np.mgrid[0:ATLAS_RES, 0:ATLAS_RES]
    fine_grid = ((gx % grid_step == 0) | (gy % grid_step == 0)).astype(np.float32)
    major_grid = ((gx % (grid_step * 4) == 0) | (gy % (grid_step * 4) == 0)).astype(np.float32)
    grid_dark = np.clip(fine_grid * 0.22 + major_grid * 0.26, 0.0, 0.45)
    albedo *= (1.0 - grid_dark)[..., None]

    # Rivers & lakes enamel inlay
    river_col = np.array([34.0, 82.0, 96.0], dtype=np.float32)
    albedo = np.where((rivers_mask | lakes_mask)[..., None] & land_mask[..., None], river_col, albedo)

    # Twin-rail brass/charcoal roads (dark recessed rail bed + warm bronze inner rail)
    albedo = np.where(roads_mask[..., None] & land_mask[..., None], np.array([56, 40, 24], dtype=np.float32), albedo)
    albedo = np.where(road_core_mask[..., None] & land_mask[..., None], np.array([182, 134, 68], dtype=np.float32), albedo)

    # Draw subtle engraved ocean typography directly onto the albedo
    atlas_pil = Image.fromarray(np.clip(albedo, 0, 255).astype(np.uint8), mode="RGB")
    draw_lbl = ImageDraw.Draw(atlas_pil)
    sea_font = load_serif_font(32)
    sea_font_sm = load_serif_font(21)
    sea_labels = [
        ("THE SUNSET SEA", -168, 30, sea_font, (118, 148, 154)),
        ("THE SHIVERING SEA", -20, -88, sea_font, (118, 148, 154)),
        ("THE SUMMER SEA", -55, 92, sea_font, (118, 148, 154)),
        ("THE NARROW SEA", -60, 26, sea_font_sm, (118, 148, 154)),
        ("THE DOTHRAKI SEA", 60, -12, sea_font_sm, (74, 58, 34)),
        ("SLAVER'S BAY", 52, 48, sea_font_sm, (118, 148, 154)),
    ]
    for txt, wx, wz, fnt, col in sea_labels:
        px, py = world_to_px(wx, wz, ATLAS_RES)
        draw_lbl.text((px + 1, py + 1), txt, fill=(14, 22, 28), font=fnt, anchor="mm")
        draw_lbl.text((px, py), txt, fill=col, font=fnt, anchor="mm")

    # Compute bump field for crisp normal map (stepped height + grid grooves + roads + rivers)
    bump = np.where(land_mask, 0.42 + np.clip(stepped_elev / 12.0, 0.0, 0.58), 0.15)
    bump -= grid_dark * 0.14
    bump = np.where(roads_mask & land_mask, bump - 0.08, bump)
    bump = np.where((rivers_mask | lakes_mask) & land_mask, 0.18, bump)
    bump_smooth = gaussian_filter(bump.astype(np.float32), sigma=0.7)
    normal_rgb = height_to_normal(bump_smooth, strength=5.0)

    return heights_1024, np.array(atlas_pil), normal_rgb, land_mask


def generate_astrolabe_relief_textures() -> None:
    """Create 2048x512 engraved golden-bronze relief band & bump maps (Valyria, Conquest, Rebellion, S8 Wall)."""
    w, h = 2048, 512
    img = Image.new("RGB", (w, h), (78, 56, 26))
    bump = Image.new("L", (w, h), 80)
    draw_c = ImageDraw.Draw(img)
    draw_b = ImageDraw.Draw(bump)

    # Brushed bronze bands + bevel rails
    for y in range(h):
        band = int(10 * math.sin(y * 0.35))
        rail = 1.0
        if y < 38 or y > h - 38:
            rail = 1.32
        elif 38 <= y < 56 or h - 56 < y <= h - 38:
            rail = 0.62
        c = (
            int(np.clip((112 + band) * rail, 20, 225)),
            int(np.clip((84 + band * 0.8) * rail, 16, 185)),
            int(np.clip((40 + band * 0.4) * rail, 10, 110)),
        )
        draw_c.line([(0, y), (w, y)], fill=c)
        b_val = int(np.clip(110 * rail, 25, 235))
        draw_b.line([(0, y), (w, y)], fill=b_val)

    # Astronomical degree ticks along top & bottom edges
    for x in range(0, w, 16):
        tick_h = 26 if (x % 64 == 0) else 14
        draw_c.line([(x, 8), (x, 8 + tick_h)], fill=(215, 174, 88), width=2)
        draw_c.line([(x, h - 8), (x, h - 8 - tick_h)], fill=(215, 174, 88), width=2)
        draw_b.line([(x, 8), (x, 8 + tick_h)], fill=235, width=2)
        draw_b.line([(x, h - 8), (x, h - 8 - tick_h)], fill=235, width=2)

    # Ornate continuous filigree vine wave between medallions
    for x in range(0, w, 32):
        y_off = int(math.sin(x * 0.04) * 14)
        draw_c.arc([x - 16, 70 + y_off, x + 16, 102 + y_off], 0, 180, fill=(146, 110, 50), width=2)
        draw_c.arc([x - 16, h - 102 - y_off, x + 16, h - 70 - y_off], 180, 360, fill=(146, 110, 50), width=2)
        draw_b.arc([x - 16, 70 + y_off, x + 16, 102 + y_off], 0, 180, fill=175, width=2)
        draw_b.arc([x - 16, h - 102 - y_off, x + 16, h - 70 - y_off], 180, 360, fill=175, width=2)

    # Four canonical engraved relief medallions across the band
    panels = [
        (256, "VALYRIA"),
        (768, "CONQUEST"),
        (1280, "REBELLION"),
        (1792, "BREACH"),
    ]
    font_sm = load_serif_font(26)
    for cx, tag in panels:
        cy = h // 2
        # Ornate interlocking sun-ring frame
        for r, col, bcol, wid in [(184, (162, 122, 52), 195, 3), (174, (206, 166, 82), 230, 5), (156, (56, 38, 16), 55, 4), (144, (226, 184, 96), 240, 3)]:
            draw_c.ellipse([cx - r, cy - r, cx + r, cy + r], outline=col, width=wid)
            draw_b.ellipse([cx - r, cy - r, cx + r, cy + r], outline=bcol, width=wid)

        # Ray filigree spokes inside each medallion
        for k in range(36):
            a = (k / 36.0) * math.pi * 2
            x0, y0 = cx + math.cos(a) * 142, cy + math.sin(a) * 142
            x1, y1 = cx + math.cos(a) * 174, cy + math.sin(a) * 174
            draw_c.line([(x0, y0), (x1, y1)], fill=(198, 154, 74), width=2)
            draw_b.line([(x0, y0), (x1, y1)], fill=225, width=2)

        # Stylized central silhouette per historical event
        if tag == "VALYRIA":
            for ox, sc in ((-52, 0.72), (52, 0.72), (0, 1.0)):
                pts = [(cx + ox - 72 * sc, cy + 84), (cx + ox - 16 * sc, cy - 42 * sc), (cx + ox + 16 * sc, cy - 42 * sc), (cx + ox + 72 * sc, cy + 84)]
                draw_c.polygon(pts, fill=(176, 134, 62), outline=(232, 194, 108))
                draw_b.polygon(pts, fill=215, outline=245)
            for dx in (-55, -20, 15, 50):
                draw_c.arc([cx + dx - 28, cy - 118, cx + dx + 28, cy - 38], 185, 355, fill=(238, 190, 96), width=4)
                draw_b.arc([cx + dx - 28, cy - 118, cx + dx + 28, cy - 38], 185, 355, fill=238, width=4)
        elif tag == "CONQUEST":
            for side in (-1, 1):
                wings = [(cx, cy + 12), (cx + side * 124, cy - 84), (cx + side * 62, cy - 14), (cx + side * 102, cy + 44), (cx + side * 48, cy + 28)]
                draw_c.polygon(wings, fill=(195, 148, 68), outline=(240, 200, 112))
                draw_b.polygon(wings, fill=225, outline=248)
            for hx, hy in ((-28, -58), (0, -76), (28, -58)):
                draw_c.line([(cx, cy - 10), (cx + hx, cy + hy)], fill=(232, 188, 98), width=6)
                draw_c.ellipse([cx + hx - 10, cy + hy - 10, cx + hx + 10, cy + hy + 10], fill=(242, 202, 114))
                draw_b.line([(cx, cy - 10), (cx + hx, cy + hy)], fill=242, width=6)
            draw_c.ellipse([cx - 24, cy - 28, cx + 24, cy + 68], fill=(214, 168, 84))
            draw_b.ellipse([cx - 24, cy - 28, cx + 24, cy + 68], fill=240)
        elif tag == "REBELLION":
            # Crowned stag center + flanking wolf & lion medallions
            draw_c.ellipse([cx - 46, cy - 42, cx + 46, cy + 50], fill=(208, 164, 78), outline=(240, 206, 120), width=3)
            draw_b.ellipse([cx - 46, cy - 42, cx + 46, cy + 50], fill=230, outline=250, width=3)
            for s in (-1, 1):
                draw_c.line([(cx + s * 16, cy - 38), (cx + s * 62, cy - 108)], fill=(236, 196, 110), width=5)
                draw_c.line([(cx + s * 36, cy - 72), (cx + s * 78, cy - 68)], fill=(236, 196, 110), width=4)
                draw_b.line([(cx + s * 16, cy - 38), (cx + s * 62, cy - 108)], fill=245, width=5)
                draw_c.ellipse([cx + s * 86 - 24, cy - 14, cx + s * 86 + 24, cy + 34], fill=(176, 134, 62), outline=(232, 190, 102), width=3)
                draw_b.ellipse([cx + s * 86 - 24, cy - 14, cx + s * 86 + 24, cy + 34], fill=215, outline=242, width=3)
        else:  # BREACH
            draw_c.polygon([(cx - 105, cy + 84), (cx - 105, cy + 4), (cx - 12, cy + 4), (cx + 12, cy + 32), (cx + 105, cy + 4), (cx + 105, cy + 84)], fill=(164, 134, 72), outline=(228, 192, 110))
            draw_b.polygon([(cx - 105, cy + 84), (cx - 105, cy + 4), (cx - 12, cy + 4), (cx + 12, cy + 32), (cx + 105, cy + 4), (cx + 105, cy + 84)], fill=220, outline=248)
            for r in range(-2, 3):
                draw_c.line([(cx - 88, cy - 96), (cx + r * 14, cy + 46)], fill=(238, 200, 120), width=4)
                draw_b.line([(cx - 88, cy - 96), (cx + r * 14, cy + 46)], fill=248, width=4)

        # Inscription text along bottom of medallion
        draw_c.text((cx, cy + 108), tag, fill=(232, 192, 106), font=font_sm, anchor="mm")
        draw_b.text((cx, cy + 108), tag, fill=240, font=font_sm, anchor="mm")

    # Apply subtle metallic grain
    arr = np.array(img, dtype=np.float32)
    n = periodic_fbm(512, octaves=4, base_freq=8, seed=55)
    n_tile = np.tile(n, (1, 4))
    arr *= (0.86 + 0.24 * n_tile)[..., None]
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode="RGB").save(TEX_DIR / "got_astrolabe_relief.png", optimize=True)

    b_arr = gaussian_filter(np.array(bump, dtype=np.float32) / 255.0, sigma=0.8)
    Image.fromarray(height_to_normal(b_arr, strength=4.0), mode="RGB").save(TEX_DIR / "got_astrolabe_normal.png", optimize=True)


def create_lofted_mesh(rings: list[tuple[np.ndarray, float, float]], sections: int = 12) -> trimesh.Trimesh:
    angles = np.linspace(0, 2 * np.pi, sections, endpoint=False)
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
    """Create 4 signature sculpted GLB silhouettes for GoT landmarks & sea ships."""
    MODEL_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Titan of Braavos (straddling bronze colossus legs + torso + crested helm + raised sword)
    parts = []
    for side in (-1, 1):
        leg = create_lofted_mesh([
            (np.array([side * 1.35, 0.0, 0.0]), 0.36, 0.44),
            (np.array([side * 1.05, 1.35, 0.05]), 0.30, 0.34),
            (np.array([side * 0.65, 2.75, 0.0]), 0.38, 0.40),
        ], sections=10)
        parts.append(leg)
    torso = create_lofted_mesh([
        (np.array([0.0, 2.65, 0.0]), 0.85, 0.52),
        (np.array([0.0, 3.60, 0.0]), 0.72, 0.46),
        (np.array([0.0, 4.45, 0.0]), 0.98, 0.56),
        (np.array([0.0, 4.85, 0.0]), 0.42, 0.38),
    ], sections=12)
    head = trimesh.creation.cylinder(radius=0.34, height=0.72, sections=10)
    head.apply_translation([0.0, 5.28, 0.0])
    crest = trimesh.creation.box(extents=[0.18, 0.55, 0.72])
    crest.apply_translation([0.0, 5.78, 0.0])
    arm = trimesh.creation.cylinder(radius=0.18, height=1.65, sections=8)
    arm.apply_transform(trimesh.transformations.rotation_matrix(-0.48, [0, 0, 1]))
    arm.apply_translation([1.18, 4.85, 0.0])
    sword = trimesh.creation.box(extents=[0.12, 1.45, 0.22])
    sword.apply_transform(trimesh.transformations.rotation_matrix(-0.22, [0, 0, 1]))
    sword.apply_translation([1.68, 5.95, 0.0])
    parts.extend([torso, head, crest, arm, sword])
    export_glb(trimesh.util.concatenate(parts), "titan_braavos.glb")

    # 2. Dragonstone Swept Dragon-Wing Citadel Spire
    d_parts = []
    citadel = create_lofted_mesh([
        (np.array([0.0, 0.0, 0.0]), 1.65, 1.35),
        (np.array([0.0, 1.2, 0.0]), 1.25, 1.02),
        (np.array([0.0, 2.4, -0.15]), 0.86, 0.78),
        (np.array([0.0, 3.7, -0.25]), 0.44, 0.42),
        (np.array([0.0, 4.6, -0.30]), 0.10, 0.10),
    ], sections=10)
    d_parts.append(citadel)
    for side in (-1, 1):
        wing = trimesh.creation.box(extents=[2.6, 1.8, 0.24])
        wing.apply_transform(trimesh.transformations.rotation_matrix(side * 0.45, [0, 0, 1]))
        wing.apply_transform(trimesh.transformations.rotation_matrix(side * -0.22, [0, 1, 0]))
        wing.apply_translation([side * 1.45, 2.05, 0.25])
        horn = trimesh.creation.cone(radius=0.34, height=2.2, sections=8)
        horn.apply_transform(trimesh.transformations.rotation_matrix(side * -0.24, [0, 0, 1]))
        horn.apply_translation([side * 1.15, 2.55, -0.45])
        d_parts.extend([wing, horn])
    export_glb(trimesh.util.concatenate(d_parts), "dragonstone_spire.glb")

    # 3. Weirwood Heart Tree (gnarled trunk + spreading boughs + layered canopy discs)
    w_parts = []
    trunk = create_lofted_mesh([
        (np.array([0.0, 0.0, 0.0]), 0.62, 0.58),
        (np.array([0.04, 0.85, 0.02]), 0.40, 0.38),
        (np.array([-0.03, 1.75, -0.02]), 0.34, 0.34),
        (np.array([0.0, 2.55, 0.0]), 0.16, 0.16),
    ], sections=10)
    w_parts.append(trunk)
    for k in range(5):
        a = (k / 5.0) * math.pi * 2 + 0.3
        bough = trimesh.creation.cylinder(radius=0.14, height=1.55, sections=7)
        bough.apply_transform(trimesh.transformations.rotation_matrix(0.72, [math.sin(a), 0, -math.cos(a)]))
        bough.apply_translation([math.cos(a) * 0.65, 2.15, math.sin(a) * 0.65])
        w_parts.append(bough)
    export_glb(trimesh.util.concatenate(w_parts), "weirwood_tree.glb")

    # 4. Clockwork Galleon Ship (hull + keel + 2 masts + billowing sails)
    s_parts = []
    hull = trimesh.creation.box(extents=[0.78, 0.42, 2.45])
    bow = trimesh.creation.cone(radius=0.39, height=0.95, sections=6)
    bow.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [1, 0, 0]))
    bow.apply_translation([0.0, 0.04, -1.65])
    stern = trimesh.creation.box(extents=[0.72, 0.46, 0.65])
    stern.apply_translation([0.0, 0.32, 0.88])
    mast1 = trimesh.creation.cylinder(radius=0.06, height=1.95, sections=6)
    mast1.apply_translation([0.0, 1.05, -0.15])
    sail1 = trimesh.creation.box(extents=[1.15, 0.92, 0.07])
    sail1.apply_translation([0.0, 1.25, -0.22])
    mast2 = trimesh.creation.cylinder(radius=0.05, height=1.42, sections=6)
    mast2.apply_translation([0.0, 0.88, 0.62])
    sail2 = trimesh.creation.box(extents=[0.82, 0.66, 0.07])
    sail2.apply_translation([0.0, 1.05, 0.56])
    s_parts.extend([hull, bow, stern, mast1, sail1, mast2, sail2])
    export_glb(trimesh.util.concatenate(s_parts), "clockwork_ship.glb")


LANDMARK_SPECS = [
    # 8 Hero Animated Multi-Part Clockwork Dioramas
    {
        "id": "kings-landing",
        "name": "King's Landing",
        "region": "The Crownlands",
        "house": "House Baratheon / Lannister",
        "seat": "The Red Keep & Iron Throne",
        "heroTier": "hero",
        "tourOrder": 1,
        "lon": 19.08,
        "lat": 3.95,
        "sigilColors": ["#e2b74c", "#1a140c"],
        "sigilIcon": "stag",
        "lore": "Capital of the Seven Kingdoms perched above Blackwater Bay, ringed by coastal walls, the Great Sept dome, and the towering Red Keep.",
        "mechanism": "8-spiked sunburst gear ring + sunken perimeter cogs drive rack-and-pinion Red Keep spires upward with crowning royal gear.",
    },
    {
        "id": "winterfell",
        "name": "Winterfell",
        "region": "The North",
        "house": "House Stark",
        "seat": "Ancestral Seat of the Kings in the North",
        "heroTier": "hero",
        "tourOrder": 5,
        "lon": 14.56,
        "lat": 26.61,
        "sigilColors": ["#9aa7b2", "#20272e"],
        "sigilIcon": "wolf",
        "lore": "Ancient granite fortress warmed by geothermal springs, paired with an enclosed Godswood housing a weeping white Weirwood Heart Tree.",
        "mechanism": "Fluted iron Direwolf bevel gear unfolds double octagon curtain walls, Great Keep, smoking crypt towers, and bridged Godswood.",
    },
    {
        "id": "the-wall",
        "name": "The Wall & Castle Black",
        "region": "The Gift / Beyond the Wall",
        "house": "The Night's Watch",
        "seat": "Castle Black",
        "heroTier": "hero",
        "tourOrder": 6,
        "lon": 18.85,
        "lat": 34.89,
        "sigilColors": ["#9dd9f3", "#1b242c"],
        "sigilIcon": "wall",
        "lore": "300-mile colossal barrier of ice and steel spanning the northern frontier, scaled by Castle Black's timber winch-cage elevator.",
        "mechanism": "Horizontal & vertical timber cogwheels drive metal chains and a climbing cage lift up the sawtooth-plated ice cliff.",
    },
    {
        "id": "the-eyrie",
        "name": "The Eyrie",
        "region": "The Vale of Arryn",
        "house": "House Arryn",
        "seat": "Giant's Lance Summit",
        "heroTier": "hero",
        "tourOrder": 3,
        "lon": 19.94,
        "lat": 12.21,
        "sigilColors": ["#4c86c6", "#f2efe8"],
        "sigilIcon": "falcon",
        "lore": "Impregnable white-stone sky fortress balanced atop the Mountains of the Moon with open Moon Door precipices.",
        "mechanism": "Open-arch colonnade exposes spinning brass cogs lifting stacked ribbed rotunda drums, 4 needle towers, and Falcon-Moon finial.",
    },
    {
        "id": "pyke",
        "name": "Pyke",
        "region": "The Iron Islands",
        "house": "House Greyjoy",
        "seat": "Sea-Stack Citadel of Pyke",
        "heroTier": "hero",
        "tourOrder": 4,
        "lon": 7.55,
        "lat": 11.06,
        "sigilColors": ["#d9ad45", "#161618"],
        "sigilIcon": "kraken",
        "lore": "Storm-lashed fortress split across jagged sea stacks off Ironman's Bay, linked by swaying timber and rope suspension bridges.",
        "mechanism": "Telescoping basalt spires separate above churning coastal ripples as chain-driven suspension spans lock towers together.",
    },
    {
        "id": "dragonstone",
        "name": "Dragonstone",
        "region": "Blackwater Bay",
        "house": "House Targaryen",
        "seat": "Dragonmont Volcanic Citadel",
        "heroTier": "hero",
        "tourOrder": 2,
        "lon": 24.35,
        "lat": 7.05,
        "sigilColors": ["#c6382b", "#181416"],
        "sigilIcon": "dragon",
        "lore": "Ancient obsidian island stronghold carved into dragon silhouettes at the mouth of Blackwater Bay.",
        "mechanism": "Saw-toothed crimson Targaryen gear unfolds sculpted volcanic dragon wings and obsidian causeway spires.",
    },
    {
        "id": "braavos",
        "name": "Braavos",
        "region": "The Free Cities (Essos)",
        "house": "The Iron Bank & Sealord",
        "seat": "Titan Harbor & Arsenal",
        "heroTier": "hero",
        "tourOrder": 7,
        "lon": 30.98,
        "lat": 16.24,
        "sigilColors": ["#dfb350", "#1e2a36"],
        "sigilIcon": "titan",
        "lore": "Misty canal metropolis of islands guarded by the colossal bronze Titan straddling the harbor mouth.",
        "mechanism": "Rolling golden Iron Bank coin-gears assemble the straddling Titan colossus as trading ships pass beneath its legs.",
    },
    {
        "id": "meereen",
        "name": "Meereen",
        "region": "Slaver's Bay (Essos)",
        "house": "House Targaryen (Conquered)",
        "seat": "The Great Pyramid",
        "heroTier": "hero",
        "tourOrder": 9,
        "lon": 67.13,
        "lat": -9.61,
        "sigilColors": ["#d69e47", "#3d291a"],
        "sigilIcon": "pyramid",
        "lore": "Ancient sandstone metropolis dominated by an 800-foot stepped pyramid overlooking Slaver's Bay.",
        "mechanism": "Concentric square pyramid tiers telescope vertically in sequence, crowned by a pivoting golden Harpy finial.",
    },
    # 12 Secondary Clockwork Strongholds & Landmarks
    {
        "id": "last-hearth",
        "name": "Last Hearth",
        "region": "The North",
        "house": "House Umber",
        "seat": "Northern Border Keep",
        "heroTier": "landmark",
        "tourOrder": 0,
        "lon": 19.37,
        "lat": 31.33,
        "sigilColors": ["#b46042", "#2e241f"],
        "sigilIcon": "chains",
        "lore": "Northernmost stronghold south of the Wall — first bastion struck in Season 8 as icy map tiles flip southward.",
        "mechanism": "Square granite keep locked with crossed chain rings and Season 8 frost-reactive ground plates.",
    },
    {
        "id": "dreadfort",
        "name": "The Dreadfort",
        "region": "The North",
        "house": "House Bolton",
        "seat": "Weeping Water Citadel",
        "heroTier": "landmark",
        "tourOrder": 0,
        "lon": 19.91,
        "lat": 27.36,
        "sigilColors": ["#943030", "#221b1d"],
        "sigilIcon": "flayed",
        "lore": "Spiked dark-stone fortress beside the Weeping Water known for grim triangular merlons and serrated iron gates.",
        "mechanism": "Sawtooth iron ring rotates beneath spiked triangular bastion towers.",
    },
    {
        "id": "white-harbor",
        "name": "White Harbor",
        "region": "The North",
        "house": "House Manderly",
        "seat": "New Castle & Wolf's Den",
        "heroTier": "landmark",
        "tourOrder": 0,
        "lon": 16.93,
        "lat": 21.37,
        "sigilColors": ["#4c8f88", "#e5dec9"],
        "sigilIcon": "trident",
        "lore": "Principal northern port city sitting at the mouth of the White Knife overlooking the Bite.",
        "mechanism": "Whitewashed harbor seawalls and twin lighthouse cogs pivot around the White Knife estuary.",
    },
    {
        "id": "the-twins",
        "name": "The Twins",
        "region": "The Riverlands",
        "house": "House Frey",
        "seat": "The Crossing",
        "heroTier": "landmark",
        "tourOrder": 0,
        "lon": 13.30,
        "lat": 14.47,
        "sigilColors": ["#657ea3", "#cfc7b4"],
        "sigilIcon": "twins",
        "lore": "Twin fortified keeps straddling the Green Fork of the Trident, joined by an armored stone arched bridge.",
        "mechanism": "Dual meshed cogwheels slide along twin rail tracks to lock the central Water Tower bridge.",
    },
    {
        "id": "riverrun",
        "name": "Riverrun",
        "region": "The Riverlands",
        "house": "House Tully",
        "seat": "Trident Confluence",
        "heroTier": "landmark",
        "tourOrder": 0,
        "lon": 13.31,
        "lat": 9.49,
        "sigilColors": ["#3a6b8c", "#a34636"],
        "sigilIcon": "trout",
        "lore": "Three-sided sandstone fortress protected by sluice-gates where the Tumblestone meets the Red Fork.",
        "mechanism": "Triangular keep and waterwheel gears raise sluice-gate walls above the river confluence.",
    },
    {
        "id": "harrenhal",
        "name": "Harrenhal",
        "region": "The Riverlands",
        "house": "House Hoare / Strong (Ruins)",
        "seat": "The Five Blackened Towers",
        "heroTier": "landmark",
        "tourOrder": 0,
        "lon": 16.90,
        "lat": 8.38,
        "sigilColors": ["#4e4640", "#1a1715"],
        "sigilIcon": "ruin",
        "lore": "Colossal half-melted five-towered fortress on the northern shore of the Gods Eye, scarred by Balerion's flame.",
        "mechanism": "Charred monolithic towers tilt upward around a darkened volcanic cog ring.",
    },
    {
        "id": "casterly-rock",
        "name": "Casterly Rock",
        "region": "The Westerlands",
        "house": "House Lannister",
        "seat": "Gold-Veined Mountain Keep",
        "heroTier": "landmark",
        "tourOrder": 0,
        "lon": 7.05,
        "lat": 6.15,
        "sigilColors": ["#c69b3a", "#7e1f1c"],
        "sigilIcon": "lion",
        "lore": "Carved granite mountain promontory riddled with gold-mine galleries towering over Lannisport and the Sunset Sea.",
        "mechanism": "Crimson-and-gold 16-tooth Lannister gear spins beneath terraced cliffside halls and Lion's Mouth arch.",
    },
    {
        "id": "storms-end",
        "name": "Storm's End",
        "region": "The Stormlands",
        "house": "House Baratheon",
        "seat": "Shipbreaker Bay Drum Tower",
        "heroTier": "landmark",
        "tourOrder": 0,
        "lon": 22.71,
        "lat": -0.66,
        "sigilColors": ["#d6aa3e", "#2b2418"],
        "sigilIcon": "stag",
        "lore": "Massive windowless curved drum tower built to withstand the howling gales of Shipbreaker Bay.",
        "mechanism": "Armored cylindrical keep telescopes from a heavy battered sea-wall ring.",
    },
    {
        "id": "highgarden",
        "name": "Highgarden",
        "region": "The Reach",
        "house": "House Tyrell",
        "seat": "Mander River Seat",
        "heroTier": "landmark",
        "tourOrder": 0,
        "lon": 10.71,
        "lat": -2.77,
        "sigilColors": ["#dfc058", "#355c37"],
        "sigilIcon": "rose",
        "lore": "Three concentric rings of cream-white stone encircling lush labyrinthine gardens beside the Mander.",
        "mechanism": "Three counter-rotating terraced wall rings bloom open like a mechanical golden rose.",
    },
    {
        "id": "oldtown",
        "name": "Oldtown & The Citadel",
        "region": "The Reach",
        "house": "House Hightower / Maesters",
        "seat": "The Hightower & Citadel",
        "heroTier": "landmark",
        "tourOrder": 0,
        "lon": 7.75,
        "lat": -6.57,
        "sigilColors": ["#d4af57", "#36454f"],
        "sigilIcon": "beacon",
        "lore": "Oldest city in Westeros, home to the Maesters' Citadel (where the hanging astrolabe sits) and the towering Hightower lighthouse.",
        "mechanism": "Multi-stage astronomical spyglass spire telescopes skyward crowned by an animated rotating beacon flame.",
    },
    {
        "id": "sunspear",
        "name": "Sunspear",
        "region": "Dorne",
        "house": "House Martell",
        "seat": "Sandship & Tower of the Sun",
        "heroTier": "landmark",
        "tourOrder": 0,
        "lon": 24.59,
        "lat": -8.93,
        "sigilColors": ["#df7f2e", "#f0c250"],
        "sigilIcon": "sun",
        "lore": "Sun-drenched Dornish mudbrick-and-gold palace crowned by the Spear Tower and gilded Sunburst dome.",
        "mechanism": "Radiating desert pavilion arcs expand around a rising golden Spear-piercing-Sun spire.",
    },
    {
        "id": "pentos",
        "name": "Pentos",
        "region": "The Free Cities (Essos)",
        "house": "Magisters of Pentos",
        "seat": "Bay of Pentos Palace",
        "heroTier": "landmark",
        "tourOrder": 0,
        "lon": 31.13,
        "lat": 4.63,
        "sigilColors": ["#d8a556", "#583d29"],
        "sigilIcon": "dome",
        "lore": "Wealthy trading port on the western Essosi bay characterized by square brick towers and gilded hemispherical domes.",
        "mechanism": "Dual curved harbor arms swing outward around a central brass merchant dome.",
    },
    {
        "id": "vaes-dothrak",
        "name": "Vaes Dothrak",
        "region": "The Dothraki Sea (Essos)",
        "house": "The Dosh Khaleen",
        "seat": "The Horse Gate",
        "heroTier": "landmark",
        "tourOrder": 8,
        "lon": 64.94,
        "lat": -1.14,
        "sigilColors": ["#c69049", "#473524"],
        "sigilIcon": "horse",
        "lore": "Sacred metropolis beneath the Mother of Mountains, entered beneath two colossal bronze rearing stallions.",
        "mechanism": "Paired bronze horse-arch arms pivot skyward around a ribbed wooden canvas-tent pavilion.",
    },
    {
        "id": "qarth",
        "name": "Qarth",
        "region": "The Jade Gate (Essos)",
        "house": "The Thirteen / Pureborn",
        "seat": "Triple Walls of Qarth",
        "heroTier": "landmark",
        "tourOrder": 0,
        "lon": 87.98,
        "lat": -34.59,
        "sigilColors": ["#e3c068", "#2d4c54"],
        "sigilIcon": "gate",
        "lore": "The Greatest City That Ever Was or Will Be, guarded by three concentric carved sandstone, bronze, and black-iron walls.",
        "mechanism": "Three concentric slotted city walls telescope in staggered height above the Jade Sea harbor.",
    },
    {
        "id": "old-valyria",
        "name": "Old Valyria (The Doom)",
        "region": "Smoking Sea (Essos)",
        "house": "Shattered Freehold",
        "seat": "Fourteen Flames Ruins",
        "heroTier": "landmark",
        "tourOrder": 0,
        "lon": 54.75,
        "lat": -22.23,
        "sigilColors": ["#cf5126", "#231a18"],
        "sigilIcon": "volcano",
        "lore": "Shattered volcanic peninsula still smoldering beneath the Smoking Sea centuries after the Doom.",
        "mechanism": "Fractured charcoal spires and glowing magma-cracked gears turn slowly amid volcanic ash.",
    },
]


def sample_landscape_features(layers: dict[str, dict], land_mask: np.ndarray) -> dict:
    """Sample mountain peak and forest cone world coordinates from GIS masks."""
    rng = np.random.default_rng(2026)

    # 1. Mountain peaks along ridge mask + GIS mountain polygons
    coords_lin = np.linspace(-WORLD_SIZE * 0.5, WORLD_SIZE * 0.5, ATLAS_RES, dtype=np.float32)
    zz, xx = np.meshgrid(coords_lin, coords_lin, indexing="ij")
    lon = xx / DEG_SCALE + CENTER_LON
    lat = CENTER_LAT - zz / DEG_SCALE
    ridge = create_mountain_ridge_mask(lon, lat)

    mount_img = Image.new("L", (ATLAS_RES, ATLAS_RES), 0)
    for feat in layers["got_landscape"]["features"]:
        if "mount" in (feat.get("properties", {}).get("type") or "").lower():
            draw_geojson_polys(ImageDraw.Draw(mount_img), [feat], ATLAS_RES, 255)
    gis_mount = (np.array(mount_img, dtype=np.float32) / 255.0) > 0.4
    mount_field = np.maximum(ridge, gis_mount.astype(np.float32) * 0.65)

    peaks = []
    landmark_xy = [lonlat_to_world(lm["lon"], lm["lat"]) for lm in LANDMARK_SPECS]
    for _ in range(9500):
        if len(peaks) >= 260:
            break
        px = int(rng.integers(40, ATLAS_RES - 40))
        py = int(rng.integers(40, ATLAS_RES - 40))
        if not land_mask[py, px]:
            continue
        mv = float(mount_field[py, px])
        if mv < 0.36 or rng.random() > mv:
            continue
        wx = float(xx[py, px])
        wz = float(zz[py, px])
        # Keep away from castles, riveted south plaques, and coastal sea cliffs
        if any((abs(wx - lx) < 10.5 and -9.5 < (wz - lz) < 12.5) for lx, lz in landmark_xy):
            continue
        if any(math.hypot(wx - p[0], wz - p[1]) < 3.6 for p in peaks):
            continue
        # Ensure inland buffer so mountain bases never overhang steep ocean cliffs
        if not np.all(land_mask[py - 10 : py + 11 : 10, px - 10 : px + 11 : 10]):
            continue
        peaks.append([round(wx, 2), round(wz, 2), round(0.75 + mv * 1.35, 2)])

    # 2. Forest cone trees inside GIS forest polygons + Haunted Forest north of Wall
    forest_img = Image.new("L", (ATLAS_RES, ATLAS_RES), 0)
    for feat in layers["got_landscape"]["features"]:
        if "forest" in (feat.get("properties", {}).get("type") or "").lower():
            draw_geojson_polys(ImageDraw.Draw(forest_img), [feat], ATLAS_RES, 255)
    f_mask = (np.array(forest_img, dtype=np.float32) / 255.0) > 0.4

    trees = []
    for _ in range(110000):
        if len(trees) >= 2400:
            break
        px = int(rng.integers(32, ATLAS_RES - 32))
        py = int(rng.integers(32, ATLAS_RES - 32))
        if not land_mask[py, px]:
            continue
        in_gis_f = bool(f_mask[py, px])
        ln, lt = float(lon[py, px]), float(lat[py, px])
        in_north_woods = (ln < 24.0) and (lt > 24.0) and (lt < 41.0) and (mount_field[py, px] < 0.45) and (rng.random() < 0.36)
        in_westeros_woods = (ln < 25.0) and (lt > -3.0) and (lt < 20.0) and (mount_field[py, px] < 0.35) and (rng.random() < 0.14)
        if not (in_gis_f or in_north_woods or in_westeros_woods):
            continue
        if mount_field[py, px] > 0.62:
            continue
        wx = float(xx[py, px])
        wz = float(zz[py, px])
        # Exclude castle footprints AND south-side riveted plaque rectangles
        if any((abs(wx - lx) < 8.5 and -7.5 < (wz - lz) < 11.5) for lx, lz in landmark_xy):
            continue
        trees.append([round(wx, 2), round(wz, 2), round(float(rng.uniform(0.65, 1.35)), 2)])

    return {"peaks": peaks, "trees": trees}


def main() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    TEX_DIR.mkdir(parents=True, exist_ok=True)
    MODEL_DIR.mkdir(parents=True, exist_ok=True)

    layer_names = [
        "got_continents",
        "got_islands",
        "got_lakes",
        "got_rivers",
        "got_roads",
        "got_wall",
        "got_landscape",
        "got_locations",
        "got_regions",
    ]
    layers = {name: fetch_gis(name, f"{GIS_BASE}{name}.geojson") for name in layer_names}
    print("Loaded GIS layers; building heightmap & 2K cartographic wood atlas...")

    heights_1024, albedo_2048, normal_2048, land_mask = build_terrain_and_atlas(layers)
    heights_1024.astype(np.float32).tofile(DATA_DIR / "got_terrain_heights.bin")
    Image.fromarray(albedo_2048, mode="RGB").save(TEX_DIR / "got_atlas_albedo.jpg", quality=90, optimize=True)
    Image.fromarray(normal_2048, mode="RGB").save(TEX_DIR / "got_atlas_normal.jpg", quality=88, optimize=True)

    print("Generating Astrolabe historical relief maps...")
    generate_astrolabe_relief_textures()

    print("Generating sculpted GLB models...")
    generate_sculpted_glbs()

    print("Sampling mountain prisms, forest cones, Wall spline, & landmarks...")
    sampled = sample_landscape_features(layers, land_mask)

    # Extract Wall polyline in world coords
    wall_pts = []
    for feat in layers["got_wall"]["features"]:
        geom = feat["geometry"]
        coords = geom["coordinates"][0] if geom["type"] == "MultiLineString" else geom["coordinates"]
        for lon, lat in coords:
            wx, wz = lonlat_to_world(lon, lat)
            wall_pts.append([round(wx, 2), round(wz, 2)])

    # Helper to sample heightmap at world (x, z)
    cell = WORLD_SIZE / (HEIGHT_RES - 1)
    half = WORLD_SIZE * 0.5

    def sample_h(x: float, z: float) -> float:
        gx = min(max((x + half) / cell, 0.0), HEIGHT_RES - 1.001)
        gz = min(max((z + half) / cell, 0.0), HEIGHT_RES - 1.001)
        ix, iz = int(gx), int(gz)
        return float(heights_1024[iz, ix])

    landmarks_out = []
    for lm in LANDMARK_SPECS:
        wx, wz = lonlat_to_world(lm["lon"], lm["lat"])
        entry = dict(lm)
        entry["x"] = round(wx, 2)
        entry["z"] = round(wz, 2)
        entry["baseY"] = round(max(0.55, sample_h(wx, wz)), 3)
        landmarks_out.append(entry)

    # Sea routes for animated clockwork ships
    ship_routes = [
        [lonlat_to_world(20.0, 3.5), lonlat_to_world(23.5, 5.2), lonlat_to_world(27.5, 4.6), lonlat_to_world(25.2, 2.2)], # Blackwater Bay -> Pentos
        [lonlat_to_world(26.0, 12.0), lonlat_to_world(29.8, 16.0), lonlat_to_world(27.5, 19.0), lonlat_to_world(23.5, 15.5)], # Narrow Sea -> Braavos
        [lonlat_to_world(4.8, 12.5), lonlat_to_world(6.8, 10.2), lonlat_to_world(5.6, 6.2), lonlat_to_world(3.8, 9.2)], # Iron Islands -> Lannisport
        [lonlat_to_world(43.0, -10.5), lonlat_to_world(52.0, -15.0), lonlat_to_world(63.8, -12.5), lonlat_to_world(54.0, -12.0)], # Volantis -> Slaver's Bay
        [lonlat_to_world(6.2, -7.2), lonlat_to_world(12.5, -11.5), lonlat_to_world(22.0, -10.8), lonlat_to_world(14.5, -9.2)], # Oldtown -> Dorne
    ]
    ship_routes_rounded = [[[round(p[0], 2), round(p[1], 2)] for p in route] for route in ship_routes]

    meta = {
        "worldSize": WORLD_SIZE,
        "resolution": HEIGHT_RES,
        "dishRadius": DISH_RADIUS,
        "dishLift": DISH_LIFT,
        "waterLevel": 0.0,
        "attribution": "Cartography derived from mapbox/GOT-Inspired-Map & Edchy/gotmap (cadaei, theMountainGoat, Tear, Werthead; world by George R.R. Martin, CC BY-NC-SA 3.0).",
        "wall": wall_pts,
        "landmarks": landmarks_out,
        "mountains": sampled["peaks"],
        "trees": sampled["trees"],
        "shipRoutes": ship_routes_rounded,
    }
    (DATA_DIR / "got_map.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"Done! Wrote heightmap ({HEIGHT_RES}x{HEIGHT_RES}), 2K atlas, {len(landmarks_out)} landmarks, {len(sampled['peaks'])} peaks, {len(sampled['trees'])} trees.")


if __name__ == "__main__":
    main()
