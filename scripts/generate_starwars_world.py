"""Generate Mustafar volcanic caldera heightmap (512x512) and sculpted Star Wars
spacecraft GLB models (tie_fighter.glb, imperial_shuttle.glb, jedi_interceptor.glb).
All spacecraft face -Z forward and include verified POSITION, NORMAL, TEXCOORD_0 buffers.
"""

from __future__ import annotations

import json
import struct
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter
import trimesh

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "public" / "data"
MODEL_DIR = ROOT / "public" / "models"

RES = 512
WORLD_SIZE = 760.0
LAVA_LEVEL = 0.0

FORTRESS_POS = (-30.0, 46.0, -68.0)
WATERFALL_POS = (-16.0, 43.2, -41.0)
REFINERY_POS = (58.0, 13.5, 34.0)
STAR_DESTROYER_POS = (55.0, 196.0, -155.0)


def periodic_fbm(size: int, octaves: int = 6, base_freq: int = 4, seed: int = 77) -> np.ndarray:
    """Seamlessly tileable 2D FBM noise in [0, 1]."""
    rng = np.random.default_rng(seed)
    axis = np.linspace(0.0, 2.0 * np.pi, size, endpoint=False)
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
            phase = float(rng.uniform(0.0, 2.0 * np.pi))
            oct_val += np.sin(kx * xx + ky * yy + phase)
        acc += (oct_val / 7.0) * amp
        norm += amp
        amp *= 0.5

    acc /= norm
    acc = (acc - acc.min()) / (acc.max() - acc.min() + 1e-8)
    return acc.astype(np.float32)


def ridged_fbm(size: int, octaves: int = 6, base_freq: int = 3, seed: int = 313) -> np.ndarray:
    """Sharp volcanic ridged multifractal noise in [0, 1]."""
    rng = np.random.default_rng(seed)
    axis = np.linspace(0.0, 2.0 * np.pi, size, endpoint=False)
    yy, xx = np.meshgrid(axis, axis, indexing="ij")

    acc = np.zeros((size, size), dtype=np.float32)
    amp = 1.0
    norm = 0.0
    for oct_idx in range(octaves):
        freq = base_freq * (2**oct_idx)
        oct_val = np.zeros((size, size), dtype=np.float32)
        for _ in range(6):
            kx = int(rng.integers(1, max(2, freq)))
            ky = int(rng.integers(1, max(2, freq)))
            if rng.random() < 0.5:
                kx = -kx
            phase = float(rng.uniform(0.0, 2.0 * np.pi))
            oct_val += np.sin(kx * xx + ky * yy + phase)
        oct_val /= 6.0
        ridge = (1.0 - np.abs(oct_val)) ** 2.0
        acc += ridge * amp
        norm += amp
        amp *= 0.52

    acc /= norm
    acc = (acc - acc.min()) / (acc.max() - acc.min() + 1e-8)
    return acc.astype(np.float32)


