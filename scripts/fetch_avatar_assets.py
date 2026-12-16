"""Download CC0 1K Poly Haven PBR textures for Avatar — Pandora (Hallelujah Mountains)
into public/textures/avatar/, reusing existing HDRIs in public/env/.
"""

from __future__ import annotations

import json
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TEX_DIR = ROOT / "public" / "textures" / "avatar"
ENV_DIR = ROOT / "public" / "env"

HEADERS = {"User-Agent": "WorldBuilder/1.0"}

TEXTURE_ASSETS = {
    "mossrock": "mossy_rock",
    "jungledirt": "forrest_ground_01",
    "spiritbark": "eucalyptus_bark",
}

REQUIRED_ENVS = ("sunny_1k.hdr", "dusk_1k.hdr", "night_1k.hdr", "mist_1k.hdr")


def fetch_json(url: str) -> dict:
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read())


def download_file(url: str, dest: Path) -> None:
    if dest.exists() and dest.stat().st_size > 10_000:
        print(f"  [skip] {dest.name}")
        return
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=30) as resp:
        dest.write_bytes(resp.read())
    print(f"  [ok] {dest.name} ({dest.stat().st_size // 1024} KB)")


def pick_tex_url(files_data: dict, key: str, res: str = "1k") -> str | None:
    entry = files_data.get(key, {}).get(res, {})
    for fmt in ("jpg", "png"):
        if fmt in entry and "url" in entry[fmt]:
            return entry[fmt]["url"]
    return None


def main() -> None:
    TEX_DIR.mkdir(parents=True, exist_ok=True)

    for prefix, asset_id in TEXTURE_ASSETS.items():
        print(f"Fetching Avatar texture set '{prefix}' ({asset_id})...")
        files = fetch_json(f"https://api.polyhaven.com/files/{asset_id}")
        mapping = {
            "albedo": "Diffuse",
            "normal": "nor_gl",
            "roughness": "Rough",
        }
        for suffix, key in mapping.items():
            url = pick_tex_url(files, key, "1k")
            if not url and suffix == "roughness":
                url = pick_tex_url(files, "arm", "1k")
            if not url:
                raise RuntimeError(f"Missing {key} (1k) for Poly Haven asset {asset_id}")
            download_file(url, TEX_DIR / f"{prefix}_{suffix}.jpg")

    for env_name in REQUIRED_ENVS:
        env_path = ENV_DIR / env_name
        if not env_path.exists():
            raise RuntimeError(f"Required shared HDRI missing: {env_path}")
        print(f"  [reuse] public/env/{env_name}")


if __name__ == "__main__":
    main()
