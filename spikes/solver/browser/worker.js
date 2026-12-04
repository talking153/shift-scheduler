// Module Web Worker: the production shape (solve off the UI thread).
import { init, solve } from './core.js';
postMessage(await init(new URL(self.location.href).searchParams.get('solver') || 'highs'));
onmessage = async ({ data }) => postMessage(await solve(data));
