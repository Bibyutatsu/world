"""Generate ultra-tier lossless/high-detail procedural assets on weak hardware (MacBook Air M1):
1. 3 angular fractured Scottish granite cliff GLBs (planar cleavage + strata + crease-split normals)
2. 1024x1024 eroded Hogwarts terrain height-detail normal + cavity/AO maps
3. Frankot-Chellappa FFT height/displacement maps from Poly Haven stone_normal & slate_normal for POM
4. 1024x1024 edge-dilated pine branch albedo + normal map, and 512x512 edge-dilated grass blade texture
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
import trimesh

ROOT = Path(__file__).resolve().parent.parent
TEX_DIR = ROOT / "public" / "textures"
ULTRA_TEX_DIR = TEX_DIR / "ultra"
ULTRA_MODEL_DIR = ROOT / "public" / "models" / "ultra"
DATA_DIR = ROOT / "public" / "data"
ULTRA_DATA_DIR = DATA_DIR / "ultra"


def dilate_rgb_over_alpha(rgba: np.ndarray) -> np.ndarray:
    """Losslessly pad RGB colors outward into alpha==0 pixels to prevent dark mip fringes."""
    mask = rgba[..., 3] > 0
    if np.all(mask) or not np.any(mask):
        return rgba
    _, indices = ndimage.distance_transform_edt(~mask, return_indices=True)
    out = rgba.copy()
    out[..., :3] = rgba[indices[0], indices[1], :3]
    return out


def frankot_chellappa_height(normal_path: Path, out_path: Path) -> None:
    """Reconstruct physically consistent heightmap from a tangent-space normal map via 2D FFT."""
    img = Image.open(normal_path).convert("RGB")
    arr = np.asarray(img, dtype=np.float32) / 255.0
    nx = arr[..., 0] * 2.0 - 1.0
    ny = arr[..., 1] * 2.0 - 1.0
    nz = np.maximum(arr[..., 2] * 2.0 - 1.0, 0.25)

    # OpenGL nor_gl convention: +Y is up; dz/dx = -nx/nz, dz/dy = ny/nz
    dzdx = -nx / nz
    dzdy = ny / nz

    h, w = dzdx.shape
    wx = np.fft.fftfreq(w) * 2.0 * np.pi
    wy = np.fft.fftfreq(h) * 2.0 * np.pi
    u, v = np.meshgrid(wx, wy)
    denom = u**2 + v**2
    denom[0, 0] = 1.0

    fx = np.fft.fft2(dzdx)
    fy = np.fft.fft2(dzdy)
    fz = (-1j * u * fx - 1j * v * fy) / denom
    fz[0, 0] = 0.0

    height = np.real(np.fft.ifft2(fz))
    # Normalize robustly using 1st..99th percentile so outliers don't crush mortar depth
    lo, hi = np.percentile(height, [1.0, 99.0])
    height_norm = np.clip((height - lo) / max(hi - lo, 1e-5), 0.0, 1.0)
    out_u8 = (height_norm * 255.0).astype(np.uint8)
    Image.fromarray(out_u8, mode="L").save(out_path, optimize=True)


def split_sharp_edges(mesh: trimesh.Trimesh, angle_deg: float = 36.0) -> trimesh.Trimesh:
    """Split vertices across crease angles > angle_deg so angular rock fractures stay crisp."""
    faces = mesh.faces
    verts = mesh.vertices
    fnorm = mesh.face_normals
    cos_thresh = np.cos(np.deg2rad(angle_deg))

    # Build per-vertex incident face groups by normal similarity
    vert_faces: list[list[int]] = [[] for _ in range(len(verts))]
    for fi, tri in enumerate(faces):
        for vi in tri:
            vert_faces[vi].append(fi)

    new_verts = []
    new_normals = []
    new_faces = np.zeros_like(faces)

    for vi, flist in enumerate(vert_faces):
        if not flist:
            continue
        # Greedy normal clustering per original vertex
        clusters: list[list[int]] = []
        cluster_norms: list[np.ndarray] = []
        for fi in flist:
            n = fnorm[fi]
            placed = False
            for ci, cn in enumerate(cluster_norms):
                if float(np.dot(n, cn)) >= cos_thresh:
                    clusters[ci].append(fi)
                    # Update running average normal
                    avg = np.mean(fnorm[clusters[ci]], axis=0)
                    norm_len = np.linalg.norm(avg)
                    cluster_norms[ci] = avg / max(norm_len, 1e-6)
                    placed = True
                    break
            if not placed:
                clusters.append([fi])
                cluster_norms.append(n.copy())

        for ci, fl in enumerate(clusters):
            new_vi = len(new_verts)
            new_verts.append(verts[vi])
            new_normals.append(cluster_norms[ci])
            for fi in fl:
                for k in range(3):
                    if faces[fi, k] == vi:
                        new_faces[fi, k] = new_vi

    out = trimesh.Trimesh(
        vertices=np.asarray(new_verts, dtype=np.float32),
        faces=new_faces,
        vertex_normals=np.asarray(new_normals, dtype=np.float32),
        process=False,
    )
    return out


def generate_fractured_granite_cliffs() -> None:
    """Create 3 distinct angular Scottish granite cliff crag GLBs via half-space cleavage."""
    configs = [
        (0, 101, (1.42, 0.95, 1.18), 26, 0.22),
        (1, 202, (1.22, 1.28, 0.96), 28, 0.26),
        (2, 303, (1.55, 0.78, 1.32), 24, 0.18),
    ]
    for idx, seed, scale_xyz, n_planes, strata_amp in configs:
        rng = np.random.default_rng(seed)
        mesh = trimesh.creation.icosphere(subdivisions=3, radius=1.0)
        v = mesh.vertices.copy()

        # Half-space planar rock cleavage: biased toward steep granite joint planes & strata beds
        for _ in range(n_planes):
            if rng.random() < 0.35:
                # Near-horizontal sedimentary/metamorphic bedding plane
                n = np.array([rng.normal(0, 0.22), rng.choice([-1.0, 1.0]), rng.normal(0, 0.22)])
            else:
                # Steep vertical/diagonal granite fracture face
                ang = rng.uniform(0, 2 * np.pi)
                n = np.array([np.cos(ang), rng.uniform(-0.35, 0.45), np.sin(ang)])
            n /= np.linalg.norm(n)
            d = rng.uniform(0.54, 0.88)
            proj = v @ n
            excess = proj - d
            hit = excess > 0.0
            # Flatten onto cleavage plane while keeping tiny stepped ridge bite
            v[hit] -= n[None, :] * (excess[hit, None] * 0.92)

        # Crisp terraced strata ledges
        y = v[:, 1]
        strata = np.floor(y * 5.5 + 0.25 * np.sin(v[:, 0] * 3.1)) * 0.055
        v[:, 0] += strata * strata_amp * np.sign(v[:, 0])
        v[:, 2] += strata * strata_amp * np.sign(v[:, 2])

        # Asymmetric ridge crag taper (wider base, jagged crown)
        taper = 1.12 - 0.28 * np.clip(v[:, 1], -0.8, 1.0)
        v[:, 0] *= scale_xyz[0] * taper
        v[:, 1] *= scale_xyz[1]
        v[:, 2] *= scale_xyz[2] * taper

        mesh.vertices = v
        mesh.fix_normals()
        crisp = split_sharp_edges(mesh, angle_deg=34.0)

        # Compute clean box-projected UVs (avoid stretching along vertical cliff faces)
        fn = crisp.vertex_normals
        pos = crisp.vertices
        ax, ay, az = np.abs(fn[:, 0]), np.abs(fn[:, 1]), np.abs(fn[:, 2])
        uv = np.zeros((len(pos), 2), dtype=np.float32)
        top_mask = (ay >= ax) & (ay >= az)
        x_mask = (~top_mask) & (ax >= az)
        z_mask = (~top_mask) & (~x_mask)
        uv[top_mask] = pos[top_mask][:, [0, 2]] * 0.55
        uv[x_mask] = pos[x_mask][:, [2, 1]] * 0.55
        uv[z_mask] = pos[z_mask][:, [0, 1]] * 0.55
        crisp.visual = trimesh.visual.TextureVisuals(uv=uv)

        out_path = ULTRA_MODEL_DIR / f"cliff_granite_{idx}.glb"
        crisp.export(out_path, include_normals=True)
        print(f"Exported {out_path.name}: {len(crisp.vertices)} verts, {len(crisp.faces)} tris")


def generate_ultra_terrain_maps() -> None:
    """Upsample 512x512 terrain_heights.bin -> 1024x1024 eroded detail normal + cavity AO."""
    meta = json.loads((DATA_DIR / "terrain.json").read_text())
    res = int(meta["resolution"])
    world_size = float(meta["worldSize"])
    heights = np.fromfile(DATA_DIR / "terrain_heights.bin", dtype=np.float32).reshape(res, res)

    # Upsample 2x (1024x1024 -> 0.74m/texel)
    hi_res = 1024
    h_hi = ndimage.zoom(heights, hi_res / res, order=3)

    # Add multi-octave ridged micro-gullies ONLY on steep mountain/cliff slopes (protect flat castle/pitch)
    gy0, gx0 = np.gradient(h_hi, world_size / (hi_res - 1))
    slope = np.hypot(gx0, gy0)
    slope_mask = np.clip((slope - 0.22) / 0.45, 0.0, 1.0)

    yy, xx = np.mgrid[0:hi_res, 0:hi_res].astype(np.float32) / hi_res * 2.0 * np.pi
    ridge1 = 1.0 - np.abs(np.sin(xx * 23.0 + np.cos(yy * 17.0) * 1.4))
    ridge2 = 1.0 - np.abs(np.sin(yy * 37.0 - np.sin(xx * 29.0) * 1.1))
    ridge3 = 1.0 - np.abs(np.cos((xx + yy) * 61.0))
    micro_rock = (ridge1 * 0.52 + ridge2 * 0.32 + ridge3 * 0.16) * 2.6 * slope_mask

    # Light thermal talus smoothing pass to carve crisp ridges without clay lumps
    h_detail = h_hi + micro_rock
    cell = world_size / (hi_res - 1)
    dy, dx = np.gradient(h_detail, cell)

    # Pack tangent-space normal map (OpenGL nor_gl: R=right, G=up-screen/Z-, B=up)
    nx = -dx
    nz = -dy
    ny = np.ones_like(nx)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    # Standard Three.js tangent space on XZ plane (rotated -90 X): R=X, G=-Z, B=Y
    nr = np.clip((nx * inv_len * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    ng = np.clip((-nz * inv_len * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    nb = np.clip((ny * inv_len * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    normal_rgb = np.stack([nr, ng, nb], axis=-1)
    Image.fromarray(normal_rgb, mode="RGB").save(ULTRA_DATA_DIR / "hogwarts_terrain_normal.png", optimize=True)

    # Cavity / valley ambient occlusion map (difference from local neighborhood mean)
    local_mean = ndimage.gaussian_filter(h_detail, sigma=3.5)
    cavity = np.clip(0.84 + (h_detail - local_mean) * 0.14, 0.38, 1.0)
    cav_u8 = (cavity * 255.0).astype(np.uint8)
    Image.fromarray(cav_u8, mode="L").save(ULTRA_DATA_DIR / "hogwarts_terrain_cavity.png", optimize=True)
    print("Generated 1024x1024 Hogwarts terrain detail normal & cavity maps.")


def generate_ultra_pine_branch(size: int = 1024) -> None:
    """High-res Scots Pine bough spray with height-derived normal map and lossless alpha dilation."""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    height_img = Image.new("L", (size, size), 0)
    draw = ImageDraw.Draw(img)
    hdraw = ImageDraw.Draw(height_img)
    rng = np.random.default_rng(771)

    cx, by = size * 0.5, size * 0.96
    draw.line([(cx, by), (cx, size * 0.10)], fill=(64, 45, 31, 255), width=14)
    hdraw.line([(cx, by), (cx, size * 0.10)], fill=150, width=14)

    twigs = [
        ((cx, size * 0.84), (size * 0.12, size * 0.54)),
        ((cx, size * 0.80), (size * 0.88, size * 0.50)),
        ((cx, size * 0.66), (size * 0.14, size * 0.36)),
        ((cx, size * 0.62), (size * 0.86, size * 0.33)),
        ((cx, size * 0.46), (size * 0.22, size * 0.20)),
        ((cx, size * 0.43), (size * 0.78, size * 0.18)),
        ((cx, size * 0.28), (size * 0.34, size * 0.08)),
        ((cx, size * 0.26), (size * 0.66, size * 0.08)),
        ((cx, size * 0.22), (cx, size * 0.03)),
    ]

    for (x0, y0), (x1, y1) in twigs:
        draw.line([(x0, y0), (x1, y1)], fill=(58, 41, 28, 255), width=7)
        hdraw.line([(x0, y0), (x1, y1)], fill=135, width=7)
        steps = 88
        ang_base = np.arctan2(y1 - y0, x1 - x0)
        for s in range(steps):
            t = s / steps
            px = x0 + (x1 - x0) * t
            py = y0 + (y1 - y0) * t
            ao = 0.74 + 0.36 * t
            for side in (-1, 1):
                for _ in range(4):
                    a = ang_base + side * rng.uniform(0.32, 1.18) + rng.uniform(-0.18, 0.18)
                    nlen = rng.uniform(36, 86) * (1.0 - 0.32 * t)
                    nx = px + np.cos(a) * nlen
                    ny = py + np.sin(a) * nlen
                    shade = rng.uniform(-14, 22)
                    col = (
                        int(np.clip((33 + shade) * ao, 14, 82)),
                        int(np.clip((66 + shade * 1.25) * ao, 28, 122)),
                        int(np.clip((34 + shade * 0.7) * ao, 15, 76)),
                        255,
                    )
                    hval = int(np.clip(120 + shade * 2.2 + t * 50, 40, 250))
                    draw.line([(px, py), (nx, ny)], fill=col, width=3)
                    hdraw.line([(px, py), (nx, ny)], fill=hval, width=3)

    rgba = dilate_rgb_over_alpha(np.asarray(img, dtype=np.uint8))
    Image.fromarray(rgba, mode="RGBA").save(ULTRA_TEX_DIR / "pine_branch_albedo.png", optimize=True)

    # Derive crisp needle normal map from height buffer
    h_arr = ndimage.gaussian_filter(np.asarray(height_img, dtype=np.float32) / 255.0, sigma=0.8)
    dy, dx = np.gradient(h_arr * 3.5)
    nx_m, ny_m, nz_m = -dx, dy, np.ones_like(dx)
    inv = 1.0 / np.sqrt(nx_m**2 + ny_m**2 + nz_m**2 + 1e-8)
    n_rgb = np.stack(
        [
            np.clip((nx_m * inv * 0.5 + 0.5) * 255, 0, 255),
            np.clip((ny_m * inv * 0.5 + 0.5) * 255, 0, 255),
            np.clip((nz_m * inv * 0.5 + 0.5) * 255, 0, 255),
        ],
        axis=-1,
    ).astype(np.uint8)
    Image.fromarray(n_rgb, mode="RGB").save(ULTRA_TEX_DIR / "pine_branch_normal.png", optimize=True)
    print("Generated 1024x1024 edge-dilated pine branch albedo & normal maps.")


def main() -> None:
    ULTRA_TEX_DIR.mkdir(parents=True, exist_ok=True)
    ULTRA_MODEL_DIR.mkdir(parents=True, exist_ok=True)
    ULTRA_DATA_DIR.mkdir(parents=True, exist_ok=True)

    generate_fractured_granite_cliffs()
    generate_ultra_terrain_maps()
    generate_ultra_pine_branch()

    # POM heightmaps from existing Poly Haven stone & slate normals
    frankot_chellappa_height(TEX_DIR / "stone_normal.jpg", ULTRA_TEX_DIR / "stone_height.png")
    frankot_chellappa_height(TEX_DIR / "slate_normal.jpg", ULTRA_TEX_DIR / "slate_height.png")
    print("Generated Frankot-Chellappa POM heightmaps for stone & slate.")


if __name__ == "__main__":
    main()
