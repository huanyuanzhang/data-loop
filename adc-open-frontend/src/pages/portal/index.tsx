import {
  ApiOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  KeyOutlined,
  SafetyCertificateOutlined,
  SendOutlined,
} from '@ant-design/icons';
import React from 'react';

const FEATURES = [
  { label: 'HMAC-SHA256 签名' },
  { label: 'Nonce 防重放' },
  { label: '服务组授权' },
  { label: '租户隔离透传' },
];

const CODE_STYLE = {
  background: '#f2f3f5',
  fontFamily: 'monospace',
  fontSize: 13,
  color: '#d4380d',
};

const PORTAL_DOMAIN =
  process.env.UMI_ENV === 'prod'
    ? 'https://adc-open.deepway.com'
    : 'https://adc-open-test.deepway.com';

const STEPS = [
  {
    title: '申请应用',
    desc: (
      <span>
        由管理员在管理后台创建应用，系统自动生成 <code className="rounded px-1" style={CODE_STYLE}>appKey</code> 与{' '}
        <code className="rounded px-1" style={CODE_STYLE}>appSecret</code>，完整密钥仅展示一次。
      </span>
    ),
  },
  {
    title: '获取授权',
    desc: '管理员将包含目标 API 的服务组授予应用，需要租户数据的还需授予对应租户权限。',
  },
  {
    title: '构造签名',
    desc: (
      <span>
        按下方签名规范计算 <code className="rounded px-1" style={CODE_STYLE}>X-Signature</code>，随请求携带四个签名头。
      </span>
    ),
  },
  {
    title: '发起调用',
    desc: (
      <span>
        请求 <code className="rounded px-1" style={CODE_STYLE}>https://{'{host}'}/open{'{API路径}'}</code>，校验租户的 API 需额外携带{' '}
        <code className="rounded px-1" style={CODE_STYLE}>X-Tenant-Id</code> 头。
      </span>
    ),
  },
];

export default function PortalHome() {
  return (
    <div>
      {/* Hero */}
      <section
        className="text-center"
        style={{
          background: 'linear-gradient(135deg, #1d39c4 0%, #2f54eb 55%, #597ef7 100%)',
          color: '#fff',
          padding: '72px 40px 64px',
        }}
      >
        <h1 className="text-4xl font-bold" style={{ letterSpacing: 1 }}>
          ADC 开放平台
        </h1>
        <p
          className="mx-auto mt-4 text-base"
          style={{
            maxWidth: 640,
            opacity: 0.85,
          }}
        >
          统一的外部 API 入口：HMAC-SHA256 签名认证、基于服务组的 API
          授权、租户级数据隔离，一次接入即可安全调用全部已发布能力。
        </p>
        <div
          className="mt-7 flex flex-wrap justify-center gap-3"
        >
          {FEATURES.map((feature) => (
            <span
              key={feature.label}
              className="text-sm"
              style={{
                background: 'rgba(255,255,255,.15)',
                border: '1px solid rgba(255,255,255,.3)',
                padding: '6px 16px',
                borderRadius: 20,
              }}
            >
              {feature.label}
            </span>
          ))}
        </div>
      </section>

      {/* 接入指南 */}
      <div
        className="mx-auto"
        style={{
          maxWidth: 1080,
          padding: '48px 24px 80px',
        }}
      >
        <section>
          <h2
            className="mb-2 flex items-center gap-2.5 text-2xl font-bold"
            style={{ color: '#1f2329' }}
          >
            <span
              className="inline-block rounded-sm"
              style={{
                width: 4,
                height: 20,
                background: '#2f54eb',
              }}
            />
            接入指南
          </h2>
          <p className="mb-5 text-sm" style={{ color: '#646a73' }}>
            从申请应用到成功调用，共 4 步。
          </p>
          <div
            className="grid gap-4"
            style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}
          >
            {STEPS.map((step, index) => (
              <div
                key={step.title}
                className="rounded-xl bg-white"
                style={{
                  border: '1px solid #e5e6eb',
                  padding: 20,
                }}
              >
                <div
                  className="mb-3 flex items-center justify-center text-sm font-bold"
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: '50%',
                    background: '#f0f5ff',
                    color: '#2f54eb',
                  }}
                >
                  {index + 1}
                </div>
                <h3
                  className="mb-1.5 text-base font-semibold"
                  style={{ color: '#1f2329' }}
                >
                  {step.title}
                </h3>
                <p className="text-sm leading-relaxed" style={{ color: '#646a73' }}>
                  {step.desc}
                </p>
              </div>
            ))}
          </div>

          <div
            className="mt-6 flex gap-2.5 rounded-lg px-5 py-4 text-sm"
            style={{
              background: '#e6f7ff',
              border: '1px solid #91d5ff',
              color: '#003a8c',
            }}
          >
            <span>ℹ️</span>
            <div>
              调用地址 ={' '}
              <code
                className="rounded px-1"
                style={{
                  background: '#f2f3f5',
                  fontFamily: 'monospace',
                  color: '#d4380d',
                }}
              >
                {PORTAL_DOMAIN}
              </code>{' '}
              +{' '}
              <code
                className="rounded px-1"
                style={{ background: '#f2f3f5', fontFamily: 'monospace', color: '#d4380d' }}
              >
                /open
              </code>{' '}
              + API 目录中的路径。例如目录中的{' '}
              <code
                className="rounded px-1"
                style={{ background: '#f2f3f5', fontFamily: 'monospace', color: '#d4380d' }}
              >
                /order/list
              </code>
              ，实际调用{' '}
              <code
                className="rounded px-1"
                style={{ background: '#f2f3f5', fontFamily: 'monospace', color: '#d4380d' }}
              >
                /open/order/list
              </code>
              。
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
