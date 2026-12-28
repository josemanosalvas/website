#!/usr/bin/env -S uv run --script --locked
# /// script
# requires-python = "==3.14.*"
# dependencies = ["fonttools==4.68.0", "brotli==1.2.1", "minify-html==0.18.1", "zopfli==0.4.0"]
# ///
"""Build index.html, the one file visitors load, from src/."""

import argparse
import base64
import gzip
import hashlib
import io
import json
import re
import shutil
import subprocess
import sys
import tempfile
from html.parser import HTMLParser
from itertools import permutations
from pathlib import Path
from typing import NamedTuple
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile

from pack import PRIVATE, pack
import brotli
import minify_html
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

# After changing a pin in the header above, run `uv lock --script tools/build.py`.
ESBUILD = "esbuild@0.25.10"
TERSER = "terser@5.51.4"
ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src"
BROTLI_TARGET = 50 * 1024
BROTLI_LIMIT = 64 * 1024


class Face(NamedTuple):
    family: str
    source: str  # a file in src/fonts/
    axes: dict | None  # the variable axes pinned to one value or cut to a range
    weight: str  # CSS font-weight
    style: str  # CSS font-style
    draws: tuple  # where its characters come from: keys of drawn()
    tested: str  # the characters of the cut that loads in Safari on iOS,
    sha256: str  # and that cut's hash


# Safari on iOS refused earlier cuts of these fonts, and nothing in the repo can test it, so
# the build stops when a cut's bytes change.
FACES = [
    # The name is the lightest text in Archivo, at 600. No iPhone has loaded this cut yet.
    Face("Archivo", "archivo-var.woff2", {"wght": (600, 900)}, "600 900", "normal",
         ("h1", ".name", "word", "glyph"), " +,.HIJSalmoséñü’",
         "70a58ffe56cc47c15b02fe039d993b45c9179cfae1ecc145e645113098d3c144"),
    Face("Literata", "literata-italic-var.woff2", {"wght": 400}, "400", "italic",
         (".hello",), ".@acehjlmnosv",
         "b2f0af9573e2b2c517f16cd38f0f2add92558e59be6be0d91e60b1c070671712"),
    Face("Literata Display", "literata-italic-var.woff2", {"wght": 800, "opsz": 72}, "800", "italic",
         ("glyph.i",), "Háä",
         "f1d257e9f846619cbffcdd66b19cf4255a366b14011eb7cffb2c06e67dafc4f4"),
    Face("B612 Mono", "b612mono-400.woff2", None, "400", "normal",
         (".elsewhere a",), "BGHITU",
         "6350d77411f28e021f9a009df70be7244204bd9c9e99db71b4fe49c1696a61f2"),
    Face("B612 Mono", "b612mono-700.woff2", None, "700", "normal",
         ("glyph.m",), "éóö",
         "fb68c473ef6c125c520c89dccf06960a1c7609a7dde85a9a3d8b742a7747ed99"),
]

# The keys of drawn() that come from greetings.json; every other key in FACES is an element of the page.
GREETING_PARTS = ("word", "glyph", "glyph.i", "glyph.m")

# Elements that never have an end tag.
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}


def stop(message):
    sys.exit(f"build.py: {message}")


def quoted(characters):
    return '"' + "".join(sorted(set(characters))) + '"'


def named(face):
    return face.family if " " in face.weight else f"{face.family} {face.weight}"


class PageText(HTMLParser):
    """The body's text, each piece filed under the nearest enclosing element in `claims`."""

    def __init__(self, claims):
        super().__init__()
        self.text = dict.fromkeys(claims, "")
        self.open = []  # (its tag and classes, the key it claims text for or None), outermost first

    def handle_starttag(self, tag, attrs):
        if tag in VOID:
            return
        names = [tag, *("." + name for name in (dict(attrs).get("class") or "").split())]
        around = {name for outer, _ in self.open for name in outer}
        self.open.append((names, next((key for key in self.text for *outer, own in [key.split()]
                                       if own in names and around.issuperset(outer)), None)))

    def handle_endtag(self, tag):
        if tag in [names[0] for names, _ in self.open]:
            while self.open.pop()[0][0] != tag:
                pass

    def handle_data(self, data):
        tags = [names[0] for names, _ in self.open]
        if "body" not in tags or tags[-1] in ("script", "style"):
            return
        claim = next((claim for _, claim in reversed(self.open) if claim), None)
        if claim:
            self.text[claim] += data
        elif data.strip():
            stop(f'no font is cut for "{data.strip()}" in src/page.html: '
                 f"move it into one of {', '.join(self.text)}, or add its element to a face in FACES")


