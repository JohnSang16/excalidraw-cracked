// Serverless share links: the whole scene, gzipped, in the URL hash.
// ponytail: links grow with the drawing (images make them huge); a real
// backend (excalidraw-json or similar) is the upgrade path if that bites.
const b64 = (u8: Uint8Array) => {
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) {
    s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  }
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const unb64 = (s: string) =>
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
    c.charCodeAt(0),
  );
const pipe = async (data: Uint8Array, stream: CompressionStream | DecompressionStream) =>
  new Uint8Array(
    await new Response(new Blob([data as BlobPart]).stream().pipeThrough(stream)).arrayBuffer(),
  );

export const SHARE_HASH = /^#share=([A-Za-z0-9_-]+)$/;

export const encodeShareLink = async (json: string) => {
  const url = new URL(window.location.href);
  url.hash = `share=${b64(
    await pipe(new TextEncoder().encode(json), new CompressionStream("gzip")),
  )}`;
  return url.toString();
};

export const decodeShareHash = async (hash: string) => {
  const m = hash.match(SHARE_HASH);
  if (!m) {
    return null;
  }
  return JSON.parse(
    new TextDecoder().decode(
      await pipe(unb64(m[1]), new DecompressionStream("gzip")),
    ),
  );
};
