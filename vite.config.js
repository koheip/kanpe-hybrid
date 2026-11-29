import { defineConfig } from "vite";

// base "./" makes the build work on GitHub Pages project sites (/repo-name/) and on Vercel.
export default defineConfig({
  base: "./",
  build: { target: "es2022" }
});
