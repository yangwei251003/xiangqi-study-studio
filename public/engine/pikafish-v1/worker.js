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
  let next = 0, loaded = 0;
  async function fetchParts() {
    while (next * chunkSize < size) {
      const i = next++;
      const response = await fetch(new URL('part-' + i + '.bin', url));
      if (!response.ok) throw Error('网络分片载入失败 ' + response.status);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length !== Math.min(chunkSize, size - i * chunkSize)) throw Error('网络分片长度异常');
      data.set(bytes, i * chunkSize); loaded += bytes.length;
      self.postMessage({type:'net-progress',loaded,total:size});
    }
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
