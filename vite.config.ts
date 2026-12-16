import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// 基准和库都用 Vite 生产构建，计时范围只含访存循环。
export default defineConfig(({ mode }) => {
  const bench = mode === 'bench'
  return {
    plugins: [vue()],
    build: {
      outDir: bench ? 'dist/bench' : 'dist',
      lib: {
        entry: bench ? 'bench/bus.ts' : 'src/index.ts',
        formats: ['es'],
        fileName: bench ? 'bus' : 'foundation',
      },
    },
  }
})