def drawn(page, greetings):
    """The characters each font is cut to, by where they come from."""
    system = [".role", ".switch", ".location", ".views", ".controls"]
    parser = PageText([key for face in FACES for key in face.draws if key not in GREETING_PARTS] + system)
    parser.feed(page)
    text = {key: " ".join(piece.split()) for key, piece in parser.text.items()}
    text[".elsewhere a"] = text[".elsewhere a"].upper()  # page.css sets it in capitals
    text |= dict.fromkeys(GREETING_PARTS, "")
    for g in greetings:
        text["word"] += g["word"]
        for glyph, classes in [("H", "i"), *g["cuts"], ("é", "m")]:
            text["glyph.i" if classes == "i" else "glyph.m" if classes == "m" else "glyph"] += glyph
    return text


def cut(face, characters):
    """The font file for one face: only these characters, as WOFF2."""
    font = TTFont(SRC / "fonts" / face.source)
    if face.axes:
        font = instancer.instantiateVariableFont(font, face.axes)
    options = subset.Options()
    options.layout_features = ["kern"]  # no other feature applies to this text
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6]  # fontTools 4.68's default; 4.69 keeps more, which changes the bytes
    options.ignore_missing_unicodes = False
    options.hinting = True  # B612 Mono needs its hints at 12 px on Windows
    cutter = subset.Subsetter(options)
    cutter.populate(text=characters)
    try:
        cutter.subset(font)
    except subset.Subsetter.MissingUnicodesSubsettingError as missing:
        lacks = "".join(chr(int(code[2:], 16)) for code in missing.args[0])
        stop(f"src/fonts/{face.source} has no {quoted(lacks)}, which {named(face)} would have to draw")
    # Safari ignores the ascent-override and descent-override in face_rule(), so the font carries the
    # same numbers. page.css and the script count on an ascent of .8.
    em = font["head"].unitsPerEm
    font["hhea"].ascent = font["OS/2"].sTypoAscender = round(.8 * em)
    font["hhea"].descent = font["OS/2"].sTypoDescender = -round(.2 * em)
    font["hhea"].lineGap = font["OS/2"].sTypoLineGap = 0
    font.flavor = "woff2"
    font.recalcTimestamp = False  # or every build would give new bytes
    out = io.BytesIO()
    font.save(out)
    return out.getvalue()


def check_cut(face, characters, data):
    """Stop unless this cut is, byte for byte, the one in FACES."""
    name, got = named(face), hashlib.sha256(data).hexdigest()
    now, tested = set(characters), set(face.tested)
    if now != tested:
        change = " and ".join(f"{verb} {quoted(some)}" for verb, some in
                              (("now also draws", now - tested), ("no longer draws", tested - now)) if some)
        stop(f"{name} {change}, so its font is new bytes that no iPhone has loaded: to build it, put the "
             f"characters {quoted(now)} and the hash {got} in its entry in FACES, then look at the page in "
             "Safari on an iPhone before uploading it")
    if got != face.sha256:
        stop(f"{name} draws the same characters but its bytes changed (sha256 {got}): "
             "its file in src/fonts/, an option in cut() or a pinned tool has changed")


def face_rule(face, data):
    # font-display: block, because swap can paint a first frame in the fallback fonts while these decode.
    return (
        f"@font-face{{font-family:'{face.family}';"
        f"src:url(data:font/woff2;base64,{base64.b64encode(data).decode()}) format('woff2');"
        f"font-weight:{face.weight};font-style:{face.style};font-display:block;"
        "ascent-override:80%;descent-override:20%;line-gap-override:0%}"
    )


