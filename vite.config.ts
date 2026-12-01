import vinext from "vinext";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [vinext()],
  // Same port as `vinext start` and APP_URL.
  server: { port: 3000, strictPort: true },
});
