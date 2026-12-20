import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Varsayılan çıktı çok dosyalıdır (modeller ayrı yüklenir, ilk açılış hızlı).
// Tek taşınabilir HTML için: SINGLE=1 npm run build
export default defineConfig(() => {
  const single = process.env.SINGLE === "1";
  return {
    assetsInclude: ["**/*.glb"],
    plugins: [react(), tailwindcss(), ...(single ? [viteSingleFile()] : [])],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "src"),
      },
    },
    build: {
      assetsInlineLimit: single ? 100000000 : 4096,
      chunkSizeWarningLimit: 6000,
      // Çok dosyalı çıktı: three ve react ayrı, uzun süreli önbelleklenebilir paketler.
      // Oyun motoru App.tsx içinde dinamik import ile ayrı pakete bölünür.
      rollupOptions: single ? undefined : {
        output: {
          manualChunks(id: string) {
            if (id.includes('node_modules/three')) return 'three';
            if (id.includes('node_modules/react') || id.includes('node_modules/scheduler')) return 'react';
            return undefined;
          },
        },
      },
    },
  };
});
