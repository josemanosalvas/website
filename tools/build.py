#!/usr/bin/env -S uv run --script --locked
# /// script
# requires-python = "==3.14.*"
# dependencies = ["fonttools==4.68.0", "brotli==1.2.1", "minify-html==0.18.1"]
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
from pathlib import Path
from typing import NamedTuple

import minify_html
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

# After changing a pin in the header above, run `uv lock --script tools/build.py`.
ESBUILD = "esbuild@0.25.10"
ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src"


class Face(NamedTuple):
    family: str
    source: str  # a file in src/fonts/
    axes: dict | None  # the variable axes pinned to one value
    weight: str  # CSS font-weight
    style: str  # CSS font-style
    load: str  # what reveal.js hands to document.fonts.load
    draws: tuple  # where its characters come from: keys of drawn()
    tested: str  # the characters of the cut that loads in Safari on iOS,
    sha256: str  # and that cut's hash


# Safari on iOS refused earlier cuts of these fonts, and nothing in the repo can test it, so
# the build stops when a cut's bytes change. Literata Display is a separate, fixed cut so that
# a canvas and the page draw the same letter.
FACES = [
    Face("Archivo", "archivo-var.woff2", None, "100 900", "normal", "800 1em Archivo",
         ("h1", ".name", "word", "glyph"), " +,.HIJSalmoséñü’",
         "159a53cd8fa28d247472352140fc620bb7a6e98e27341d9322cfc1b3ff8b8fe5"),
    Face("Literata", "literata-italic-var.woff2", {"wght": 400}, "400", "italic", "italic 1em Literata",
         (".hello",), ".@acehjlmnosv",
         "b2f0af9573e2b2c517f16cd38f0f2add92558e59be6be0d91e60b1c070671712"),
    Face("Literata Display", "literata-italic-var.woff2", {"wght": 800, "opsz": 72}, "800", "italic",
         'italic 800 1em "Literata Display"',
         ("glyph.i",), "Háä",
         "f1d257e9f846619cbffcdd66b19cf4255a366b14011eb7cffb2c06e67dafc4f4"),
    Face("B612 Mono", "b612mono-400.woff2", None, "400", "normal", '1em "B612 Mono"',
         (".elsewhere a",), "BGHITU",
         "6350d77411f28e021f9a009df70be7244204bd9c9e99db71b4fe49c1696a61f2"),
    Face("B612 Mono", "b612mono-700.woff2", None, "700", "normal", '700 1em "B612 Mono"',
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


def check_greetings(greetings):
    """Stop unless the greetings have the shape the script takes for granted."""

    def number(value):
        return isinstance(value, (int, float))

    def pairs(value, count):
        return (isinstance(value, list) and len(value) == count
                and all(isinstance(pair, list) and len(pair) == 2 and all(isinstance(s, str) for s in pair)
                        for pair in value))

    if not isinstance(greetings, list) or not all(isinstance(g, dict) for g in greetings):
        stop("src/greetings.json must be a list of greetings")
    for n, g in enumerate(greetings, 1):
        rules = {
            "word is a string": lambda: isinstance(g["word"], str),
            "a word has four letters": lambda: len(g["word"]) == 4,
            "every word has the same third letter": lambda: g["word"][2] == greetings[0]["word"][2],
            "nudge is four numbers": lambda: len(g["nudge"]) == 4 and all(map(number, g["nudge"])),
            "steps is two sets of three [glyph, classes]": lambda: len(g["steps"]) == 2
            and all(pairs(step, 3) for step in g["steps"]),
            "tail is one [glyph, classes]": lambda: pairs([g["tail"]], 1),
            "a glyph's classes hold i or m, not both": lambda: not any(
                {"i", "m"} <= set(classes.split()) for _, classes in [*g["steps"][0], *g["steps"][1], g["tail"]]),
            "slant is one character": lambda: isinstance(g["slant"], str) and len(g["slant"]) == 1,
            "paint, glow, mark and flag are strings": lambda: all(
                isinstance(g[key], str) for key in ("paint", "glow", "mark", "flag")),
            "fly is a number": lambda: number(g["fly"]),
            "rects is a list of [x, y, width, height, colour]": lambda: len(g["rects"]) > 0 and all(
                len(rect) == 5 and all(map(number, rect[:4])) and isinstance(rect[4], str) for rect in g["rects"]),
            "every rect lies inside the first": lambda: all(
                x >= g["rects"][0][0] and y >= g["rects"][0][1]
                and x + w <= g["rects"][0][0] + g["rects"][0][2] and y + h <= g["rects"][0][1] + g["rects"][0][3]
                for x, y, w, h, _ in g["rects"]),
            "every pose in act is below poses": lambda: all(pose < g["poses"] for _, pose in g.get("act", [])),
        }
        for rule, kept in rules.items():
            try:
                broken = not kept()
            except (LookupError, TypeError, ValueError):
                broken = True
            if broken:
                name = f'"{g["word"]}"' if isinstance(g.get("word"), str) else f"greeting {n}"
                stop(f"{name} in src/greetings.json breaks the rule that {rule}")


def drawn(page, greetings):
    """The characters each font is cut to, by where they come from."""
    parser = PageText([key for face in FACES for key in face.draws if key not in GREETING_PARTS])
    parser.feed(page)
    text = {key: " ".join(piece.split()) for key, piece in parser.text.items()}
    text[".elsewhere a"] = text[".elsewhere a"].upper()  # page.css sets it in capitals
    text |= dict.fromkeys(GREETING_PARTS, "")
    for g in greetings:
        text["word"] += g["word"]
        # The script gives slant the class i.
        for glyph, classes in [(g["slant"], "i"), *g["steps"][0], *g["steps"][1], g["tail"]]:
            classes = classes.split()
            text["glyph.i" if "i" in classes else "glyph.m" if "m" in classes else "glyph"] += glyph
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


def minify_glsl(source):
    """A shader without comments or spare whitespace; nothing is renamed."""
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
    run = subprocess.run(
        ["npx", "--yes", ESBUILD, script, "--bundle", "--format=iife", "--minify", "--charset=utf8",
         "--loader:.avif=dataurl", "--loader:.glsl=text", "--legal-comments=none", "--log-level=warning",
         "--color=false", "--define:FONTS=" + json.dumps([face.load for face in FACES])],
        cwd=folder, capture_output=True, encoding="utf-8",
    )
    # npm writes its own notes to stderr too, so esbuild's are told by their tags.
    if run.returncode or "[WARNING]" in run.stderr or "[ERROR]" in run.stderr:
        stop(f"esbuild did not take src/{script} cleanly:\n{run.stderr.strip()}")
    return run.stdout.strip()


def build():
    """The page as bytes, and the fonts' total size."""
    page = (SRC / "page.html").read_text(encoding="utf-8")
    try:
        greetings = json.loads((SRC / "greetings.json").read_text(encoding="utf-8"))
    except json.JSONDecodeError as error:
        stop(f"src/greetings.json is not JSON: {error}")
    check_greetings(greetings)

    text, cuts = drawn(page, greetings), []
    for face in FACES:
        characters = "".join(text[key] for key in face.draws)
        cuts.append(cut(face, characters))
        check_cut(face, characters, cuts[-1])

    links = re.findall(r'<link rel="stylesheet" href="([^"]+)">', page)
    scripts = re.findall(r'<script src="([^"]+)"></script>', page)
    if len(links) != 1 or len(scripts) != 2 or len(re.findall(r"<script\b", page)) != 2:
        stop('src/page.html must have one <link rel="stylesheet" href="…"> and two <script src="…"></script>, '
             "and no other script")
    style = "\n".join([*map(face_rule, FACES, cuts), (SRC / links[0]).read_text(encoding="utf-8")])
    page = page.replace(f'<link rel="stylesheet" href="{links[0]}">', f"<style>{style}</style>")
    # esbuild reads shaders as text, so it bundles a copy of src/ in which they are already minified.
    with tempfile.TemporaryDirectory() as folder:
        copy = Path(folder) / "src"
        shutil.copytree(SRC, copy, ignore=shutil.ignore_patterns("fonts"))
        for shader in copy.rglob("*.glsl"):
            shader.write_text(minify_glsl(shader.read_text(encoding="utf-8")), encoding="utf-8")
        for script in scripts:
            page = page.replace(f'<script src="{script}"></script>', f"<script>{bundle(copy, script)}</script>")

    page = minify_html.minify(page, minify_css=True)
    built = page.encode()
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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true",
                        help="write nothing; fail if index.html is not what the source builds, "
                             "or if git does not track a file in src/ or tools/")
    parser.error = stop
    check = parser.parse_args().check
    built, fonts = build()
    if not check:
        (ROOT / "index.html").write_bytes(built)
        print(f"index.html {len(built):,} B (gzip {len(gzip.compress(built, 9)):,} B), fonts {fonts:,} B")
        return
    if not (ROOT / "index.html").exists() or (ROOT / "index.html").read_bytes() != built:
        stop("index.html is not what the source builds: run ./tools/build.py and commit the result")
    git = subprocess.run(["git", "ls-files", "--others", "--", "src", "tools"],
                         cwd=ROOT, capture_output=True, encoding="utf-8")
    if git.returncode:
        stop(f"git could not list the files it does not track: {git.stderr.strip()}")
    if git.stdout:
        stop(f"a clean clone would lack {', '.join(git.stdout.split('\n')[:-1])}, which git does not track")
    print("index.html is what the source builds")


if __name__ == "__main__":
    try:
        main()
    except OSError as error:
        stop(error)
