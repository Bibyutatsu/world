"""Generate organic alpha-tested foliage cards (RGBA) and sculpted GLB meshes via trimesh."""

from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
import trimesh

ROOT = Path(__file__).resolve().parent.parent
TEX_DIR = ROOT / "public" / "textures"
MODEL_DIR = ROOT / "public" / "models"


def generate_pine_tree_card(size: int = 512) -> None:
    """Create a realistic full Scots Pine conifer sprite (bark trunk + irregular layered pine boughs + inner AO)."""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    rng = np.random.default_rng(177)

    cx = size * 0.5
    # Rugged tapering Scots pine bark trunk with subtle vertical bark streaks
    draw.polygon(
        [(cx - 16, size - 2), (cx + 16, size - 2), (cx + 5, size * 0.14), (cx - 5, size * 0.14)],
        fill=(56, 39, 27, 255),
    )

    # First pass: dense shadowed interior pine-bough clusters so canopy looks lush from afar
    for t_idx in range(28):
        t = t_idx / 27.0
        base_y = size * (0.85 - t * 0.78)
        half_w = size * (0.42 * (1.0 - t * 0.88) + 0.04)
        for _ in range(int(12 * (1.0 - t * 0.65) + 3)):
            dx = rng.uniform(-half_w * 0.85, half_w * 0.85)
            dy = rng.uniform(-10, 14)
            r = rng.uniform(12, 24) * (1.0 - 0.45 * t)
            ao = 0.55 + 0.35 * (abs(dx) / (half_w + 1e-5)) + 0.2 * t
            col = (
                int(np.clip(24 * ao, 10, 52)),
                int(np.clip(48 * ao, 20, 86)),
                int(np.clip(26 * ao, 12, 52)),
                255,
            )
            draw.ellipse([(cx + dx - r, base_y + dy - r * 0.6), (cx + dx + r, base_y + dy + r * 0.6)], fill=col)

    # Second pass: 22 irregular drooping evergreen boughs with feathery needle tips
    tiers = 22
    for t_idx in range(tiers):
        t = t_idx / (tiers - 1)
        base_y = size * (0.85 - t * 0.79)
        half_w = size * (0.44 * (1.0 - t * 0.88) + 0.03)
        if t < 0.18 and rng.random() < 0.2:
            continue

        for side in (-1, 1):
            bough_len = half_w * rng.uniform(0.82, 1.12)
            tip_x = cx + side * bough_len
            tip_y = base_y + bough_len * rng.uniform(0.14, 0.32)
            draw.line([(cx, base_y), (tip_x, tip_y)], fill=(48, 34, 23, 255), width=max(2, int(4 * (1 - t))))

            steps = max(10, int(26 * (1.0 - t * 0.65)))
            ang_b = np.arctan2(tip_y - base_y, tip_x - cx)
            for s in range(steps):
                u = s / steps
                px = cx + (tip_x - cx) * u
                py = base_y + (tip_y - base_y) * u
                ao = 0.7 + 0.45 * u + 0.2 * t
                for _ in range(7):
                    a = ang_b + rng.uniform(-1.35, 1.35)
                    nlen = rng.uniform(12, 26) * (1.0 - 0.4 * t)
                    nx = px + np.cos(a) * nlen
                    ny = py + np.sin(a) * nlen
                    shade = rng.uniform(-10, 16)
                    col = (
                        int(np.clip((32 + shade) * ao, 12, 78)),
                        int(np.clip((64 + shade * 1.2) * ao, 26, 114)),
                        int(np.clip((34 + shade * 0.7) * ao, 14, 72)),
                        255,
                    )
                    draw.line([(px, py), (nx, ny)], fill=col, width=3)

    img.save(TEX_DIR / "pine_tree_card.png", optimize=True)


