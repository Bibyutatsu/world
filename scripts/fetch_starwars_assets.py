"""Download CC0 1K Poly Haven PBR textures for Star Wars — Mustafar into public/textures/starwars/
while verifying the existing shared HDRIs in public/env/.
"""

from __future__ import annotations

import json
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TEX_DIR = ROOT / "public" / "textures" / "starwars"
ENV_DIR = ROOT / "public" / "env"

HEADERS = {"User-Agent": "WorldBuilder/1.0"}

TEXTURE_ASSETS = {
    "basalt": "dark_rock_02",
    "obsidian": "slate_floor",
    "hull": "metal_plate",
}

REQUIRED_HDRIS = [
    "got_sun_1k.hdr",
    "dusk_1k.hdr",
    "night_1k.hdr",
    "mist_1k.hdr",
]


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
        print(f"Fetching Mustafar texture set '{prefix}' ({asset_id})...")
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
                print(f"  [warn] missing {key} for {asset_id}")
                continue
            download_file(url, TEX_DIR / f"{prefix}_{suffix}.jpg")

    for hdr_name in REQUIRED_HDRIS:
        hdr_path = ENV_DIR / hdr_name
        if hdr_path.exists():
            print(f"  [ok] shared HDRI present: {hdr_name} ({hdr_path.stat().st_size // 1024} KB)")
        else:
            print(f"  [warn] missing shared HDRI: {hdr_path}")


if __name__ == "__main__":
    main()
