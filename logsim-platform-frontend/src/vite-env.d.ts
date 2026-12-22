/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_APP_TITLE: string;
  readonly VITE_PORT: string;
  readonly VITE_OPEN: string;
  readonly VITE_API_BASE_URL: string;
  readonly VITE_ADC_API_BASE_URL?: string;
  readonly VITE_ADC_PROXY_TARGET?: string;
  readonly VITE_ADC_TENANT_ID?: string;
  readonly VITE_PORTAL_BASE_URL?: string;
  readonly VITE_BASE_PATH: string;
  readonly VITE_OUT_DIR: string;
  readonly VITE_SOURCEMAP: string;
  readonly VITE_PROXY_TARGET?: string;
  readonly VITE_DEV: string;
  readonly VITE_PIPELINE_UI_BASE_URL?: string;
  readonly VITE_PIPELINE_DESIGNER_PATH?: string;
  readonly VITE_SIM_VIZ_PIPELINE_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
