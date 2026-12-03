import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'

// 前端测试从零起步（P2-14）：vitest + jsdom，复用 vite 的 @ 别名与 vue 插件。
// 测试文件与源码同目录存放（*.test.ts / *.test.vue），npm run test 跑全部。
export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.{test,spec}.?(c|m)[jt]s?(x)']
  }
})
