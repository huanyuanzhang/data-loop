package com.deepway.mining.infrastructure.media;

import com.deepway.mining.application.Ports.SecretVault;
import com.deepway.mining.domain.MiningDomain.DomainException;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class UnifiedMediaStorageAdapterTest {

    private static final SecretVault NOOP_VAULT = new SecretVault() {
        @Override
        public String encrypt(String plaintext) {
            return plaintext;
        }

        @Override
        public String decrypt(String ciphertext) {
            return ciphertext;
        }
    };

    @Test
    void extractsFrameIdFromTarEntryPath() {
        assertEquals("1784252088648304674", UnifiedMediaStorageAdapter.extractFrameId("data/1784252088648304674.jpg"));
        assertEquals("frame_001", UnifiedMediaStorageAdapter.extractFrameId("nested/dir/frame_001.jpeg"));
        assertEquals("raw_frame", UnifiedMediaStorageAdapter.extractFrameId("raw_frame.png"));
        assertEquals("no_ext_id", UnifiedMediaStorageAdapter.extractFrameId("no_ext_id"));
    }

    @Test
    void rejectsBlankOrUnsupportedUriAndMissingStorage() {
        UnifiedMediaStorageAdapter adapter = new UnifiedMediaStorageAdapter(NOOP_VAULT, 32);

        DomainException blank = assertThrows(DomainException.class, () -> adapter.readFrame(null, "  ", null));
        assertEquals("INVALID_MEDIA_URI", blank.code());

        DomainException ftp = assertThrows(DomainException.class, () -> adapter.readFrame(null, "ftp://bucket/a.jpg", null));
        assertEquals("INVALID_MEDIA_URI", ftp.code());

        DomainException noStorage = assertThrows(
                DomainException.class,
                () -> adapter.readFrame(null, "bos://ad-bucket/clips/data.tar#data/123.jpg", null)
        );
        assertEquals("STORAGE_NOT_BOUND", noStorage.code());
    }
}
