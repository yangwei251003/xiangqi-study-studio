/* Classic worker wrapping the GPL-3.0 Fairy-Stockfish WebAssembly build. */
let engine;
async function boot() {
  importScripts("./vendor/stockfish.js");
  const base = new URL("./vendor/", self.location.href);
  engine = await Stockfish({
    mainScriptUrlOrBlob: new URL("stockfish.js", base).href,
    locateFile: (name) => new URL(name, base).href,
  });
  engine.addMessageListener((line) => self.postMessage(String(line)));
  engine.postMessage("uci");
}
const ready = boot().catch((error) =>
  self.postMessage("engineerror " + error.message),
);
self.onmessage = (event) => ready.then(() => engine?.postMessage(event.data));
