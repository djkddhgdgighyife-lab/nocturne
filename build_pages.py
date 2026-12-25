"""Generate the deployment artifact; fetch ONLY Apple Music RSS metadata."""
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import urlparse
from urllib.request import Request, build_opener, HTTPRedirectHandler
import json
import shutil
import sys

URL = "https://rss.marketingtools.apple.com/api/v2/ru/music/most-played/25/songs.json"
FILES = (".nojekyll", "index.html", "style.css", "catalog.js", "sources.js", "discovery-plus.js",
         "regional-chart.js", "app.js", "telegram-bridge.js", "sw.js", "manifest.webmanifest", "icon-192.png", "icon-512.png")

def bounded(value, size=300):
    if not isinstance(value, str) or not value.strip() or len(value) > size:
        raise ValueError("Invalid text")
    return value.strip()

def parse_feed(payload):
    feed = payload["feed"]
    if feed.get("country") != "ru" or len(feed["results"]) != 25:
        raise ValueError("Unexpected country/count")
    updated = parsedate_to_datetime(feed["updated"])
    if updated.tzinfo is None or updated > datetime.now(timezone.utc):
        raise ValueError("Unexpected update date")
    rows, seen = [], set()
    for i, t in enumerate(feed["results"], 1):
        if t.get("kind") != "songs":
            raise ValueError("Unexpected content kind")
        uid = bounded(t["id"], 30)
        url = bounded(t["url"], 1000)
        pu = urlparse(url)
        if not uid.isascii() or not uid.isdecimal() or uid in seen or pu.scheme != "https" or pu.netloc != "music.apple.com" or not pu.path.startswith("/ru/"):
            raise ValueError("Invalid or duplicate official link")
        seen.add(uid)
        rows.append(dict(rank=i, id=uid, title=bounded(t["name"]), artist=bounded(t["artistName"]), url=url))
    return dict(country="ru", updated=updated.isoformat(), copyright=bounded(feed["copyright"], 400), rows=rows)

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise ValueError("Unexpected RSS redirect")

def fetch_feed():
    request = Request(URL, headers={"Accept":"application/json","User-Agent":"NOCTURNE Pages chart (Apple Marketing RSS)"})
    with build_opener(NoRedirect()).open(request, timeout=30) as response:
        if response.geturl() != URL or response.status != 200 or "json" not in response.headers.get("Content-Type","").lower():
            raise ValueError("Unexpected RSS response")
        raw = response.read(2_000_001)
        if len(raw) > 2_000_000:
            raise ValueError("Unexpected RSS size")
    return parse_feed(json.loads(raw))

def build(source, destination):
    if destination.exists():
        raise ValueError("Artifact destination must be new")
    chart = fetch_feed()
    destination.mkdir(parents=True)
    for name in FILES:
        source_file = source / name
        if not source_file.is_file() or source_file.is_symlink():
            raise ValueError("Missing or invalid app asset: " + name)
        shutil.copyfile(source_file, destination / name)
    folder = destination / "data"
    folder.mkdir()
    (folder / "russia-chart.json").write_text(json.dumps(chart, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
    print("Prepared metadata chart:", chart["updated"], len(chart["rows"]))

if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("Usage: python scripts/build_pages.py SOURCE OUTPUT")
    build(Path(sys.argv[1]), Path(sys.argv[2]))
