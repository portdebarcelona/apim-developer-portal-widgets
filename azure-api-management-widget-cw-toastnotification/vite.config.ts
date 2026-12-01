import {defineConfig} from 'vite';
import vue from '@vitejs/plugin-vue';
export default defineConfig({
  plugins: [vue()], base: './', publicDir: 'static', resolve: {dedupe: ['vue']},
  server: {host: '127.0.0.1', port: 3005, strictPort: true},
  preview: {host: '127.0.0.1', port: 3175, strictPort: true, cors: true},
  build: {outDir: 'dist', emptyOutDir: true, rollupOptions: {input: {index: 'index.html', editor: 'editor.html'}}},
});