def smoothstep(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / (edge1 - edge0 + 1e-8), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def polyline_distance_field(
    xx: np.ndarray, zz: np.ndarray, points: list[tuple[float, float]]
) -> np.ndarray:
    """Compute exact 2D Euclidean distance from every grid point to a polyline."""
    min_d2 = np.full_like(xx, 1e12, dtype=np.float32)
    for (x0, z0), (x1, z1) in zip(points[:-1], points[1:]):
        vx = x1 - x0
        vz = z1 - z0
        len2 = vx * vx + vz * vz + 1e-8
        t = np.clip(((xx - x0) * vx + (zz - z0) * vz) / len2, 0.0, 1.0)
        px = x0 + t * vx
        pz = z0 + t * vz
        d2 = (xx - px) ** 2 + (zz - pz) ** 2
        min_d2 = np.minimum(min_d2, d2)
    return np.sqrt(min_d2)


def generate_mustafar_terrain() -> dict:
    """Sculpt the 512x512 Mustafar volcanic caldera, Fortress cliff, magma lake & canyons."""
    DATA_DIR.mkdir(parents=True, exist_ok=True)

    coords = np.linspace(-WORLD_SIZE * 0.5, WORLD_SIZE * 0.5, RES, dtype=np.float32)
    zz, xx = np.meshgrid(coords, coords, indexing="ij")

    fbm_macro = periodic_fbm(RES, octaves=5, base_freq=3, seed=101)
    fbm_detail = periodic_fbm(RES, octaves=6, base_freq=10, seed=202)
    ridges = ridged_fbm(RES, octaves=6, base_freq=3, seed=303)
    crag_ridges = ridged_fbm(RES, octaves=5, base_freq=6, seed=404)

    # 1. Outer caldera rim rising around inner volcanic basin
    radial = np.hypot(xx * 0.94, zz * 1.04)
    warp_r = radial + (fbm_macro - 0.5) * 34.0 + (ridges - 0.5) * 20.0
    rim_rise = smoothstep(115.0, 295.0, warp_r)

    base_floor = 12.0 + fbm_macro * 10.0 + crag_ridges * 8.0 + fbm_detail * 3.0
    caldera_peaks = rim_rise * (42.0 + ridges * 56.0 + crag_ridges * 20.0)
    heights = base_floor + caldera_peaks

    # Subtle terraced volcanic basalt strata
    heights += np.sin(heights * 0.38 + fbm_detail * 2.2) * 0.65

    # 2. Braided Lava River Channels & Central Magma Lake (y <= 0)
    # Central lake basin centered near (-6, 8) + waterfall plunge pool at (-16, -29)
    lake_d = np.hypot((xx + 4.0) * 0.88, (zz - 6.0) * 1.05) + (fbm_detail - 0.5) * 16.0
    plunge_d = np.hypot(xx + 16.0, zz + 28.0) + (fbm_detail - 0.5) * 6.0
    lake_d = np.minimum(lake_d, plunge_d * 1.32)

    # North braid & South braid splitting around a dark basalt river island at (27, 23)
    north_braid = [
        (10.0, 12.0),
        (20.0, 4.0),
        (33.0, 8.0),
        (46.0, 22.0),
        (58.0, 34.0),
        (82.0, 52.0),
        (118.0, 84.0),
        (168.0, 128.0),
        (235.0, 178.0),
        (325.0, 230.0),
    ]
    south_braid = [
        (6.0, 24.0),
        (18.0, 36.0),
        (32.0, 38.0),
        (48.0, 31.0),
        (58.0, 34.0),
    ]
    west_canyon_river = [
        (-285.0, 175.0),
        (-210.0, 132.0),
        (-154.0, 92.0),
        (-104.0, 58.0),
        (-68.0, 38.0),
        (-38.0, 20.0),
        (-14.0, 10.0),
    ]
    ne_fissure = [
        (120.0, -110.0),
        (88.0, -64.0),
        (62.0, -30.0),
        (34.0, -8.0),
        (12.0, 6.0),
    ]

    d_north = polyline_distance_field(xx, zz, north_braid) + (fbm_detail - 0.5) * 6.5
    d_south = polyline_distance_field(xx, zz, south_braid) + (fbm_detail - 0.5) * 5.5
    d_west = polyline_distance_field(xx, zz, west_canyon_river) + (fbm_detail - 0.5) * 6.0
    d_ne = polyline_distance_field(xx, zz, ne_fissure) + (fbm_detail - 0.5) * 5.0

    # Western canyon walls flanking the western lava gorge for dramatic Canyon Dogfight
    west_wall_band = smoothstep(10.0, 26.0, d_west) * (1.0 - smoothstep(32.0, 64.0, d_west))
    west_canyon_mask = smoothstep(-20.0, -45.0, xx) * (1.0 - smoothstep(160.0, 250.0, np.hypot(xx + 115.0, zz - 68.0)))
    heights += west_wall_band * west_canyon_mask * (28.0 + ridges * 22.0)

    # River & lake carve masks
    lake_carve = 1.0 - smoothstep(26.0, 44.0, lake_d)
    north_carve = 1.0 - smoothstep(6.0, 15.0, d_north)
    south_carve = 1.0 - smoothstep(4.5, 11.5, d_south)
    west_carve = 1.0 - smoothstep(5.5, 13.0, d_west)
    ne_carve = 1.0 - smoothstep(3.8, 9.5, d_ne)

    lava_carve = np.maximum.reduce([lake_carve, north_carve, south_carve, west_carve, ne_carve])
    channel_depth = -10.5 + fbm_detail * 2.5
    heights = heights * (1.0 - lava_carve) + channel_depth * lava_carve

    # Restore central river basalt island around (27, 23) between braids (masked so lake stays < 0)
    island_d = np.hypot(xx - 27.0, zz - 23.0) + (fbm_detail - 0.5) * 4.5
    island_mask = 1.0 - smoothstep(5.0, 10.5, island_d)
    island_h = -3.0 + island_mask * (15.0 + crag_ridges * 5.0)
    heights = np.where(island_mask > 0.02, np.maximum(heights, island_h), heights)

    # 3. Fortress Vader Cliff Massif & Lava Feeder Chute (-30, 46, -68)
    fx, fy, fz = FORTRESS_POS
    # Elongated volcanic ridge behind Fortress Vader with sheer southern cliff edge at z = -40
    fort_dx = (xx - fx) / 36.0
    fort_dz = (zz - (fz - 12.0)) / 38.0
    fort_radial = np.hypot(fort_dx, fort_dz)
    fort_massif = 1.0 - smoothstep(0.76, 1.38, fort_radial + (fbm_detail - 0.5) * 0.14)
    # Cut sheer cliff face south of z = -41 so the drop into the magma lake is vertical & dramatic
    cliff_cut = 1.0 - smoothstep(-41.5, -34.5, zz + (fbm_detail - 0.5) * 2.0)
    fort_massif *= cliff_cut
    heights = heights * (1.0 - fort_massif) + (fy + crag_ridges * 5.0) * fort_massif

    # Flatten Fortress Vader foundation plateau around (-30, -68) at exact y = 46.0
    plat_d = np.hypot((xx - fx) * 0.92, (zz - fz) * 1.15)
    plat_mask = 1.0 - smoothstep(18.0, 27.0, plat_d)
    heights = heights * (1.0 - plat_mask) + fy * plat_mask

    # Carve elevated Lava Feeder Trough along eastern flank of Fortress (-16, -72 -> -16, -40)
    feeder_d = polyline_distance_field(xx, zz, [(-16.0, -76.0), (-16.0, -56.0), (-16.0, -39.5)])
    feeder_mask = 1.0 - smoothstep(2.4, 5.2, feeder_d)
    feeder_lip = 1.0 - smoothstep(-42.0, -36.5, zz)
    heights = heights * (1.0 - feeder_mask * feeder_lip) + 42.6 * (feeder_mask * feeder_lip)

    # Flanking dark volcanic peak spires behind Fortress Vader for silhouette framing
    for sx, sz, sr, sh in [(-74.0, -96.0, 24.0, 88.0), (24.0, -102.0, 22.0, 82.0), (-92.0, -48.0, 20.0, 68.0)]:
        sd = np.hypot(xx - sx, zz - sz) + (fbm_detail - 0.5) * 8.0
        sm = 1.0 - smoothstep(sr * 0.25, sr, sd)
        peak_h = sh * sm + ridges * 14.0 * sm
        heights = np.where(sm > 0.01, np.maximum(heights, peak_h), heights)

    # 4. Mining Refinery Anchor Shelves straddling river at (58, 34)
    for rx, rz in [(41.0, 22.0), (75.0, 46.0)]:
        rd = np.hypot(xx - rx, zz - rz)
        rm = 1.0 - smoothstep(6.5, 13.5, rd)
        heights = heights * (1.0 - rm) + 13.5 * rm

    # Re-ensure the river channel right between (41, 22) and (75, 46) at (58, 34) stays deeply carved
    ref_line_d = polyline_distance_field(xx, zz, [(42.0, 18.0), (58.0, 34.0), (76.0, 50.0)])
    ref_len = np.hypot(xx - 58.0, zz - 34.0)
    ref_cut = (1.0 - smoothstep(6.5, 11.5, ref_line_d)) * (1.0 - smoothstep(14.0, 22.0, ref_len))
    heights = heights * (1.0 - ref_cut) + (-9.0) * ref_cut

    # Smooth lightly to avoid single-pixel aliasing while keeping cliffs steep
    heights = gaussian_filter(heights, sigma=0.75)

    # Re-enforce exact Fortress Vader foundation height for rock-solid seating
    plat_exact = 1.0 - smoothstep(15.0, 22.0, np.hypot((xx - fx) * 0.95, (zz - fz) * 1.15))
    heights = heights * (1.0 - plat_exact) + fy * plat_exact

    heights = heights.astype(np.float32)
    heights.astype("<f4").tofile(DATA_DIR / "starwars_terrain_heights.bin")

    meta = {
        "resolution": RES,
        "worldSize": WORLD_SIZE,
        "lavaLevel": LAVA_LEVEL,
        "fortressPos": list(FORTRESS_POS),
        "waterfallPos": list(WATERFALL_POS),
        "refineryPos": list(REFINERY_POS),
        "starDestroyerPos": list(STAR_DESTROYER_POS),
        "minY": float(heights.min()),
        "maxY": float(heights.max()),
    }
    (DATA_DIR / "starwars_terrain.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"Generated 512x512 Mustafar terrain: minY={meta['minY']:.2f}, maxY={meta['maxY']:.2f}")
    return meta


def finalize_and_export_glb(parts: list[trimesh.Trimesh], filename: str) -> None:
    """Concatenate parts, project box UVs, fix normals, export GLB, and verify attributes."""
    combined = trimesh.util.concatenate(parts)
    combined.fix_normals()
    v = combined.vertices
    # Clean box-projected UVs using vertex normals
    n = np.abs(combined.vertex_normals)
    uv = np.zeros((len(v), 2), dtype=np.float32)
    mask_y = (n[:, 1] >= n[:, 0]) & (n[:, 1] >= n[:, 2])
    mask_x = (~mask_y) & (n[:, 0] >= n[:, 2])
    mask_z = (~mask_y) & (~mask_x)
    uv[mask_y] = np.stack([v[mask_y, 0], v[mask_y, 2]], axis=-1) * 0.35
    uv[mask_x] = np.stack([v[mask_x, 2], v[mask_x, 1]], axis=-1) * 0.35
    uv[mask_z] = np.stack([v[mask_z, 0], v[mask_z, 1]], axis=-1) * 0.35

    combined.visual = trimesh.visual.TextureVisuals(uv=uv)
    _ = combined.vertex_normals

    out_path = MODEL_DIR / filename
    combined.export(out_path, include_normals=True)
    verify_glb_buffers(out_path)


def verify_glb_buffers(glb_path: Path) -> None:
    """Parse GLB JSON chunk to strictly verify POSITION, NORMAL, and TEXCOORD_0 buffers."""
    raw = glb_path.read_bytes()
    magic, version, length = struct.unpack("<4sII", raw[:12])
    if magic != b"glTF" or version != 2:
        raise RuntimeError(f"{glb_path.name}: invalid GLB header")
    chunk_len, chunk_type = struct.unpack("<II", raw[12:20])
    if chunk_type != 0x4E4F534A:  # 'JSON'
        raise RuntimeError(f"{glb_path.name}: missing JSON chunk")
    gltf = json.loads(raw[20 : 20 + chunk_len].decode("utf-8"))

    meshes = gltf.get("meshes", [])
    if not meshes:
        raise RuntimeError(f"{glb_path.name}: no meshes found")
    for mi, m in enumerate(meshes):
        for pi, prim in enumerate(m.get("primitives", [])):
            attrs = prim.get("attributes", {})
            for req in ("POSITION", "NORMAL", "TEXCOORD_0"):
                if req not in attrs:
                    raise RuntimeError(f"{glb_path.name} mesh[{mi}] prim[{pi}] missing {req}")
            pos_acc = gltf["accessors"][attrs["POSITION"]]
            norm_acc = gltf["accessors"][attrs["NORMAL"]]
            uv_acc = gltf["accessors"][attrs["TEXCOORD_0"]]
            if not (pos_acc["count"] == norm_acc["count"] == uv_acc["count"] > 0):
                raise RuntimeError(f"{glb_path.name}: mismatched attribute counts")
    print(
        f"  [glb ok] {glb_path.name}: {len(raw) // 1024} KB, "
        f"verts={gltf['accessors'][meshes[0]['primitives'][0]['attributes']['POSITION']]['count']}, "
        f"attrs=[POSITION, NORMAL, TEXCOORD_0]"
    )


def make_prism(poly_2d: list[tuple[float, float]], depth: float, center_z: bool = True) -> trimesh.Trimesh:
    """Extrude a convex 2D polygon along Z without requiring shapely."""
    pts = np.asarray(poly_2d, dtype=np.float64)
    n = len(pts)
    # Ensure counter-clockwise winding in XY
    area2 = sum(pts[i, 0] * pts[(i + 1) % n, 1] - pts[(i + 1) % n, 0] * pts[i, 1] for i in range(n))
    if area2 < 0:
        pts = pts[::-1]

    z0 = -depth * 0.5 if center_z else 0.0
    z1 = z0 + depth
    cx, cy = pts.mean(axis=0)

    verts = np.vstack([
        np.column_stack([pts, np.full(n, z0)]),
        np.column_stack([pts, np.full(n, z1)]),
        np.array([[cx, cy, z0], [cx, cy, z1]], dtype=np.float64),
    ])
    c_bot = 2 * n
    c_top = 2 * n + 1

    faces = []
    for i in range(n):
        inext = (i + 1) % n
        # Bottom cap (-Z normal)
        faces.append([c_bot, inext, i])
        # Top cap (+Z normal)
        faces.append([c_top, n + i, n + inext])
        # Side quad
        faces.append([i, inext, n + inext])
        faces.append([i, n + inext, n + i])

    mesh = trimesh.Trimesh(vertices=verts, faces=np.array(faces), process=True)
    mesh.fix_normals()
    return mesh


def build_tie_fighter_glb() -> None:
    """Sculpt iconic TIE/LN Fighter facing -Z forward (cockpit ball + struts + hex wings)."""
    parts: list[trimesh.Trimesh] = []

    # Central spherical cockpit pod
    cockpit = trimesh.creation.icosphere(subdivisions=3, radius=1.18)
    cockpit.apply_scale([1.0, 1.0, 0.94])
    parts.append(cockpit)

    # Front octagonal viewport ring facing -Z
    vp_ring = trimesh.creation.cylinder(radius=0.72, height=0.32, sections=8)
    vp_ring.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2.0, [1, 0, 0]))
    vp_ring.apply_translation([0.0, 0.0, -1.04])
    parts.append(vp_ring)

    # Recessed viewport hub boss
    vp_hub = trimesh.creation.cylinder(radius=0.22, height=0.38, sections=8)
    vp_hub.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2.0, [1, 0, 0]))
    vp_hub.apply_translation([0.0, 0.0, -1.08])
    parts.append(vp_hub)

    # Dorsal hatch & aft twin-ion engine block (+Z)
    hatch = trimesh.creation.cylinder(radius=0.45, height=0.28, sections=8)
    hatch.apply_translation([0.0, 1.12, 0.05])
    parts.append(hatch)

    aft_pod = trimesh.creation.box(extents=[0.95, 0.72, 0.85])
    aft_pod.apply_translation([0.0, 0.0, 1.05])
    parts.append(aft_pod)

    for side in (-1.0, 1.0):
        # Twin ion thruster barrels on +Z
        nozzle = trimesh.creation.cylinder(radius=0.14, height=0.38, sections=10)
        nozzle.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2.0, [1, 0, 0]))
        nozzle.apply_translation([side * 0.24, 0.0, 1.48])
        parts.append(nozzle)

        # Horizontal wing support arm & structural flange collar
        strut = trimesh.creation.cylinder(radius=0.26, height=3.1, sections=6)
        strut.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2.0, [0, 0, 1]))
        strut.apply_translation([side * 1.55, 0.0, 0.0])
        parts.append(strut)

        collar = trimesh.creation.cylinder(radius=0.46, height=0.55, sections=6)
        collar.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2.0, [0, 0, 1]))
        collar.apply_translation([side * 2.55, 0.0, 0.0])
        parts.append(collar)

        # Hexagonal solar panel wing core + raised outer frame bars + radial spokes
        wx = side * 3.05
        # Vertices of elongated upright TIE hexagon in (Z, Y) plane
        r_z, r_y = 2.45, 3.45
        hex_pts = []
        for k in range(6):
            ang = k * (np.pi / 3.0)
            hex_pts.append((np.cos(ang) * r_z, np.sin(ang) * r_y))

        wing_plate = make_prism(hex_pts, depth=0.10, center_z=True)
        wing_plate.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2.0, [0, 1, 0]))
        wing_plate.apply_translation([wx, 0.0, 0.0])
        parts.append(wing_plate)

        # Raised outer frame struts + radial spokes
        for k in range(6):
            z0, y0 = hex_pts[k]
            z1, y1 = hex_pts[(k + 1) % 6]
            mid_z, mid_y = (z0 + z1) * 0.5, (y0 + y1) * 0.5
            seg_len = float(np.hypot(z1 - z0, y1 - y0))
            seg_ang = float(np.arctan2(y1 - y0, z1 - z0))

            rim = trimesh.creation.box(extents=[0.24, 0.22, seg_len + 0.14])
            rim.apply_transform(trimesh.transformations.rotation_matrix(-seg_ang, [1, 0, 0]))
            rim.apply_translation([wx, mid_y, mid_z])
            parts.append(rim)

            spoke_len = float(np.hypot(z0, y0))
            spoke_ang = float(np.arctan2(y0, z0))
            spoke = trimesh.creation.box(extents=[0.20, 0.14, spoke_len])
            spoke.apply_transform(trimesh.transformations.rotation_matrix(-spoke_ang, [1, 0, 0]))
            spoke.apply_translation([wx, y0 * 0.5, z0 * 0.5])
            parts.append(spoke)

    finalize_and_export_glb(parts, "tie_fighter.glb")


