// The web standard APIs the engine has (spec v2 part 1: StarlingMonkey's
// TextEncoder, URL, crypto.subtle), only the ones this driver uses. No DOM,
// no Node. TODO(#3297): use the engine's types if tehas ships them.
declare class TextEncoder {
  encode(input?: string): Uint8Array;
}
declare class TextDecoder {
  decode(input?: Uint8Array): string;
}
