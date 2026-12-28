import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: './',
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 600,
    modulePreload: {
      polyfill: false,
      resolveDependencies: (_file, deps) =>
        deps.filter(
          (d) =>
            !d.includes('MapModal') &&
            !d.includes('GuidebookModal') &&
            !d.includes('KeyboardHelpModal') &&
            !d.includes('postfx-vendor') &&
            !d.includes('PostcardRenderer'),
        ),
    },
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replaceAll('\\', '/');
          if (
            normalized.includes('/node_modules/n8ao/') ||
            normalized.includes('/node_modules/postprocessing/') ||
            normalized.includes('/node_modules/three/examples/jsm/postprocessing/') ||
            normalized.includes('/node_modules/three/examples/jsm/shaders/')
          ) {
            return 'postfx-vendor';
          }
          if (normalized.includes('/node_modules/three/')) {
            return 'three-vendor';
          }
          if (normalized.includes('/node_modules/lucide-react/')) {
            return 'icons-vendor';
          }
          if (
            normalized.endsWith('/src/world/sound.ts') ||
            normalized.endsWith('/src/world/ambientZones.ts')
          ) {
            return 'world-audio';
          }
          if (
            normalized.endsWith('/src/world/landmarks.ts') ||
            normalized.endsWith('/src/world/heroDistricts.ts') ||
            normalized.endsWith('/src/world/oldPort.ts') ||
            normalized.endsWith('/src/world/montrealShops.ts') ||
            normalized.endsWith('/src/world/lachineCanal.ts') ||
            normalized.endsWith('/src/world/textures.ts') ||
            normalized.includes('/src/world/facades/') ||
            normalized.endsWith('/src/world/realisticTrees.ts')
          ) {
            return 'world-landmarks';
          }
          if (
            normalized.endsWith('/src/world/montrealSoul.ts') ||
            normalized.endsWith('/src/world/humanModels.ts') ||
            normalized.endsWith('/src/world/dogModels.ts') ||
            normalized.endsWith('/src/world/npcBixiCyclists.ts') ||
            normalized.endsWith('/src/world/bixiBike.ts') ||
            normalized.includes('/src/world/external/') ||
            normalized.includes('/src/world/wildlife/') ||
            normalized.includes('/src/world/people/')
          ) {
            return 'world-life';
          }
        },
      },
    },
  },
  test: {
    environment: 'node',
    globals: true,
  },
});
