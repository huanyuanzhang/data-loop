import { defineConfig } from 'vitest/config'

// 纯逻辑单测配置（GT 真值标注 M0 引入，§7.1）：
// - environment=node：仅测纯 TS 类/函数/store slice，不引入 jsdom/testing-library（避免膨胀）
// - 复用 vite.config.ts 的 '@' alias；渲染/集成层（three/WebGL/DOM）走手动验收，不在单测范围
// - 独立于 app build（vitest 单独运行，不影响 vite build）
export default defineConfig({
  resolve: {
    alias: {
      '@': new URL('./src', import.meta.url).pathname,
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
