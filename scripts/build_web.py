import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "web" / "dist"
SHARED = ["lib", "vendor", "fonts"]
OWN = ["index.html", "landing.css", "landing.js", "jet-engine.html", "style.css", "sample.js", "sample_session.js", "sample_session.json", "ar.html", "ar.js", "ar.css", "graph.html", "graph.js"]


def build() -> Path:
    if DIST.exists():
        shutil.rmtree(DIST)
    DIST.mkdir(parents=True)
    for name in SHARED:
        shutil.copytree(ROOT / "extension" / name, DIST / name)
    for name in OWN:
        src = ROOT / "web" / name
        if src.exists():
            shutil.copy2(src, DIST / name)
    return DIST


if __name__ == "__main__":
    print(f"built {build()}")
