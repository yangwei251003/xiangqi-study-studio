import {proveShortMate} from "./mate-proof";
self.onmessage=({data})=>{
  self.postMessage(proveShortMate(data.root,data.history,data.ms) || null);
};
