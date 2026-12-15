// Worker entry. Wraps OpenNext's generated worker with edge probe
// short-circuiting and anonymous public HTML caching via caches.default.
import handler from "./.open-next/worker.js";
import { wrapWorkerHandler } from "./worker-edge-guard.mjs";

export default wrapWorkerHandler(handler);
