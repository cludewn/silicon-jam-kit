// The same JSON files live two levels above src/core and dist/core.
declare module "*.schema.json" {
  const schema: object;
  export default schema;
}
