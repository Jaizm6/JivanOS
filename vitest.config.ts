import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: {
    __JIVANOS_BUILD_ID__: JSON.stringify('test'),
  },
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
  test: {
    environment: 'happy-dom',
    globals: false,
    testTimeout: 30000,
    include: ['src/__tests__/**/*.test.{ts,tsx}'],
    css: false,
  },
});
