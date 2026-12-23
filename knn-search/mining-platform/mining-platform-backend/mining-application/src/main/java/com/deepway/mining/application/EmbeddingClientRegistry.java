package com.deepway.mining.application;

import com.deepway.mining.application.Ports.EmbeddingClientPort;
import com.deepway.mining.domain.MiningDomain.DomainException;
import com.deepway.mining.domain.MiningDomain.EmbeddingProviderType;
import org.springframework.stereotype.Component;

import java.util.EnumMap;
import java.util.List;
import java.util.Map;

@Component
public class EmbeddingClientRegistry {
    private final Map<EmbeddingProviderType, EmbeddingClientPort> clients = new EnumMap<>(EmbeddingProviderType.class);

    public EmbeddingClientRegistry(List<EmbeddingClientPort> ports) {
        for (EmbeddingClientPort port : ports) {
            clients.put(port.providerType(), port);
        }
    }

    public EmbeddingClientPort require(EmbeddingProviderType providerType) {
        EmbeddingClientPort client = clients.get(providerType);
        if (client == null) {
            throw new DomainException("UNSUPPORTED_EMBEDDING_PROVIDER", "暂不支持的 Embedding 模型协议：" + providerType);
        }
        return client;
    }
}
