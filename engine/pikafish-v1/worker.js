/* Pikafish browser UCI worker. The generated Emscripten module reuses this
 * script URL for its pthread workers through mainScriptUrlOrBlob.
 *
 * init: { type: 'init', jsUrl, wasmUrl, netUrl }
 *   Fetches the NNUE net first (progress messages carry loaded/total bytes),
 *   writes it into the module's in-memory filesystem as /pikafish.nnue, then
 *   builds the engine, whose default EvalFile resolves to that path.
 * command: { type: 'command', command } — one UCI line. */

let command = null;

// Studio modification: stream immutable chunks into one verified network buffer.
async function fetchNet(url) {
  const size = 50706378, chunkSize = 4 * 1024 * 1024;
  const expected = '7d13d73569a9b571ba0eb20cf1596247bc2a42738967e61afef6482b231e900e';
  const data = new Uint8Array(size);
  const mirror = 'https://raw.githubusercontent.com/yangwei251003/xiangqi-study-studio/08e0c80a9d0bc92ccc385940f11f9c21869210fe/public/engine/pikafish-v1/weights/';
  const received = new Array(Math.ceil(size / chunkSize)).fill(0);
  let next = 0, lastReport = 0;
  function report(force = false) {
    const now = performance.now();
    if (force || now - lastReport >= 500) {
      lastReport = now;
      self.postMessage({type:'net-progress', loaded:received.reduce((sum, n) => sum + n, 0), total:size});
    }
  }
  async function fetchPart(i) {
    const name = 'part-' + i + '.bin', primary = new URL(name,url);
    const length = Math.min(chunkSize,size-i*chunkSize);
    for (let attempt = 0; attempt < 3; attempt++) {
      const controller = new AbortController();
      let timer;
      const watch = () => {
        clearTimeout(timer);
        timer = setTimeout(() => controller.abort(), 28000);
      };
      try {
        watch();
        const target = attempt === 1 ? new URL(name,mirror) : primary;
        const response = await fetch(target, {signal:controller.signal, cache:attempt === 2 ? 'reload' : 'default', credentials:'omit'});
        if (!response.ok || !response.body) throw Error('分片响应异常 ' + response.status);
        const reader = response.body.getReader();
        let filled = 0;
        for (;;) {
          const {done,value} = await reader.read();
          if (done) break;
          watch();
          if (filled + value.length > length) throw Error('分片超出预期长度');
          data.set(value,i*chunkSize+filled); filled += value.length;
          received[i] = filled; report();
        }
        if (filled !== length) throw Error('分片下载不完整');
        if (attempt === 1 && self.caches) {
          try {
            const cache = await caches.open('yiyan-studio-v1');
            await cache.put(primary,new Response(data.slice(i*chunkSize,i*chunkSize+length),{headers:{'Content-Type':'application/octet-stream'}}));
          } catch { /* A full local cache must not prevent play. */ }
        }
        report(true);return;
      } catch(error) {
        controller.abort();received[i] = 0;
        if (attempt === 2) throw error;
        report(true);
      } finally { clearTimeout(timer); }
    }
  }
  async function fetchParts() {
    while (next < received.length) await fetchPart(next++);
  }
  await Promise.all([fetchParts(),fetchParts(),fetchParts()]);
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)), b=>b.toString(16).padStart(2,'0')).join('');
  if (digest !== expected) throw Error('NNUE 权重校验失败');
  return data;
}

self.addEventListener('message', async (event) => {
  const message = event.data;
  if (message?.type === 'init') {
    try {
      const net = await fetchNet(message.netUrl);
      importScripts(message.jsUrl);
      const factory = self.Pikafish;
      if (typeof factory !== 'function') {
        throw new Error('Pikafish factory missing after script load');
      }
      const module = await factory({
        locateFile: (file) => (file.endsWith('.wasm') ? message.wasmUrl : file),
        mainScriptUrlOrBlob: message.jsUrl,
        print: (line) => self.postMessage({ type: 'line', line: String(line) }),
        printErr: (line) => self.postMessage({ type: 'stderr', line: String(line) }),
      });
      // Weight integrity is checked before initialization.
      module.FS.writeFile('/pikafish.nnue', net);
      self.postMessage({ type: 'net-written', bytes: net.byteLength });
      const initialize = module.cwrap('pikafish_initialize', null, []);
      command = module.cwrap('pikafish_command', null, ['string']);
      initialize();
      self.postMessage({ type: 'ready' });
    } catch (error) {
      self.postMessage({
        type: 'error',
        error: error instanceof Error ? error.message : String(error),
      });
    }
    return;
  }

  if (message?.type === 'command' && typeof message.command === 'string') {
    if (!command) {
      self.postMessage({ type: 'error', error: 'Pikafish worker is not ready' });
      return;
    }
    command(message.command);
  }
});
