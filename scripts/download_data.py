"""Download the verified public sample data, without adding PDFs to Git."""
import hashlib
import json
from pathlib import Path
from urllib.request import Request, urlopen

BASE = Path(__file__).resolve().parents[1]
MANIFEST = BASE / "data" / "sources.json"
RAW = BASE / "data" / "raw"

def main():
    RAW.mkdir(parents=True, exist_ok=True)
    sources = json.loads(MANIFEST.read_text(encoding="utf-8"))
    for doc in sources["documents"]:
        destination = RAW / doc["filename"]
        if destination.exists() and hashlib.sha256(destination.read_bytes()).hexdigest() == doc["sha256"]:
            print(f"Verified existing {destination.name}")
            continue
        request = Request(doc["url"], headers={"User-Agent": "TenderReview educational demo/1.0"})
        with urlopen(request, timeout=90) as response:
            content = response.read()
        if hashlib.sha256(content).hexdigest() != doc["sha256"]:
            raise RuntimeError(f"{destination.name}: source content differs from the verified snapshot. Review the source before proceeding.")
        destination.write_bytes(content)
        print(f"Downloaded {destination.name} ({doc['expected_pages']} pages)")

if __name__ == "__main__":
    main()