def generate_pine_branch_texture(size: int = 512) -> None:
    """Create a realistic Scots pine branch spray with woody twigs and hundreds of fine needles."""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    rng = np.random.default_rng(77)

    # Central woody stem + 7 side twigs
    cx, by = size * 0.5, size * 0.96
    draw.line([(cx, by), (cx, size * 0.14)], fill=(68, 48, 34, 255), width=7)

    twigs = [
        ((cx, size * 0.80), (size * 0.15, size * 0.52)),
        ((cx, size * 0.76), (size * 0.85, size * 0.48)),
        ((cx, size * 0.60), (size * 0.18, size * 0.34)),
        ((cx, size * 0.56), (size * 0.82, size * 0.31)),
        ((cx, size * 0.40), (size * 0.28, size * 0.18)),
        ((cx, size * 0.38), (size * 0.72, size * 0.16)),
        ((cx, size * 0.25), (cx, size * 0.06)),
    ]

    for (x0, y0), (x1, y1) in twigs:
        draw.line([(x0, y0), (x1, y1)], fill=(62, 44, 30, 255), width=4)
        # Needles radiating densely along each twig
        steps = 58
        ang_base = np.arctan2(y1 - y0, x1 - x0)
        for s in range(steps):
            t = s / steps
            px = x0 + (x1 - x0) * t
            py = y0 + (y1 - y0) * t
            for side in (-1, 1):
                for _ in range(3):
                    a = ang_base + side * rng.uniform(0.35, 1.15) + rng.uniform(-0.18, 0.18)
                    nlen = rng.uniform(22, 46) * (1.0 - 0.3 * t)
                    nx = px + np.cos(a) * nlen
                    ny = py + np.sin(a) * nlen
                    shade = int(rng.uniform(-14, 18))
                    col = (
                        int(np.clip(34 + shade, 15, 70)),
                        int(np.clip(64 + shade * 1.3, 35, 108)),
                        int(np.clip(36 + shade * 0.7, 18, 68)),
                        255,
                    )
                    draw.line([(px, py), (nx, ny)], fill=col, width=2)

    img.save(TEX_DIR / "pine_branch.png", optimize=True)


def generate_grass_tuft_texture(size: int = 256) -> None:
    """Realistic Highland grass & heather blades with transparent background."""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    rng = np.random.default_rng(88)

    for _ in range(52):
        bx = rng.uniform(size * 0.18, size * 0.82)
        by = size * 0.99
        lean = rng.uniform(-size * 0.26, size * 0.26)
        tip_x = bx + lean
        tip_y = rng.uniform(size * 0.12, size * 0.45)
        mid_x = (bx + tip_x) * 0.5 + lean * 0.15
        mid_y = (by + tip_y) * 0.5
        is_heather = rng.random() < 0.18
        if is_heather:
            col = (int(rng.uniform(95, 125)), int(rng.uniform(72, 92)), int(rng.uniform(96, 118)), 255)
        else:
            g = int(rng.uniform(76, 116))
            col = (int(g * 0.74), g, int(g * 0.46), 255)
        draw.line([(bx - 2, by), (mid_x, mid_y), (tip_x, tip_y)], fill=col, width=3)

    img.save(TEX_DIR / "grass_tuft.png", optimize=True)


def generate_willow_branch_texture(size: int = 512) -> None:
    """Hanging weeping willow tendrils with narrow leaves."""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    rng = np.random.default_rng(99)

    for strand in range(14):
        sx = size * (0.1 + 0.8 * (strand / 13.0))
        sy = 4
        sway = rng.uniform(-22, 22)
        ex = sx + sway
        ey = rng.uniform(size * 0.72, size * 0.96)
        draw.line([(sx, sy), (ex, ey)], fill=(72, 62, 38, 255), width=2)
        for s in range(36):
            t = s / 36.0
            px = sx + (ex - sx) * t
            py = sy + (ey - sy) * t
            for side in (-1, 1):
                lx = px + side * rng.uniform(8, 18)
                ly = py + rng.uniform(10, 22)
                g = int(rng.uniform(74, 112))
                draw.polygon(
                    [(px, py), (px + side * 4, py + 7), (lx, ly), (px + side * 1, py + 9)],
                    fill=(int(g * 0.68), g, int(g * 0.38), 255),
                )

    img.save(TEX_DIR / "willow_branch.png", optimize=True)


def generate_dragon_wing_texture(size: int = 512) -> None:
    """Leathery veined dragon wing membrane."""
    y, x = np.mgrid[0:size, 0:size].astype(np.float32) / size
    veins = np.abs(np.sin((x * 14.0 + y * 5.0) + np.sin(y * 9.0) * 0.8))
    rib = np.exp(-((y - 0.12 - x * 0.15) ** 2) * 180.0)
    rgba = np.zeros((size, size, 4), dtype=np.uint8)
    rgba[..., 0] = np.clip(76 + veins * 28 - rib * 25, 25, 120)
    rgba[..., 1] = np.clip(54 + veins * 20 - rib * 18, 20, 95)
    rgba[..., 2] = np.clip(42 + veins * 16 - rib * 14, 15, 80)
    # Scalloped trailing edge alpha along bottom
    scallop = 0.82 + 0.12 * np.sin(x * np.pi * 6.0)
    alpha = np.where(y < scallop, 242, 0)
    rgba[..., 3] = alpha.astype(np.uint8)
    Image.fromarray(rgba, mode="RGBA").save(TEX_DIR / "dragon_wing.png", optimize=True)


