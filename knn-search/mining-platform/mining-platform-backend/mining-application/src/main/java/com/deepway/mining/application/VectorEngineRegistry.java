package com.deepway.mining.application;

import com.deepway.mining.application.Ports.VectorEnginePort;
import com.deepway.mining.domain.MiningDomain.DomainException;
import com.deepway.mining.domain.MiningDomain.EngineType;
import org.springframework.stereotype.Component;

import java.util.EnumMap;
import java.util.List;
import java.util.Map;

/**
 * 可插拔向量引擎注册表：按 EngineType 分发至对应适配器。
 * 后续扩展 Qdrant / OpenSearch / LanceDB 只需新增 VectorEnginePort Bean。
 */
@Component
public class VectorEngineRegistry {
    private final Map<EngineType, VectorEnginePort> engines = new EnumMap<>(EngineType.class);

    public VectorEngineRegistry(List<VectorEnginePort> ports) {
        for (VectorEnginePort port : ports) {
            engines.put(port.engineType(), port);
        }
    }

    public VectorEnginePort require(EngineType engineType) {
        VectorEnginePort engine = engines.get(engineType);
        if (engine == null) {
            throw new DomainException("UNSUPPORTED_VECTOR_ENGINE", "暂未注册向量引擎适配器：" + engineType);
        }
        return engine;
    }
}
