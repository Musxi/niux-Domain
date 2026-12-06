#!/usr/bin/env python3
"""
Subset Material Symbols Outlined variable font into a static, cache-busted WOFF2.

Pipeline:
1. Instantiate variable axes to static style: FILL=0, wght=400, GRAD=0, opsz=24.
2. Scan `src/` for all referenced Material Symbols icon names and merge with
   the platform's core admin/security/API/renewal/moderation whitelist.
3. Filter GSUB ligature tables to only the target icon set and subset the font
   using `fontTools.subset` (preserving ASCII `a-z0-9_` glyphs and GSUB ligatures).
4. Write `public/fonts/material-symbols-outlined.v2.woff2` and run strict
   end-to-end verification (file size < 80 KB + 100% GSUB ligature resolution
   to non-.notdef glyphs with contours).
"""

from __future__ import annotations

import argparse
import io
import re
import subprocess
import sys
from pathlib import Path
from typing import Dict, List, Optional, Set, Tuple

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

MAX_OUTPUT_BYTES = 80 * 1024  # 80 KB hard limit
ASCII_LIGATURE_CHARS = "abcdefghijklmnopqrstuvwxyz0123456789_"
SCAN_EXTENSIONS = {".astro", ".ts", ".tsx", ".js", ".jsx", ".html", ".css", ".md", ".mdx", ".svelte", ".vue"}

STATIC_AXES: Dict[str, float] = {
    "FILL": 0,
    "wght": 400,
    "GRAD": 0,
    "opsz": 24,
}

# Core whitelist covering admin, security, API, renewal, moderation, DNS & common UI icons
WHITELIST_ICONS: Set[str] = {
    "shield",
    "gpp_bad",
    "gpp_good",
    "gpp_maybe",
    "verified_user",
    "shield_lock",
    "key",
    "vpn_key",
    "api",
    "autorenew",
    "schedule",
    "report",
    "flag",
    "dns",
    "cloud",
    "cloud_sync",
    "cloud_done",
    "cloud_off",
    "cloud_upload",
    "content_copy",
    "check",
    "check_circle",
    "close",
    "delete",
    "edit",
    "add",
    "refresh",
    "sync",
    "sync_problem",
    "update",
    "warning",
    "error",
    "info",
    "public",
    "lock",
    "lock_open",
    "visibility",
    "visibility_off",
    "terminal",
    "tune",
    "history",
    "bolt",
    "apps",
    "storefront",
    "palette",
    "payments",
    "fingerprint",
    "security",
    "download",
    "upload",
    "search",
    "arrow_forward",
    "arrow_back",
    "chevron_right",
    "chevron_left",
    "expand_more",
    "menu",
    "dark_mode",
    "light_mode",
    "translate",
    "logout",
    "login",
    "person",
    "manage_accounts",
    "admin_panel_settings",
    "dashboard",
    "space_dashboard",
    "settings",
    "language",
    "help",
    "open_in_new",
    "link",
    "domain",
    "rocket_launch",
    "monitoring",
    "verified",
    "cancel",
    "pending",
    "pause_circle",
    "play_circle",
    "notifications",
    "filter_list",
    "more_vert",
    "more_horiz",
    "task_alt",
    "hourglass_empty",
    "hourglass_top",
    "block",
    "assignment",
}

# Explicit icon patterns in source code
TAG_CONTENT_RE = re.compile(
    r"""class\s*=\s*["'`][^"'`]*material-symbols-outlined[^"'`]*["'`][^>]*>\s*([a-z][a-z0-9_]*)\s*<""",
    re.S,
)
ICON_ATTR_RE = re.compile(r"""\bicon\s*=\s*["']([a-z][a-z0-9_]*)["']""")
ICON_PROP_RE = re.compile(r"""\bicon\s*:\s*["']([a-z][a-z0-9_]*)["']""")
ICON_FALLBACK_RE = re.compile(r"""(?:icon\w*|visualType\])[^\n{}]*\|\|\s*["']([a-z][a-z0-9_]*)["']""")
ICON_DYNAMIC_LINE_RE = re.compile(
    r"""(?:icon\w*\.textContent|textContent\s*=[^\n]*\bicon|iconMap\b|capIconMap\b)[^\n;]*"""
)
QUOTED_IDENT_RE = re.compile(r"""["']([a-z][a-z0-9_]*)["']""")
ICON_MAP_BLOCK_RE = re.compile(r"""(?:iconMap|capIconMap)\s*(?::[^=]+)?=\s*\{([^}]+)\}""", re.S)


