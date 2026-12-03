/** A file Vite copies into the build, imported as its URL (`import url from './x.wasm?url'`). */
declare module '*?url' {
  const url: string;
  export default url;
}
