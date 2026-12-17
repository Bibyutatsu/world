"""Generate 512x512 Arrakis terrain heightmap, alpha-tested Dune textures, and sculpted GLB models."""

from __future__ import annotations

import json
import struct
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter
import trimesh

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "public" / "data"
TEX_DIR = ROOT / "public" / "textures" / "dune"
MODEL_DIR = ROOT / "public" / "models"

WORLD_SIZE = 760.0
RES = 512


def periodic_fbm(size: int, octaves: int = 5, base_freq: int = 3, seed: int = 42) -> np.ndarray:
    """Seamlessly tileable 2D FBM noise in [0, 1] using periodic trigonometric harmonics."""
    rng = np.random.default_rng(seed)
    axis = np.linspace(0, 2 * np.pi, size, endpoint=False, dtype=np.float32)
    yy, xx = np.meshgrid(axis, axis, indexing="ij")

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


def smoothstep(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def dist_to_segment(
    px: np.ndarray, pz: np.ndarray, ax: float, az: float, bx: float, bz: float
) -> tuple[np.ndarray, np.ndarray]:
    """Return (euclidean distance, normalized projection t in [0,1]) from grid to segment AB."""
    vx = bx - ax
    vz = bz - az
    len2 = vx * vx + vz * vz + 1e-8
    t = np.clip(((px - ax) * vx + (pz - az) * vz) / len2, 0.0, 1.0)
    dx = px - (ax + t * vx)
    dz = pz - (az + t * vz)
    return np.sqrt(dx * dx + dz * dz), t


def asymmetric_dune_wave(phase: np.ndarray, stoss_ratio: float = 0.74) -> np.ndarray:
    """Asymmetric Barchan/Star dune wave with gentle windward stoss and sharp leeward slip-face."""
    p = np.mod(phase, 1.0)
    lee_ratio = 1.0 - stoss_ratio
    # Gentle convex stoss climb, steep concave slip-face plunge, tiny crest roundness
    stoss = np.power(np.clip(p / stoss_ratio, 0.0, 1.0), 1.32)
    lee = np.power(np.clip((1.0 - p) / lee_ratio, 0.0, 1.0), 1.65)
    raw = np.where(p < stoss_ratio, stoss, lee)
    # Soften only the extreme razor tip slightly so 512x512 normals stay clean
    return np.power(np.clip(raw, 0.0, 1.0), 0.94)


def generate_arrakis_terrain() -> None:
    """Generate 512x512 Arrakis heightmap with Barchan/Star dunes, Shield Wall, Arrakeen & Sietch Tabr."""
    coords = np.linspace(-WORLD_SIZE * 0.5, WORLD_SIZE * 0.5, RES, dtype=np.float32)
    zz, xx = np.meshgrid(coords, coords, indexing="ij")

    n_broad = periodic_fbm(RES, octaves=5, base_freq=2, seed=108)
    n_med = periodic_fbm(RES, octaves=5, base_freq=6, seed=219)
    n_crag = 1.0 - np.abs(periodic_fbm(RES, octaves=6, base_freq=5, seed=331) * 2.0 - 1.0)
    n_ridge_hi = 1.0 - np.abs(periodic_fbm(RES, octaves=5, base_freq=13, seed=559) * 2.0 - 1.0)
    n_fine = periodic_fbm(RES, octaves=4, base_freq=18, seed=447)

    # 1. Sweeping wind-sculpted Barchan & Star Dune ridges
    # Prevailing wind blows NW -> SE
    u = xx * 0.72 + zz * 0.69
    v = -xx * 0.69 + zz * 0.72

    crescent_warp = (
        0.34 * np.sin(v * 0.024 + np.sin(u * 0.015) * 1.4)
        + 0.22 * (n_broad - 0.5)
        + 0.12 * (n_med - 0.5)
    )
    barchan1 = asymmetric_dune_wave(u / 54.0 + crescent_warp, stoss_ratio=0.74)
    barchan2 = asymmetric_dune_wave(
        (u * 0.88 - v * 0.48) / 36.0 + 0.28 * np.sin(v * 0.036) + 0.18 * (n_med - 0.5),
        stoss_ratio=0.72,
    )

    # Star Dune cross-arms peaking in central-east & south-west ergs
    star_arm1 = asymmetric_dune_wave(
        (v * 0.92 + u * 0.35) / 68.0 + 0.30 * np.sin(u * 0.022) + 0.2 * (n_broad - 0.5),
        stoss_ratio=0.66,
    )
    star_arm2 = asymmetric_dune_wave(
        (u * 0.38 - v * 0.92) / 62.0 + 0.26 * np.cos(v * 0.025) + 0.18 * (n_med - 0.5),
        stoss_ratio=0.68,
    )
    star_zone = smoothstep(0.32, 0.75, n_broad * 0.7 + 0.3 * np.sin(xx * 0.012) * np.cos(zz * 0.012) + 0.15)
    star_dunes = np.maximum(star_arm1, star_arm2 * 0.88)

    dune_relief = (
        barchan1 * 16.5
        + barchan2 * 5.2
        + star_dunes * star_zone * 12.0
        + (n_broad - 0.45) * 7.5
        + (n_fine - 0.5) * 0.8
    )
    height = 4.2 + dune_relief

    # 2. North-West Shield Wall escarpment & Habbanya Canyon Pass
    spine_pts = [
        (-255.0, 42.0),
        (-205.0, -24.0),
        (-152.0, -74.0),
        (-116.0, -96.0),
        (-68.0, -134.0),
        (-8.0, -162.0),
        (68.0, -184.0),
        (145.0, -206.0),
    ]
    d_wall = np.full_like(xx, 999.0)
    for idx in range(len(spine_pts) - 1):
        ax, az = spine_pts[idx]
        bx, bz = spine_pts[idx + 1]
        seg_d, _ = dist_to_segment(xx, zz, ax, az, bx, bz)
        d_wall = np.minimum(d_wall, seg_d)

    # Craggy multi-octave ridge erosion, spurs & gullies so Shield Wall looks rugged, not smooth
    d_wall_eroded = d_wall + (n_crag - 0.5) * 14.0 + (n_ridge_hi - 0.5) * 7.5
    wall_width = 36.0 + (n_med - 0.5) * 20.0 + (n_broad - 0.5) * 14.0
    wall_mask = 1.0 - smoothstep(7.0, wall_width, d_wall_eroded)
    gully_carve = np.abs(np.sin(xx * 0.088 + zz * 0.082 + n_med * 3.4)) * 0.65 + n_ridge_hi * 0.35
    strata_raw = n_crag * 4.2 + wall_mask * 2.6 + n_ridge_hi * 1.4
    strata_steps = (np.floor(strata_raw) + smoothstep(0.35, 0.85, np.mod(strata_raw, 1.0))) / 5.5
    wall_height = (
        46.0
        + (n_crag**1.35) * 32.0
        + (n_ridge_hi**1.4) * 18.0
        + strata_steps * 15.0
        + (n_broad - 0.4) * 18.0
        - (1.0 - gully_carve) * 11.0 * smoothstep(6.0, 26.0, d_wall_eroded)
    )

    # Habbanya Canyon Pass slicing NW->SE right through (-118, -94) with craggy stepped canyon walls
    d_pass, pass_t = dist_to_segment(xx, zz, -164.0, -142.0, -74.0, -52.0)
    pass_wobble = (n_med - 0.5) * 6.5 + (n_ridge_hi - 0.5) * 3.5
    pass_carve = 1.0 - smoothstep(9.0, 24.0, d_pass + pass_wobble)
    pass_floor = 18.0 + (n_fine - 0.5) * 1.5

    height = np.maximum(height, height * (1.0 - wall_mask) + wall_height * wall_mask)
    height = height * (1.0 - pass_carve * 0.94) + pass_floor * (pass_carve * 0.94)

    # 3. Protected Arrakeen Basin Plateau at (-38, -62), y = 14.0m
    arr_x, arr_z, arr_y = -38.0, -62.0, 14.0
    d_arr = np.sqrt(((xx - arr_x) / 34.0) ** 2 + ((zz - arr_z) / 34.0) ** 2)
    arr_plat = 1.0 - smoothstep(0.68, 1.18, d_arr)
    height = height * (1.0 - arr_plat) + arr_y * arr_plat

    # Flat south-east approach apron outside Arrakeen gate/landing pad
    d_apron = np.sqrt(((xx + 20.0) / 18.0) ** 2 + ((zz + 40.0) / 18.0) ** 2)
    apron_plat = 1.0 - smoothstep(0.55, 1.15, d_apron)
    height = height * (1.0 - apron_plat * 0.85) + 13.2 * (apron_plat * 0.85)

    # 4. Southern Sietch Tabr Rock Mesa at (102, 114) with craggy eroded buttresses
    # Towering sheer mesa massif at (114, 126) + carved cliff-fortress terrace at (95, 107)
    d_mesa = np.sqrt(((xx - 114.0) / 42.0) ** 2 + ((zz - 126.0) / 40.0) ** 2)
    mesa_mask = 1.0 - smoothstep(0.40, 1.08, d_mesa + (n_med - 0.5) * 0.18 + (n_ridge_hi - 0.5) * 0.09)
    mesa_h = 44.0 + (n_crag**1.35) * 16.0 + (n_ridge_hi**1.4) * 9.0 + (n_broad - 0.5) * 6.0
    height = np.maximum(height, height * (1.0 - mesa_mask) + mesa_h * mesa_mask)

    # Carved Sietch Tabr fortress ledge/amphitheater at (95, 107), y = 26.0m
    st_x, st_z, st_y = 95.0, 107.0, 26.0
    d_sietch = np.sqrt(((xx - st_x) / 18.0) ** 2 + ((zz - st_z) / 18.0) ** 2)
    sietch_plat = 1.0 - smoothstep(0.55, 1.12, d_sietch)
    height = height * (1.0 - sietch_plat) + st_y * sietch_plat

    # 5. Spice Harvester Flat Spice-Pan Basin at (74, -18), y = 9.0m
    harv_x, harv_z, harv_y = 74.0, -18.0, 9.0
    d_harv = np.sqrt(((xx - harv_x) / 26.0) ** 2 + ((zz - harv_z) / 24.0) ** 2)
    harv_plat = 1.0 - smoothstep(0.52, 1.12, d_harv)
    height = height * (1.0 - harv_plat) + harv_y * harv_plat

    # 6. Distant desert mountain rim beyond navigable perimeter (r > 245m)
    r = np.sqrt(xx * xx + zz * zz)
    outer_ring = np.power(np.clip((r - 245.0) / 135.0, 0.0, 1.0), 1.4)
    # Keep dramatic distant peaks on NW, NE, and SE while leaving southern erg vistas open
    vista_mod = 0.55 + 0.45 * np.sin(np.arctan2(zz, xx) * 2.0 + 0.8)
    height += outer_ring * vista_mod * (28.0 + n_crag * 34.0)

    # Very light smoothing pass only to avoid single-texel spikes while keeping dune slip faces sharp
    height = gaussian_filter(height, sigma=0.38).astype(np.float32)

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    height.tofile(DATA_DIR / "dune_terrain_heights.bin")

    meta = {
        "resolution": RES,
        "worldSize": WORLD_SIZE,
        "minY": float(height.min()),
        "maxY": float(height.max()),
        "arrakeen": {"x": arr_x, "z": arr_z, "y": arr_y, "radius": 32.0},
        "sietchTabr": {
            "x": st_x,
            "z": st_z,
            "y": st_y,
            "cliffX": 114.0,
            "cliffZ": 126.0,
            "cliffY": 48.0,
        },
        "shieldWallPass": {"x": -118.0, "z": -94.0, "y": 18.0},
        "harvesterPan": {"x": harv_x, "z": harv_z, "y": harv_y, "radius": 24.0},
    }
    (DATA_DIR / "dune_terrain.json").write_text(json.dumps(meta, indent=2))
    print(f"Generated Arrakis terrain: {RES}x{RES}, worldSize={WORLD_SIZE}, y=[{meta['minY']:.1f}, {meta['maxY']:.1f}]")


def generate_ornithopter_wing_texture(size: int = 512) -> None:
    """Create sleek veined Atreides dragonfly ornithopter wing blade texture (RGBA alpha-tested)."""
    # Wing extends along +X in UV space (u=0 root -> u=1 tip), centered vertically around v=0.5
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size
    y_rel = (yy - 0.5) * 2.0  # -1..1

    # Sleek tapered dragonfly wing silhouette: broader mid-blade, swept tip, thin root
    chord = (
        0.18
        + 0.42 * np.sin(np.clip(xx, 0.0, 1.0) * np.pi) ** 0.72
        + 0.14 * np.exp(-((xx - 0.25) / 0.18) ** 2)
    )
    # Slight sweep-back at leading/trailing edge
    center_y = 0.08 * np.sin(xx * np.pi * 0.85)
    dist_y = np.abs(y_rel - center_y)

    inside = (dist_y <= chord) & (xx >= 0.015) & (xx <= 0.985)
    # Leading-edge titanium spar near top of blade
    spar = inside & (y_rel < center_y - chord * 0.58)
    # Diagonal aerospace stiffening ribs + cellular dragonfly veins
    rib_wave = np.abs(np.sin((xx * 18.0 + (y_rel - center_y) * 5.0)))
    vein_grid = np.abs(np.sin(xx * 42.0 + y_rel * 16.0)) * np.abs(np.cos(xx * 24.0 - y_rel * 22.0))
    ribs = inside & ((rib_wave > 0.91) | (dist_y > chord * 0.86) | (vein_grid > 0.78))

    rgba = np.zeros((size, size, 4), dtype=np.uint8)
    # Iridescent bronze-gunmetal carbon membrane
    irid = 0.5 + 0.5 * np.sin(xx * 9.0 + y_rel * 4.0)
    r_col = np.where(spar, 54, np.where(ribs, 78, 118 + irid * 48))
    g_col = np.where(spar, 58, np.where(ribs, 72, 102 + irid * 34))
    b_col = np.where(spar, 64, np.where(ribs, 62, 82 + irid * 28))

    rgba[..., 0] = np.clip(r_col, 0, 255).astype(np.uint8)
    rgba[..., 1] = np.clip(g_col, 0, 255).astype(np.uint8)
    rgba[..., 2] = np.clip(b_col, 0, 255).astype(np.uint8)
    rgba[..., 3] = np.where(inside, np.where(spar | ribs, 255, 224), 0).astype(np.uint8)

    Image.fromarray(rgba, mode="RGBA").save(TEX_DIR / "ornithopter_wing.png", optimize=True)


def generate_desert_scrub_texture(size: int = 256) -> None:
    """Create arid spiky Arrakis creosote desert scrub & dry tuft texture (RGBA alpha-tested)."""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    rng = np.random.default_rng(314)

    cx = size * 0.5
    by = size * 0.97

    # Gnarled woody desert stems radiating from root crown
    for _ in range(18):
        ang = rng.uniform(-1.12, 1.12)
        stem_len = rng.uniform(size * 0.35, size * 0.82)
        mx = cx + np.sin(ang) * stem_len * 0.55 + rng.uniform(-12, 12)
        my = by - np.cos(ang) * stem_len * 0.55
        tx = cx + np.sin(ang) * stem_len + rng.uniform(-16, 16)
        ty = by - np.cos(ang) * stem_len
        shade = int(rng.uniform(-12, 16))
        stem_col = (
            int(np.clip(108 + shade, 60, 150)),
            int(np.clip(88 + shade, 50, 130)),
            int(np.clip(62 + shade, 35, 95)),
            255,
        )
        draw.line([(cx, by), (mx, my), (tx, ty)], fill=stem_col, width=3)

        # Dry olive-ochre thorn twigs & spiky desert grass blades
        for s in range(7):
            u = 0.25 + 0.72 * (s / 6.0)
            px = mx + (tx - mx) * u
            py = my + (ty - my) * u
            for side in (-1, 1):
                twig_a = ang + side * rng.uniform(0.35, 0.95)
                twig_l = rng.uniform(12, 26)
                nx = px + np.sin(twig_a) * twig_l
                ny = py - np.cos(twig_a) * twig_l
                is_dry = rng.random() < 0.6
                if is_dry:
                    col = (
                        int(rng.uniform(146, 184)),
                        int(rng.uniform(124, 154)),
                        int(rng.uniform(76, 102)),
                        255,
                    )
                else:
                    col = (
                        int(rng.uniform(96, 124)),
                        int(rng.uniform(106, 132)),
                        int(rng.uniform(66, 84)),
                        255,
                    )
                draw.line([(px, py), (nx, ny)], fill=col, width=2)

    img.save(TEX_DIR / "desert_scrub.png", optimize=True)


def finalize_mesh_uv(mesh: trimesh.Trimesh, uv_scale: tuple[float, float, float] = (0.25, 0.25, 0.25)) -> trimesh.Trimesh:
    """Ensure clean normals and valid TEXCOORD_0 UVs on a Trimesh."""
    mesh.fix_normals()
    v = mesh.vertices
    uv = np.stack(
        [
            v[:, 0] * uv_scale[0] + v[:, 2] * uv_scale[2],
            v[:, 1] * uv_scale[1] + v[:, 2] * (uv_scale[2] * 0.5),
        ],
        axis=-1,
    ).astype(np.float32)
    mesh.visual = trimesh.visual.TextureVisuals(uv=uv)
    _ = mesh.vertex_normals
    return mesh


def create_lofted_tube(
    rings: list[tuple[float, float, float, float, float]],
    n_seg: int = 24,
    cap_front: bool = True,
    cap_back: bool = True,
) -> trimesh.Trimesh:
    """Loft elliptical rings along Z with optional tri-lobed Maker ridges."""
    angles = np.linspace(0, 2 * np.pi, n_seg, endpoint=False)
    verts = []
    faces = []

    for cz, rx, ry, lobe_amp, ring_bump in rings:
        for a in angles:
            lobe = 1.0 + lobe_amp * np.cos(3.0 * a - np.pi * 0.5)
            r_scale = lobe + ring_bump
            x = np.cos(a) * rx * r_scale
            y = np.sin(a) * ry * r_scale
            verts.append([x, y, cz])

    for r in range(len(rings) - 1):
        b0 = r * n_seg
        b1 = (r + 1) * n_seg
        for k in range(n_seg):
            kn = (k + 1) % n_seg
            faces.append([b0 + k, b1 + k, b1 + kn])
            faces.append([b0 + k, b1 + kn, b0 + kn])

    if cap_front:
        idx = len(verts)
        verts.append([0.0, 0.0, rings[0][0]])
        for k in range(n_seg):
            kn = (k + 1) % n_seg
            faces.append([idx, kn, k])
    if cap_back:
        idx = len(verts)
        verts.append([0.0, 0.0, rings[-1][0]])
        b_last = (len(rings) - 1) * n_seg
        for k in range(n_seg):
            kn = (k + 1) % n_seg
            faces.append([idx, b_last + k, b_last + kn])

    mesh = trimesh.Trimesh(vertices=np.array(verts, dtype=np.float32), faces=np.array(faces), process=False)
    mesh.fix_normals()
    return mesh


def generate_sandworm_head_glb() -> None:
    """Sculpted Shai-Hulud Maker head facing -Z with gaping tri-lobed maw and concentric ring-teeth."""
    # Outer armored ringed carapace from rear neck (+5.4) to flaring maw rim (-5.4), then deep hollow throat
    outer_rings = [
        (-5.35, 4.95, 4.95, 0.12, 0.06),  # flared tri-lobed mouth rim
        (-4.55, 5.25, 5.25, 0.10, 0.10),  # outer armor collar
        (-3.65, 4.72, 4.72, 0.06, -0.05), # segment groove
        (-2.65, 4.95, 4.95, 0.05, 0.08),  # armored ring 2
        (-1.65, 4.55, 4.55, 0.03, -0.05), # groove
        (-0.55, 4.82, 4.82, 0.02, 0.08),  # armored ring 3
        (0.65, 4.45, 4.45, 0.01, -0.05),  # groove
        (1.95, 4.70, 4.70, 0.0, 0.07),    # armored ring 4
        (3.25, 4.35, 4.35, 0.0, -0.04),   # groove
        (4.55, 4.52, 4.52, 0.0, 0.05),    # neck ring
        (5.45, 4.15, 4.15, 0.0, 0.0),     # rear join to articulated segments
    ]
    carapace_outer = create_lofted_tube(outer_rings, n_seg=36, cap_front=False, cap_back=True)

    # Inner recessed cavernous gullet funneling backward inside the mouth
    inner_rings = [
        (1.40, 1.35, 1.35, 0.02, 0.0),    # deep dark throat
        (-0.40, 2.35, 2.35, 0.04, 0.0),   # mid gullet
        (-2.30, 3.25, 3.25, 0.07, 0.0),   # inner tooth shelf
        (-4.10, 4.15, 4.15, 0.10, 0.0),   # mid tooth shelf
        (-5.35, 4.85, 4.85, 0.12, 0.06),  # meets outer rim
    ]
    gullet = create_lofted_tube(inner_rings, n_seg=36, cap_front=True, cap_back=False)
    carapace = trimesh.util.concatenate([carapace_outer, gullet])
    finalize_mesh_uv(carapace, (0.14, 0.14, 0.12))

    # Concentric crystalline Maker ring-teeth facing inward & forward (-Z)
    tooth_meshes = []
    tooth_rings = [
        # (z_anchor, radius, count, tooth_len, tooth_rad, inward_tilt)
        (-4.75, 4.38, 30, 1.45, 0.19, 0.62),
        (-3.35, 3.58, 24, 1.35, 0.17, 0.72),
        (-1.85, 2.68, 18, 1.15, 0.15, 0.80),
    ]
    for z_pos, rad, count, t_len, t_rad, tilt in tooth_rings:
        for i in range(count):
            a = (i / count) * 2.0 * np.pi + (0.08 if z_pos > -4.0 else 0.0)
            lobe = 1.0 + 0.08 * np.cos(3.0 * a - np.pi * 0.5)
            r_eff = rad * lobe
            tooth = trimesh.creation.cone(radius=t_rad, height=t_len, sections=6)
            # Default cone tip points +Y; rotate so tip points inward toward center axis & slightly -Z
            rot_x = trimesh.transformations.rotation_matrix(-np.pi * 0.5 - tilt, [1, 0, 0])
            tooth.apply_transform(rot_x)
            rot_z = trimesh.transformations.rotation_matrix(a - np.pi * 0.5, [0, 0, 1])
            tooth.apply_transform(rot_z)
            tooth.apply_translation([np.cos(a) * r_eff, np.sin(a) * r_eff, z_pos])
            tooth_meshes.append(tooth)

    teeth = trimesh.util.concatenate(tooth_meshes)
    finalize_mesh_uv(teeth, (0.5, 0.5, 0.5))

    scene_glb = trimesh.Scene()
    scene_glb.add_geometry(carapace, node_name="MakerCarapace", geom_name="MakerCarapace")
    scene_glb.add_geometry(teeth, node_name="MakerTeeth", geom_name="MakerTeeth")
    scene_glb.export(MODEL_DIR / "sandworm_head.glb", include_normals=True)


def generate_ornithopter_glb() -> None:
    """Sleek Atreides dragonfly ornithopter fuselage facing -Z."""
    hull_parts = []

    # Faceted armored fuselage body lofted along Z (-Z nose -> +Z tail boom)
    body_rings = [
        (-3.85, 0.14, 0.10, 0.0, 0.0),    # sharp nose tip
        (-3.05, 0.52, 0.42, 0.0, 0.0),    # forward sensor chin
        (-1.85, 0.82, 0.68, 0.0, 0.0),    # cockpit shoulders
        (-0.55, 0.88, 0.72, 0.0, 0.0),    # fore-wing thorax
        (0.65, 0.74, 0.62, 0.0, 0.0),     # aft-wing turbine bay
        (1.65, 0.44, 0.38, 0.0, 0.0),     # tail taper
        (3.45, 0.20, 0.18, 0.0, 0.0),     # long dragonfly tail boom
        (4.15, 0.08, 0.08, 0.0, 0.0),     # tail stinger
    ]
    fuselage = create_lofted_tube(body_rings, n_seg=10)
    hull_parts.append(fuselage)

    # Dorsal engine spine housing
    spine = trimesh.creation.box(extents=[0.62, 0.44, 2.35])
    spine.apply_translation([0.0, 0.58, 0.15])
    hull_parts.append(spine)

    # Twin angled V-tail stabilizer fins at rear (+Z)
    for side in (-1, 1):
        fin = trimesh.creation.box(extents=[0.07, 1.15, 0.95])
        fin.apply_transform(trimesh.transformations.rotation_matrix(side * 0.58, [0, 0, 1]))
        fin.apply_transform(trimesh.transformations.rotation_matrix(0.32, [1, 0, 0]))
        fin.apply_translation([side * 0.46, 0.48, 3.65])
        hull_parts.append(fin)

        # Ventral landing skids
        skid = trimesh.creation.box(extents=[0.09, 0.10, 2.45])
        skid.apply_translation([side * 0.58, -0.78, -0.45])
        hull_parts.append(skid)
        for sz in (-1.2, 0.25):
            strut = trimesh.creation.box(extents=[0.07, 0.42, 0.10])
            strut.apply_transform(trimesh.transformations.rotation_matrix(side * -0.35, [0, 0, 1]))
            strut.apply_translation([side * 0.48, -0.58, sz])
            hull_parts.append(strut)

    # 4 Wing-root articulated pylon nacelles
    for side in (-1, 1):
        for wz in (-0.52, 0.48):
            pylon = trimesh.creation.cylinder(radius=0.16, height=0.58, sections=8)
            pylon.apply_transform(trimesh.transformations.rotation_matrix(np.pi * 0.5, [0, 0, 1]))
            pylon.apply_translation([side * 0.85, 0.36, wz])
            hull_parts.append(pylon)

    hull = trimesh.util.concatenate(hull_parts)
    finalize_mesh_uv(hull, (0.35, 0.35, 0.25))

    # Faceted smoked-glass cockpit canopy at front (-Z)
    canopy = trimesh.creation.icosphere(subdivisions=1, radius=0.68)
    canopy.apply_scale([0.92, 0.68, 1.85])
    canopy.apply_transform(trimesh.transformations.rotation_matrix(0.18, [1, 0, 0]))
    canopy.apply_translation([0.0, 0.45, -2.05])
    finalize_mesh_uv(canopy, (0.4, 0.4, 0.4))

    scene_glb = trimesh.Scene()
    scene_glb.add_geometry(hull, node_name="OrnithopterHull", geom_name="OrnithopterHull")
    scene_glb.add_geometry(canopy, node_name="OrnithopterCanopy", geom_name="OrnithopterCanopy")
    scene_glb.export(MODEL_DIR / "ornithopter.glb", include_normals=True)


def generate_spice_harvester_glb() -> None:
    """Heavy industrial Spice Harvester tracked crawler facing -Z."""
    body_parts = []

    # Main heavy armored lower hull deck
    chassis = trimesh.creation.box(extents=[7.4, 2.3, 14.8])
    chassis.apply_translation([0.0, 2.35, 0.0])
    body_parts.append(chassis)

    # Upper factory processing superstructure
    upper = trimesh.creation.box(extents=[6.2, 2.4, 9.6])
    upper.apply_translation([0.0, 4.45, 1.2])
    body_parts.append(upper)

    # Forward command bridge tower
    bridge = trimesh.creation.box(extents=[4.2, 1.65, 3.2])
    bridge.apply_translation([0.0, 6.25, -2.4])
    body_parts.append(bridge)

    # Twin rear cylindrical spice-silo hoppers & central exhaust stack
    for side in (-1, 1):
        silo = trimesh.creation.cylinder(radius=1.55, height=3.8, sections=14)
        silo.apply_translation([side * 1.65, 5.2, 4.2])
        body_parts.append(silo)

        # Carryall grapple wings / overhead crane ribs
        crane = trimesh.creation.box(extents=[0.55, 0.9, 6.8])
        crane.apply_translation([side * 2.55, 6.05, 0.6])
        body_parts.append(crane)

    # Front spice-intake auger scoop & suction cowling facing -Z
    scoop = trimesh.creation.box(extents=[8.4, 1.65, 2.6])
    scoop.apply_transform(trimesh.transformations.rotation_matrix(0.28, [1, 0, 0]))
    scoop.apply_translation([0.0, 1.55, -8.1])
    body_parts.append(scoop)

    auger = trimesh.creation.cylinder(radius=0.85, height=8.2, sections=12)
    auger.apply_transform(trimesh.transformations.rotation_matrix(np.pi * 0.5, [0, 0, 1]))
    auger.apply_translation([0.0, 1.05, -9.1])
    body_parts.append(auger)

    # Exhaust vents along flanks
    for side in (-1, 1):
        for ez in (-0.8, 1.6, 3.8):
            stack = trimesh.creation.cylinder(radius=0.32, height=1.8, sections=8)
            stack.apply_transform(trimesh.transformations.rotation_matrix(side * -0.25, [0, 0, 1]))
            stack.apply_translation([side * 3.1, 5.9, ez])
            body_parts.append(stack)

    body = trimesh.util.concatenate(body_parts)
    finalize_mesh_uv(body, (0.15, 0.15, 0.12))

    # 4 Heavy Caterpillar Track Pods
    track_parts = []
    for side in (-1, 1):
        for tz in (-4.4, 4.4):
            pod = trimesh.creation.box(extents=[2.1, 2.1, 5.6])
            pod.apply_translation([side * 4.55, 1.15, tz])
            track_parts.append(pod)
            for end in (-2.5, 2.5):
                wheel = trimesh.creation.cylinder(radius=1.05, height=2.2, sections=12)
                wheel.apply_transform(trimesh.transformations.rotation_matrix(np.pi * 0.5, [0, 0, 1]))
                wheel.apply_translation([side * 4.55, 1.12, tz + end])
                track_parts.append(wheel)

    tracks = trimesh.util.concatenate(track_parts)
    finalize_mesh_uv(tracks, (0.2, 0.2, 0.2))

    # Recessed Command Bridge Visor Window
    visor = trimesh.creation.box(extents=[3.6, 0.72, 0.35])
    visor.apply_translation([0.0, 6.32, -4.02])
    finalize_mesh_uv(visor, (0.4, 0.4, 0.4))

    scene_glb = trimesh.Scene()
    scene_glb.add_geometry(body, node_name="HarvesterBody", geom_name="HarvesterBody")
    scene_glb.add_geometry(tracks, node_name="HarvesterTracks", geom_name="HarvesterTracks")
    scene_glb.add_geometry(visor, node_name="HarvesterVisor", geom_name="HarvesterVisor")
    scene_glb.export(MODEL_DIR / "spice_harvester.glb", include_normals=True)


def verify_glb_attributes(glb_path: Path) -> None:
    """Parse GLB JSON chunk and assert every primitive exposes POSITION, TEXCOORD_0, and NORMAL."""
    raw = glb_path.read_bytes()
    magic, version, _total_len = struct.unpack_from("<III", raw, 0)
    assert magic == 0x46546C67 and version == 2, f"Invalid GLB header in {glb_path}"
    chunk_len, chunk_type = struct.unpack_from("<II", raw, 12)
    assert chunk_type == 0x4E4F534A, f"Missing JSON chunk in {glb_path}"
    gltf = json.loads(raw[20 : 20 + chunk_len].decode("utf-8"))

    meshes = gltf.get("meshes", [])
    assert meshes, f"No meshes in {glb_path}"
    for m_idx, mesh in enumerate(meshes):
        for p_idx, prim in enumerate(mesh.get("primitives", [])):
            attrs = prim.get("attributes", {})
            for req in ("POSITION", "TEXCOORD_0", "NORMAL"):
                assert req in attrs, f"{glb_path.name} mesh[{m_idx}].prim[{p_idx}] missing {req} (has {list(attrs)})"
    print(f"  [verified] {glb_path.name}: {len(meshes)} mesh(es), POSITION + TEXCOORD_0 + NORMAL present")


def main() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    TEX_DIR.mkdir(parents=True, exist_ok=True)
    MODEL_DIR.mkdir(parents=True, exist_ok=True)

    generate_arrakis_terrain()
    generate_ornithopter_wing_texture()
    generate_desert_scrub_texture()
    generate_sandworm_head_glb()
    generate_ornithopter_glb()
    generate_spice_harvester_glb()

    for name in ("sandworm_head.glb", "ornithopter.glb", "spice_harvester.glb"):
        verify_glb_attributes(MODEL_DIR / name)
    print("Generated Dune terrain, alpha textures, and verified GLB models.")


if __name__ == "__main__":
    main()