def strokes(source):
    """Expand the same pen dimensions in the resting SVG and the shaders."""
    shapes = json.loads((SRC / "geometry.json").read_text(encoding="utf-8"))
    for shape in shapes.values():
        shape["width"] = 2 * shape["radius"]
    shapes["H"]["barWidth"] = 2 * shapes["H"]["barRadius"]
    shapes["a"]["stemWidth"] = 2 * shapes["a"]["stemRadius"]
    shapes["u"]["span"] = 2 * shapes["u"]["ring"]
    stem, ring = shapes["l"], shapes["o"]
    stem["left"] = stem["x"] - stem["radius"]
    stem["middle"] = stem["height"] / 2
    stem["side"] = stem["middle"] - stem["bevel"]
    stem["flat"] = stem["radius"] - stem["bevel"]
    ring["padding"] = ring["radius"] - ring["core"]

    def number(n):
        return f"{n:.8g}".replace("0.", ".") if abs(n) < 1 else str(n)

    def value(match):
        entry = shapes[match[1]][match[2]]
        if match[2] == "path":
            return "M" + "C".join(" ".join(map(number, row)) for row in entry)
        return number(entry)

    return re.sub(r"\bstroke\.(\w+)\.(\w+)", value, source)


def minify_glsl(source):
    """Resolve material names and strip comments and spare whitespace."""
    # The timeline and both shaders share a single set of WebGL material indices.
    materials = json.loads((SRC / "materials.json").read_text(encoding="utf-8"))
    source = re.sub(r"\bMAT_([A-Z]+)\b", lambda m: str(materials[m[1].lower()]), strokes(source))
    lines = []
    source = re.sub(r"\\\r?\n", "", source)
    for line in re.sub(r"//[^\n]*|/\*.*?\*/", " ", source, flags=re.S).splitlines():
        line = " ".join(line.split())
        if line.startswith("#"):
            lines.append(line)  # a # line ends at its line break, and its spaces can matter
        elif line and lines and not lines[-1].startswith("#"):
            lines[-1] += " " + line
        elif line:
            lines.append(line)
    # A space is needed between two names or numbers, and between two signs that would join into ++ or --.
    needed = r"(?<=[\w.]) (?=[\w.])|(?<=\+) (?=\+)|(?<=-) (?=-)"
    return "\n".join(line if line.startswith("#") else
                     re.sub(needed, "\0", line).replace(" ", "").replace("\0", " ") for line in lines)


def bundle(folder, script):
    """One script in the folder and all it imports, as one minified script."""
    # Let Terser assign local names once it can see the entire application.
    minify = ["--minify-syntax", "--minify-whitespace"] if script == "entry.js" else ["--minify"]
    run = subprocess.run(
        ["npx", "--yes", ESBUILD, script, "--bundle", "--format=iife", *minify, "--charset=utf8",
         "--mangle-props=^(" + "|".join(PRIVATE) + ")$", "--loader:.glsl=text", "--loader:.wgsl=text",
         "--loader:.palette=js", "--loader:.wasm=base64", "--legal-comments=none", "--log-level=warning", "--color=false"],
        cwd=folder, capture_output=True, encoding="utf-8",
    )
    # npm writes its own notes to stderr too, so esbuild's are told by their tags.
    if run.returncode or "[WARNING]" in run.stderr or "[ERROR]" in run.stderr:
        stop(f"esbuild did not take src/{script} cleanly:\n{run.stderr.strip()}")
    if script == "entry.js":
        # A second pass can see through the module boundaries after bundling.
        run = subprocess.run(
            ["npx", "--yes", TERSER, "--ecma", "2022", "--compress", "passes=3,hoist_vars=true", "--mangle"],
            cwd=folder, input=run.stdout, capture_output=True, encoding="utf-8",
        )
        if run.returncode or not run.stdout.strip():
            stop(f"Terser failed for src/{script}: {run.stderr.strip()}")
    return run.stdout.strip()


