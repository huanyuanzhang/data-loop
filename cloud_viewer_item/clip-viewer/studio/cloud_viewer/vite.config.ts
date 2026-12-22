import { defineConfig } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      '@': new URL('./src', import.meta.url).pathname,
    },
  },
  server: {
    host: true,
    port: 5182,
    // wujie 宿主跨域拉取入口页与静态资源
    cors: true,
    // 所有 /admin-api 请求走测试环境网关：主应用嵌入态下请求会携带宿主 Authorization token，
    // 本地 Java 后端的 TokenAuthenticationFilter 会尝试经 Feign 调用 adc-portal 服务校验该 token，
    // 而本地环境无 adc-portal 实例（UnknownHostException），统一兜底为 500「系统异常」；
    // 测试环境后端具备完整服务链路，可正常校验宿主 token，故本地开发改为直连测试网关。
    // 注意：本地目录数据源（/data2/...）在测试环境后端不可见，仅 bos:/ 路径数据源可用。
    proxy: {
    
      // viz 接口临时走本地 adc-data-management 后端：自定义标定覆盖（/clips/index 的
      // calibOverride）仅在本地后端存在，测试网关会忽略该字段。后端部署测试环境后删除本条。
      // 端口 8081：8080 被本地 adc-data-mining 占用。
      // 注意：仅独立模式（直开 localhost:5182）可用；wujie 嵌入态宿主 token 本地校验会 500。
      // '/admin-api/data/viz': {
      //   target: 'http://localhost:8080',
      //   changeOrigin: true,
      // },
      '/admin-api': {
        target: 'https://adc-gw-test.deepway-inc.com',
        changeOrigin: true,
        secure: false,
      },
    },
  },
})
