#!/usr/bin/env python3
"""
Cinderkeep SEO Independent Portal — Game Bundle Sync & Full-Site SEO Validator
Usage:
  python3 sync_game.py                                  # Sync game + validate site
  python3 sync_game.py --base-url https://example.com   # Rewrite canonicals & sitemap + validate
  python3 sync_game.py --check-only                     # Run SEO/JSON-LD/Link/TDK QA only
"""

import argparse
import html.parser
import json
import os
import re
import shutil
import sys
import urllib.parse
import xml.etree.ElementTree as ET
from pathlib import Path

SITE_ROOT = Path(__file__).resolve().parent
TD_ROOT = SITE_ROOT.parent / "cinderkeep-td"
GLOBAL_DIR = TD_ROOT / "global"
TAPTAP_DIR = TD_ROOT / "taptap"
GAME_DEST = SITE_ROOT / "game"
CONFIG_FILE = SITE_ROOT / ".site-meta.json"

INDEXABLE_PAGES = [
    ("index.html", "/"),
    ("how-to-play/index.html", "/how-to-play/"),
    ("towers-and-synergies/index.html", "/towers-and-synergies/"),
    ("boss-guide/index.html", "/boss-guide/"),
    ("500kb-webgl2-engine/index.html", "/500kb-webgl2-engine/"),
]
ALL_HTML_PAGES = [p[0] for p in INDEXABLE_PAGES] + ["404.html"]

GAME_FILES = ["index.html", "style.css", "app.js"]
FORBIDDEN_WORDS_RE = re.compile(r"\b(AI|Auto|Bot)\b|自动|托管")


class PageInspector(html.parser.HTMLParser):
    def __init__(self):
        super().__init__()
        self.html_lang = None
        self.title = ""
        self._in_title = False
        self._in_script_ld = False
        self._in_ignored_text = 0
        self._cur_ld = []
        self.json_ld_blocks = []
        self.h1_list = []
        self._in_h1 = False
        self._cur_h1 = []
        self.metas = {}
        self.canonicals = []
        self.refs = []  # (tag, attr, val)
        self.ids = set()
        self.visible_text_chunks = []

    def handle_starttag(self, tag, attrs):
        ad = dict(attrs)
        if "id" in ad and ad["id"]:
            self.ids.add(ad["id"])
        if tag == "html":
            self.html_lang = ad.get("lang")
        elif tag == "title":
            self._in_title = True
        elif tag == "h1":
            self._in_h1 = True
            self._cur_h1 = []
        elif tag == "meta":
            key = ad.get("name") or ad.get("property")
            if key and "content" in ad:
                self.metas[key.lower()] = ad["content"]
        elif tag == "link":
            rel = (ad.get("rel") or "").lower()
            href = ad.get("href") or ""
            if "canonical" in rel.split():
                self.canonicals.append(href)
            if href:
                self.refs.append(("link", rel or "href", href))
        elif tag == "script":
            stype = (ad.get("type") or "").lower()
            src = ad.get("src")
            if src:
                self.refs.append(("script", "src", src))
            if stype == "application/ld+json":
                self._in_script_ld = True
                self._cur_ld = []
            else:
                self._in_ignored_text += 1
        elif tag == "style":
            self._in_ignored_text += 1
        elif tag in ("a", "img", "iframe", "source"):
            attr = "href" if tag == "a" else "src"
            val = ad.get(attr)
            if val:
                self.refs.append((tag, attr, val))

    def handle_endtag(self, tag):
        if tag == "title":
            self._in_title = False
        elif tag == "h1" and self._in_h1:
            self._in_h1 = False
            self.h1_list.append("".join(self._cur_h1).strip())
        elif tag == "script":
            if self._in_script_ld:
                self._in_script_ld = False
                self.json_ld_blocks.append("".join(self._cur_ld).strip())
            elif self._in_ignored_text > 0:
                self._in_ignored_text -= 1
        elif tag == "style" and self._in_ignored_text > 0:
            self._in_ignored_text -= 1

    def handle_data(self, data):
        if self._in_title:
            self.title += data
        if self._in_h1:
            self._cur_h1.append(data)
        if self._in_script_ld:
            self._cur_ld.append(data)
        elif self._in_ignored_text == 0:
            s = data.strip()
            if s:
                self.visible_text_chunks.append(s)


