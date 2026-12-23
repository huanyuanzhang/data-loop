package com.deepway.mining.infrastructure.crypto;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class SecretCipherTest {

    @Test
    void encryptsAndDecryptsRoundTrip() {
        SecretCipher cipher = new SecretCipher("test-master-secret-key");
        String sealed = cipher.encrypt("my-bos-secret-123");
        assertThat(sealed).startsWith("v1:");
        assertThat(sealed).doesNotContain("my-bos-secret-123");
        assertThat(cipher.decrypt(sealed)).isEqualTo("my-bos-secret-123");
    }

    @Test
    void blankSecretReturnsNull() {
        SecretCipher cipher = new SecretCipher("test-master-secret-key");
        assertThat(cipher.encrypt("")).isNull();
        assertThat(cipher.decrypt(null)).isNull();
    }
}