def build_imperial_shuttle_glb() -> None:
    """Sculpt Lambda-class Imperial Shuttle facing -Z forward with iconic tri-wing silhouette."""
    parts: list[trimesh.Trimesh] = []

    # Loft Lambda fuselage along Z (-Z nose -> +Z stern)
    def make_box_section(x_half: float, y_bot: float, y_top: float, z: float) -> np.ndarray:
        return np.array(
            [
                [-x_half * 0.72, y_top, z],
                [x_half * 0.72, y_top, z],
                [x_half, (y_top + y_bot) * 0.5, z],
                [x_half * 0.85, y_bot, z],
                [-x_half * 0.85, y_bot, z],
                [-x_half, (y_top + y_bot) * 0.5, z],
            ],
            dtype=np.float64,
        )

    sections = [
        make_box_section(0.45, -0.20, 0.32, -7.2),   # forward nose beak tip (-Z)
        make_box_section(1.05, -0.55, 0.65, -4.8),   # sloped cockpit brow
        make_box_section(1.35, -0.82, 1.48, -2.5),   # cockpit canopy crown
        make_box_section(1.48, -0.88, 1.72, 0.5),    # mid armored hull
        make_box_section(1.52, -0.84, 1.66, 3.8),    # aft cargo/troop bay
        make_box_section(1.35, -0.68, 1.25, 5.8),    # stern engine housing (+Z)
    ]
    verts = np.vstack(sections)
    n_ring = 6
    faces = []
    for r in range(len(sections) - 1):
        b0, b1 = r * n_ring, (r + 1) * n_ring
        for k in range(n_ring):
            kn = (k + 1) % n_ring
            faces.append([b0 + k, b1 + k, b1 + kn])
            faces.append([b0 + k, b1 + kn, b0 + kn])
    # Cap front & back
    f_center = len(verts)
    verts = np.vstack([verts, [[0.0, 0.05, -7.25], [0.0, 0.25, 5.85]]])
    b_center = f_center + 1
    for k in range(n_ring):
        kn = (k + 1) % n_ring
        faces.append([f_center, kn, k])
        b0 = (len(sections) - 1) * n_ring
        faces.append([b_center, b0 + k, b0 + kn])
    hull = trimesh.Trimesh(vertices=verts, faces=np.array(faces), process=True)
    parts.append(hull)

    # Cockpit brow visor & twin forward laser sponsons
    visor = trimesh.creation.box(extents=[1.65, 0.42, 1.15])
    visor.apply_transform(trimesh.transformations.rotation_matrix(0.28, [1, 0, 0]))
    visor.apply_translation([0.0, 0.85, -3.95])
    parts.append(visor)

    # Towering central dorsal stabilizer fin (+Y)
    dorsal_pts = [(-1.8, 1.4), (4.6, 1.4), (5.5, 11.4), (3.4, 11.4)]
    dorsal_fin = make_prism(dorsal_pts, depth=0.38, center_z=True)
    # Rotate so X becomes Z (aft is +Z, forward is -Z): rotateY(-pi/2) maps +X -> +Z, -X -> -Z
    dorsal_fin.apply_transform(trimesh.transformations.rotation_matrix(-np.pi / 2.0, [0, 1, 0]))
    parts.append(dorsal_fin)

    # Dorsal root spine fairing
    spine = trimesh.creation.box(extents=[0.78, 1.35, 6.4])
    spine.apply_translation([0.0, 1.95, 1.6])
    parts.append(spine)

    # Twin swept lower folding wings + wing-root blaster pods
    wing_pts = [(-1.6, 0.0), (4.2, 0.0), (5.0, 8.6), (2.7, 8.6)]
    for side in (-1.0, 1.0):
        pod = trimesh.creation.cylinder(radius=0.38, height=3.2, sections=8)
        pod.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2.0, [1, 0, 0]))
        pod.apply_translation([side * 1.55, 0.28, -0.4])
        parts.append(pod)

        cannon = trimesh.creation.cylinder(radius=0.09, height=2.2, sections=6)
        cannon.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2.0, [1, 0, 0]))
        cannon.apply_translation([side * 1.55, 0.28, -2.5])
        parts.append(cannon)

        wing = make_prism(wing_pts, depth=0.28, center_z=True)
        wing.apply_transform(trimesh.transformations.rotation_matrix(-np.pi / 2.0, [0, 1, 0]))
        # Sweep wing outward (toward side * X) & downward at ~42 deg below horizontal
        wing.apply_transform(trimesh.transformations.rotation_matrix(-side * 2.28, [0, 0, 1]))
        wing.apply_translation([side * 1.45, 0.35, 0.2])
        parts.append(wing)

    # Twin aft thruster vents (+Z)
    for side in (-1.0, 1.0):
        thruster = trimesh.creation.box(extents=[0.85, 0.55, 0.55])
        thruster.apply_translation([side * 0.58, 0.18, 5.95])
        parts.append(thruster)

    finalize_and_export_glb(parts, "imperial_shuttle.glb")


