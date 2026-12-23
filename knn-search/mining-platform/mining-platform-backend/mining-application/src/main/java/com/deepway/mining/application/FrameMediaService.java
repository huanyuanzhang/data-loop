package com.deepway.mining.application;

import com.deepway.mining.application.Ports.MediaContent;
import com.deepway.mining.application.Ports.MediaStoragePort;
import com.deepway.mining.application.Ports.MetadataRepository;
import com.deepway.mining.domain.MiningDomain.DomainException;
import com.deepway.mining.domain.MiningDomain.ObjectStorageConfig;
import com.deepway.mining.domain.MiningDomain.RetrievalIndexConfig;
import org.springframework.stereotype.Service;

/**
 * 帧图读取代理服务：按 storageCode 或 indexCode 解析对象存储凭据，并读取 BOS(含 data.tar)/OSS/HTTP 帧图。
 */
@Service
public class FrameMediaService {
    private final MetadataRepository repo;
    private final MediaStoragePort mediaStorage;

    public FrameMediaService(MetadataRepository repo, MediaStoragePort mediaStorage) {
        this.repo = repo;
        this.mediaStorage = mediaStorage;
    }

    public MediaContent readFrame(String storageCode, String indexCode, String uri, Integer width) {
        ObjectStorageConfig storage = null;
        if (storageCode != null && !storageCode.isBlank()) {
            storage = repo.findStorageByCode(storageCode.trim())
                    .orElseThrow(() -> new DomainException("STORAGE_NOT_FOUND", "对象存储不存在：" + storageCode));
        } else if (indexCode != null && !indexCode.isBlank()) {
            RetrievalIndexConfig idx = repo.findIndexByCode(indexCode.trim())
                    .orElseThrow(() -> new DomainException("INDEX_NOT_FOUND", "检索索引不存在：" + indexCode));
            if (idx.storageId() != null) {
                storage = repo.findStorageById(idx.storageId()).orElse(null);
            }
        }
        return mediaStorage.readFrame(storage, uri, width);
    }
}
