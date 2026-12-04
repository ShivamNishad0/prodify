import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react()],

  resolve: {
    alias: {
      "@shared": path.resolve(__dirname, "../old-vite-app/src"),
      react: path.resolve(__dirname, "node_modules/react"),
      "react-dom": path.resolve(__dirname, "node_modules/react-dom"),
      "react-router-dom": path.resolve(__dirname, "node_modules/react-router-dom"),
      "react-icons": path.resolve(__dirname, "node_modules/react-icons"),
      "keycloak-js": path.resolve(__dirname, "node_modules/keycloak-js"),
      axios: path.resolve(__dirname, "node_modules/axios"),
    },
    dedupe: ["react", "react-dom"],
  },

  server: {
    fs: {
      allow: [".."],
    },
  },

  optimizeDeps: {
    include: ["react", "react-dom", "react-router-dom", "axios", "react-icons"],
  },
});
