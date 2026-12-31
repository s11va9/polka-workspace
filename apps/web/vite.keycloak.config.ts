import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: "./",
  publicDir: false,
  plugins: [react()],
  build: {
    outDir: "dist-keycloak",
    rollupOptions: {
      input: "src/app/keycloak-login.tsx",
      output: {
        entryFileNames: "login.js",
        assetFileNames: (asset) =>
          asset.names.some((name) => name.endsWith(".css")) ? "login.css" : "[name]-[hash][extname]",
      },
    },
  },
});
