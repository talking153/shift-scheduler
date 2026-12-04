// The only module that imports `highs` (AD-15). Imported by the solver worker and the Node fallback only.
import highsLoader from 'highs';

export async function loadHighs(locateFile?: (file: string) => string) {
  return highsLoader(locateFile ? { locateFile } : {});
}
