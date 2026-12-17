"""Generate Pandora (Hallelujah Mountains) terrain heightmap, sculpted GLB meshes,
and RGBA alpha-tested botanical/creature cards into public/data, public/models,
and public/textures/avatar.
"""

from __future__ import annotations

import json
import math
import struct
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter
import trimesh

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "public" / "data"
MODEL_DIR = ROOT / "public" / "models"
TEX_DIR = ROOT / "public" / "textures" / "avatar"


def periodic_fbm(size: int, octaves: int = 6, base_freq: int = 4, seed: int = 42) -> np.ndarray:
    """Seamlessly tileable 2D FBM noise in [0, 1] using periodic harmonics."""
    rng = np.random.default_rng(seed)
    coords = np.linspace(0, 2 * np.pi, size, endpoint=False)
    yy, xx = np.meshgrid(coords, coords, indexing="ij")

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

    acc /= max(norm, 1e-8)
    acc = (acc - acc.min()) / (acc.max() - acc.min() + 1e-8)
    return acc.astype(np.float32)


def smoothstep(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / (edge1 - edge0 + 1e-8), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def generate_pandora_terrain(res: int = 512, world_size: float = 760.0) -> None:
    """Generate 512x512 Pandora Hallelujah Valley heightmap + metadata."""
    coords = np.linspace(-world_size * 0.5, world_size * 0.5, res, dtype=np.float32)
    zz, xx = np.meshgrid(coords, coords, indexing="ij")

    n_broad = periodic_fbm(res, octaves=5, base_freq=2, seed=801)
    n_ridge = 1.0 - np.abs(periodic_fbm(res, octaves=6, base_freq=5, seed=802) * 2.0 - 1.0)
    n_detail = periodic_fbm(res, octaves=4, base_freq=16, seed=803)
    n_warp = periodic_fbm(res, octaves=4, base_freq=3, seed=804)

    # Base lush Pandora valley terrain with terraced jungle benches
    base_relief = (n_ridge**1.55) * 26.0 + (n_broad - 0.42) * 22.0 + (n_detail - 0.5) * 3.8
    height = 12.0 + base_relief * 0.72

    # Subtle stepped limestone/moss canyon terraces
    terraced = np.floor(height / 7.5) * 7.5 + smoothstep(0.25, 0.85, (height % 7.5) / 7.5) * 7.5
    height = height * 0.68 + terraced * 0.32

    # 1. Sacred Lagoon Basin centered near (0, 2) with organic bays
    dx_l = xx * 0.90
    dz_l = (zz - 2.0) * 1.00
    ang_l = np.arctan2(dz_l, dx_l)
    lagoon_r = 104.0 + 16.0 * np.sin(ang_l * 3.0 + 0.6) + 10.0 * np.cos(ang_l * 5.0 - 0.8) + (n_warp - 0.5) * 22.0
    d_lagoon = np.sqrt(dx_l**2 + dz_l**2) / lagoon_r
    lagoon_mask = 1.0 - smoothstep(0.74, 1.12, d_lagoon)

    # 2. River Channels:
    #    a) NW Gorge River curving under the Stone Arch (-98, -46) -> lagoon
    t_nw = np.clip((-xx - 15.0) / 260.0, 0.0, 1.0)
    nw_z_center = -10.0 - 44.0 * np.sin(t_nw * 1.45) - 180.0 * (t_nw**1.7)
    dist_nw = np.abs(zz - nw_z_center) / (18.5 + 10.0 * (1.0 - t_nw))
    nw_channel = (1.0 - smoothstep(0.55, 1.25, dist_nw)) * smoothstep(-25.0, -5.0, -xx)

    #    b) NE Waterfall Canyon Inlet (60, -70) -> (165, -185)
    t_ne = np.clip((xx - 30.0) / 180.0, 0.0, 1.0)
    ne_z_center = -48.0 - 115.0 * (t_ne**1.2) + 14.0 * np.sin(t_ne * 4.0)
    dist_ne = np.abs(zz - ne_z_center) / (21.0 + 9.0 * (1.0 - t_ne))
    ne_channel = (1.0 - smoothstep(0.5, 1.25, dist_ne)) * smoothstep(24.0, 52.0, xx) * smoothstep(-20.0, -55.0, zz)

    #    c) SW River Outflow winding from (-15, 84) -> (-165, 295)
    t_sw = np.clip((zz - 75.0) / 240.0, 0.0, 1.0)
    sw_x_center = -18.0 - 148.0 * (t_sw**1.25) + 22.0 * np.sin(t_sw * 5.0)
    dist_sw = np.abs(xx - sw_x_center) / (25.0 + 9.0 * np.sin(t_sw * 3.0))
    sw_channel = (1.0 - smoothstep(0.55, 1.25, dist_sw)) * smoothstep(55.0, 88.0, zz)

    water_mask = np.maximum.reduce([lagoon_mask, nw_channel * 0.94, ne_channel * 0.90, sw_channel * 0.94])
    depth_target = -8.8 * (0.45 + 0.55 * (1.0 - np.clip(d_lagoon, 0.0, 1.0))) - 1.4
    height = height * (1.0 - water_mask) + depth_target * water_mask

    # 3. Tree of Souls Sanctuary Island at (0, 8), radius ~21m, flat dais y = 4.8m
    island_x, island_z = 0.0, 8.0
    d_isl = np.sqrt((xx - island_x) ** 2 + (zz - island_z) ** 2)
    isl_plat = 1.0 - smoothstep(10.5, 22.5, d_isl)
    height = height * (1.0 - isl_plat) + 4.8 * isl_plat
    # Shallow glowing lagoon reef bar connecting softly SE
    d_bar = np.sqrt(((xx - 15.0) / 14.0) ** 2 + ((zz - 23.0) / 10.0) ** 2)
    bar_mask = 1.0 - smoothstep(0.35, 1.1, d_bar)
    height = height * (1.0 - bar_mask * 0.65 * (1.0 - isl_plat)) + (-0.4 + bar_mask * 1.1) * (bar_mask * 0.65 * (1.0 - isl_plat))

    # 4. Dramatic Mossy Canyon Walls & Stone Arch Plateau around (-98, -46)
    #    West Cliff Buttress at (-130, -64) and North-Central Arch Pier at (-76, -24) flanking NW river
    d_west_cliff = np.sqrt(((xx + 132.0) / 34.0) ** 2 + ((zz + 64.0) / 34.0) ** 2)
    west_cliff = (1.0 - smoothstep(0.45, 1.15, d_west_cliff)) * (1.0 - nw_channel * 0.94)
    height = height * (1.0 - west_cliff) + np.maximum(height, 30.0 + n_ridge * 16.0) * west_cliff

    d_east_pier = np.sqrt(((xx + 78.0) / 19.0) ** 2 + ((zz + 20.0) / 17.0) ** 2)
    east_pier = (1.0 - smoothstep(0.35, 1.05, d_east_pier)) * (1.0 - nw_channel * 0.88)
    height = height * (1.0 - east_pier * 0.88) + (17.5 + n_detail * 2.5) * (east_pier * 0.88)

    #    Lush East & South-West Jungle Terraces
    d_east_bench = np.sqrt(((xx - 145.0) / 52.0) ** 2 + ((zz - 25.0) / 72.0) ** 2)
    east_bench = 1.0 - smoothstep(0.35, 1.1, d_east_bench)
    height = height * (1.0 - east_bench * 0.65) + (24.0 + n_ridge * 14.0) * (east_bench * 0.65)

    d_west_bench = np.sqrt(((xx + 148.0) / 48.0) ** 2 + ((zz - 62.0) / 56.0) ** 2)
    west_bench = 1.0 - smoothstep(0.35, 1.1, d_west_bench)
    height = height * (1.0 - west_bench * 0.65) + (20.0 + n_ridge * 12.0) * (west_bench * 0.65)

    # 5. Outer Pandora Canyon Rim Peaks (r > 192m), keeping SE overview vista clear
    r = np.sqrt(xx**2 + zz**2)
    rim = np.clip((r - 192.0) / 145.0, 0.0, 1.0) ** 1.38
    se_vista_gap = 1.0 - 0.65 * np.exp(-((xx - 18.0) / 92.0) ** 2) * np.clip((zz - 125.0) / 145.0, 0.0, 1.0)
    height += rim * se_vista_gap * (64.0 + (n_ridge**1.3) * 48.0)

    height = gaussian_filter(height, sigma=0.65).astype(np.float32)

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    height.tofile(DATA_DIR / "avatar_terrain_heights.bin")

    meta = {
        "resolution": res,
        "worldSize": world_size,
        "waterLevel": 0.0,
        "treeOfSouls": {"x": island_x, "y": 4.8, "z": island_z},
        "stoneArch": {"x": -104.0, "y": 24.0, "z": -44.0},
        "minY": float(height.min()),
        "maxY": float(height.max()),
    }
    (DATA_DIR / "avatar_terrain.json").write_text(json.dumps(meta, indent=2))
    print(f"Generated Pandora terrain: {res}x{res}, y=[{meta['minY']:.1f}, {meta['maxY']:.1f}]")


def create_lofted_mesh(rings: list[tuple[np.ndarray, float, float, float]], sections: int = 16) -> trimesh.Trimesh:
    """Loft (center_xyz, rx, ry, dorsal_ridge) into a closed watertight mesh."""
    angles = np.linspace(0, 2 * np.pi, sections, endpoint=False)
    verts = []
    faces = []

    for center, rx, ry, ridge in rings:
        cx, cy, cz = center
        for a in angles:
            x = cx + math.cos(a) * rx
            r_bump = ridge * (max(0.0, math.sin(a)) ** 4)
            y = cy + math.sin(a) * ry + r_bump
            verts.append([x, y, cz])

    for r in range(len(rings) - 1):
        b0 = r * sections
        b1 = (r + 1) * sections
        for k in range(sections):
            kn = (k + 1) % sections
            faces.append([b0 + k, b1 + k, b1 + kn])
            faces.append([b0 + k, b1 + kn, b0 + kn])

    front_idx = len(verts)
    verts.append(list(rings[0][0]))
    back_idx = len(verts)
    verts.append(list(rings[-1][0]))
    last_b = (len(rings) - 1) * sections
    for k in range(sections):
        kn = (k + 1) % sections
        faces.append([front_idx, kn, k])
        faces.append([back_idx, last_b + k, last_b + kn])

    m = trimesh.Trimesh(vertices=np.array(verts, dtype=np.float64), faces=np.array(faces, dtype=np.int64), process=True)
    m.fix_normals()
    return m


def export_glb_verified(mesh: trimesh.Trimesh, filename: str, uv_fn) -> None:
    """Attach UVs + normals, export GLB, and verify POSITION, TEXCOORD_0, NORMAL."""
    v = mesh.vertices
    uv = uv_fn(v).astype(np.float32)
    mesh.visual = trimesh.visual.TextureVisuals(uv=uv)
    _ = mesh.vertex_normals
    out_path = MODEL_DIR / filename
    mesh.export(out_path, include_normals=True)

    # Parse GLB binary JSON chunk to verify required attributes exist
    raw = out_path.read_bytes()
    magic, version, _length = struct.unpack_from("<III", raw, 0)
    assert magic == 0x46546C67 and version == 2, f"Invalid GLB header in {filename}"
    chunk_len, chunk_type = struct.unpack_from("<II", raw, 12)
    assert chunk_type == 0x4E4F534A, f"Expected JSON chunk first in {filename}"
    gltf_json = json.loads(raw[20 : 20 + chunk_len].decode("utf-8"))

    for mesh_def in gltf_json.get("meshes", []):
        for prim in mesh_def.get("primitives", []):
            attrs = prim.get("attributes", {})
            for req in ("POSITION", "NORMAL", "TEXCOORD_0"):
                assert req in attrs, f"{filename} missing attribute {req}: {attrs}"
    print(f"  [glb ok] {filename}: {len(mesh.vertices)} verts, {len(mesh.faces)} tris (POSITION, NORMAL, TEXCOORD_0 verified)")


def generate_banshee_ikran_glb() -> None:
    """Sculpt sleek aerodynamic Mountain Banshee (Ikran) facing -Z."""
    # Loft along Z: -Z is snout/beak tip, +Z is long sinuous tail
    rings = [
        (np.array([0.0, 0.24, -2.55]), 0.05, 0.04, 0.00),  # sharp beak tip
        (np.array([0.0, 0.26, -2.18]), 0.14, 0.12, 0.04),  # upper/lower jaw
        (np.array([0.0, 0.32, -1.78]), 0.22, 0.18, 0.14),  # cranial brow & jaw
        (np.array([0.0, 0.24, -1.42]), 0.16, 0.15, 0.06),  # slender neck
        (np.array([0.0, 0.18, -0.95]), 0.24, 0.22, 0.09),  # neck base
        (np.array([0.0, 0.14, -0.45]), 0.42, 0.34, 0.14),  # muscular pectoral chest
        (np.array([0.0, 0.12, 0.18]), 0.34, 0.28, 0.10),   # mid torso
        (np.array([0.0, 0.08, 0.85]), 0.24, 0.20, 0.06),   # hips / hind wing root
        (np.array([0.0, 0.05, 1.55]), 0.13, 0.11, 0.04),   # tail base
        (np.array([0.0, 0.04, 2.35]), 0.07, 0.06, 0.02),   # slender tail
        (np.array([0.0, 0.03, 3.05]), 0.03, 0.03, 0.00),   # tail tip
    ]
    body = create_lofted_mesh(rings, sections=14)

    # Swept iconic dorsal head crest (casque fin sweeping back from skull)
    crest = create_lofted_mesh(
        [
            (np.array([0.0, 0.42, -2.10]), 0.04, 0.06, 0.02),
            (np.array([0.0, 0.54, -1.72]), 0.05, 0.18, 0.10),
            (np.array([0.0, 0.58, -1.26]), 0.04, 0.22, 0.12),
            (np.array([0.0, 0.50, -0.92]), 0.02, 0.08, 0.04),
        ],
        sections=8,
    )

    # Throat keel crest under jaw
    chin_crest = trimesh.creation.box(extents=[0.06, 0.22, 0.52])
    chin_crest.apply_transform(trimesh.transformations.rotation_matrix(0.28, [1, 0, 0]))
    chin_crest.apply_translation([0.0, 0.10, -1.96])

    # Pair of aerodynamic tail rudder vanes
    tail_vane = trimesh.creation.box(extents=[0.74, 0.035, 0.58])
    tail_vane.apply_transform(trimesh.transformations.rotation_matrix(0.08, [1, 0, 0]))
    tail_vane.apply_translation([0.0, 0.04, 2.75])

    tail_fin = trimesh.creation.box(extents=[0.04, 0.34, 0.50])
    tail_fin.apply_translation([0.0, 0.14, 2.78])

    combined = trimesh.util.concatenate([body, crest, chin_crest, tail_vane, tail_fin])
    export_glb_verified(
        combined,
        "banshee_ikran.glb",
        lambda v: np.stack([v[:, 0] * 0.45 + v[:, 1] * 0.25, v[:, 2] * 0.22], axis=-1),
    )


def generate_floating_monolith_glb() -> None:
    """Sculpt craggy inverted-cone Hallelujah floating island base.
    Top plateau sits near y = 0.0 (r ~ 1.0), tapering into jagged rocky spire down to y = -2.35.
    """
    n_rings = 34
    n_seg = 40
    angles = np.linspace(0, 2 * np.pi, n_seg, endpoint=False)

    verts = []
    faces = []

    # Top plateau concentric rings (from inner cap r=0.18 out to rim r=1.0)
    top_radii = [0.22, 0.58, 0.92, 1.02]
    for r_base in top_radii:
        for a in angles:
            undul = 0.035 * math.sin(a * 3.0 + 0.5) + 0.025 * math.cos(a * 5.0 - 0.8)
            r = r_base * (1.0 + 0.14 * math.sin(a * 3.0 + 0.4) + 0.07 * math.cos(a * 7.0))
            y = undul * (r_base ** 1.2)
            verts.append([math.cos(a) * r, y, math.sin(a) * r])

    # Inverted cone cliff & craggy spire rings down to y = -2.35
    for ir in range(1, n_rings):
        t = ir / (n_rings - 1)  # 0 at rim, 1 at bottom tip
        # Steep dramatic overhang just below rim, then craggy tapering stalactite spire
        taper = (1.0 - t) ** 0.78
        if t < 0.12:
            taper *= 1.0 + 0.08 * math.sin((t / 0.12) * math.pi)
        y_base = -2.35 * (t ** 1.12)

        for a in angles:
            # Angular cliff buttresses + horizontal geological strata shelves
            buttress = (
                0.18 * math.sin(a * 3.0 + 0.4)
                + 0.12 * math.cos(a * 6.0 - t * 2.5)
                + 0.08 * (1.0 - abs(math.sin(a * 5.0 + t * 1.8)))
            )
            strata = 0.07 * math.sin(t * 24.0 + math.cos(a * 2.0) * 0.8) * (1.0 - t * 0.6)
            r = max(0.03, (0.98 * taper) * (1.0 + buttress + strata))
            y = y_base + 0.05 * math.sin(a * 4.0 + t * 10.0) * (1.0 - t)
            verts.append([math.cos(a) * r, y, math.sin(a) * r])

    total_rings = len(top_radii) + (n_rings - 1)
    for r in range(total_rings - 1):
        b0 = r * n_seg
        b1 = (r + 1) * n_seg
        for k in range(n_seg):
            kn = (k + 1) % n_seg
            faces.append([b0 + k, b1 + k, b1 + kn])
            faces.append([b0 + k, b1 + kn, b0 + kn])

    # Cap top center and bottom jagged tip
    top_center = len(verts)
    verts.append([0.0, 0.02, 0.0])
    bot_tip = len(verts)
    verts.append([0.04, -2.52, -0.02])
    last_b = (total_rings - 1) * n_seg
    for k in range(n_seg):
        kn = (k + 1) % n_seg
        faces.append([top_center, kn, k])
        faces.append([bot_tip, last_b + k, last_b + kn])

    # Add 3 secondary hanging rock spires clinging to lower sides
    rng = np.random.default_rng(2009)
    parts = [trimesh.Trimesh(vertices=np.array(verts), faces=np.array(faces), process=True)]
    parts[0].fix_normals()
    for idx in range(3):
        ang = idx * (2.0 * math.pi / 3.0) + 0.7
        rad = 0.56 + rng.uniform(-0.08, 0.10)
        h_spire = 1.25 + rng.uniform(0.0, 0.55)
        cone = trimesh.creation.cone(radius=0.22, height=h_spire, sections=7)
        # Rotate +Z cone axis by +pi/2 around X so base is at y=0 and spire points straight down (-Y)
        cone.apply_transform(trimesh.transformations.rotation_matrix(math.pi * 0.5, [1, 0, 0]))
        cone.apply_translation([math.cos(ang) * rad, -0.35, math.sin(ang) * rad])
        parts.append(cone)

    monolith = trimesh.util.concatenate(parts)
    monolith.fix_normals()
    export_glb_verified(
        monolith,
        "floating_monolith.glb",
        lambda v: np.stack([np.arctan2(v[:, 2], v[:, 0]) / (2.0 * np.pi) * 3.0 + v[:, 0] * 0.4, v[:, 1] * 0.85], axis=-1),
    )


def generate_banshee_wing_texture(size: int = 512) -> None:
    """Vivid iridescent cyan/teal/amber patterned Banshee wing membrane (RGBA)."""
    y, x = np.mgrid[0:size, 0:size].astype(np.float32) / size
    # Diagonal structural wing ribs fanning from root (x=0, y=0.1)
    fan_angle = np.arctan2(y - 0.08, x + 0.08)
    ribs = np.exp(-((np.sin(fan_angle * 11.0)) ** 2) * 28.0)

    # Iridescent color bands + tiger-like Pandora wing spots
    stripes = 0.5 + 0.5 * np.sin(x * 22.0 + np.sin(y * 10.0) * 1.4)
    spots = np.clip(np.sin(x * 36.0 + y * 14.0) * np.cos(y * 32.0 - x * 12.0), 0.0, 1.0)
    amber_rim = np.exp(-((y - 0.14 - 0.18 * x) ** 2) * 55.0)
    cyan_edge = np.clip((x - 0.45) * 1.8, 0.0, 1.0) * (1.0 - amber_rim)

    rgba = np.zeros((size, size, 4), dtype=np.uint8)
    r = 22.0 + amber_rim * 215.0 + spots * 90.0 + stripes * 18.0 - ribs * 32.0
    g = 128.0 + cyan_edge * 95.0 + amber_rim * 95.0 + stripes * 45.0 - ribs * 45.0
    b = 158.0 + cyan_edge * 92.0 + stripes * 65.0 - amber_rim * 60.0 - ribs * 45.0

    # Leading-edge dark bone spar
    spar = np.exp(-((y - 0.06 - x * 0.12) ** 2) * 420.0)
    r = r * (1.0 - spar * 0.65) + 32.0 * spar
    g = g * (1.0 - spar * 0.55) + 46.0 * spar
    b = b * (1.0 - spar * 0.50) + 58.0 * spar

    rgba[..., 0] = np.clip(r, 12, 255).astype(np.uint8)
    rgba[..., 1] = np.clip(g, 18, 255).astype(np.uint8)
    rgba[..., 2] = np.clip(b, 24, 255).astype(np.uint8)

    # Scalloped aerodynamic trailing edge & tapered outer tip
    top_edge = 0.04 + x * 0.10
    scallop = 0.86 - 0.22 * (x**1.7) + 0.09 * np.sin(x * math.pi * 6.0)
    alpha = np.where((y > top_edge) & (y < scallop) & (x < 0.98), 245, 0)
    rgba[..., 3] = alpha.astype(np.uint8)
    Image.fromarray(rgba, mode="RGBA").save(TEX_DIR / "banshee_wing.png", optimize=True)


def generate_spirit_willow_texture(size: int = 512) -> None:
    """Glowing pink/magenta/lavender bioluminescent Tree of Souls willow curtains (RGBA)."""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    rng = np.random.default_rng(309)

    strands = 36
    for s in range(strands):
        sx = size * (0.04 + 0.92 * (s / (strands - 1)))
        sy = 2.0
        ey = rng.uniform(size * 0.72, size * 0.98)
        sway = rng.uniform(-22, 22)

        pts = []
        steps = 32
        for k in range(steps + 1):
            t = k / steps
            px = sx + sway * (t**1.3) + math.sin(t * 7.5 + s) * 6.0
            py = sy + (ey - sy) * t
            pts.append((px, py))

        for k in range(len(pts) - 1):
            t = k / steps
            col = (
                int(np.clip(225 + 30 * math.sin(t * 4.0 + s), 175, 255)),
                int(np.clip(95 + 95 * t, 75, 220)),
                int(np.clip(230 + 25 * math.cos(t * 3.0), 195, 255)),
                255,
            )
            draw.line([pts[k], pts[k + 1]], fill=col, width=4 if k < steps * 0.55 else 3)

            px, py = pts[k]
            for side in (-1, 1):
                lx = px + side * rng.uniform(6, 15)
                ly = py + rng.uniform(10, 22)
                leaf_col = (
                    int(rng.uniform(215, 255)),
                    int(rng.uniform(90, 185)),
                    int(rng.uniform(220, 255)),
                    255,
                )
                draw.polygon(
                    [(px, py), (px + side * 3, py + 5), (lx, ly), (px + side * 1, py + 8)],
                    fill=leaf_col,
                )
            if k > steps * 0.35 and rng.random() < 0.7:
                r = rng.uniform(3.0, 5.5)
                draw.ellipse([(px - r, py - r), (px + r, py + r)], fill=(255, 215, 255, 255))

    img.save(TEX_DIR / "spirit_willow.png", optimize=True)


def generate_pandora_fern_texture(size: int = 512) -> None:
    """Alien spiral/bioluminescent Pandora fern fronds & glowing fiddleheads (RGBA)."""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    rng = np.random.default_rng(409)

    cx, by = size * 0.5, size * 0.98
    # 7 radiating arching exotic fronds
    frond_specs = [
        (-0.85, 0.72),
        (-0.55, 0.88),
        (-0.26, 0.96),
        (0.02, 0.98),
        (0.30, 0.92),
        (0.58, 0.85),
        (0.86, 0.70),
    ]
    for idx, (ang, length_frac) in enumerate(frond_specs):
        len_px = size * 0.82 * length_frac
        pts = []
        steps = 24
        for k in range(steps + 1):
            t = k / steps
            curve_ang = -math.pi * 0.5 + ang * (0.45 + 0.65 * t)
            px = cx + math.cos(curve_ang) * len_px * t
            py = by + math.sin(curve_ang) * len_px * t
            pts.append((px, py))

        for k in range(len(pts) - 1):
            t = k / steps
            stem_col = (
                int(30 + 35 * t),
                int(115 + 95 * t),
                int(105 + 115 * t),
                255,
            )
            draw.line([pts[k], pts[k + 1]], fill=stem_col, width=max(2, int(5 * (1 - t * 0.6))))

            if k >= 3:
                px, py = pts[k]
                nx, ny = pts[k + 1]
                tangent = math.atan2(ny - py, nx - px)
                pinna_len = size * 0.13 * math.sin(t * math.pi) * (0.75 + 0.35 * (1.0 - t))
                for side in (-1, 1):
                    pa = tangent + side * 1.15
                    ex = px + math.cos(pa) * pinna_len
                    ey = py + math.sin(pa) * pinna_len
                    # Deep emerald-teal base + bright cyan glowing vein
                    g_val = int(np.clip(85 + t * 90 + rng.uniform(-12, 16), 45, 220))
                    b_val = int(np.clip(95 + t * 120 + rng.uniform(-10, 18), 55, 245))
                    draw.polygon(
                        [
                            (px, py),
                            (px + math.cos(pa - 0.22) * pinna_len * 0.55, py + math.sin(pa - 0.22) * pinna_len * 0.55),
                            (ex, ey),
                            (px + math.cos(pa + 0.22) * pinna_len * 0.55, py + math.sin(pa + 0.22) * pinna_len * 0.55),
                        ],
                        fill=(28, g_val, b_val, 255),
                    )
                    # Bioluminescent cyan tip dot
                    if t > 0.45:
                        draw.ellipse([(ex - 3, ey - 3), (ex + 3, ey + 3)], fill=(115, 245, 255, 255))

        # Curly spiral fiddlehead tip with magenta-cyan glow
        tx, ty = pts[-1]
        draw.ellipse([(tx - 7, ty - 7), (tx + 7, ty + 7)], fill=(235, 110, 245, 255))
        draw.ellipse([(tx - 4, ty - 4), (tx + 4, ty + 4)], fill=(150, 255, 255, 255))

    img.save(TEX_DIR / "pandora_fern.png", optimize=True)


def generate_pandora_canopy_texture(size: int = 512) -> None:
    """Organic multi-layered Pandora rainforest tree card (gnarled mossy bark + feathery bough clusters)."""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    rng = np.random.default_rng(509)

    cx, by = size * 0.5, size * 0.99

    # 1. Gnarled mossy rainforest trunk (#4a3b2e base) + diverging crooked limbs
    trunk_pts = [
        (cx - 17, by),
        (cx + 17, by),
        (cx + 11, size * 0.72),
        (cx + 7, size * 0.44),
        (cx - 7, size * 0.44),
        (cx - 12, size * 0.72),
    ]
    draw.polygon(trunk_pts, fill=(74, 59, 46, 255))
    # Textured bark fissures & damp moss streaks on trunk
    for _ in range(18):
        bx = cx + rng.uniform(-11, 11)
        by0 = rng.uniform(size * 0.48, size * 0.96)
        by1 = by0 - rng.uniform(22, 68)
        is_moss = rng.random() < 0.38
        bcol = (46, 76, 44, 255) if is_moss else (52, 41, 31, 255)
        draw.line([(bx, by0), (bx + rng.uniform(-4, 4), by1)], fill=bcol, width=int(rng.uniform(2, 4)))

    # Crooked primary boughs reaching outward into organic asymmetric crown
    boughs = [
        ((cx, size * 0.54), (size * 0.16, size * 0.42)),
        ((cx, size * 0.50), (size * 0.84, size * 0.40)),
        ((cx, size * 0.44), (size * 0.22, size * 0.28)),
        ((cx, size * 0.42), (size * 0.78, size * 0.26)),
        ((cx, size * 0.38), (size * 0.36, size * 0.17)),
        ((cx, size * 0.36), (size * 0.66, size * 0.16)),
        ((cx, size * 0.34), (size * 0.50, size * 0.11)),
    ]
    for (x0, y0), (x1, y1) in boughs:
        mx = (x0 + x1) * 0.5 + rng.uniform(-14, 14)
        my = (y0 + y1) * 0.5 + rng.uniform(-10, 12)
        draw.line([(x0, y0), (mx, my), (x1, y1)], fill=(68, 54, 42, 255), width=6)

    # Organic bough sub-clusters (asymmetric irregular positions, NO geometric discs)
    clusters = [
        (size * 0.19, size * 0.43, 62, 0.76),
        (size * 0.81, size * 0.41, 64, 0.76),
        (size * 0.34, size * 0.45, 58, 0.72),
        (size * 0.66, size * 0.44, 60, 0.72),
        (size * 0.50, size * 0.41, 68, 0.68),
        (size * 0.25, size * 0.29, 72, 0.90),
        (size * 0.75, size * 0.28, 74, 0.90),
        (size * 0.46, size * 0.30, 76, 0.86),
        (size * 0.58, size * 0.27, 70, 0.88),
        (size * 0.37, size * 0.18, 66, 1.00),
        (size * 0.64, size * 0.17, 65, 1.00),
        (size * 0.50, size * 0.13, 64, 1.06),
    ]

    def draw_leaf_spray(px: float, py: float, base_ang: float, length: float, col: tuple[int, int, int, int]) -> None:
        ex = px + math.cos(base_ang) * length
        ey = py + math.sin(base_ang) * length
        perp_x = -math.sin(base_ang) * (length * 0.26)
        perp_y = math.cos(base_ang) * (length * 0.26)
        mx = px + math.cos(base_ang) * (length * 0.45)
        my = py + math.sin(base_ang) * (length * 0.45)
        draw.polygon([(px, py), (mx + perp_x, my + perp_y), (ex, ey), (mx - perp_x, my - perp_y)], fill=col)

    # Pass 1: Deep shadowed interior foliage sprays for rich AO depth
    for kx, ky, rad, light_bias in clusters:
        for _ in range(56):
            ang = rng.uniform(0, math.tau)
            dist = (rng.random() ** 0.7) * rad * 0.78
            px = kx + math.cos(ang) * dist
            py = ky + math.sin(ang) * dist * 0.68
            leaf_ang = ang + rng.uniform(-0.7, 0.7)
            llen = rng.uniform(18, 34)
            shade = rng.uniform(-6, 10)
            col = (
                int(np.clip((14 + shade * 0.4) * light_bias, 8, 42)),
                int(np.clip((52 + shade) * light_bias, 22, 92)),
                int(np.clip((44 + shade * 0.8) * light_bias, 18, 82)),
                255,
            )
            draw_leaf_spray(px, py, leaf_ang, llen, col)

    # Pass 2: Feathery outer tropical emerald & jade frond sprays breaking up silhouette
    for kx, ky, rad, light_bias in clusters:
        for _ in range(52):
            ang = rng.uniform(0, math.tau)
            dist = (0.32 + 0.72 * rng.random()) * rad
            px = kx + math.cos(ang) * dist * 0.88
            py = ky + math.sin(ang) * dist * 0.58
            leaf_ang = ang * 0.65 - math.pi * 0.15 + rng.uniform(-0.9, 0.9)
            llen = rng.uniform(16, 32)
            ao = (0.78 + 0.35 * light_bias) * (0.85 + 0.3 * (1.0 - max(0.0, math.sin(ang))))
            shade = rng.uniform(-12, 22)
            col = (
                int(np.clip((20 + shade * 0.55) * ao, 10, 68)),
                int(np.clip((98 + shade * 1.45) * ao, 42, 168)),
                int(np.clip((74 + shade * 1.25) * ao, 32, 148)),
                255,
            )
            draw_leaf_spray(px, py, leaf_ang, llen, col)

    # Pass 3: Delicate hanging moss wisps & tiny bioluminescent tip buds
    for kx, ky, rad, _ in clusters:
        for _ in range(5):
            vx = kx + rng.uniform(-rad * 0.75, rad * 0.75)
            vy = ky + rng.uniform(2, rad * 0.32)
            vlen = rng.uniform(12, 32)
            ex = vx + rng.uniform(-4, 4)
            ey = vy + vlen
            draw.line([(vx, vy), (ex, ey)], fill=(38, 86, 62, 240), width=1)
            is_mag = rng.random() < 0.35
            bcol = (220, 105, 245, 250) if is_mag else (90, 240, 235, 250)
            draw.ellipse([(ex - 2.2, ey - 2.2), (ex + 2.2, ey + 2.2)], fill=bcol)

    img.save(TEX_DIR / "pandora_canopy.png", optimize=True)


def main() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    TEX_DIR.mkdir(parents=True, exist_ok=True)

    generate_pandora_terrain()
    generate_banshee_ikran_glb()
    generate_floating_monolith_glb()
    generate_banshee_wing_texture()
    generate_spirit_willow_texture()
    generate_pandora_fern_texture()
    generate_pandora_canopy_texture()
    print("Generated all Avatar — Pandora terrain, GLBs, and RGBA cards.")


if __name__ == "__main__":
    main()