def build(outlines=False):
    """The page as bytes, and the fonts' total size."""
    page = strokes((SRC / "page.html").read_text(encoding="utf-8"))
    try:
        greetings = json.loads((SRC / "greetings.json").read_text(encoding="utf-8"))
    except json.JSONDecodeError as error:
        stop(f"src/greetings.json is not JSON: {error}")
    try:
        if [(g["word"], g["lang"]) for g in greetings] != [("Hola", "es"), ("Salü", "gsw")]:
            stop("the two greetings must match the models in src/timeline.js")
        for g in greetings:
            if len(g["cuts"]) != 3 or not all(len(letter) == 1 and style in ("", "i", "m")
                                               for letter, style in g["cuts"]):
                stop("each greeting needs three intermediate letters with a font style")
    except (LookupError, TypeError, ValueError):
        stop("invalid greeting in src/greetings.json")

    text, cuts = drawn(page, greetings), []
    for face in FACES:
        characters = "".join(text[key] for key in face.draws)
        cuts.append(cut(face, characters))
        check_cut(face, characters, cuts[-1])

    links = re.findall(r'<link rel="stylesheet" href="([^"]+)">', page)
    scripts = re.findall(r'<script src="([^"]+)"></script>', page)
    if links != ["page.css", "explore.css"] or scripts != ["theme.js", "entry.js"] or page.count("<script") != 2:
        stop("Expected the greeting and explorer styles, theme and entry scripts in src/page.html")
    # Delay faces used exclusively by the animated letters until after the footer.
    first, late = [], []
    for face, data in zip(FACES, cuts):
        rules = late if all(key.startswith("glyph.") for key in face.draws) else first
        rules.append(face_rule(face, data))
    for link, rules in zip(links, [first, late]):
        style = (SRC / link).read_text(encoding="utf-8")
        fonts = "".join(rules)
        style = fonts + style if link == "page.css" else style + fonts
        page = page.replace(f'<link rel="stylesheet" href="{link}">', f"<style>{style}</style>")
    # esbuild reads shaders as text, so it bundles a copy of src/ in which they are already minified.
    with tempfile.TemporaryDirectory() as folder:
        copy = Path(folder) / "src"
        shutil.copytree(SRC, copy, ignore=shutil.ignore_patterns("fonts"))
        for shader in copy.rglob("*.wgsl"):
            source = re.sub(r"//[^\n]*", "", shader.read_text(encoding="utf-8"))
            shader.write_text(" ".join(strokes(source).split()), encoding="utf-8")
        for shader in copy.rglob("*.glsl"):
            source = shader.read_text(encoding="utf-8")
            if outlines and shader.name == "finish.glsl":
                # Keep coverage, discards and depth exactly as drawn. Remove lighting and shadows.
                source = source.replace("void main()", "void shade()") + """
                    void main() {
                      if (finish == MAT_SHADOW) discard;
                      shade();
                      color = vec4(ink * color.a, color.a);
                    }
                """
            shader.write_text(minify_glsl(source), encoding="utf-8")
        pack(copy)
        for script in scripts:
            page = page.replace(f'<script src="{script}"></script>', f"<script>{bundle(copy, script)}</script>")

    page = minify_html.minify(page, minify_css=True)
    built = page.encode()
    if not outlines:
        # The label changes its own size. Use whole KiB if tenths keep rounding up and down.
        size = len(brotli.compress(built, mode=brotli.MODE_TEXT, quality=11))
        for digits in (1, 1, 0, 0):
            label = f"{size / 1024:.{digits}f}"
            size, packed = order_fonts(built.replace(b"PAGE_KIB", label.encode()))
            if float(label) == round(size / 1024, digits):
                built = packed
                break
        else:
            stop("The page size in Engine does not match the Brotli file")
    fetched, styles = [], []

    class Fetches(HTMLParser):
        style = False

        def handle_starttag(self, tag, attrs):
            self.style = tag == "style"
            link = tag == "a" or ("rel", "canonical") in attrs
            for name, value in attrs:
                if name == "style":
                    styles.append(value or "")
                elif ((name in ("src", "srcset") or name == "href" and not link)
                      and not (value or "").startswith(("data:", "#"))):
                    fetched.append(f'<{tag} {name}="{value}">')

        def handle_endtag(self, tag):
            self.style = False

        def handle_data(self, data):
            if self.style:
                styles.append(data)

    Fetches().feed(page)
    fetched += re.findall(r"url\((?!['\"]?(?:data:|#))[^)]*\)", " ".join(styles))
    if fetched:
        stop(f"the build cannot tell that the page fetches nothing for {', '.join(fetched)}: "
             "everything the page loads must be inside it, as a data: URI")
    return built, sum(map(len, cuts))


