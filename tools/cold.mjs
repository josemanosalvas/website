import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';

// Hold a real compressed document at the byte boundary. Chrome must paint the
// greeting and footer without any help from the rest of the response.
function observe() {
  window.shifts = [];
  new PerformanceObserver(list => {
    for (const entry of list.getEntries()) {
      if (!entry.hadRecentInput) shifts.push([entry.value, ...entry.sources.map(s => s.node?.nodeName)]);
    }
  }).observe({ type: 'layout-shift', buffered: true });
}

async function layout(complete) {
  const until = performance.now() + 15000;
  const ready = () => complete ? document.querySelector('.stage.draggable') :
    document.querySelector('.hello') && performance.getEntriesByName('first-contentful-paint').length;
  while (!ready()) {
    if (performance.now() > until) throw Error(complete ? 'Renderer failed to start' : 'No greeting paint in 16 KiB');
    await new Promise(resolve => setTimeout(resolve, 16));
  }
  await document.fonts.ready;
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const boxes = ['.signature', '.elsewhere a', '.ink', '.name', '.role', '.hello'].map(key => {
    const element = document.querySelector(key);
    const { x, y, width, height } = element.getBoundingClientRect();
    if (!width || !height || !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) {
      throw Error(key + ' missing ' + (complete ? 'after startup' : 'at first paint'));
    }
    return [x, y, width, height];
  });
  return { boxes, shifts, paint: performance.getEntriesByName('first-contentful-paint')[0].startTime,
    fonts: [...document.fonts].filter(face => face.status === 'loaded').length };
}

export async function coldStart(folder, scenes, open) {
  for (const [extension, encoding] of [['br', 'br'], ['gz', 'gzip']]) {
    const data = readFileSync(join(folder, 'index.html.' + extension));
    for (const scene of scenes) {
      let response, first, requests = 0;
      const server = createServer((req, res) => {
        requests++;
        if (req.url !== '/' || response) return res.writeHead(404).end();
        response = res;
        res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Encoding': encoding,
          'Content-Length': data.length, 'Cache-Control': 'no-store' });
        res.write(data.subarray(0, 16384));
      });
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      try {
        const tab = await open('http://127.0.0.1:' + server.address().port + '/', {
          ...scene, instrument: observe,
          async beforeLoad(run) {
            first = await run(layout, false);
            assert.equal(first.fonts, 3);
            response.end(data.subarray(16384));
          },
        });
        const final = await tab.run(layout, true);
        assert.deepEqual(final.boxes, first.boxes);
        assert.deepEqual(final.shifts, []);
        assert.equal(final.fonts, 5);
        assert.equal(requests, 1);
        assert.deepEqual([...tab.problems], []);
        console.log(scene.view.width, encoding, 'first paint at', Math.round(first.paint), 'ms within 16 KiB, no layout shifts');
        await tab.close();
      } finally {
        server.close();
        server.closeAllConnections();
      }
    }
  }
}
