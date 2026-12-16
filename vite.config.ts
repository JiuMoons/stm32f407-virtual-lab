import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// 基准和网页都用 Vite 生产构建，计时范围只含访存循环。
export default defineConfig(({ mode }) => {
  const bench = mode === 'bench'
  return {
    base: './',
    plugins: [vue()],
    build: {
      outDir: bench ? 'dist/bench' : 'dist',
      lib: bench
        ? {
            entry: 'bench/bus.ts',
            formats: ['es'],
            fileName: 'bus',
          }
        : false,
    },
  }
})
