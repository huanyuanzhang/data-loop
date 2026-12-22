/**
 * 环境配置
 * 根据 UMI_ENV 和 NODE_ENV 决定接口域名
 *
 * 构建命令：
 *   - dev:   cross-env UMI_ENV=dev max dev
 *   - test:  cross-env UMI_ENV=test max dev
 *   - pre:   cross-env UMI_ENV=pre max build
 *   - prod:  cross-env UMI_ENV=prod max build
 *
 * 部署环境映射：
 *   - dev01        → UMI_ENV=dev  → npm run build:dev
 *   - ali-adc-test → UMI_ENV=test → npm run build:test
 *   - online01     → UMI_ENV=prod → npm run build:prod
 */

export interface EnvConfig {
  /** 接口域名映射：key 为路径前缀，value 为完整域名 */
  apiDomains: Record<string, string>;
  /** 是否启用域名改写（false 时走同域部署） */
  enableDomainRewrite: boolean;
}

const env = process.env.UMI_ENV || 'dev';

/** dev 环境：dev01 部署，直连测试域 */
const devConfig: EnvConfig = {
  apiDomains: {
    '/admin-api/': 'https://adc-gw-test.deepway-inc.com',
    '/web/': 'https://adc-open-test.deepway.com',
    '/open/': 'https://adc-open-test.deepway.com',
  },
  enableDomainRewrite: true,
};

/** test 环境：ali-adc-test 部署，直连测试域 */
const testConfig: EnvConfig = {
  apiDomains: {
    '/admin-api/': 'https://adc-gw-test.deepway-inc.com',
    '/web/': 'https://adc-open-test.deepway.com',
    '/open/': 'https://adc-open-test.deepway.com',
  },
  enableDomainRewrite: true,
};

/** pre 环境：预发布环境域名（如需可配置） */
const preConfig: EnvConfig = {
  apiDomains: {
    '/admin-api/': 'https://adc-gw-pre.deepway-inc.com',
    '/web/': 'https://adc-open-pre.deepway.com',
    '/open/': 'https://adc-open-pre.deepway.com',
  },
  enableDomainRewrite: true,
};

/** prod 环境：online01 部署，生产环境域名 */
const prodConfig: EnvConfig = {
  apiDomains: {
    '/admin-api/': 'https://adc-gw.deepway-inc.com',
    '/web/': 'https://adc-open.deepway.com',
    '/open/': 'https://adc-open.deepway.com',
  },
  enableDomainRewrite: true,
};

const envMap: Record<string, EnvConfig> = {
  dev: devConfig,
  test: testConfig,
  pre: preConfig,
  prod: prodConfig,
};

export const currentEnvConfig: EnvConfig = envMap[env] ?? devConfig;

/** 导出供 request 拦截器使用的域名映射 */
export const API_DOMAINS = currentEnvConfig.apiDomains;
export const ENABLE_DOMAIN_REWRITE = currentEnvConfig.enableDomainRewrite;
