import react from '@vitejs/plugin-react'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')

  return {
    // 嵌入门户时的静态资源基础路径（候选 A 路径式 / 候选 B 网关完整地址）由 env 定档，不写死
    base: env.VITE_APP_BASE || '/',
    plugins: [react()],
    server: {
      host: '0.0.0.0',
      port: 5290,
      proxy: {
        '/api': {
          target: env.VITE_DEV_PROXY_TARGET || 'http://127.0.0.1:18090',
          changeOrigin: true,
          secure: false,
        },
      },
    },
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: './src/test/setup.ts',
      css: true,
    },
  }
})
