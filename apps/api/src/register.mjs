// Lets plain Node (type stripping) run the workspace sources, which import each other without file extensions
// (the bundler style used by shared and engine). Usage: node --experimental-strip-types --import ./src/register.mjs src/server.ts
import { register } from 'node:module';

register('./ts-resolve.mjs', import.meta.url);
