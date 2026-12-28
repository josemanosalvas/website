"""Lossless substitutions in the temporary copy that goes to esbuild."""
import base64
from collections import Counter
import json
import re
from string import ascii_letters


# Both ends of the worker protocol ship in one bundle. Only shorten private
# keys, never names used by the DOM, WebGPU, dynamic lookups or the Wasm ABI.
PRIVATE = """
    active play pointer engine study reveal winding zoom wind strands specimen
    slot clock direction glyph ink sparks faces points triangles simd
    idle queued meter prepare discard lift pressure speed held moved seconds mode
    shortcuts announce lineCount strength rotation paint day
    begin fit lines pixels sample upload releaseLater
    schedule settle display enter step down move up
    drawEdges start vao radius count position aim span model cut time teeth spin
""".split()


def symbols(source, declared):
    """One bijection across shader stages. Keep swizzles, builtins and entry points."""
    counts = Counter(re.findall(r"\b[A-Za-z_]\w*", source))
    swizzles = set(re.findall(r"\.([xyzwrgba]{1,4})\b", source))
    short = (prefix + letter for prefix in ("", *ascii_letters) for letter in ascii_letters
             if prefix + letter not in counts and prefix + letter not in {"do", "if", "in", "is", "or", "as"})
    return {name: next(short) for name, _ in counts.most_common()
            if len(name) > 1 and name in declared and name not in swizzles}


def rename(source, table):
    return re.sub(r"\b\w+\b", lambda m: table.get(m[0], m[0]), source)


def shaders(folder):
    glsl = {f: f.read_text() for f in sorted((folder / "shaders").glob("*.glsl"))}
    source = "\n".join(glsl.values())
    names = set(re.findall(r"\b(?:float|bool|int|vec[234]|mat[234]|sampler2D) (\w+)", source))
    for group in re.findall(r"\b(?:uniform|in|out) (?:highp )?\w+ ([^;]+);", source):
        names.update(group.split(","))
    table = symbols(source, names)
    for f, code in glsl.items():
        f.write_text(rename(code, table))

    # Keep the JavaScript locations in lockstep with their uniform declarations.
    stage = folder / "stage.js"
    location = r"((?:location\(|getUniformLocation\(program, )')(\w+)'"
    stage.write_text(re.sub(location, lambda m: m[1] + table.get(m[2], m[2]) + "'", stage.read_text()))

    wool = folder / "shaders/wool.wgsl"
    source = wool.read_text()
    names = set(re.findall(r"\b(?:let |var |struct |var<[^>]+> |fn )(\w+)", source))
    names.update(re.findall(r"\b(\w+):", source))
    names.difference_update(re.findall(r"@(?:vertex|fragment|compute\s+@workgroup_size\(\d+\)) fn (\w+)", source))
    source = rename(source, symbols(source, names))
    wool.write_text(re.sub(r"(?<![\w.]) | (?![\w.])", "", source))


def constants(folder):
    # No JSON lookups in the inner loops that build each vertex.
    for file in folder.glob("*.js"):
        source = file.read_text()
        for name, asset in re.findall(r"import (\w+) from '\./(\w+)\.json'", source):
            data = json.loads((folder / (asset + ".json")).read_text())
            if asset not in {"materials", "geometry"}:
                shared = {key for obj in data for key in obj} if isinstance(data, list) else set(data)
                if clash := shared.intersection(PRIVATE):
                    raise ValueError(f"Cannot shorten keys from {asset}.json: {clash}")
                continue
            source = re.sub(rf"import {name} from '\./{asset}\.json'.*\n", "", source)

            def literal(match):
                value = data
                for key in match[1].split("."):
                    value = value[key]
                return "(" + json.dumps(value) + ")"

            source = re.sub(rf"\b{name}\.(\w+" + (r"\.\w+" if asset == "geometry" else "") + ")", literal, source)
            if re.search(rf"\b{name}\b", re.sub(r"//[^\n]*", "", source)):
                raise ValueError(f"Unresolved {asset}.json reference in {file.name}")
        file.write_text(source)


def pack(folder):
    # Models are also looked up by their string names in the worker.
    models = (folder / "models.js").read_text().split("export const models = {", 1)[1]
    if clash := set(re.findall(r"^  (\w+):", models, re.M)).intersection(PRIVATE):
        raise ValueError(f"Cannot shorten model names: {clash}")
    constants(folder)
    shaders(folder)
    # Base64 would split each group of three identical pixels across four
    # characters. One printable character per pixel keeps repeated runs intact.
    flag = folder / "ecuador.palette"
    data = flag.read_bytes()
    pixels, colors = data[:4320], data[4320:]
    if len(pixels) != 4320 or len(colors) % 4 or max(pixels) >= min(53, len(colors) // 4):
        raise ValueError("Invalid flag indices or palette")
    arms = "".join(chr(39 + i) for i in pixels)
    palette = base64.b64encode(colors).decode()
    flag.write_text(f'export const arms="{arms}",palette="{palette}";')