def build_jedi_interceptor_glb() -> None:
    """Sculpt Eta-2 Actis Jedi Interceptor facing -Z forward (forked bow + S-foils)."""
    parts: list[trimesh.Trimesh] = []

    # Central fuselage pod + spherical dome cockpit
    core = trimesh.creation.cylinder(radius=0.68, height=3.4, sections=12)
    core.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2.0, [1, 0, 0]))
    core.apply_scale([1.1, 0.72, 1.0])
    core.apply_translation([0.0, 0.0, 0.4])
    parts.append(core)

    canopy = trimesh.creation.icosphere(subdivisions=2, radius=0.66)
    canopy.apply_scale([0.92, 0.74, 1.32])
    canopy.apply_translation([0.0, 0.36, 0.32])
    parts.append(canopy)

    # Astromech socket dome on port wing root
    droid = trimesh.creation.cylinder(radius=0.22, height=0.28, sections=10)
    droid.apply_translation([-0.96, 0.22, -0.35])
    parts.append(droid)

    # Twin forked forward dagger wings toward -Z (leaving open central nose notch)
    mandible_pts = [(-3.05, 0.52), (-2.75, 1.42), (1.75, 1.65), (1.85, 0.42)]
    for side in (-1.0, 1.0):
        blade = make_prism(mandible_pts, depth=0.14, center_z=True)
        # Rotate flat into XZ plane, then orient -X -> -Z
        blade.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2.0, [1, 0, 0]))
        blade.apply_transform(trimesh.transformations.rotation_matrix(-np.pi / 2.0, [0, 1, 0]))
        if side > 0:
            blade.apply_scale([-1.0, 1.0, 1.0])
            blade.invert()
        parts.append(blade)

        # Angled upper & lower S-foil radiator winglets at wingtips
        for ud in (-1.0, 1.0):
            sfoil = trimesh.creation.box(extents=[0.10, 0.92, 2.35])
            sfoil.apply_transform(trimesh.transformations.rotation_matrix(side * ud * 0.58, [0, 0, 1]))
            sfoil.apply_translation([side * 1.92, ud * 0.42, 0.35])
            parts.append(sfoil)

        # Forward laser cannon barrels tucked in inner notch
        laser = trimesh.creation.cylinder(radius=0.055, height=1.25, sections=6)
        laser.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2.0, [1, 0, 0]))
        laser.apply_translation([side * 0.52, -0.04, -1.65])
        parts.append(laser)

        # Twin sublight ion engines at +Z
        eng = trimesh.creation.cylinder(radius=0.24, height=0.95, sections=10)
        eng.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2.0, [1, 0, 0]))
        eng.apply_translation([side * 0.38, 0.04, 2.05])
        parts.append(eng)

    finalize_and_export_glb(parts, "jedi_interceptor.glb")


def main() -> None:
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    generate_mustafar_terrain()
    print("Generating sculpted Star Wars GLB spacecraft...")
    build_tie_fighter_glb()
    build_imperial_shuttle_glb()
    build_jedi_interceptor_glb()
    print("Done generating Mustafar terrain and spacecraft GLBs.")


if __name__ == "__main__":
    main()