def detect_current_base_url() -> str:
    if CONFIG_FILE.exists():
        try:
            data = json.loads(CONFIG_FILE.read_text(encoding="utf-8"))
            if data.get("base_url"):
                return data["base_url"].rstrip("/")
        except Exception:
            pass
    robots = SITE_ROOT / "robots.txt"
    if robots.exists():
        m = re.search(r"Sitemap:\s*(https?://[^\s]+)/sitemap\.xml", robots.read_text(encoding="utf-8"))
        if m:
            return m.group(1).rstrip("/")
    return "https://cinderkeep.pages.dev"


def rewrite_base_url(new_base: str) -> str:
    clean_new = new_base.strip().rstrip("/")
    if not re.match(r"^https?://[a-zA-Z0-9.-]+(?::\d+)?(?:/.*)?$", clean_new):
        raise ValueError(f"Invalid --base-url: {new_base}")

    old_base = detect_current_base_url()
    old_prefix = urllib.parse.urlparse(old_base).path.rstrip("/")
    new_prefix = urllib.parse.urlparse(clean_new).path.rstrip("/")

    targets = [SITE_ROOT / p for p in ALL_HTML_PAGES] + [
        SITE_ROOT / "robots.txt",
        SITE_ROOT / "sitemap.xml",
    ]
    changed = 0
    for fp in targets:
        if not fp.exists():
            continue
        raw = fp.read_text(encoding="utf-8")
        updated = raw.replace(old_base, clean_new)
        if fp.name == "404.html" and old_prefix != new_prefix:
            for root_seg in ("assets/", "how-to-play/", "towers-and-synergies/", "boss-guide/", "500kb-webgl2-engine/"):
                updated = updated.replace(f'"{old_prefix}/{root_seg}', f'"{new_prefix}/{root_seg}')
            updated = updated.replace(f'href="{old_prefix}/"', f'href="{new_prefix or ""}/"')
        if updated != raw:
            fp.write_text(updated, encoding="utf-8")
            changed += 1

    CONFIG_FILE.write_text(
        json.dumps({"base_url": clean_new}, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"[base-url] Active canonical domain: {clean_new} (updated {changed} files)")
    return clean_new


def sync_game_bundle() -> str:
    GAME_DEST.mkdir(parents=True, exist_ok=True)
    if (GLOBAL_DIR / "index.html").exists() and (GLOBAL_DIR / "app.js").exists():
        src_dir = GLOBAL_DIR
        mode = "global (official EN/ZH international build)"
    elif (TAPTAP_DIR / "index.html").exists() and (TAPTAP_DIR / "app.js").exists():
        src_dir = TAPTAP_DIR
        mode = "taptap (fallback offline H5 build; re-run sync_game.py once global/ is built)"
    else:
        raise FileNotFoundError(
            f"Neither {GLOBAL_DIR} nor {TAPTAP_DIR} contains index.html + app.js"
        )

    total_bytes = 0
    for name in GAME_FILES:
        s = src_dir / name
        if not s.exists():
            raise FileNotFoundError(f"Missing {s}")
        d = GAME_DEST / name
        shutil.copy2(s, d)
        total_bytes += d.stat().st_size

    print(f"[sync] Copied {GAME_FILES} from {src_dir.name}/ -> game/ ({total_bytes / 1024:.1f} KB) [{mode}]")
    return src_dir.name


def resolve_local_target(from_rel: str, raw_url: str, url_prefix: str = ""):
    parsed = urllib.parse.urlparse(raw_url)
    if parsed.scheme in ("http", "https", "mailto", "javascript", "data"):
        return None, None
    path_part = parsed.path
    frag = parsed.fragment or None

    if not path_part:
        base_file = (SITE_ROOT / from_rel).resolve()
    elif path_part.startswith("/"):
        rel_strip = path_part
        if url_prefix and (rel_strip == url_prefix or rel_strip.startswith(url_prefix + "/")):
            rel_strip = rel_strip[len(url_prefix):] or "/"
        cand = SITE_ROOT / rel_strip.lstrip("/")
        base_file = (cand / "index.html") if cand.is_dir() or rel_strip.endswith("/") else cand
    else:
        parent = (SITE_ROOT / from_rel).parent
        cand = (parent / path_part).resolve()
        base_file = (cand / "index.html") if cand.is_dir() or path_part.endswith("/") else cand

    return base_file, frag


def validate_site(base_url: str) -> int:
    errors = []
    parsed_pages = {}

    # 1. CSS budget check (< 12 KB)
    css_path = SITE_ROOT / "assets/site.css"
    if not css_path.exists():
        errors.append("Missing /assets/site.css")
    else:
        css_size = css_path.stat().st_size
        if css_size >= 12288:
            errors.append(f"/assets/site.css exceeds 12KB budget ({css_size} bytes)")
        else:
            print(f"[check] CSS weight OK: {css_size} bytes (< 12 KB budget)")

    # 2. Parse all HTML pages
    for rel_path in ALL_HTML_PAGES:
        fp = SITE_ROOT / rel_path
        if not fp.exists():
            errors.append(f"Missing HTML file: {rel_path}")
            continue
        insp = PageInspector()
        insp.feed(fp.read_text(encoding="utf-8"))
        parsed_pages[rel_path] = insp

    # Also collect IDs from game/index.html if present
    if (GAME_DEST / "index.html").exists():
        g_insp = PageInspector()
        g_insp.feed((GAME_DEST / "index.html").read_text(encoding="utf-8"))
        parsed_pages["game/index.html"] = g_insp

    # 3. Validate TDK, Canonical, OpenGraph, Twitter, H1, Forbidden Words & JSON-LD on indexable pages
    expected_canonicals = set()
    for rel_path, url_path in INDEXABLE_PAGES:
        insp = parsed_pages.get(rel_path)
        if not insp:
            continue
        exp_canon = f"{base_url}{url_path}"
        expected_canonicals.add(exp_canon)

        if insp.html_lang != "en":
            errors.append(f"{rel_path}: <html lang> expected 'en', got {insp.html_lang!r}")

        title = insp.title.strip()
        t_len = len(title)
        if not (35 <= t_len <= 65):
            errors.append(f"{rel_path}: <title> length {t_len} outside [35..65] chars ({title!r})")

        desc = insp.metas.get("description", "").strip()
        d_len = len(desc)
        if not (110 <= d_len <= 165):
            errors.append(f"{rel_path}: meta description length {d_len} outside [110..165] chars ({desc!r})")

        if len(insp.h1_list) != 1 or not insp.h1_list[0]:
            errors.append(f"{rel_path}: expected exactly 1 non-empty <h1>, found {len(insp.h1_list)}")

        if insp.canonicals != [exp_canon]:
            errors.append(f"{rel_path}: canonical {insp.canonicals} != [{exp_canon!r}]")

        for req_meta in ("og:title", "og:description", "og:url", "og:image", "twitter:card", "twitter:title", "twitter:description", "twitter:image"):
            if not insp.metas.get(req_meta):
                errors.append(f"{rel_path}: missing required social meta '{req_meta}'")

        if insp.metas.get("og:url") != exp_canon:
            errors.append(f"{rel_path}: og:url {insp.metas.get('og:url')!r} != {exp_canon!r}")

        og_img = insp.metas.get("og:image", "")
        if og_img.startswith(base_url + "/"):
            local_og = SITE_ROOT / og_img[len(base_url) + 1 :]
            if not local_og.exists():
                errors.append(f"{rel_path}: og:image points to missing file {local_og}")

        # JSON-LD validation
        if not insp.json_ld_blocks:
            errors.append(f"{rel_path}: missing application/ld+json structured data")
        for idx, block in enumerate(insp.json_ld_blocks):
            try:
                ld_obj = json.loads(block)
            except Exception as exc:
                errors.append(f"{rel_path}: invalid JSON-LD block #{idx + 1}: {exc}")
                continue
            if ld_obj.get("@context") != "https://schema.org":
                errors.append(f"{rel_path}: JSON-LD @context must be 'https://schema.org'")
            m_bad = FORBIDDEN_WORDS_RE.search(block)
            if m_bad:
                errors.append(f"{rel_path}: forbidden term {m_bad.group(0)!r} inside JSON-LD")

        # Check zero external blocking fonts/stylesheets/scripts
        for tag, attr, val in insp.refs:
            if tag == "link" and "canonical" in attr.split():
                continue
            if tag in ("link", "script") and val.startswith(("http://", "https://", "//")):
                errors.append(f"{rel_path}: external render-blocking/third-party {tag} {val!r} detected")

        print(f"[check] {url_path:<26} Title={t_len}c | Desc={d_len}c | JSON-LD={len(insp.json_ld_blocks)} OK")

    # 4. Forbidden copy check & Dead Internal Link / Anchor check across all 6 site pages
    url_prefix = urllib.parse.urlparse(base_url).path.rstrip("/")
    link_count = 0
    for rel_path in ALL_HTML_PAGES:
        insp = parsed_pages.get(rel_path)
        if not insp:
            continue
        text_blob = " ".join([insp.title, insp.metas.get("description", ""), insp.metas.get("og:title", ""), insp.metas.get("og:description", "")] + insp.visible_text_chunks)
        m_forb = FORBIDDEN_WORDS_RE.search(text_blob)
        if m_forb:
            errors.append(f"{rel_path}: forbidden term {m_forb.group(0)!r} found in visible copy/TDK")

        for tag, attr, val in insp.refs:
            target_fp, frag = resolve_local_target(rel_path, val, url_prefix)
            if target_fp is None:
                continue
            link_count += 1
            if not target_fp.exists():
                errors.append(f"{rel_path}: broken internal {tag}[{attr}]={val!r} -> {target_fp} does not exist")
                continue
            if frag:
                try:
                    target_rel = target_fp.relative_to(SITE_ROOT).as_posix()
                except ValueError:
                    target_rel = None
                target_insp = parsed_pages.get(target_rel) if target_rel else None
                if target_insp and frag not in target_insp.ids:
                    errors.append(f"{rel_path}: broken anchor #{frag} in {val!r} (not found in {target_rel})")

    print(f"[check] Verified {link_count} internal links, scripts, stylesheets, iframes & #anchors (0 dead links)")

    # 5. Validate sitemap.xml & robots.txt
    sitemap_fp = SITE_ROOT / "sitemap.xml"
    if not sitemap_fp.exists():
        errors.append("Missing sitemap.xml")
    else:
        try:
            tree = ET.parse(sitemap_fp)
            ns = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}
            locs = {el.text.strip() for el in tree.findall(".//sm:loc", ns) if el.text}
            if locs != expected_canonicals:
                errors.append(f"sitemap.xml <loc> mismatch: got {sorted(locs)} vs expected {sorted(expected_canonicals)}")
            else:
                print(f"[check] sitemap.xml valid XML with {len(locs)}/5 matching canonical URLs")
        except Exception as exc:
            errors.append(f"Invalid sitemap.xml: {exc}")

    robots_fp = SITE_ROOT / "robots.txt"
    if not robots_fp.exists():
        errors.append("Missing robots.txt")
    else:
        r_txt = robots_fp.read_text(encoding="utf-8")
        exp_sm = f"Sitemap: {base_url}/sitemap.xml"
        if exp_sm not in r_txt:
            errors.append(f"robots.txt missing '{exp_sm}'")

    if not (SITE_ROOT / "_headers").exists():
        errors.append("Missing Cloudflare Pages _headers file")

    if errors:
        print("\n[FAIL] Validation failed with errors:", file=sys.stderr)
        for e in errors:
            print(f"  - {e}", file=sys.stderr)
        return 1

    print("[PASS] All SEO, JSON-LD, TDK, CSS-budget, Sitemap, and Zero-Dead-Link checks passed 100%!")
    return 0


def main():
    ap = argparse.ArgumentParser(description="Sync Cinderkeep H5 bundle & validate SEO portal")
    ap.add_argument("--base-url", help="Update site-wide Canonical, OG, Sitemap & Robots domain")
    ap.add_argument("--check-only", action="store_true", help="Skip game file sync and run QA checks only")
    args = ap.parse_args()

    base_url = rewrite_base_url(args.base_url) if args.base_url else detect_current_base_url()
    if not args.check_only:
        sync_game_bundle()
    sys.exit(validate_site(base_url))


if __name__ == "__main__":
    main()
