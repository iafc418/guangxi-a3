import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const serverUrl = process.env.SERVER_URL || "http://127.0.0.1:8787";
const webPort = Number(process.env.WEB_PORT || 5173);

export default defineConfig({
  plugins: [react()],
  server: {
    port: webPort,
    strictPort: true,
    proxy: {
      "/api": { target: serverUrl, changeOrigin: true },
      "/socket.io": { target: serverUrl, ws: true, changeOrigin: true },
    },
  },
  build: {
    outDir: "dist",
    sourcemap: false,
  },
});
