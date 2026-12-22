import type { ConfigEnv, UserConfig } from 'vite';
import { loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default ({ mode }: ConfigEnv): UserConfig => {
  const env = loadEnv(mode, process.cwd());
  const apiBaseUrl = env.VITE_API_BASE_URL || '/api';
  const proxyTarget = env.VITE_PROXY_TARGET;
  const adcApiBaseUrl = env.VITE_ADC_API_BASE_URL || '/admin-api';
  const adcProxyTarget = env.VITE_ADC_PROXY_TARGET;

  const proxy: Record<string, { target: string; changeOrigin: boolean }> = {};
  if (proxyTarget && apiBaseUrl.startsWith('/')) {
    proxy[apiBaseUrl] = { target: proxyTarget, changeOrigin: true };
  }
  if (adcProxyTarget && adcApiBaseUrl.startsWith('/')) {
    proxy[adcApiBaseUrl] = { target: adcProxyTarget, changeOrigin: true };
  }

  return {
    base: env.VITE_BASE_PATH || '/',
    plugins: [react()],
    server: {
      host: '0.0.0.0',
      port: Number(env.VITE_PORT) || 5180,
      strictPort: true,
      open: env.VITE_OPEN === 'true',
      proxy: Object.keys(proxy).length ? proxy : undefined,
    },
    build: {
      outDir: env.VITE_OUT_DIR || 'dist',
      sourcemap: env.VITE_SOURCEMAP === 'true' ? 'inline' : false,
    },
  };
};
