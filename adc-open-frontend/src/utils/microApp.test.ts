import { afterEach, describe, expect, it } from 'vitest';
import {
  getWujieAccessToken,
  isWujieEmbedded,
  shouldUseEmbeddedOpenPlatformAdminLayout,
} from './microApp';

const runtime = globalThis as typeof globalThis & {
  __POWERED_BY_WUJIE__?: boolean;
  $wujie?: { props?: Record<string, unknown> };
};

afterEach(() => {
  delete runtime.__POWERED_BY_WUJIE__;
  delete runtime.$wujie;
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe('micro app runtime helpers', () => {
  it('detects the embedded open platform admin route from Wujie props', () => {
    runtime.$wujie = {
      props: { embedded: true, innerPath: '/open-platform-admin/apps' },
    };

    expect(isWujieEmbedded()).toBe(true);
    expect(shouldUseEmbeddedOpenPlatformAdminLayout()).toBe(true);
  });

  it('does not hide the layout for a non-open-platform-admin embedded route', () => {
    runtime.$wujie = {
      props: { embedded: true, innerPath: '/sign' },
    };

    expect(shouldUseEmbeddedOpenPlatformAdminLayout()).toBe(false);
  });

  it('prefers the Wujie token and falls back to browser storage', () => {
    window.localStorage.setItem('ACCESS_TOKEN', 'local-token');
    window.sessionStorage.setItem('ACCESS_TOKEN', 'session-token');
    expect(getWujieAccessToken()).toBe('local-token');

    runtime.$wujie = { props: { token: 'wujie-token' } };
    expect(getWujieAccessToken()).toBe('wujie-token');
  });
});
