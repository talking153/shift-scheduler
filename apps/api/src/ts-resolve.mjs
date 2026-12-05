// Resolve hook: a relative import without an extension ("./schemas") resolves to the .ts file next to it.
export async function resolve(specifier, context, nextResolve) {
  if (/^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier)) {
    try { return await nextResolve(`${specifier}.ts`, context); } catch { /* fall through to the default */ }
  }
  return nextResolve(specifier, context);
}
