/** Cho phép `import sql from "./x.sql?raw"` (Vite) trong test. */
declare module "*.sql?raw" {
  const content: string;
  export default content;
}
