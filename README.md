# josemanosalvas.ch

The source of [josemanosalvas.ch](https://josemanosalvas.ch). The site is one file,
`index.html`, with its styles, script, fonts and pictures inside, so a visit is one request.

`tools/build.py` builds it from `src/`. `index.html` is committed: it goes on the server.

## Build

You need [uv](https://docs.astral.sh/uv/) and Node. The first run fetches the tools pinned in
`tools/build.py`.

```sh
./tools/build.py
```

Edit `src/`, never `index.html`, and commit both together. To see the page, open `index.html`:
`src/` does not run on its own.

## Fonts

`src/fonts/` holds Latin files, renamed, from version 5.3.1 of the npm packages
`@fontsource-variable/archivo`, `@fontsource-variable/literata` and `@fontsource/b612-mono`.

The page embeds five cuts of them, each with only the characters the build finds for it in
`src/page.html` and `src/greetings.json`.

Safari on iOS did not load earlier cuts, and nothing here can test it. So `FACES` in
`tools/build.py` records each cut an iPhone has loaded, and the build stops when one comes out
different, as when text changes a font's characters. Its message gives the new values. Before
uploading, I look at the page built with them in Safari on my iPhone.

## Check

`tools/frames.mjs` compares your build with a commit's page, frame by frame.

```sh
./tools/frames.mjs          # against the last commit, so run it before you commit
./tools/frames.mjs main     # against another commit
```

It sees one Chrome on one machine, with WebGL drawn in software. It does not see Safari,
Firefox, a real graphics card, another system's emoji, the flag drawn without its emoji, the
animal without its picture, a touch, a page without JavaScript, a display not at 60 Hz, a
resized window, a window too short for the flag, a tab opened in the background, or a lost
WebGL context. Without WebGL a few pixels may differ. After a change that could show there,
look for yourself.

## The greetings

The build checks the shape of `src/greetings.json`, the heading's two greetings. What neither
it nor the key names say:

- `nudge` moves each letter sideways, in em. Nothing checks that the third letter lands in the
  same place in every word.
- `slant` is the first letter's italic stand-in: `H` for both words, because Literata's italic
  `S` is a fifth narrower than Archivo's.
- `fly` is the flag's height in em.
- `rects` draws the flag where the flag emoji has no colour, as on Windows. Each is
  `[x, y, width, height, colour]`; the first is the whole flag.
- With `poses`, the animal is that many pictures side by side in `src/shepherd.avif`, and
  `mark` only if the browser cannot decode them. `act` lists `[frame, pose]`: the pose
  shown from that frame on, in the frames of `src/timeline.js`.
- `paint`, `glow` and the classes beside each glyph are names from `src/page.css`. `i` and `m`
  also decide a glyph's font.
- The first word is also written in `src/page.html`: see the comment there.
- Nothing checks that a new word fits the window. `--hello` in `src/page.css` sets its size.

The header of `art/shepherd.html` says how `src/shepherd.avif` was made.

## Deploy

The site is on Infomaniak's Starter hosting. I upload `index.html` and `OFL.txt` to the web
root by hand. Starter has no IPv6: with an AAAA record on the domain the certificate may not be
issued.

```sh
./tools/build.py --check && git status --short          # before upload: git status prints nothing
curl -s https://josemanosalvas.ch/ | cmp - index.html   # after upload: prints nothing
dig +short AAAA josemanosalvas.ch                       # prints nothing
```

## Licence

The fonts are under the SIL Open Font License 1.1, so `OFL.txt` travels with the page.