def create_lofted_mesh(rings: list[tuple[np.ndarray, float, float, float]]) -> trimesh.Trimesh:
    """Loft a list of (center_xyz, rx, ry, twist_or_flat) into a closed watertight mesh."""
    n_seg = 16
    angles = np.linspace(0, 2 * np.pi, n_seg, endpoint=False)
    verts = []
    faces = []

    for center, rx, ry, ridge in rings:
        cx, cy, cz = center
        for k, a in enumerate(angles):
            x = cx + np.cos(a) * rx
            # Optional dorsal spine ridge at top (sin(a) ~ 1)
            r_bump = ridge * max(0.0, np.sin(a)) ** 4
            y = cy + np.sin(a) * ry + r_bump
            verts.append([x, y, cz])

    for r in range(len(rings) - 1):
        base0 = r * n_seg
        base1 = (r + 1) * n_seg
        for k in range(n_seg):
            kn = (k + 1) % n_seg
            faces.append([base0 + k, base1 + k, base1 + kn])
            faces.append([base0 + k, base1 + kn, base0 + kn])

    # Cap ends
    front_idx = len(verts)
    verts.append(list(rings[0][0]))
    back_idx = len(verts)
    verts.append(list(rings[-1][0]))
    for k in range(n_seg):
        kn = (k + 1) % n_seg
        faces.append([front_idx, kn, k])
        b0 = (len(rings) - 1) * n_seg
        faces.append([back_idx, b0 + k, b0 + kn])

    mesh = trimesh.Trimesh(vertices=np.array(verts), faces=np.array(faces), process=True)
    mesh.fix_normals()
    return mesh


def generate_dragon_body_glb() -> None:
    """Sculpted organic Highland dragon body GLB (snout -> horned head -> S-neck -> torso -> tail)."""
    # Loft along Z (-Z is forward snout, +Z is tail)
    rings = [
        (np.array([0.0, 0.85, -4.85]), 0.14, 0.12, 0.0),   # snout tip
        (np.array([0.0, 0.88, -4.35]), 0.34, 0.28, 0.08),  # nasal ridge
        (np.array([0.0, 0.98, -3.75]), 0.52, 0.44, 0.22),  # brow / skull
        (np.array([0.0, 0.78, -3.15]), 0.36, 0.36, 0.16),  # upper neck
        (np.array([0.0, 0.52, -2.35]), 0.42, 0.46, 0.20),  # mid neck
        (np.array([0.0, 0.30, -1.55]), 0.62, 0.66, 0.26),  # base neck / shoulders
        (np.array([0.0, 0.22, -0.55]), 0.92, 0.88, 0.30),  # ribcage
        (np.array([0.0, 0.18, 0.55]), 0.82, 0.78, 0.26),   # torso
        (np.array([0.0, 0.14, 1.65]), 0.56, 0.54, 0.22),   # hips
        (np.array([0.0, 0.10, 2.85]), 0.36, 0.34, 0.18),   # tail base
        (np.array([0.0, 0.08, 4.25]), 0.22, 0.20, 0.12),   # mid tail
        (np.array([0.0, 0.04, 5.75]), 0.11, 0.10, 0.08),   # tail end
        (np.array([0.0, 0.02, 6.45]), 0.32, 0.06, 0.0),    # tail spade
        (np.array([0.0, 0.02, 6.95]), 0.04, 0.03, 0.0),    # spade tip
    ]
    body = create_lofted_mesh(rings)

    # Swept horns
    horn_l = trimesh.creation.cone(radius=0.11, height=1.05, sections=10)
    horn_l.apply_transform(trimesh.transformations.rotation_matrix(-1.15, [1, 0, 0]))
    horn_l.apply_transform(trimesh.transformations.rotation_matrix(0.28, [0, 0, 1]))
    horn_l.apply_translation([-0.32, 1.32, -3.35])

    horn_r = trimesh.creation.cone(radius=0.11, height=1.05, sections=10)
    horn_r.apply_transform(trimesh.transformations.rotation_matrix(-1.15, [1, 0, 0]))
    horn_r.apply_transform(trimesh.transformations.rotation_matrix(-0.28, [0, 0, 1]))
    horn_r.apply_translation([0.32, 1.32, -3.35])

    combined = trimesh.util.concatenate([body, horn_l, horn_r])
    v = combined.vertices
    uv = np.stack([v[:, 0] * 0.35 + v[:, 1] * 0.25, v[:, 2] * 0.18], axis=-1)
    combined.visual = trimesh.visual.TextureVisuals(uv=uv)
    _ = combined.vertex_normals
    combined.export(MODEL_DIR / "dragon_body.glb", include_normals=True)