def order_fonts(page):
    # Only reorder independent @font-face rules within the same stylesheet.
    first, late = [re.findall(rb"@font-face\{[^}]+\}", sheet)
                   for sheet in re.findall(rb"<style>(.*?)</style>", page, re.S)]
    if (len(first), len(late)) != (3, 2) or any(b"".join(group) not in page for group in [first, late]):
        stop("Expected three adjacent greeting faces and two adjacent animation faces")

    def candidates():
        for start in permutations(first):
            head = page.replace(b"".join(first), b"".join(start))
            for end in permutations(late):
                html = head.replace(b"".join(late), b"".join(end))
                wire = brotli.compress(html, mode=brotli.MODE_TEXT, quality=11)
                if b"</footer>" in brotli.Decompressor().process(wire[:16384]):
                    yield len(wire), html
    best = min(candidates(), default=None)
    if not best:
        stop("The greeting and footer no longer fit in the first 16 KiB of Brotli")
    return best


def compress(built):
    br = brotli.compress(built, mode=brotli.MODE_TEXT, quality=11)
    if len(br) > BROTLI_LIMIT:
        stop(f"Brotli {len(br):,} B exceeds the {BROTLI_LIMIT:,} B limit")
    delta = len(br) - BROTLI_TARGET
    print(f"Brotli {len(br):,} B ({delta:+,} B vs target, {BROTLI_LIMIT - len(br):,} B below limit)")
    if delta > 0:
        print("Above target. Record the benefit and check frame delivery before shipping.")
    return br


def release(folder, built, br):
    """Keep the loose files for inspection and the hidden Apache rules in the ZIP."""
    import zopfli.gzip

    gz = zopfli.gzip.compress(built, numiterations=80)
    if brotli.decompress(br) != built or gzip.decompress(gz) != built:
        stop("compressed response did not round-trip")
    files = {
        "index.html": built,
        "social.png": (ROOT / "social.png").read_bytes(),
        "OFL.txt": (ROOT / "OFL.txt").read_bytes(),
        "index.html.br": br,
        "index.html.gz": gz,
        ".htaccess": (ROOT / "tools/infomaniak.htaccess").read_bytes(),
    }
    archive = folder.with_name(folder.name + ".zip")
    if archive.exists():
        stop(f"{archive} already exists")
    folder.mkdir(parents=True)
    with ZipFile(archive, "x") as package:
        for name, data in files.items():
            (folder / name).write_bytes(data)
            method = ZIP_STORED if name.endswith((".br", ".gz", ".png")) else ZIP_DEFLATED
            package.write(folder / name, name, compress_type=method, compresslevel=9)
    print(f"Verified Brotli {len(br):,} B and gzip {len(gz):,} B in {folder} and {archive}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--release", type=Path, metavar="DIR", help="build the Starter upload in a new DIR and DIR.zip")
    mode.add_argument("--outlines", action="store_true", help="write the silhouette test page to stdout")
    mode.add_argument("--check", action="store_true",
                        help="write nothing; fail if index.html is not what the source builds, "
                             "or if git does not track a file in src/ or tools/")
    parser.error = stop
    args = parser.parse_args()
    built, fonts = build(args.outlines)
    if args.outlines:
        sys.stdout.buffer.write(built)
        return
    br = compress(built)
    if not args.check and not args.release:
        (ROOT / "index.html").write_bytes(built)
        print(f"index.html {len(built):,} B (gzip {len(gzip.compress(built, 9)):,} B), fonts {fonts:,} B")
        return
    if not (ROOT / "index.html").exists() or (ROOT / "index.html").read_bytes() != built:
        stop("index.html is not what the source builds: run ./tools/build.py and commit the result")
    git = subprocess.run(["git", "ls-files", "--others", "--exclude=__pycache__/", "--", "src", "tools"],
                         cwd=ROOT, capture_output=True, encoding="utf-8")
    if git.returncode:
        stop(f"git could not list the files it does not track: {git.stderr.strip()}")
    if git.stdout:
        stop(f"a clean clone would lack {', '.join(git.stdout.split('\n')[:-1])}, which git does not track")
    if args.release:
        release(args.release, built, br)
    else:
        print("index.html is what the source builds")


if __name__ == "__main__":
    try:
        main()
    except OSError as error:
        stop(error)
