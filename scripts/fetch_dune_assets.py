"""Download CC0 1K Poly Haven PBR textures and desert noon HDRI for Dune — Arrakis."""

from __future__ import annotations

import json
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TEX_DIR = ROOT / "public" / "textures" / "dune"
ENV_DIR = ROOT / "public" / "env"

HEADERS = {"User-Agent": "WorldBuilder/1.0"}

TEXTURE_ASSETS = {
    "sand": "aerial_sand",
    "sandstone": "red_sandstone_wall",
    "metal": "metal_plate_02",
}

NOON_HDRI_ID = "goegap"


def fetch_json(url: str) -> dict:
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=25) as resp:
        return json.loads(resp.read())


def download_file(url: str, dest: Path) -> None:
    if dest.exists() and dest.stat().st_size > 10_000:
        print(f"  [skip] {dest.name}")
        return
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=45) as resp:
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
    ENV_DIR.mkdir(parents=True, exist_ok=True)

    for prefix, asset_id in TEXTURE_ASSETS.items():
        print(f"Fetching Dune texture set '{prefix}' ({asset_id})...")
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

    print(f"Fetching Dune High Noon HDRI ({NOON_HDRI_ID})...")
    hdr_files = fetch_json(f"https://api.polyhaven.com/files/{NOON_HDRI_ID}")
    hdr_entry = hdr_files.get("hdri", {}).get("1k", {}).get("hdr")
    if hdr_entry and "url" in hdr_entry:
        download_file(hdr_entry["url"], ENV_DIR / "dune_noon_1k.hdr")
    else:
        print(f"  [warn] missing 1k hdr for {NOON_HDRI_ID}")


if __name__ == "__main__":
    main()
