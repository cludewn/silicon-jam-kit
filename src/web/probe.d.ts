// The installed CLI writes this file in the temporary build root.
declare module "*probe.json" {
  const probe: {
    base: string;
    pages: ReturnType<typeof import("../core/probe.js").parseProbe>;
  };
  export default probe;
}