def extract_cmap_ascii(font: TTFont) -> Tuple[Dict[str, str], Dict[str, str]]:
    """Return (char -> glyph_name, glyph_name -> char) for a-z0-9_."""
    cmap = font.getBestCmap() or {}
    char_to_glyph: Dict[str, str] = {}
    for ch in ASCII_LIGATURE_CHARS:
        g = cmap.get(ord(ch))
        if g and g != ".notdef":
            char_to_glyph[ch] = g
    glyph_to_char = {g: ch for ch, g in char_to_glyph.items()}
    return char_to_glyph, glyph_to_char


def iter_ligature_subtables(font: TTFont):
    """Yield LigatureSubst subtables from GSUB (supporting LookupType 4 and 7)."""
    if "GSUB" not in font:
        return
    gsub = font["GSUB"].table
    for lookup in gsub.LookupList.Lookup:
        for st in lookup.SubTable:
            ext = st.ExtSubTable if lookup.LookupType == 7 else st
            if hasattr(ext, "ligatures"):
                yield ext


def collect_available_ligatures(font: TTFont) -> Dict[str, str]:
    """Build {icon_name: lig_glyph_name} from GSUB ligature tables."""
    _, glyph_to_char = extract_cmap_ascii(font)
    available: Dict[str, str] = {}
    for st in iter_ligature_subtables(font):
        for first_glyph, lig_list in st.ligatures.items():
            first_ch = glyph_to_char.get(first_glyph)
            if not first_ch:
                continue
            for lig in lig_list:
                comp_chars = [glyph_to_char.get(g) for g in lig.Component]
                if any(c is None for c in comp_chars):
                    continue
                icon_name = first_ch + "".join(comp_chars)  # type: ignore[arg-type]
                available.setdefault(icon_name, lig.LigGlyph)
    return available


def scan_src_icons(src_dir: Path, valid_font_icons: Set[str]) -> Tuple[Set[str], List[str]]:
    """Scan `src/` for Material Symbols icon names and report explicit unknowns."""
    found: Set[str] = set()
    unknown_explicit: List[str] = []

    if not src_dir.exists():
        raise FileNotFoundError(f"Source directory not found: {src_dir}")

    for path in sorted(src_dir.rglob("*")):
        if not path.is_file() or path.suffix not in SCAN_EXTENSIONS:
            continue
        text = path.read_text(encoding="utf-8", errors="ignore")

        explicit_hits: Set[str] = set()
        for pat in (TAG_CONTENT_RE, ICON_ATTR_RE, ICON_PROP_RE, ICON_FALLBACK_RE):
            for match in pat.finditer(text):
                explicit_hits.add(match.group(1))

        for name in explicit_hits:
            if name in valid_font_icons:
                found.add(name)
            else:
                unknown_explicit.append(f"{path}: '{name}'")

        # Dynamic assignments like `icon.textContent = cond ? 'a' : 'b'`
        for line_match in ICON_DYNAMIC_LINE_RE.finditer(text):
            snippet = line_match.group(0)
            for q in QUOTED_IDENT_RE.finditer(snippet):
                candidate = q.group(1)
                if candidate in valid_font_icons:
                    found.add(candidate)

        # Multi-line icon maps (iconMap / capIconMap)
        for block_match in ICON_MAP_BLOCK_RE.finditer(text):
            block = block_match.group(1)
            for pair in re.finditer(r""":\s*["']([a-z][a-z0-9_]*)["']""", block):
                candidate = pair.group(1)
                if candidate in valid_font_icons:
                    found.add(candidate)

    return found, unknown_explicit


def filter_gsub_ligatures(font: TTFont, target_icons: Set[str]) -> Set[str]:
    """Keep only ligatures matching `target_icons` in GSUB, returning kept glyph names."""
    char_to_glyph, glyph_to_char = extract_cmap_ascii(font)
    keep_glyphs: Set[str] = set(char_to_glyph.values())

    for st in iter_ligature_subtables(font):
        filtered: Dict[str, list] = {}
        for first_glyph, lig_list in st.ligatures.items():
            first_ch = glyph_to_char.get(first_glyph)
            if not first_ch:
                continue
            kept_ligs = []
            for lig in lig_list:
                comp_chars = [glyph_to_char.get(g) for g in lig.Component]
                if any(c is None for c in comp_chars):
                    continue
                icon_name = first_ch + "".join(comp_chars)  # type: ignore[arg-type]
                if icon_name in target_icons:
                    kept_ligs.append(lig)
                    keep_glyphs.add(lig.LigGlyph)
            if kept_ligs:
                filtered[first_glyph] = kept_ligs
        st.ligatures = filtered

    return keep_glyphs


