import { runtimeConfigFromEnvironment } from "./src/runtime-config.js";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
export default defineConfig({
  define: { __POLKA_CONCEPT__: process.env.VITE_DISABLE_CONCEPT !== "1" },
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "polka-runtime-config",
      configureServer(server) {
        server.middlewares.use("/polka-config.json", (_request, response) => {
          response.setHeader("Content-Type", "application/json");
          response.setHeader("Cache-Control", "no-store");
          response.end(JSON.stringify(runtimeConfigFromEnvironment(process.env)));
        });
      },
    },
  ],
  server: { host: "0.0.0.0", port: 4173, strictPort: true },
  preview: { host: "0.0.0.0", port: 4173, strictPort: true },
});
