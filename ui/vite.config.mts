import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

const backend = process.env.PB_BACKEND_URL || "http://127.0.0.1:8090"

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // the dashboard could be served from a subpath (/_/ by default)
  base: "./",
  envPrefix: "PB_",
  resolve: { alias: { "@": import.meta.dirname + "/src" } },
  build: { chunkSizeWarningLimit: 1000, reportCompressedSize: false },
  // during development the dashboard is available at http://localhost:5173/
  server: {
    proxy: {
      "/api": { target: backend, ws: true },
      // website previews
      "/assets": { target: backend },
      "/oauth2": { target: backend },
      "/extensions.js": { target: backend, rewrite: (path) => "/_" + path },
    },
  },
})
