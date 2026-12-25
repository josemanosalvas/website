# josemanosalvas.ch

[Hola, I’m José.](https://josemanosalvas.ch) Tap the word or drag across it to say Salü.
Hover to lift the word. Move across the letters to play with them. On a touch
screen, hold a letter and slide. With the button focused, use the arrow keys to
move the letters and Enter to change words.

Open **jm** to explore the objects. Escape returns to the same greeting.

- **Letters** lets you cut through any of the six glyphs. Drag the divider to
  magnify the mesh. Tab to the slider and use the arrow keys for the same view.
- **Ecuador** lets you move the sun over Chimborazo and the Guayas River from
  dawn to dusk. You can also get there by holding the o in Hola in light mode.
  In dark mode the o becomes a gyroscope.
- **Bern** opens the railway clock. Tap the dial to separate the case, movement
  and face. Drag the gears to wind them. Left and right close and open the case.
  Up and down wind the gears. The clock in the footer opens this view too.
- **Engine** shows how the woolly o is drawn. Brush the fibres, see surface
  direction in colour with Normals, or turn the bare Mesh. Drag in any direction
  or use the arrow keys. A ring marks the keyboard position until the brush lifts.
  Round trip averages up to 12 worker requests after setup. It includes any wait
  for the previous frame on the GPU, but not the current one or display time.
  A dash means no worker timing is available.

The page works straight from disk. All type, code and shaders travel in one
request. Reduced motion keeps the four views interactive without autoplay. Without
WebGL, the button switches words instantly. Without JavaScript, Hola stays put.

## Build

Edit `src/`, then run these with [uv](https://docs.astral.sh/uv/) and Node 24.

```sh
./tools/build.py
./tools/build.py --check
node --test tools/*.test.mjs
```

The build inlines geometry and material constants and shortens private names
across the shaders and JavaScript. It tries all 12 orders of the three greeting
fonts and two animation fonts within their groups. It keeps the smallest
Brotli result that reaches the footer within 16 KiB.
Commit `index.html` with the source.
The check also catches untracked files in `src/` and `tools/`.

## Performance

Aim for **50 KiB Brotli** for the whole page. The build reports the difference
and stops above **64 KiB**. Gzip size is informational. Keep a larger change
when it earns its cost in quality, accessibility or speed. Compare the same
device and resolution before and after, including the slowest frames.

- Keep the page self-contained and stop requesting frames at rest.
- Aim for 120 Hz on capable displays. Each refresh leaves 8.33 ms for a frame.
- Keep the resting pixels and the letter alignments in both directions.
- Tests cap base vertex and index buffers at 3.6, 4.7 and 7.5 MB for backing
  widths of 680, 1020 and 2304 pixels.

## How it works

The rhythm comes from the title of Apple’s Mac mini page. Both greetings share
an l. It becomes a flagpole, a Caran d’Ache 849 or a stack of steel discs.
The o becomes a Swiss railway clock. Two dots jump from ä to ü. On the way
back an Andean condor spreads its wings over the sun.

- `geometry.json` defines the pen strokes for the SVG, meshes and shaders.
  The SVG draws the edge as the material fades inside it.
- `timeline.js` places each letter at any instant in four reversible transitions.
  Only a completed change advances the sequence. `play.js` gives each letter a
  spring that settles even while the pointer stays down.
- `study.js` draws the same mesh twice, once on either side of the divider.
  The vertex shader magnifies both halves. `andes.js` builds four curved reliefs.
  `condor.js` joins the feathers into a mesh. The wing tips trail the shoulders.
- The square Swiss flag follows the [Swiss Armed Forces drawing, appendix 4](https://www.vtg.admin.ch/dam/de/sd-web/gCN93U9irCnR/250101%20Der%20Umgang%20mit%20Fahnen%2C%20Standarten%20und%20Fanions%20%28Fahnenreglement%29%2C%2051.340_d.pdf#page=65).
  Each bar is 20 × 6 on a 32-unit grid. The flag slides behind the l to keep
  the cross in proportion.
- The 3:2 Ecuadorian flag uses the [public-domain national arms](https://commons.wikimedia.org/wiki/File:Flag_of_Ecuador.svg).
  The source is the central 480 × 576 area of the 1440 × 960 SVG, with the
  three background rectangles omitted. `ecuador.palette` stores 60 × 72 indices
  followed by premultiplied RGBA colours. The shader draws the bands and the
  arms in the same coordinates. Two travelling waves bend the fabric away from
  the pole. Their slopes give the lighting direction even during a rewind.
- `railway.js` follows the [Mondaine stop2go](https://ch.mondaine.com/en/collections/stop2go-uhren)
  cadence. The red hand takes 58 seconds and waits at twelve. Each greeting
  samples Bern time once so the hands retrace their path. In `watch.js`, tooth
  counts set the spacing and angular speed of four interlocking gears. Each rim
  and its six solid spokes share one draw call.
- `worker.js` builds meshes in batches and draws with WebGL 2. When the driver
  supports parallel compilation, mesh work starts while shaders link. A gesture can
  finish an incomplete mesh on demand. Each wool fibre takes 36 bytes in the
  vertex buffer. If only the page can draw, the worker transfers its buffers there.
- Only Engine asks for WebGPU. A compute pass advances a damped spring per
  fibre. The vertex shader reads the same buffer, bends just the tips and
  lights each strand along its length. WebGL handles unsupported or lost devices.
- The first wireframe compiles a small Rust module. WebAssembly SIMD processes
  two triangles at a time. Four radix passes group shared edges so each line is
  drawn once. The JavaScript fallback produces identical indices.
- `main.js` keeps one frame in flight and stops at rest. The worker starts a frame
  once the GPU has drawn the previous one. After 30 seconds of inactivity the
  renderer shrinks unused surfaces to one pixel and keeps the meshes ready. The
  footer clock sleeps in hidden tabs.
- `quality.js` estimates 60, 90, 120 or 144 Hz from four consistent frame
  intervals. It changes resolution only between gestures or sequences.

The Wasm file is checked in. To rebuild it and compare both implementations,
run the following commands. The benchmark includes setup and copying the result.

```sh
rustup toolchain install 1.88.0 --profile minimal --target wasm32-unknown-unknown
./tools/wasm/build.sh
node tools/bench.mjs
```

## Check the motion

```sh
out=$(mktemp -d)
./tools/frames.mjs --inspect "$out/greeting-inspector.html"
./tools/frames.mjs --letters
./tools/frames.mjs --interactions
./tools/frames.mjs --profile
./tools/frames.mjs --webgpu
./tools/frames.mjs --swiftshader
./tools/frames.mjs --device "$out/greeting-device.html"
```

Open the inspector file to isolate one letter, scrub by millisecond or step at
30, 60 or 120 Hz. Choose a fresh filename on the next run.

`--letters` drags through all four transitions in both directions on desktop
and phone in both themes. It compares each fading letter with its resting SVG.
A test build strips lighting and shadows to expose edges, holes and dots.

`--interactions` checks input, focus, reduced motion, fallbacks and idle rendering.
It also checks the Swiss cross and Ecuadorian coat of arms in colour, forward
and backward.
`--profile` measures the opening with Chrome’s system graphics driver. It reports
first paint, first contentful paint, main-thread CPU through worker readiness,
page JavaScript heap at readiness and rest, and intervals between worker replies.
The heap excludes the worker and GPU. Use `--page FILE` to time another build.

`--webgpu` requires a hardware WebGPU adapter. It checks the packed page,
including a brush stroke, exact recovery, idle rendering and colour after
device loss. CI runs the same checks with Chromium’s software adapter using
`--swiftshader`. Only the test worker accepts this adapter.

Open the device file on the target hardware. Choose **Greeting** for four
drags or **Wool** for brushing. Use **Browser clock** for the browser’s own
cadence or **120 Hz workload** for timed input. Append `?gl` to force WebGL.

Each run measures ten seconds after warm-up. Only the test file waits for GPU
completion. The fence wait includes synchronization and polling. Input timing
runs from the latest synthetic pointer sample used by a frame to its worker
reply. Neither measures physical display latency. The console reports gaps
between words separately because a new drag starts after six pixels of travel.
The overall image rate includes these gaps.

To compare two versions, run

```sh
./tools/frames.mjs main --fast --diff "$(mktemp -d)"
./tools/frames.mjs main
```

The first run compares the heading at 60 Hz and pixels at rest, saving the first
pair in each changed range. The second compares pixels throughout. Both use Chrome
with software WebGL and check the fallback. A redesign will differ from `main`.

Also try a touch screen, a short landscape window, reduced motion, and a real GPU.
The five font subsets are pinned in `tools/build.py` because iPhone Safari rejected
earlier cuts. Check any new cut on an iPhone before uploading.

## Deploy

Download `homepage.zip` from a successful GitHub Actions run, or build and
test it locally with Apache 2.4 (`apache2-bin` on Ubuntu, `httpd` on Fedora).

```sh
out=$(mktemp -d)
./tools/build.py --release "$out/homepage"
./tools/delivery.py "$out/homepage.zip"
./tools/frames.mjs --cold "$out/homepage"
```

The build checks that Brotli and gzip decompress to the exact page. The HTTP
test serves the ZIP contents on loopback. Starter handles TLS before Apache.
Redirect www and plain HTTP to `https://josemanosalvas.ch`. Starter marks
secure requests with `X-Forwarded-Proto: https` and can omit the header on
HTTP. Each format has its own ETag. Browsers may reuse
the page for five minutes, then serve it for one more minute while checking
for changes in the background.

`--cold` pauses each compressed response after 16 KiB. It checks that Chrome
paints the greeting and email link, then releases the remaining bytes and
checks for layout shifts on desktop and phone.

Extract the ZIP. In Infomaniak Web FTP, show hidden files. Upload `index.html`,
`index.html.br`, `index.html.gz` and `OFL.txt` to the web root together, then
apply `.htaccess` last. Preserve any existing host rules. The licence covers
Archivo, Literata and B612 Mono from Fontsource 5.3.1.

Check the live site against the same ZIP. To roll back delivery, restore the
previous `.htaccess` or remove the new one if there was none.

```sh
./tools/delivery.py "$out/homepage.zip" --live
dig +short AAAA josemanosalvas.ch
```

The DNS query should print nothing. Starter has no IPv6.
