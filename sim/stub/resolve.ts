// The resolve hook that register.ts installs.
import type { ResolveHook } from "node:module";

const TEHAS = new URL("./tehas.js", import.meta.url).href;
const IDENTITY = new URL("./identity.js", import.meta.url).href;

export const resolve: ResolveHook = async (specifier, context, next) => {
  if (specifier === "tehas") return { url: TEHAS, shortCircuit: true };
  const found = await next(specifier, context);
  // The stub itself imports the real seam, so its own import is left alone.
  const swap = found.url.endsWith("/dist/driver/identity.js") && context.parentURL !== IDENTITY;
  return swap ? { url: IDENTITY, shortCircuit: true } : found;
};
