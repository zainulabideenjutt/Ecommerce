import vinext from "vinext";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [vinext()],
  // Same port as `vinext start` and APP_URL.
  server: { port: 3000, strictPort: true },
  // lucide-react's Icon is shared by server and client components; @vitejs/plugin-rsc
  // asks for it to be excluded from pre-bundling. Icons are imported one file each.
  optimizeDeps: { exclude: ["lucide-react"] },
});
