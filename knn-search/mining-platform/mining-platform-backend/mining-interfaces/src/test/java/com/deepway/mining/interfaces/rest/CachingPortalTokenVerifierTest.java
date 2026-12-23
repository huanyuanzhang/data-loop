package com.deepway.mining.interfaces.rest;

import org.junit.jupiter.api.Test;

import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class CachingPortalTokenVerifierTest {

    /** 计数委托：按 token 固定回 userId，记录穿透次数。 */
    private static class CountingVerifier implements PortalTokenVerifier {
        final AtomicInteger calls = new AtomicInteger();

        @Override
        public String verify(String accessToken) {
            calls.incrementAndGet();
            return "bad".equals(accessToken) ? null : "u" + accessToken;
        }
    }

    @Test
    void cachesVerifiedTokenWithinTtl() {
        CountingVerifier delegate = new CountingVerifier();
        CachingPortalTokenVerifier verifier = new CachingPortalTokenVerifier(delegate, 60);

        assertThat(verifier.verify("t1")).isEqualTo("ut1");
        assertThat(verifier.verify("t1")).isEqualTo("ut1");
        assertThat(delegate.calls.get()).isEqualTo(1);
    }

    @Test
    void invalidTokenIsNotCached() {
        CountingVerifier delegate = new CountingVerifier();
        CachingPortalTokenVerifier verifier = new CachingPortalTokenVerifier(delegate, 60);

        assertThat(verifier.verify("bad")).isNull();
        assertThat(verifier.verify("bad")).isNull();
        assertThat(delegate.calls.get()).isEqualTo(2);
    }

    @Test
    void zeroTtlExpiresImmediately() {
        CountingVerifier delegate = new CountingVerifier();
        CachingPortalTokenVerifier verifier = new CachingPortalTokenVerifier(delegate, 0);

        verifier.verify("t1");
        verifier.verify("t1");
        assertThat(delegate.calls.get()).isEqualTo(2);
    }

    @Test
    void unavailableFromDelegatePropagatesAndIsNotCached() {
        CachingPortalTokenVerifier verifier = new CachingPortalTokenVerifier(
                accessToken -> {
                    throw new PortalTokenVerifier.Unavailable("portal down");
                }, 60);

        assertThatThrownBy(() -> verifier.verify("t1"))
                .isInstanceOf(PortalTokenVerifier.Unavailable.class);
        assertThatThrownBy(() -> verifier.verify("t1"))
                .isInstanceOf(PortalTokenVerifier.Unavailable.class);
    }
}
