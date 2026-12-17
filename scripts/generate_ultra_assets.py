"""Generate and upgrade Hogwarts ultra assets on weak hardware (MacBook Air M1):
1. Crop the bright top ridge strip from slate_albedo/normal, synthesize varied slate_roughness,
   make vertically seamless, and recompute Frankot-Chellappa POM heightmaps.
2. Generate 3 jagged flared Scottish granite cliff buttress GLBs (no boxy crates).
3. Erode outer mountain peaks (r >= 135m) in a 1024x1024 DEM (hogwarts_terrain_heights_ultra.bin)
   while keeping castle/lake/pitch/paths untouched, and bake 1024x1024 detail normal & cavity maps.
4. Generate richer natural-green 1024x1024 edge-dilated pine branch albedo & normal maps.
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


def make_vertically_seamless_crop(arr: np.ndarray, top_crop_frac: float = 0.085) -> np.ndarray:
    """Crop ridge trim strip off the top, blend vertical wrap seam, and resize back to 1024x1024."""
    h, w = arr.shape[:2]
    y0 = int(h * top_crop_frac)
    cropped = arr[y0:, ...]
    mode = "RGB" if arr.ndim == 3 else "L"
    resized = np.asarray(
        Image.fromarray(cropped, mode=mode).resize((w, h), Image.Resampling.BICUBIC),
        dtype=np.float32,
    )
    band = max(16, int(h * 0.06))
    alpha = np.linspace(0.0, 1.0, band, dtype=np.float32)[:, None]
    if arr.ndim == 3:
        alpha = alpha[:, :, None]
    top_slice = resized[:band].copy()
    bot_slice = resized[-band:].copy()
    blended = bot_slice * (1.0 - alpha) + top_slice * alpha
    resized[-band:] = blended
    resized[:band] = top_slice * alpha + bot_slice * (1.0 - alpha)
    return np.clip(resized, 0, 255).astype(np.uint8)


def fix_slate_textures() -> None:
    """Remove bright ridge strip from slate_albedo/normal and synthesize non-flat slate_roughness."""
    albedo_arr = np.asarray(Image.open(TEX_DIR / "slate_albedo.jpg").convert("RGB"))
    normal_arr = np.asarray(Image.open(TEX_DIR / "slate_normal.jpg").convert("RGB"))

    clean_albedo = make_vertically_seamless_crop(albedo_arr, top_crop_frac=0.085)
    clean_normal = make_vertically_seamless_crop(normal_arr, top_crop_frac=0.085)

    nf = clean_normal.astype(np.float32) / 255.0 * 2.0 - 1.0
    nlen = np.linalg.norm(nf, axis=-1, keepdims=True)
    nf = nf / np.maximum(nlen, 1e-5)
    clean_normal = np.clip((nf * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)

    lum = np.mean(clean_albedo.astype(np.float32), axis=-1) / 255.0
    ny_edge = np.abs(nf[..., 1]) + np.abs(nf[..., 0])
    rough = np.clip(0.56 - (lum - 0.42) * 0.35 + ny_edge * 0.48, 0.42, 0.90)
    clean_rough = (rough * 255.0).astype(np.uint8)

    Image.fromarray(clean_albedo, mode="RGB").save(TEX_DIR / "slate_albedo.jpg", quality=92)
    Image.fromarray(clean_normal, mode="RGB").save(TEX_DIR / "slate_normal.jpg", quality=92)
    Image.fromarray(clean_rough, mode="L").save(TEX_DIR / "slate_roughness.jpg", quality=92)
    print("Fixed slate_albedo/normal (cropped ridge trim) & synthesized non-flat slate_roughness.")


def frankot_chellappa_height(normal_path: Path, out_path: Path) -> None:
    """Reconstruct physically consistent heightmap from a tangent-space normal map via 2D FFT."""
    img = Image.open(normal_path).convert("RGB")
    arr = np.asarray(img, dtype=np.float32) / 255.0
    nx = arr[..., 0] * 2.0 - 1.0
    ny = arr[..., 1] * 2.0 - 1.0
    nz = np.maximum(arr[..., 2] * 2.0 - 1.0, 0.25)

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
    lo, hi = np.percentile(height, [1.0, 99.0])
    height_norm = np.clip((height - lo) / max(hi - lo, 1e-5), 0.0, 1.0)
    Image.fromarray((height_norm * 255.0).astype(np.uint8), mode="L").save(out_path, optimize=True)


def split_sharp_edges(mesh: trimesh.Trimesh, angle_deg: float = 34.0) -> trimesh.Trimesh:
    """Split vertices across crease angles > angle_deg so rock ridges stay crisp."""
    faces = mesh.faces
    verts = mesh.vertices
    fnorm = mesh.face_normals
    cos_thresh = np.cos(np.deg2rad(angle_deg))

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
        clusters: list[list[int]] = []
        cluster_norms: list[np.ndarray] = []
        for fi in flist:
            n = fnorm[fi]
            placed = False
            for ci, cn in enumerate(cluster_norms):
                if float(np.dot(n, cn)) >= cos_thresh:
                    clusters[ci].append(fi)
                    avg = np.mean(fnorm[clusters[ci]], axis=0)
                    cluster_norms[ci] = avg / max(np.linalg.norm(avg), 1e-6)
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

    return trimesh.Trimesh(
        vertices=np.asarray(new_verts, dtype=np.float32),
        faces=new_faces,
        vertex_normals=np.asarray(new_normals, dtype=np.float32),
        process=False,
    )


def generate_fractured_granite_cliffs() -> None:
    """Create 3 asymmetrical, flared-base Highland cliff buttress GLBs (not floating crates)."""
    configs = [
        (0, 411, (1.85, 1.15, 1.35)),
        (1, 512, (1.60, 1.42, 1.20)),
        (2, 613, (2.10, 0.92, 1.55)),
    ]
    for idx, seed, scale_xyz in configs:
        rng = np.random.default_rng(seed)
        mesh = trimesh.creation.icosphere(subdivisions=3, radius=1.0)
        v = mesh.vertices.copy()

        y = v[:, 1]
        base_flare = 1.45 - 0.58 * np.clip((y + 1.0) * 0.5, 0.0, 1.0)
        v[:, 0] *= base_flare
        v[:, 2] *= base_flare

        ang_ridge = rng.uniform(0, np.pi)
        rx, rz = np.cos(ang_ridge), np.sin(ang_ridge)
        ridge_dist = np.abs(v[:, 0] * (-rz) + v[:, 2] * rx)
        v[:, 1] += (1.0 - np.clip(ridge_dist, 0.0, 1.0)) * 0.35 * np.clip(y + 0.3, 0.0, 1.0)

        for _ in range(18):
            az = rng.uniform(0, 2 * np.pi)
            el = rng.uniform(0.25, 0.95) * rng.choice([-1.0, 1.0])
            n = np.array([np.cos(az) * np.cos(el), np.sin(el), np.sin(az) * np.cos(el)])
            n /= np.linalg.norm(n)
            d = rng.uniform(0.62, 0.95)
            excess = (v @ n) - d
            hit = excess > 0.0
            v[hit] -= n[None, :] * (excess[hit, None] * 0.72)

        strata = np.sin(v[:, 1] * 8.5 + v[:, 0] * 1.9 + v[:, 2] * 1.3) * 0.075
        crag = (1.0 - np.abs(np.sin(v[:, 0] * 3.4 + v[:, 2] * 2.9))) * 0.16
        v += v * (strata + crag)[:, None] * 0.32

        v[:, 0] *= scale_xyz[0]
        v[:, 1] *= scale_xyz[1]
        v[:, 2] *= scale_xyz[2]
        mesh.vertices = v
        mesh.fix_normals()
        crisp = split_sharp_edges(mesh, angle_deg=32.0)

        fn = crisp.vertex_normals
        pos = crisp.vertices
        ax, ay, az = np.abs(fn[:, 0]), np.abs(fn[:, 1]), np.abs(fn[:, 2])
        uv = np.zeros((len(pos), 2), dtype=np.float32)
        top_mask = (ay >= ax) & (ay >= az)
        x_mask = (~top_mask) & (ax >= az)
        z_mask = (~top_mask) & (~x_mask)
        uv[top_mask] = pos[top_mask][:, [0, 2]] * 0.45
        uv[x_mask] = pos[x_mask][:, [2, 1]] * 0.45
        uv[z_mask] = pos[z_mask][:, [0, 1]] * 0.45
        crisp.visual = trimesh.visual.TextureVisuals(uv=uv)

        out_path = ULTRA_MODEL_DIR / f"cliff_granite_{idx}.glb"
        crisp.export(out_path, include_normals=True)
        print(f"Exported {out_path.name}: {len(crisp.vertices)} verts, {len(crisp.faces)} tris")


def generate_eroded_ultra_terrain() -> None:
    """Erode outer Highland mountains (r >= 135m) in 1024x1024 heightmap + normal + cavity maps."""
    meta = json.loads((DATA_DIR / "terrain.json").read_text())
    res = int(meta["resolution"])
    world_size = float(meta["worldSize"])
    heights = np.fromfile(DATA_DIR / "terrain_heights.bin", dtype=np.float32).reshape(res, res)

    hi_res = 1024
    h_hi = ndimage.zoom(heights, hi_res / res, order=3).astype(np.float32)

    coords = np.linspace(-world_size * 0.5, world_size * 0.5, hi_res, dtype=np.float32)
    xx, zz = np.meshgrid(coords, coords)
    rad = np.hypot(xx, zz)

    mtn_mask = np.clip((rad - 135.0) / 55.0, 0.0, 1.0) * np.clip((h_hi - 18.0) / 22.0, 0.0, 1.0)

    px = xx * 0.022
    pz = zz * 0.022
    r1 = (1.0 - np.abs(np.sin(px * 1.4 + np.cos(pz * 1.1) * 1.3))) ** 1.6
    r2 = (1.0 - np.abs(np.sin(pz * 2.7 - np.sin(px * 2.1) * 1.2))) ** 1.5
    r3 = (1.0 - np.abs(np.cos((px + pz) * 5.2 + np.sin(px * 4.3) * 0.7))) ** 1.4
    r4 = (1.0 - np.abs(np.sin((px - pz) * 9.8))) ** 1.3
    ridged = r1 * 18.0 + r2 * 9.5 + r3 * 4.8 + r4 * 2.2

    h_mtn = h_hi + (ridged - 11.0) * mtn_mask

    cell = world_size / (hi_res - 1)
    for _ in range(18):
        gy, gx = np.gradient(h_mtn, cell)
        slope = np.hypot(gx, gy)
        excess = np.maximum(0.0, slope - 0.78) * mtn_mask
        lap = ndimage.laplace(h_mtn)
        h_mtn = h_mtn + lap * np.clip(excess * 0.14, 0.0, 0.22)

    gy0, gx0 = np.gradient(h_mtn, cell)
    slope_all = np.hypot(gx0, gy0)
    slope_mask = np.clip((slope_all - 0.28) / 0.45, 0.0, 1.0)
    micro = (1.0 - np.abs(np.sin(xx * 0.34 + np.cos(zz * 0.28) * 1.4))) * 1.55 * slope_mask
    h_final = h_mtn + micro

    h_final.astype(np.float32).tofile(ULTRA_DATA_DIR / "hogwarts_terrain_heights_ultra.bin")

    dy, dx = np.gradient(h_final, cell)
    nx = -dx
    nz = -dy
    ny = np.ones_like(nx)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    normal_rgb = np.stack(
        [
            np.clip((nx * inv_len * 0.5 + 0.5) * 255.0, 0, 255),
            np.clip((-nz * inv_len * 0.5 + 0.5) * 255.0, 0, 255),
            np.clip((ny * inv_len * 0.5 + 0.5) * 255.0, 0, 255),
        ],
        axis=-1,
    ).astype(np.uint8)
    Image.fromarray(normal_rgb, mode="RGB").save(ULTRA_DATA_DIR / "hogwarts_terrain_normal.png", optimize=True)

    local_mean = ndimage.gaussian_filter(h_final, sigma=3.5)
    cavity = np.clip(0.86 + (h_final - local_mean) * 0.14, 0.35, 1.0)
    Image.fromarray((cavity * 255.0).astype(np.uint8), mode="L").save(
        ULTRA_DATA_DIR / "hogwarts_terrain_cavity.png", optimize=True
    )
    print("Generated eroded 1024x1024 hogwarts_terrain_heights_ultra.bin, normal & cavity maps.")


def generate_ultra_pine_branch(size: int = 1024) -> None:
    """Rich natural Highland Scots Pine bough spray (deep olive-pine green, zero pale cyan) + normal map."""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    height_img = Image.new("L", (size, size), 0)
    draw = ImageDraw.Draw(img)
    hdraw = ImageDraw.Draw(height_img)
    rng = np.random.default_rng(773)

    cx, by = size * 0.5, size * 0.96
    draw.line([(cx, by), (cx, size * 0.10)], fill=(54, 38, 26, 255), width=14)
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
        draw.line([(x0, y0), (x1, y1)], fill=(50, 35, 24, 255), width=7)
        hdraw.line([(x0, y0), (x1, y1)], fill=135, width=7)
        steps = 92
        ang_base = np.arctan2(y1 - y0, x1 - x0)
        for s in range(steps):
            t = s / steps
            px = x0 + (x1 - x0) * t
            py = y0 + (y1 - y0) * t
            ao = 0.72 + 0.36 * t
            for side in (-1, 1):
                for _ in range(5):
                    a = ang_base + side * rng.uniform(0.30, 1.22) + rng.uniform(-0.18, 0.18)
                    nlen = rng.uniform(34, 88) * (1.0 - 0.30 * t)
                    nx = px + np.cos(a) * nlen
                    ny = py + np.sin(a) * nlen
                    shade = rng.uniform(-12, 20)
                    col = (
                        int(np.clip((30 + shade * 0.9) * ao, 12, 68)),
                        int(np.clip((52 + shade * 1.15) * ao, 22, 96)),
                        int(np.clip((23 + shade * 0.5) * ao, 10, 48)),
                        255,
                    )
                    hval = int(np.clip(120 + shade * 2.2 + t * 50, 40, 250))
                    draw.line([(px, py), (nx, ny)], fill=col, width=3)
                    hdraw.line([(px, py), (nx, ny)], fill=hval, width=3)

    rgba = dilate_rgb_over_alpha(np.asarray(img, dtype=np.uint8))
    Image.fromarray(rgba, mode="RGBA").save(ULTRA_TEX_DIR / "pine_branch_albedo.png", optimize=True)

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
    print("Generated 1024x1024 natural-green edge-dilated pine branch albedo & normal maps.")


def main() -> None:
    ULTRA_TEX_DIR.mkdir(parents=True, exist_ok=True)
    ULTRA_MODEL_DIR.mkdir(parents=True, exist_ok=True)
    ULTRA_DATA_DIR.mkdir(parents=True, exist_ok=True)

    fix_slate_textures()
    generate_fractured_granite_cliffs()
    generate_eroded_ultra_terrain()
    generate_ultra_pine_branch()

    frankot_chellappa_height(TEX_DIR / "stone_normal.jpg", ULTRA_TEX_DIR / "stone_height.png")
    frankot_chellappa_height(TEX_DIR / "slate_normal.jpg", ULTRA_TEX_DIR / "slate_height.png")
    print("Recomputed Frankot-Chellappa POM heightmaps for stone & cropped seamless slate.")


if __name__ == "__main__":
    main()
