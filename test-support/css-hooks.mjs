// CSS modules and font faces: `styles.foo` is "foo", so tests can find elements by their CSS module class.
export async function load(url, context, nextLoad) {
  if (url.endsWith('.css')) {
    return {
      format: 'module',
      source: 'export default new Proxy({}, { get: (_, key) => (typeof key === "string" ? key : undefined) });',
      shortCircuit: true,
    };
  }
  return nextLoad(url, context);
}
