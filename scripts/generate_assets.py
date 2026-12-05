"""High-resolution procedural PBR texture and 512x512 Highland terrain generator for Hogwarts."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, sobel

ROOT = Path(__file__).resolve().parent.parent
TEX_DIR = ROOT / "public" / "textures"
DATA_DIR = ROOT / "public" / "data"


def periodic_fbm(size: int, octaves: int = 6, base_freq: int = 4, seed: int = 42) -> np.ndarray:
    """Seamlessly tileable 2D FBM noise in [0, 1] using periodic harmonics."""
    rng = np.random.default_rng(seed)
    y = np.linspace(0, 2 * np.pi, size, endpoint=False)
    x = np.linspace(0, 2 * np.pi, size, endpoint=False)
    yy, xx = np.meshgrid(y, x, indexing="ij")

    acc = np.zeros((size, size), dtype=np.float32)
    amp = 1.0
    norm = 0.0
    for oct_idx in range(octaves):
        freq = base_freq * (2**oct_idx)
        oct_val = np.zeros((size, size), dtype=np.float32)
        for _ in range(7):
            kx = int(rng.integers(1, max(2, freq)))
            ky = int(rng.integers(1, max(2, freq)))
            if rng.random() < 0.5:
                kx = -kx
            phase = float(rng.uniform(0, 2 * np.pi))
            oct_val += np.sin(kx * xx + ky * yy + phase)
        acc += (oct_val / 7.0) * amp
        norm += amp
        amp *= 0.5

    acc /= norm
    acc = (acc - acc.min()) / (acc.max() - acc.min() + 1e-8)
    return acc.astype(np.float32)


def height_to_normal(height: np.ndarray, strength: float = 3.5, wrap: bool = True) -> np.ndarray:
    """Convert a [0, 1] height field to an RGB tangent-space normal map."""
    mode = "wrap" if wrap else "nearest"
    dx = sobel(height, axis=1, mode=mode) * strength
    dy = sobel(height, axis=0, mode=mode) * strength
    nx = -dx
    ny = dy
    nz = np.ones_like(height)
    length = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-8
    rgb = np.stack([nx / length, ny / length, nz / length], axis=-1)
    return np.clip((rgb * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)


def save_rgb(path: Path, arr: np.ndarray) -> None:
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode="RGB").save(path, optimize=True)


def save_gray(path: Path, arr: np.ndarray) -> None:
    Image.fromarray(np.clip(arr * 255.0, 0, 255).astype(np.uint8), mode="L").save(path, optimize=True)


def generate_stone_textures(size: int = 1024) -> None:
    """Weathered honey-ochre & grey Scottish sandstone ashlar masonry (1024px)."""
    rows = 24
    cols = 12
    row_h = size // rows
    col_w = size // cols

    rng = np.random.default_rng(101)
    n_fine = periodic_fbm(size, octaves=6, base_freq=8, seed=11)
    n_grain = periodic_fbm(size, octaves=5, base_freq=20, seed=14)
    n_moss = periodic_fbm(size, octaves=5, base_freq=4, seed=12)

    height = np.ones((size, size), dtype=np.float32)
    block_tint = np.zeros((size, size), dtype=np.float32)
    block_warmth = np.zeros((size, size), dtype=np.float32)

    for r in range(rows):
        y0 = r * row_h
        y1 = min(size, y0 + row_h)
        offset = (col_w // 2) if (r % 2 == 1) else 0
        for c in range(cols):
            tint = float(rng.uniform(-0.14, 0.14))
            warm = float(rng.uniform(-0.08, 0.12))
            sx = (c * col_w + offset) % size
            ex = sx + col_w
            if ex <= size:
                block_tint[y0:y1, sx:ex] = tint
                block_warmth[y0:y1, sx:ex] = warm
            else:
                rem = ex - size
                block_tint[y0:y1, sx:size] = tint
                block_tint[y0:y1, 0:rem] = tint
                block_warmth[y0:y1, sx:size] = warm
                block_warmth[y0:y1, 0:rem] = warm

            # Vertical mortar & beveled ashlar edge
            for dx, hval in ((-1, 0.62), (0, 0.18), (1, 0.62)):
                height[y0:y1, (sx + dx) % size] = hval

        # Horizontal mortar & chamfered edge
        height[y0, :] = 0.16
        height[(y0 + 1) % size, :] = 0.58
        height[(y1 - 1) % size, :] = 0.58

    h_detail = np.clip(height * (0.74 + 0.18 * n_fine + 0.08 * n_grain), 0.0, 1.0)
    h_smooth = gaussian_filter(h_detail, sigma=0.75, mode="wrap")

    # Authentic Alnwick/Durham honey-sandstone + weathered grey patina
    base = np.zeros((size, size, 3), dtype=np.float32)
    base[..., 0] = 166 + block_tint * 125 + block_warmth * 75 + (n_fine - 0.5) * 34 + (n_grain - 0.5) * 18
    base[..., 1] = 148 + block_tint * 112 + block_warmth * 35 + (n_fine - 0.5) * 30 + (n_grain - 0.5) * 16
    base[..., 2] = 118 + block_tint * 95 - block_warmth * 25 + (n_fine - 0.5) * 26 + (n_grain - 0.5) * 14

    mortar_mask = np.clip(1.0 - height, 0.0, 1.0)
    base *= 1.0 - mortar_mask[..., None] * 0.52

    # Subtle weathered lichen / damp moss patches
    moss_mask = np.clip((n_moss - 0.58) * 2.1, 0.0, 0.42)
    moss_col = np.array([76.0, 86.0, 56.0], dtype=np.float32)
    base = base * (1.0 - moss_mask[..., None]) + moss_col * moss_mask[..., None]

    roughness = np.clip(0.86 - block_tint * 0.22 + (1.0 - n_fine) * 0.14 + mortar_mask * 0.12, 0.58, 0.98)

    save_rgb(TEX_DIR / "stone_albedo.png", base)
    save_rgb(TEX_DIR / "stone_normal.png", height_to_normal(h_smooth, strength=4.8))
    save_gray(TEX_DIR / "stone_roughness.png", roughness)


def generate_slate_textures(size: int = 1024) -> None:
    """Weathered Highland blue-grey slate roof shingles (1024px)."""
    rows = 30
    cols = 18
    row_h = size / rows
    col_w = size / cols
    rng = np.random.default_rng(202)
    noise = periodic_fbm(size, octaves=6, base_freq=10, seed=21)
    lichen = periodic_fbm(size, octaves=4, base_freq=5, seed=22)

    height = np.zeros((size, size), dtype=np.float32)
    tint_map = np.zeros((size, size), dtype=np.float32)

    for r in range(rows):
        y0 = int(r * row_h)
        y1 = int((r + 1) * row_h)
        offset = (col_w * 0.5) if (r % 2 == 1) else 0.0
        ramp = np.linspace(0.42, 1.0, max(1, y1 - y0), dtype=np.float32)[:, None]
        height[y0:y1, :] = ramp
        height[y0, :] = 0.12

        for c in range(cols):
            tint = float(rng.uniform(-0.12, 0.12))
            sx = int((c * col_w + offset) % size)
            ex = int(sx + col_w)
            if ex <= size:
                tint_map[y0:y1, sx:ex] = tint
            else:
                tint_map[y0:y1, sx:size] = tint
                tint_map[y0:y1, 0 : ex - size] = tint
            height[y0:y1, sx] = 0.18

    h_detail = np.clip(height * 0.8 + noise * 0.2, 0.0, 1.0)
    h_smooth = gaussian_filter(h_detail, sigma=0.65, mode="wrap")

    albedo = np.zeros((size, size, 3), dtype=np.float32)
    albedo[..., 0] = 54 + tint_map * 62 + (noise - 0.5) * 20
    albedo[..., 1] = 62 + tint_map * 66 + (noise - 0.5) * 22
    albedo[..., 2] = 74 + tint_map * 72 + (noise - 0.5) * 24

    # Subtle pale lichen flecks
    lichen_m = np.clip((lichen - 0.68) * 2.5, 0.0, 0.25)
    albedo = albedo * (1.0 - lichen_m[..., None]) + np.array([128.0, 132.0, 118.0]) * lichen_m[..., None]

    roughness = np.clip(0.54 + (1.0 - noise) * 0.26 - tint_map * 0.16, 0.36, 0.88)

    save_rgb(TEX_DIR / "slate_albedo.png", albedo)
    save_rgb(TEX_DIR / "slate_normal.png", height_to_normal(h_smooth, strength=4.2))
    save_gray(TEX_DIR / "slate_roughness.png", roughness)


def generate_window_textures(size: int = 512) -> None:
    """Dark leaded diamond-pane gothic glass + warm interior candlelight emissive map."""
    albedo = np.full((size, size, 3), 24.0, dtype=np.float32)
    emissive = np.zeros((size, size, 3), dtype=np.float32)
    noise = periodic_fbm(size, octaves=4, base_freq=8, seed=31)

    yy, xx = np.meshgrid(np.arange(size), np.arange(size), indexing="ij")

    # Diamond leaded glazing lattice across entire pane sheet
    d1 = np.abs(((xx + yy) % 24) - 12) < 1.3
    d2 = np.abs(((xx - yy) % 24) - 12) < 1.3
    v_bar = (xx % 64) < 3
    h_bar = (yy % 84) < 3
    lead = d1 | d2 | v_bar | h_bar

    glass = ~lead
    # Dark reflective glass in daylight
    albedo[glass, 0] = 32 + noise[glass] * 18
    albedo[glass, 1] = 38 + noise[glass] * 20
    albedo[glass, 2] = 46 + noise[glass] * 24

    # Lead cames
    albedo[lead] = np.array([22.0, 22.0, 24.0], dtype=np.float32)

    # Emissive glow (controlled per-atmosphere in shader/material: 0 in Sunny Day, warm in Dusk/Night)
    patch = (np.sin(xx * 0.045) * np.cos(yy * 0.038) * 0.5 + 0.5)
    glow = (0.35 + 0.65 * patch) * (0.8 + 0.25 * noise)
    emissive[glass, 0] = 255 * glow[glass]
    emissive[glass, 1] = 174 * glow[glass]
    emissive[glass, 2] = 74 * glow[glass]

    save_rgb(TEX_DIR / "window_albedo.png", albedo)
    save_rgb(TEX_DIR / "window_emissive.png", emissive)


def generate_cobble_textures(size: int = 512) -> None:
    """Courtyard flagstone / cobblestone paving."""
    noise = periodic_fbm(size, octaves=5, base_freq=10, seed=41)
    rows, cols = 16, 16
    rh, cw = size // rows, size // cols
    height = np.ones((size, size), dtype=np.float32)
    tint = np.zeros((size, size), dtype=np.float32)
    rng = np.random.default_rng(404)

    for r in range(rows):
        y0 = r * rh
        y1 = y0 + rh
        off = (cw // 2) if r % 2 else 0
        for c in range(cols):
            val = float(rng.uniform(-0.1, 0.1))
            sx = (c * cw + off) % size
            ex = sx + cw
            if ex <= size:
                tint[y0:y1, sx:ex] = val
            else:
                tint[y0:y1, sx:size] = val
                tint[y0:y1, 0 : ex - size] = val
            height[y0:y1, sx] = 0.22
        height[y0, :] = 0.22

    h = gaussian_filter(height * (0.75 + 0.25 * noise), sigma=0.75, mode="wrap")
    albedo = np.zeros((size, size, 3), dtype=np.float32)
    albedo[..., 0] = 114 + tint * 100 + (noise - 0.5) * 28
    albedo[..., 1] = 108 + tint * 95 + (noise - 0.5) * 26
    albedo[..., 2] = 98 + tint * 90 + (noise - 0.5) * 24
    albedo *= 0.58 + 0.42 * height[..., None]

    save_rgb(TEX_DIR / "cobble_albedo.png", albedo)
    save_rgb(TEX_DIR / "cobble_normal.png", height_to_normal(h, strength=3.8))


def generate_terrain_detail_textures(size: int = 1024) -> None:
    """Tileable Highland grass/heather/rock detail texture (1024px)."""
    n1 = periodic_fbm(size, octaves=6, base_freq=6, seed=51)
    n2 = periodic_fbm(size, octaves=5, base_freq=18, seed=52)
    h = gaussian_filter(0.6 * n1 + 0.4 * n2, sigma=0.7, mode="wrap")

    albedo = np.zeros((size, size, 3), dtype=np.float32)
    albedo[..., 0] = 186 + (n1 - 0.5) * 68 + (n2 - 0.5) * 38
    albedo[..., 1] = 194 + (n1 - 0.5) * 62 + (n2 - 0.5) * 34
    albedo[..., 2] = 172 + (n1 - 0.5) * 58 + (n2 - 0.5) * 30

    save_rgb(TEX_DIR / "terrain_albedo.png", albedo)
    save_rgb(TEX_DIR / "terrain_normal.png", height_to_normal(h, strength=4.2))


def generate_cliff_textures(size: int = 512) -> None:
    """Craggy Scottish basalt/granite cliff rock with moss veins."""
    n1 = periodic_fbm(size, octaves=6, base_freq=4, seed=61)
    n_strata = periodic_fbm(size, octaves=4, base_freq=12, seed=62)
    ridged = 1.0 - np.abs(n1 * 2.0 - 1.0)
    h = gaussian_filter(ridged * 0.7 + n_strata * 0.3, sigma=0.65, mode="wrap")

    albedo = np.zeros((size, size, 3), dtype=np.float32)
    albedo[..., 0] = 88 + ridged * 48 + (n_strata - 0.5) * 26
    albedo[..., 1] = 84 + ridged * 44 + (n_strata - 0.5) * 24
    albedo[..., 2] = 78 + ridged * 40 + (n_strata - 0.5) * 22

    moss = np.clip((n_strata - 0.62) * 2.4, 0.0, 0.55)
    albedo = albedo * (1.0 - moss[..., None]) + np.array([72.0, 92.0, 48.0]) * moss[..., None]

    save_rgb(TEX_DIR / "cliff_albedo.png", albedo)
    save_rgb(TEX_DIR / "cliff_normal.png", height_to_normal(h, strength=5.0))


def generate_hogwarts_terrain(res: int = 512, world_size: float = 760.0) -> None:
    """512x512 Scottish Highlands terrain matching reference layout."""
    coords = np.linspace(-world_size * 0.5, world_size * 0.5, res, dtype=np.float32)
    zz, xx = np.meshgrid(coords, coords, indexing="ij")

    n_broad = periodic_fbm(res, octaves=5, base_freq=2, seed=701)
    n_crag = 1.0 - np.abs(periodic_fbm(res, octaves=6, base_freq=5, seed=702) * 2.0 - 1.0)
    n_fine = periodic_fbm(res, octaves=4, base_freq=16, seed=703)
    crags = (n_crag**1.5) * 24.0 + (n_broad - 0.45) * 18.0 + (n_fine - 0.5) * 3.5

    height = 11.5 + crags * 0.62

    # 1. Black Lake basin + Sea Chasm right up under the Viaduct Bridge (x ~ 8, z ~ 22)!
    d_lake1 = np.sqrt(((xx + 24.0) / 172.0) ** 2 + ((zz - 144.0) / 112.0) ** 2)
    d_lake2 = np.sqrt(((xx + 115.0) / 96.0) ** 2 + ((zz - 75.0) / 92.0) ** 2)
    d_channel = np.sqrt(((xx + 22.0) / 58.0) ** 2 + ((zz - 64.0) / 48.0) ** 2)
    # Viaduct water chasm separating West Promontory from East Courtyard/Clock Tower
    d_chasm = np.exp(-((xx - 8.0) / 13.5) ** 2) * np.exp(-((zz - 22.0) / 22.0) ** 2)

    lake_mask = np.maximum.reduce([
        np.clip(1.0 - d_lake1, 0.0, 1.0),
        np.clip(1.0 - d_lake2, 0.0, 1.0),
        np.clip(1.0 - d_channel, 0.0, 1.0),
        d_chasm * 0.94,
    ])
    lake_smooth = np.clip((lake_mask - 0.06) * 2.3, 0.0, 1.0)
    lake_smooth = lake_smooth * lake_smooth * (3.0 - 2.0 * lake_smooth)
    height = height * (1.0 - lake_smooth) + (-10.0) * lake_smooth

    # 2. Hogwarts Castle West Promontory (Great Hall + Grand Staircase at (-15, -14), y = 25.0m)
    d_castle = np.sqrt(((xx + 15.0) / 36.0) ** 2 + ((zz + 14.0) / 36.0) ** 2)
    castle_plat = np.clip((1.0 - d_castle) * 2.7, 0.0, 1.0)
    castle_plat = castle_plat * castle_plat * (3.0 - 2.0 * castle_plat)
    height = height * (1.0 - castle_plat) + 25.0 * castle_plat

    # North Quad & Astronomy plateau (-4, -36)
    d_quad = np.sqrt(((xx + 2.0) / 34.0) ** 2 + ((zz + 36.0) / 22.0) ** 2)
    quad_plat = np.clip((1.0 - d_quad) * 2.5, 0.0, 1.0)
    quad_plat = quad_plat * quad_plat * (3.0 - 2.0 * quad_plat)
    height = height * (1.0 - quad_plat) + 25.0 * quad_plat

    # East Courtyard & Clock Tower terrace (x ~ 38, z ~ 12)
    d_east = np.sqrt(((xx - 38.0) / 22.0) ** 2 + ((zz - 12.0) / 22.0) ** 2)
    east_plat = np.clip((1.0 - d_east) * 2.6, 0.0, 1.0)
    east_plat = east_plat * east_plat * (3.0 - 2.0 * east_plat)
    height = height * (1.0 - east_plat) + 22.5 * east_plat

    # Ravine gully under Covered Wooden Bridge (x ~ 66, z ~ 14)
    d_wood_gully = np.exp(-((xx - 66.0) / 11.0) ** 2) * np.exp(-((zz - 14.0) / 18.0) ** 2)
    height -= d_wood_gully * 10.5

    # Greenhouses terrace (x ~ 86, z ~ -12) raised cleanly at y = 20.0m
    d_gh = np.sqrt(((xx - 86.0) / 28.0) ** 2 + ((zz + 12.0) / 24.0) ** 2)
    gh_plat = np.clip((1.0 - d_gh) * 2.8, 0.0, 1.0)
    gh_plat = gh_plat * gh_plat * (3.0 - 2.0 * gh_plat)
    height = height * (1.0 - gh_plat) + 20.0 * gh_plat

    # Bridge landing terrace (x ~ 84, z ~ 14)
    d_br_land = np.sqrt(((xx - 84.0) / 12.0) ** 2 + ((zz - 14.0) / 12.0) ** 2)
    br_plat = np.clip((1.0 - d_br_land) * 2.5, 0.0, 1.0)
    br_plat = br_plat * br_plat * (3.0 - 2.0 * br_plat)
    height = height * (1.0 - br_plat) + 18.2 * br_plat

    # 3. Quidditch Pitch flat valley meadow at (-142, -62)
    dx_q = xx + 142.0
    dz_q = zz + 62.0
    ca, sa = np.cos(-0.35), np.sin(-0.35)
    rx_q = dx_q * ca - dz_q * sa
    rz_q = dx_q * sa + dz_q * ca
    d_quid = np.sqrt((rx_q / 56.0) ** 2 + (rz_q / 78.0) ** 2)
    quid_plat = np.clip((1.0 - d_quid) * 3.4, 0.0, 1.0)
    quid_plat = quid_plat * quid_plat * (3.0 - 2.0 * quid_plat)
    height = height * (1.0 - quid_plat) + 11.5 * quid_plat

    # 4. Hagrid's Hut clearing at (106, 48) — broad flat garden plateau
    d_hagrid = np.sqrt(((xx - 105.0) / 26.0) ** 2 + ((zz - 49.0) / 26.0) ** 2)
    hag_plat = np.clip((1.0 - d_hagrid) * 3.0, 0.0, 1.0)
    hag_plat = hag_plat * hag_plat * (3.0 - 2.0 * hag_plat)
    height = height * (1.0 - hag_plat) + 14.5 * hag_plat

    # 5. Owlery rocky crag at (-64, -52)
    d_owl = np.sqrt(((xx + 64.0) / 14.0) ** 2 + ((zz + 52.0) / 14.0) ** 2)
    owl_plat = np.clip((1.0 - d_owl) * 2.1, 0.0, 1.0)
    owl_plat = owl_plat * owl_plat * (3.0 - 2.0 * owl_plat)
    height = height * (1.0 - owl_plat) + 31.0 * owl_plat

    # 6. Surrounding Scottish Highland mountain ring (r > 205m), snow-dusted high peaks in distance
    r = np.sqrt(xx * xx + zz * zz)
    ring = np.clip((r - 205.0) / 135.0, 0.0, 1.0) ** 1.45
    south_gap = 1.0 - 0.62 * np.exp(-((xx + 25.0) / 100.0) ** 2) * np.clip((zz - 120.0) / 155.0, 0.0, 1.0)
    height += ring * south_gap * (66.0 + crags * 2.5)

    # Re-apply subtle crag micro-relief on non-flat areas
    height = gaussian_filter(height, sigma=0.7).astype(np.float32)

    height.tofile(DATA_DIR / "terrain_heights.bin")

    meta = {
        "resolution": res,
        "worldSize": world_size,
        "waterLevel": 0.0,
        "castleBaseY": 25.0,
        "minY": float(height.min()),
        "maxY": float(height.max()),
    }
    (DATA_DIR / "terrain.json").write_text(json.dumps(meta, indent=2))
    print(f"Generated terrain: {res}x{res}, worldSize={world_size}, y=[{meta['minY']:.1f}, {meta['maxY']:.1f}]")


def main() -> None:
    TEX_DIR.mkdir(parents=True, exist_ok=True)
    DATA_DIR.mkdir(parents=True, exist_ok=True)

    generate_stone_textures()
    generate_slate_textures()
    generate_window_textures()
    generate_cobble_textures()
    generate_terrain_detail_textures()
    generate_cliff_textures()
    generate_hogwarts_terrain()
    print(f"Assets written to {TEX_DIR} and {DATA_DIR}")


if __name__ == "__main__":
    main()
