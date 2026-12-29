# [josemanosalvas.ch](https://josemanosalvas.ch)

Drag **Hola** slowly towards **Salü**. When the *o* becomes a Swiss railway
clock, drag back. The hands unwind.

The controls appear when **Salü** lands. **Hola** returns after a short
pause unless you interact. Press Tab or grab the word to take over early.
With reduced motion, the controls appear immediately.

The footer clock keeps Bern time. The *o* reads it once per change,
then [follows your drag](src/timeline.js). You can pause for a minute
and still wind it back to the same second.

Open **jm** to cut through a letter, move the sun over Chimborazo,
wind the clock, or brush the wool on the *o*. Press Escape to return.

<details>
<summary>Keyboard, mouse, and touch controls</summary>

Hover over a letter or hold it and slide. Tap the word to change it.

Tab to **Say Salü** or **Say Hola**. Left and Right select a letter,
Up and Down move it, and Enter changes the word. The arrow keys also
work in all four views.

Tap the footer clock to open **Bern**. In light mode, hold the *o* in
**Hola** to open **Ecuador**. In dark mode, the *o* becomes a gyroscope.
Hold the woolly *a* in **Salü** to open **Engine**.

**Ecuador** follows mainland time until you drag the landscape, move
the slider or use the arrow keys. Each arrow moves time by 15 minutes.
Reopen the view to return to local time. The sun rises at 06:00
and sets at 18:00 in this scene.

</details>

## Build

Open `index.html` from disk. It contains the entire page. Without WebGL,
the words switch instantly. Without JavaScript, **Hola** stays put.

Edit [`src/`](src/). Build with [uv](https://docs.astral.sh/uv/) and Node.js 24.

```sh
./tools/build.py
./tools/build.py --check
node --test tools/*.test.mjs
```

Commit `index.html` with the source. `--check` catches stale HTML and
untracked files in `src/` and `tools/`.

Aim for 50 KiB with Brotli. The build stops above 64 KiB or if the
greeting and footer don't fit in the first 16 KiB. **Engine** shows the
Brotli size of the page. Only link previews need `social.png`.

<details>
<summary>Rebuild the wireframe code</summary>

After editing [edges.rs](tools/wasm/edges.rs), rebuild and commit `src/edges.wasm`.

```sh
rustup toolchain install 1.88.0 --profile minimal --target wasm32-unknown-unknown
./tools/wasm/build.sh
node tools/bench.mjs
```

The benchmark times the first wireframe in Letters (*H*) and Engine (*o*).
Each pair runs in a fresh Node process with the triangles already built.
It includes decoding and compiling Wasm and checks every index against JavaScript.

At 1,890 px on a Ryzen 7 5800X3D with Node 24.24.0, the median of 20 runs
was 2.75 ms in Rust and 6.30 ms in JavaScript for *H*. For *o* it was
1.10 ms and 2.01 ms respectively.

</details>

## Check

If `index.html` changed, compare every frame in Chrome with the commit
you started from. That's `HEAD` until you commit.

```sh
./tools/frames.mjs HEAD
```

WebGL frames must match pixel for pixel. If a few pixels differ by one
shade, the test replays the reference in a fresh tab. It keeps
the new image fixed and reports any match that needed a replay.
`--fast` compares pixels only at rest.

For a visible change, add `--diff DIR` with a new or empty directory.
Inspect the first pair of frames in each changed range.

<details>
<summary>Check the controls, letter outlines, and WebGPU</summary>

```sh
./tools/frames.mjs --interactions
./tools/frames.mjs --letters
./tools/frames.mjs --swiftshader  # WebGPU in software
./tools/frames.mjs --webgpu       # WebGPU on hardware
```

On Linux the hardware check uses Vulkan. If Chrome falls back to WebGL,
install the tested Chrome Headless Shell for Linux x64 in the project cache.
The test also accepts `--chrome PATH`.

```sh
cache="${XDG_CACHE_HOME:-$HOME/.cache}/josemanosalvas.ch"
mkdir -p "$cache"
curl -fSL https://storage.googleapis.com/chrome-for-testing-public/161.0.8219.4/linux64/chrome-headless-shell-linux64.zip -o "$cache/shell.zip"
unzip -oq "$cache/shell.zip" -d "$cache"
./tools/frames.mjs --webgpu
```

</details>

<details>
<summary>Inspect a letter or measure a gesture</summary>

```sh
out=$(mktemp -d)
./tools/frames.mjs --inspect "$out/inspect.html"
./tools/frames.mjs --device "$out/device.html"
```

In `inspect.html`, isolate a letter and step through its last few frames.
The 3D letter and the SVG share [the same strokes](src/geometry.json).
The outline should stay still as [the SVG takes over](src/play.js).

Open `device.html` on the target device to measure dragging or brushing.
The greeting uses WebGL. The worker requests WebGPU once Letters settles.
If you go straight to Engine, it waits for one second of stillness.
Engine switches renderers between strokes. A cold driver can still
delay input while the device opens.
Append `?gl` to force WebGL. The test fixes the drawing width at startup.
Reload after resizing. At 120 Hz each frame has 8.33 ms.

The test waits for the GPU to finish. **Round trip** in **Engine** can
end sooner, when the worker replies. Neither measures display latency.

For startup timings, run `./tools/frames.mjs --profile`.

</details>

Before release, check the page by hand.

- Try the gestures on a touch screen.
- Check that the controls fit in a short landscape window.
- Try all four views with reduced motion.
- Watch the transitions on a real GPU.
- Test new font subsets in Safari on an iPhone. Earlier subsets failed to load.

## Deploy

Download `homepage.zip` from a successful [GitHub Actions run][actions]
for your current commit. Set `zip` to the file's path.

<details>
<summary>Build and test the ZIP locally instead</summary>

The tests use Apache 2.4 and Chrome.

```sh
out=$(mktemp -d)
zip="$out/homepage.zip"
./tools/build.py --release "$out/homepage"
./tools/delivery.py "$zip"
./tools/frames.mjs --cold "$out/homepage"
```

</details>

1. Extract the ZIP. In Infomaniak Web FTP, show hidden files.
2. Upload `index.html`, `index.html.br`, `index.html.gz`, `social.png`, and `OFL.txt` to the web root together.
3. Keep any existing host rules. Upload `.htaccess` last.

Check the live site against the same ZIP.

```sh
./tools/delivery.py "$zip" --live
dig +short AAAA josemanosalvas.ch
```

On Infomaniak Starter, `dig` should print nothing.

To undo only the server rules, restore the previous `.htaccess` or
remove the new one if there was none.

## Credits

The title on Apple's Mac mini page inspired the rhythm of the greeting.
The red hand takes 58 seconds to reach twelve, then waits two seconds,
just like the [Mondaine stop2go][clock].

The Swiss cross follows the [Swiss Armed Forces drawing, appendix 4][cross].
[Ecuador's coat of arms][arms] comes from the central 480 × 576 pixels of
the flag SVG, without the background bands.

[Archivo, Literata, and B612 Mono](OFL.txt) come from Fontsource 5.3.1.

[actions]: https://github.com/josemanosalvas/website/actions/workflows/check.yml
[clock]: https://ch.mondaine.com/en/collections/stop2go-uhren
[cross]: https://www.vtg.admin.ch/dam/de/sd-web/gCN93U9irCnR/250101%20Der%20Umgang%20mit%20Fahnen%2C%20Standarten%20und%20Fanions%20%28Fahnenreglement%29%2C%2051.340_d.pdf#page=65
[arms]: https://commons.wikimedia.org/wiki/File:Flag_of_Ecuador.svg