def verify_output_font(output_path: Path, expected_icons: Set[str]) -> Tuple[int, int]:
    """
    End-to-end verification of the generated WOFF2 font.

    - Ensures size < 80 KB
    - Ensures variable font tables (fvar/gvar) are removed
    - Simulates OpenType cmap + GSUB ligature resolution for every expected icon
    - Ensures every icon resolves to a valid non-.notdef glyph with non-empty contours
    """
    if not output_path.exists():
        raise RuntimeError(f"Output font file not created: {output_path}")

    size_bytes = output_path.stat().st_size
    if size_bytes >= MAX_OUTPUT_BYTES:
        raise RuntimeError(
            f"Output WOFF2 size {size_bytes} bytes ({size_bytes / 1024:.2f} KB) "
            f"exceeds limit of {MAX_OUTPUT_BYTES} bytes (80 KB)."
        )

    font = TTFont(str(output_path))
    for var_table in ("fvar", "gvar", "avar", "HVAR"):
        if var_table in font:
            raise RuntimeError(f"Variable table '{var_table}' still present in static font.")

    cmap = font.getBestCmap() or {}
    for ch in ASCII_LIGATURE_CHARS:
        g = cmap.get(ord(ch))
        if not g or g == ".notdef":
            raise RuntimeError(f"Missing cmap entry for ligature character '{ch}'.")

    if "GSUB" not in font:
        raise RuntimeError("Missing GSUB table in subsetted font.")

    gsub = font["GSUB"].table
    active_lookups: Set[int] = set()
    for feat_rec in gsub.FeatureList.FeatureRecord:
        if feat_rec.FeatureTag in ("rlig", "liga"):
            active_lookups.update(feat_rec.Feature.LookupListIndex)

    if not active_lookups:
        raise RuntimeError("No 'rlig' or 'liga' feature found in GSUB FeatureList.")

    # Build ligature rules keyed by first glyph name
    lig_rules: Dict[str, List[Tuple[Tuple[str, ...], str]]] = {}
    for idx in sorted(active_lookups):
        lookup = gsub.LookupList.Lookup[idx]
        for st in lookup.SubTable:
            ext = st.ExtSubTable if lookup.LookupType == 7 else st
            if hasattr(ext, "ligatures"):
                for first_g, lig_list in ext.ligatures.items():
                    for lig in lig_list:
                        lig_rules.setdefault(first_g, []).append((tuple(lig.Component), lig.LigGlyph))

    glyph_set = font.getGlyphSet()
    glyf_table = font["glyf"] if "glyf" in font else None
    missing_icons: List[str] = []
    empty_glyphs: List[str] = []

    for icon_name in sorted(expected_icons):
        glyph_seq = [cmap.get(ord(ch)) for ch in icon_name]
        if any(g is None or g == ".notdef" for g in glyph_seq):
            missing_icons.append(icon_name)
            continue

        first_g = glyph_seq[0]
        rest_seq = tuple(glyph_seq[1:])
        matched_lig_glyph = None
        for comp_seq, lig_glyph in lig_rules.get(first_g, []):  # type: ignore[arg-type]
            if comp_seq == rest_seq:
                matched_lig_glyph = lig_glyph
                break

        if not matched_lig_glyph or matched_lig_glyph == ".notdef" or matched_lig_glyph not in glyph_set:
            missing_icons.append(icon_name)
            continue

        if glyf_table is not None:
            g_obj = glyf_table[matched_lig_glyph]
            if g_obj.numberOfContours == 0:
                empty_glyphs.append(f"{icon_name}->{matched_lig_glyph}")

    if missing_icons:
        raise RuntimeError(f"GSUB ligature verification failed for icons: {missing_icons}")
    if empty_glyphs:
        raise RuntimeError(f"Resolved icon glyphs have zero contours: {empty_glyphs}")

    return size_bytes, len(font.getGlyphOrder())


def load_source_font(input_path: Path) -> Optional[Tuple[TTFont, str]]:
    """
    Load the source variable WOFF2 font from disk, or fallback to `git show HEAD:<input_path>`.
    Returns (TTFont, source_description) or None if unavailable.
    """
    if input_path.exists():
        return TTFont(str(input_path)), str(input_path)

    rel_path = input_path.as_posix()
    try:
        proc = subprocess.run(
            ["git", "show", f"HEAD:{rel_path}"],
            capture_output=True,
            check=True,
        )
        return TTFont(io.BytesIO(proc.stdout)), f"git HEAD:{rel_path}"
    except Exception:
        return None


