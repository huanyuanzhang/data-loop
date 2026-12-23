package com.deepway.mining.infrastructure.crypto;

import com.deepway.mining.application.Ports.SecretVault;
import com.deepway.mining.domain.MiningDomain.DomainException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;

/**
 * 平台凭据加解密器（AES-256-GCM），参照 machine-learning-platform SecretCipher 实现。
 * 密文格式：v1:<base64url(iv)>:<base64url(ciphertext+tag)>。
 */
@Component
public class SecretCipher implements SecretVault {
    private static final String PREFIX = "v1:";
    private static final int IV_BYTES = 12;
    private static final int TAG_BITS = 128;

    private final byte[] key;
    private final SecureRandom random = new SecureRandom();

    public SecretCipher(@Value("${mining.security.secret-key:}") String secretKey) {
        this.key = secretKey == null || secretKey.isBlank() ? null : deriveKey(secretKey.trim());
    }

    @Override
    public String encrypt(String plaintext) {
        if (plaintext == null || plaintext.isBlank()) {
            return null;
        }
        if (key == null) {
            throw unset();
        }
        try {
            byte[] iv = new byte[IV_BYTES];
            random.nextBytes(iv);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(TAG_BITS, iv));
            byte[] sealed = cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));
            return PREFIX + Base64.getUrlEncoder().withoutPadding().encodeToString(iv)
                    + ":" + Base64.getUrlEncoder().withoutPadding().encodeToString(sealed);
        } catch (Exception ex) {
            throw new DomainException("SECRET_CIPHER_ERROR", "凭据加密失败：" + ex.getMessage());
        }
    }

    @Override
    public String decrypt(String ciphertext) {
        if (ciphertext == null || ciphertext.isBlank()) {
            return null;
        }
        if (key == null) {
            throw unset();
        }
        if (!ciphertext.startsWith(PREFIX)) {
            throw new DomainException("SECRET_CIPHER_ERROR", "凭据密文格式不受支持，请重新配置密钥");
        }
        String[] parts = ciphertext.substring(PREFIX.length()).split(":", 2);
        if (parts.length != 2) {
            throw new DomainException("SECRET_CIPHER_ERROR", "凭据密文已损坏，请重新配置密钥");
        }
        try {
            Base64.Decoder decoder = Base64.getUrlDecoder();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, "AES"),
                    new GCMParameterSpec(TAG_BITS, decoder.decode(parts[0])));
            return new String(cipher.doFinal(decoder.decode(parts[1])), StandardCharsets.UTF_8);
        } catch (Exception ex) {
            throw new DomainException("SECRET_CIPHER_ERROR", "凭据解密失败，请检查 mining.security.secret-key 是否一致");
        }
    }

    private static DomainException unset() {
        return new DomainException("SECRET_KEY_UNSET",
                "未配置主密钥 mining.security.secret-key（环境变量 MINING_SECRET_KEY）");
    }

    private static byte[] deriveKey(String secret) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(secret.getBytes(StandardCharsets.UTF_8));
        } catch (Exception ex) {
            throw new IllegalStateException("failed to derive secret key", ex);
        }
    }
}
