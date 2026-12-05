"""Download CC0 photographic 1K PBR textures and HDRIs from Poly Haven into public/."""

from __future__ import annotations

import json
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TEX_DIR = ROOT / "public" / "textures"
ENV_DIR = ROOT / "public" / "env"

HEADERS = {"User-Agent": "WorldBuilder/1.0"}

TEXTURE_ASSETS = {
    "stone": "castle_wall_varriation",
    "slate": "roof_slates_03",
    "cliff": "rock_face_03",
    "terrain": "aerial_grass_rock",
    "cobble": "cobblestone_floor_001",
    "bark": "bark_brown_02",
}

HDRI_ASSETS = {
    "sunny": "alps_field",
    "dusk": "belfast_sunset_puresky",
    "night": "clarens_night_01",
    "mist": "fouriesburg_mountain_cloudy",
}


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
    ENV_DIR.mkdir(parents=True, exist_ok=True)

    for prefix, asset_id in TEXTURE_ASSETS.items():
        print(f"Fetching texture set '{prefix}' ({asset_id})...")
        files = fetch_json(f"https://api.polyhaven.com/files/{asset_id}")
        mapping = {
            "albedo": "Diffuse",
            "normal": "nor_gl",
            "roughness": "Rough",
        }
        for suffix, key in mapping.items():
            url = pick_tex_url(files, key, "1k")
            if not url:
                print(f"  [warn] missing {key} for {asset_id}")
                continue
            ext = ".png" if url.endswith(".png") else ".jpg"
            download_file(url, TEX_DIR / f"{prefix}_{suffix}{ext}")

    for atmo, asset_id in HDRI_ASSETS.items():
        print(f"Fetching HDRI '{atmo}' ({asset_id})...")
        files = fetch_json(f"https://api.polyhaven.com/files/{asset_id}")
        hdr_entry = files.get("hdri", {}).get("1k", {}).get("hdr")
        if hdr_entry and "url" in hdr_entry:
            download_file(hdr_entry["url"], ENV_DIR / f"{atmo}_1k.hdr")
        else:
            print(f"  [warn] missing 1k hdr for {asset_id}")


if __name__ == "__main__":
    main()
