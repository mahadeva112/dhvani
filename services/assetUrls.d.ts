/** A file Vite copies into the build, imported as its URL (`import url from './x.wasm?url'`). */
declare module '*?url' {
  const url: string;
  export default url;
}

/** A script Vite bundles on its own (an AudioWorklet), imported as its URL. */
declare module '*?worker&url' {
  const url: string;
  export default url;
}
