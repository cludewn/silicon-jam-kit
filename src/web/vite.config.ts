import { reactRouter } from "@react-router/dev/vite";
import { defineConfig } from "vite";
import probe from "./probe.json" with { type: "json" };

export default defineConfig({
  base: probe.base,
  plugins: [reactRouter()],
  publicDir: false,
  envDir: false,
});
