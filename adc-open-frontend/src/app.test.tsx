import { describe, expect, it, vi } from 'vitest';

// Mock heavy dependencies before importing app
vi.mock('@umijs/max', () => ({
  Link: ({ children }: any) => children,
}));

vi.mock('@/components', () => ({
  ErrorBoundary: ({ children }: any) => children,
  Footer: () => null,
  LangDropdown: () => null,
  OfflineBanner: () => null,
}));

vi.mock('./requestErrorConfig', () => ({
  errorConfig: {},
}));

vi.mock('../config/defaultSettings', () => ({
  default: { navTheme: 'light' },
}));

describe('app getInitialState', () => {
  it('should return default settings without auth flow', async () => {
    const { getInitialState } = await import('./app');

    const state = await getInitialState();

    expect(state).toEqual({ settings: { navTheme: 'light' } });
  });
});