def main() -> int:
    parser = argparse.ArgumentParser(description="Instantiate & subset Material Symbols Outlined WOFF2.")
    parser.add_argument(
        "--input",
        type=Path,
        default=Path("public/fonts/material-symbols-outlined.woff2"),
        help="Path to source variable WOFF2 font",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=Path("public/fonts/material-symbols-outlined.v2.woff2"),
        help="Path to output static subsetted WOFF2 font",
    )
    parser.add_argument("--src", type=Path, default=Path("src"), help="Source directory to scan for icons")
    args = parser.parse_args()

    loaded = load_source_font(args.input)
    if loaded is None:
        if args.output.exists():
            print(f"[INFO] Source font missing ({args.input}); verifying existing subset: {args.output}")
            existing_font = TTFont(str(args.output))
            available_ligs = collect_available_ligatures(existing_font)
            scanned_icons, unknown_explicit = scan_src_icons(args.src, set(available_ligs.keys()))
            if unknown_explicit:
                print("[ERROR] Found explicit icons missing from subset font:", file=sys.stderr)
                for item in unknown_explicit:
                    print(f"        - {item}", file=sys.stderr)
                return 1
            target_icons = scanned_icons | WHITELIST_ICONS
            size_bytes, glyph_count = verify_output_font(args.output, target_icons)
            print(
                f"[PASS] Output: {args.output} | "
                f"Size: {size_bytes} bytes ({size_bytes / 1024:.2f} KB < 80 KB) | "
                f"Total glyphs: {glyph_count} | "
                f"Verified icons: {len(target_icons)}/{len(target_icons)} (100%)"
            )
            return 0
        print(f"[ERROR] Source font not found: {args.input}", file=sys.stderr)
        return 1

    var_font, src_desc = loaded
    print(f"[1/4] Loading & instantiating variable font: {src_desc}")
    print(f"      Target static axes: {STATIC_AXES}")
    static_font = instancer.instantiateVariableFont(var_font, STATIC_AXES)

    available_ligs = collect_available_ligatures(static_font)
    valid_font_icons = set(available_ligs.keys())
    print(f"      Static instance ready ({len(valid_font_icons)} total ligature icons in source)")

    print(f"[2/4] Scanning {args.src}/ and merging whitelist...")
    scanned_icons, unknown_explicit = scan_src_icons(args.src, valid_font_icons)
    if unknown_explicit:
        print("[WARN] Explicit icon names not found in source font:", file=sys.stderr)
        for item in unknown_explicit:
            print(f"       - {item}", file=sys.stderr)

    missing_whitelist = sorted(WHITELIST_ICONS - valid_font_icons)
    if missing_whitelist:
        print(f"[ERROR] Whitelist contains unknown icon names: {missing_whitelist}", file=sys.stderr)
        return 1

    target_icons = scanned_icons | WHITELIST_ICONS
    print(
        f"      Scanned from src/: {len(scanned_icons)} | "
        f"Whitelist: {len(WHITELIST_ICONS)} | "
        f"Merged unique icons: {len(target_icons)}"
    )

    print("[3/4] Filtering GSUB ligatures and subsetting font...")
    keep_glyphs = filter_gsub_ligatures(static_font, target_icons)

    options = Options()
    options.layout_features = ["*"]
    options.drop_tables += ["STAT"]
    options.desubroutinize = True

    subsetter = Subsetter(options)
    subsetter.populate(
        glyphs=list(keep_glyphs),
        unicodes=[ord(ch) for ch in ASCII_LIGATURE_CHARS],
    )
    subsetter.subset(static_font)

    args.output.parent.mkdir(parents=True, exist_ok=True)
    static_font.flavor = "woff2"
    static_font.save(str(args.output))

    print(f"[4/4] Verifying generated font: {args.output}")
    size_bytes, glyph_count = verify_output_font(args.output, target_icons)
    print(
        f"[PASS] Output: {args.output} | "
        f"Size: {size_bytes} bytes ({size_bytes / 1024:.2f} KB < 80 KB) | "
        f"Total glyphs: {glyph_count} | "
        f"Verified icons: {len(target_icons)}/{len(target_icons)} (100%)"
    )
    print(f"       Icons: {', '.join(sorted(target_icons))}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
