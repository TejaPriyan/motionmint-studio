import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// WebCodecs (used for MP4 export) only exists in secure contexts, and
// http://localhost counts as one, so `npm run dev` / `npm run preview` work as-is.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, host: 'localhost' },
  preview: { port: 4173, host: 'localhost' },
  build: { target: 'es2022', sourcemap: false, chunkSizeWarningLimit: 900 },
});
