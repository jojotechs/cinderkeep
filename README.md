# Cinderkeep Official SEO Portal (`cinderkeep-seo-site`)

Zero-framework, sub-second English playable portal & SEO content hub for **Cinderkeep (v1.4.0)** by **Doghouse Studio**. Engineered for **Lighthouse 100 Performance & 100 SEO**, compatible out-of-the-box with **Cloudflare Pages**, **GitHub Pages** (both root custom domains and `username.github.io/<repo>` subpaths), and **Vercel**.

## Directory Structure

- `index.html` — Above-the-fold zero-click WebGL2 game stage (`16:9` dark-gold frame, Fullscreen, Theater Mode, Mirrors, Monster Co-Creation Poll) + Campaign matrix + `VideoGame` & `FAQPage` JSON-LD.
- `how-to-play/index.html` — Terrain wave-flipping 6×6 column rules, Early-Call Gold Rush formulas (`+44g` + `18%` Warhorn Haste), Garrison Sprint-Break/Brace (`4.60u`), and Campfire Warmth (`4.60u`).
- `towers-and-synergies/index.html` — Semantic HTML `<table>` stats for all 4 tower classes (Lv.1–Lv.4 Awakening), 4 Garrison soldier tiers, 13 enemy matchups, and Endless Pinnacle Overclocking.
- `boss-guide/index.html` — Six chapter bosses (`Crimson Oni Warlord`, `Frostwatch Titan`, `Ashen Magma Lord`, etc.), v1.4.0 `Bone-Crown Shadow Necromancer` (`Shadow Sigil` & `0.22s Soul Collapse`), and Wave 31+ Endless Dual-Boss scaling.
- `500kb-webgl2-engine/index.html` — Hacker News (`Show HN`) / `r/webgl` technical deep dive on bitwise 4×4 Bayer ordered dithering, TBDR Retina fast-path, 36-column wave flips, and 340-line WebAudio synthesis.
- `assets/site.css` — Handcrafted `< 12 KB` dark-parchment & amber-gold pixel stylesheet (`#090B11`, `#111520`, `#E8B04A`, `#EFE4CD`), zero external Google Fonts.
- `assets/growth-tracker.js` — Session UTM/referrer attribution + `ck:telemetry` `postMessage` funnel listener + multi-sink forwarding (`window.CK_ANALYTICS_ENDPOINT`, GA4 `gtag`, Plausible, Umami, Zaraz) + `?growth_debug=1` live pixel HUD.
- `sync_game.py` — One-click bundle sync from `../cinderkeep-td/global/` (with `taptap/` fallback), `--base-url` canonical/sitemap domain rewriter, and automated JSON-LD / TDK / dead-link / copywriting QA.

## Quick Commands

```bash
# 1. Sync latest game build into ./game/ and run full SEO/JSON-LD/Link QA
python3 sync_game.py

# 2. Switch canonical domain (supports root domains OR GitHub Pages subpaths!)
python3 sync_game.py --base-url https://cinderkeep.pages.dev
# or: python3 sync_game.py --base-url https://jojotechs.github.io/cinderkeep

# 3. Preview locally & inspect the live Growth Funnel HUD
python3 -m http.server 8090
# Open http://localhost:8090/?utm_source=hackernews&utm_medium=show_hn&utm_campaign=wave1_launch&growth_debug=1
```