def generate_spider_body_glb() -> None:
    """Sculpted Acromantula cephalothorax + abdomen + fangs GLB."""
    rings = [
        (np.array([0.0, 0.18, -0.75]), 0.18, 0.14, 0.0),   # face / chelicerae
        (np.array([0.0, 0.25, -0.45]), 0.44, 0.34, 0.0),   # cephalothorax front
        (np.array([0.0, 0.28, -0.05]), 0.50, 0.38, 0.0),   # cephalothorax mid
        (np.array([0.0, 0.22, 0.28]), 0.22, 0.18, 0.0),    # waist pedicel
        (np.array([0.0, 0.42, 0.72]), 0.72, 0.62, 0.05),   # abdomen front
        (np.array([0.0, 0.48, 1.30]), 0.94, 0.80, 0.06),   # abdomen swell
        (np.array([0.0, 0.40, 1.85]), 0.68, 0.56, 0.03),   # abdomen rear
        (np.array([0.0, 0.28, 2.20]), 0.18, 0.15, 0.0),    # spinneret
    ]
    body = create_lofted_mesh(rings)

    # Organic surface bristle bumpiness
    v = body.vertices.copy()
    bump = 1.0 + 0.05 * np.sin(v[:, 0] * 18.0) * np.cos(v[:, 2] * 16.0)
    body.vertices = v * bump[:, None]

    # Paired curved fangs
    fang_l = trimesh.creation.cone(radius=0.07, height=0.35, sections=8)
    fang_l.apply_transform(trimesh.transformations.rotation_matrix(np.pi * 0.72, [1, 0, 0]))
    fang_l.apply_translation([-0.14, 0.06, -0.82])

    fang_r = trimesh.creation.cone(radius=0.07, height=0.35, sections=8)
    fang_r.apply_transform(trimesh.transformations.rotation_matrix(np.pi * 0.72, [1, 0, 0]))
    fang_r.apply_translation([0.14, 0.06, -0.82])

    combined = trimesh.util.concatenate([body, fang_l, fang_r])
    v = combined.vertices
    uv = np.stack([v[:, 0] * 0.5 + v[:, 1] * 0.3, v[:, 2] * 0.45], axis=-1)
    combined.visual = trimesh.visual.TextureVisuals(uv=uv)
    _ = combined.vertex_normals
    combined.export(MODEL_DIR / "spider_body.glb", include_normals=True)


def generate_cliff_outcrop_glb() -> None:
    """High-poly stratified basalt cliff crag GLB with planar-projected UVs."""
    sphere = trimesh.creation.icosphere(subdivisions=3, radius=1.0)
    v = sphere.vertices.copy()
    # Stratified stepped Scottish basalt crag displacement
    strata = np.sin(v[:, 1] * 9.0 + v[:, 0] * 2.5) * 0.12
    crag = np.sin(v[:, 0] * 4.3) * np.cos(v[:, 2] * 4.7) * 0.24
    ridge = (1.0 - np.abs(np.sin(v[:, 0] * 2.8 + v[:, 2] * 3.1))) * 0.22
    disp = 0.85 + strata + crag + ridge
    v *= disp[:, None]
    v[:, 0] *= 1.35
    v[:, 1] *= 0.92
    v[:, 2] *= 1.15
    sphere.vertices = v
    sphere.fix_normals()

    # Assign clean cylindrical/box-projected UVs and export normals explicitly
    uv = np.stack([v[:, 0] * 0.45 + v[:, 2] * 0.35, v[:, 1] * 0.55], axis=-1)
    sphere.visual = trimesh.visual.TextureVisuals(uv=uv)
    _ = sphere.vertex_normals
    sphere.export(MODEL_DIR / "cliff_outcrop.glb", include_normals=True)


def main() -> None:
    TEX_DIR.mkdir(parents=True, exist_ok=True)
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    generate_pine_tree_card()
    generate_pine_branch_texture()
    generate_grass_tuft_texture()
    generate_willow_branch_texture()
    generate_dragon_wing_texture()
    generate_dragon_body_glb()
    generate_spider_body_glb()
    generate_cliff_outcrop_glb()
    print("Generated foliage alpha cards and sculpted GLB models.")


if __name__ == "__main__":
    main()
