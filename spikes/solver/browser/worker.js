// Module Web Worker: the production shape (solve off the UI thread).
import { init, solve } from './core.js';
postMessage(await init());
onmessage = async ({ data }) => postMessage(await solve(data));
