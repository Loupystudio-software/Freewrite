// Vite "?url" imports give the URL of the bundled file.
declare module "*?url" {
  const src: string;
  export default src;
}
