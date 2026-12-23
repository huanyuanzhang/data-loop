package com.deepway.mining.boot;

import com.deepway.mining.application.ConfigApplicationService;
import com.deepway.mining.application.ConfigApplicationService.DatasourceCommand;
import com.deepway.mining.application.ConfigApplicationService.EmbeddingModelCommand;
import com.deepway.mining.application.ConfigApplicationService.IndexCommand;
import com.deepway.mining.application.ConfigApplicationService.StorageCommand;
import com.deepway.mining.domain.MiningDomain.DomainException;
import com.deepway.mining.domain.MiningDomain.EmbeddingModelConfig;
import com.deepway.mining.domain.MiningDomain.EmbeddingProviderType;
import com.deepway.mining.domain.MiningDomain.EngineType;
import com.deepway.mining.domain.MiningDomain.ObjectStorageConfig;
import com.deepway.mining.domain.MiningDomain.RetrievalIndexConfig;
import com.deepway.mining.domain.MiningDomain.StorageType;
import com.deepway.mining.domain.MiningDomain.VectorDatasourceConfig;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

/**
 * 受控初始化：把检索跑通所需的基建配置（SelectDB 数据源、Qwen3-VL 模型、BOS 对象存储、
 * 帧索引与 Clip 索引及其存储绑定）按环境配置登记齐，缺什么都在日志里说明缺什么。
 * 取值优先级：工作区 .env（仅本地存在时叠加）> Spring Environment（Nacos 远端配置 / 进程环境变量 /
 * yml 默认值）；两者都没有才跳过。
 */
@Component
@Order(0)
public class DefaultSelectDbBootstrap implements ApplicationRunner {
    private static final Logger log = LoggerFactory.getLogger(DefaultSelectDbBootstrap.class);

    static final String DATASOURCE_CODE = "selectdb-main";
    static final String MODEL_CODE = "qwen3-vl-emb-8b-1024d";
    static final String INDEX_CODE = "selectdb-front-wide-qwen3";
    static final String CLIP_INDEX_CODE = "selectdb-front-wide-clip-qwen3";
    static final String DEFAULT_STORAGE_CODE = "bos-default";
    /** 「先查后建」在多副本并发下会撞的唯一编码冲突，属于同伴已登记完成，不是失败。 */
    static final Set<String> CONCURRENT_REGISTRATION_CODES = Set.of(
            "DATASOURCE_CODE_EXISTS", "EMBEDDING_MODEL_CODE_EXISTS",
            "STORAGE_CODE_EXISTS", "INDEX_CODE_EXISTS");
    /** 并发登记冲突的重试上限与退避基数：覆盖 3 副本以上同时启动的抢注窗口。 */
    static final int MAX_REGISTRATION_ATTEMPTS = 3;
    static final long RETRY_BACKOFF_MS = 100L;
    static final String EMBEDDING_VER_FILTER = MODEL_CODE;
    static final String CLIP_FIELD_MAPPING_JSON = """
            {"frameTsField":"clip_start_ts","frameIdField":"","frameOffsetMsField":"","frameUriField":"cover_frame_uri","imageVecField":"","textVecField":"text_vec","captionZhField":"caption_zh","tagsTextField":"tags_text"}""";
    static final String DEFAULT_EMBEDDING_ENDPOINT =
            "http://nlb-menvwinygx8x156gke.cn-wulanchabu.nlb.aliyuncsslb.com:8000/qwen3-vl-embedding-8b";

    private final ConfigApplicationService config;
    private final boolean enabled;
    /** 线上置 true：库里没有可绑对象存储、又缺 BOS 凭据时直接启动失败，不留「能搜但全无帧图」的半残状态。 */
    private final boolean requireStorage;
    /** 配置来源：Nacos 远端配置 / 进程环境变量 / yml 默认值都在这一份里，不能再直接读 System.getenv。 */
    private final Environment environment;

    public DefaultSelectDbBootstrap(
            ConfigApplicationService config,
            @Value("${mining.bootstrap.enabled:true}") boolean enabled,
            @Value("${mining.bootstrap.require-storage:false}") boolean requireStorage,
            Environment environment
    ) {
        this.config = config;
        this.enabled = enabled;
        this.requireStorage = requireStorage;
        this.environment = environment;
    }

    @Override
    public void run(ApplicationArguments args) {
        run(mergedEnv(environment, Path.of(System.getProperty("user.dir", "."))));
    }

    void run(Map<String, String> env) {
        if (!enabled) {
            log.info("mining.bootstrap.enabled=false，跳过受控初始化，检索基建需在配置中心手工登记");
            return;
        }
        String host = env.getOrDefault("SELECTDB_HOST", "").trim();
        String user = env.getOrDefault("SELECTDB_USER", "").trim();
        if (host.isEmpty() || user.isEmpty()) {
            log.warn("受控初始化跳过：工作区 .env 与进程环境变量都没有 SELECTDB_HOST / SELECTDB_USER，"
                    + "检索页需要手工绑定索引与对象存储");
            return;
        }
        try {
            ensureCatalogWithRetry(env, host, user);
        } catch (RuntimeException ex) {
            // 静默失败会让线上出现「能搜但看不到图」的半残状态，这里直接让启动失败暴露问题
            log.error("受控初始化失败：{}", ex.getMessage(), ex);
            throw new DomainException("BOOTSTRAP_FAILED", "启动受控初始化失败：" + ex.getMessage());
        }
    }

    /**
     * 多副本同时启动时「先查后建」会撞车，两种表现都要接住：
     * 1) 预检发现同名配置 → ConfigApplicationService 抛 DomainException(*_CODE_EXISTS)；
     * 2) 预检通过但 INSERT 抢输 → MyBatis-Spring 翻译为 DataIntegrityViolationException
     *    （DuplicateKeyException 是它的子类），不是 DomainException。
     * 两类都说明同伴已经登记好，重读一趟即可收敛；重试有限次，耗尽仍失败就交给外层抛
     * BOOTSTRAP_FAILED，不静默降级。
     */
    private void ensureCatalogWithRetry(Map<String, String> env, String host, String user) {
        for (int attempt = 1; ; attempt++) {
            try {
                ensureCatalog(env, host, user);
                return;
            } catch (DomainException ex) {
                if (!CONCURRENT_REGISTRATION_CODES.contains(ex.code()) || attempt >= MAX_REGISTRATION_ATTEMPTS) {
                    throw ex;
                }
                log.warn("受控初始化第 {} 趟命中并发登记（{}）：同名配置已被其它实例建好，重读重试",
                        attempt, ex.code());
            } catch (DataIntegrityViolationException ex) {
                if (attempt >= MAX_REGISTRATION_ATTEMPTS) {
                    throw ex;
                }
                log.warn("受控初始化第 {} 趟撞唯一键（并发副本已插入同名配置），重读重试：{}",
                        attempt, ex.getMessage());
            }
            backoffBeforeRetry(attempt);
        }
    }

    private static void backoffBeforeRetry(int attempt) {
        try {
            Thread.sleep(RETRY_BACKOFF_MS * attempt);
        } catch (InterruptedException ie) {
            Thread.currentThread().interrupt();
            throw new DomainException("BOOTSTRAP_INTERRUPTED", "受控初始化重试等待被中断");
        }
    }

    private void ensureCatalog(Map<String, String> env, String host, String user) {
        VectorDatasourceConfig datasource = ensureDatasource(env, host, user);
        EmbeddingModelConfig model = ensureEmbeddingModel(env);
        ObjectStorageConfig storage = ensureStorage(env);
        RetrievalIndexConfig index = ensureIndex(env, datasource.id(), model.id(), storage);
        RetrievalIndexConfig clipIndex = ensureClipIndex(env, datasource.id(), model.id(), index.storageId());
        log.info("受控初始化完成：数据源 {}({}:{}/{})，模型 {}，索引 {} -> {}，Clip 索引 {} -> {}，对象存储绑定：{}",
                datasource.code(), host, datasource.port(), datasource.databaseName(), model.code(),
                index.code(), index.collectionOrTable(), clipIndex.code(), clipIndex.collectionOrTable(),
                index.storageId() == null ? "未绑定（帧图无法显示，请补 BOS 配置）" : "已绑定 id=" + index.storageId());
    }

    private VectorDatasourceConfig ensureDatasource(Map<String, String> env, String host, String user) {
        return config.listDatasources().stream()
                .filter(ds -> DATASOURCE_CODE.equals(ds.code()))
                .findFirst()
                .orElseGet(() -> config.createDatasource(new DatasourceCommand(
                        DATASOURCE_CODE,
                        "SelectDB 智驾挖掘库",
                        EngineType.SELECTDB,
                        host,
                        parsePort(env.get("SELECTDB_PORT")),
                        blankTo(env.get("SELECTDB_DATABASE"), "test"),
                        user,
                        env.getOrDefault("SELECTDB_PASSWORD", ""),
                        null,
                        "受控初始化按环境配置登记，检索默认使用",
                        true
                )));
    }

    private EmbeddingModelConfig ensureEmbeddingModel(Map<String, String> env) {
        return config.listEmbeddingModels().stream()
                .filter(model -> MODEL_CODE.equals(model.code()))
                .findFirst()
                .orElseGet(() -> {
                    String configured = env.get("QWEN3_VL_ENDPOINT");
                    String endpoint = blankTo(configured, DEFAULT_EMBEDDING_ENDPOINT);
                    if (configured == null || configured.isBlank()) {
                        // 漏配这条不会拿到空端点，而是静默用镜像里硬编码的公网 NLB 地址：集群能出网时
                        // 搜索照样成功，比启动失败难发现得多，所以至少要让它出现在日志里
                        log.warn("未读到 QWEN3_VL_ENDPOINT，本次登记使用镜像内置默认端点 {}；"
                                + "线上应在 MSE 显式配置该键，否则可能静默走公网地址", endpoint);
                    } else {
                        log.info("Embedding 模型 {} 按配置端点登记：{}", MODEL_CODE, endpoint);
                    }
                    return config.createEmbeddingModel(new EmbeddingModelCommand(
                            MODEL_CODE,
                            "Qwen3-VL-Embedding-8B (1024d)",
                            EmbeddingProviderType.QWEN3_VL_HTTP,
                            endpoint,
                            "qwen3-vl-embedding-8b",
                            null,
                            "MULTIMODAL",
                            1024,
                            true,
                            "Retrieve front wide driving camera frames matching this scene description.",
                            "Represent this front wide camera frame for retrieval.",
                            60000,
                            null,
                            "与 dwd_mining_clip_frame_di 的 1024 维向量对齐",
                            true
                    ));
                });
    }

    /**
     * 帧图读取依赖索引绑定对象存储，缺绑定就是「有结果但无帧图」。
     * 判定顺序（前三步任一命中就不会走到缺凭据分支）：
     * 1) 按配置的 code 精确命中 —— 命中库里已有的那份，避免线上库里存在更新的其它 BOS 配置时绑错存储；
     * 2) 退回「库里已有的任意 BOS 配置」复用并 WARN；
     * 3) 按 env 凭据新建；凭据不齐时，{@code require-storage=true}（线上）直接启动失败，
     *    false（本地默认）只 WARN 跳过，不挡本地起服务。
     * 库里已有可用绑定即视为满足要求，所以缺 env 凭据不会误杀已经配好存储的环境。
     */
    private ObjectStorageConfig ensureStorage(Map<String, String> env) {
        String code = blankTo(env.get("BOS_STORAGE_CODE"), DEFAULT_STORAGE_CODE);
        List<ObjectStorageConfig> storages = config.listStorages();
        Optional<ObjectStorageConfig> byCode = storages.stream()
                .filter(s -> code.equals(s.code()))
                .findFirst();
        if (byCode.isPresent()) {
            return byCode.get();
        }
        Optional<ObjectStorageConfig> anyBos = storages.stream()
                .filter(s -> s.storageType() == StorageType.BOS)
                .findFirst();
        if (anyBos.isPresent()) {
            log.warn("未找到编码为 {} 的对象存储，复用库里已有的 BOS 配置 {}(id={})；"
                    + "若这不是预期那份，请显式设置 BOS_STORAGE_CODE", code, anyBos.get().code(), anyBos.get().id());
            return anyBos.get();
        }
        List<String> missingKeys = missingBosKeys(env);
        if (!missingKeys.isEmpty()) {
            if (requireStorage) {
                throw new DomainException("BOOTSTRAP_STORAGE_REQUIRED",
                        "库里没有可复用的对象存储，且缺少 " + String.join(" / ", missingKeys)
                                + "：线上门户侧需要帧图，请在 MSE 配置（或容器环境变量）补齐这些键，"
                                + "或用 BOS_STORAGE_CODE 指向库里已有的存储");
            }
            log.warn("未配置 {}，本次不登记对象存储；索引未绑定存储时帧图会显示「无帧图」。"
                    + "线上希望缺凭据即启动失败，置 MINING_BOOTSTRAP_REQUIRE_STORAGE=true",
                    String.join(" / ", missingKeys));
            return null;
        }
        return config.createStorage(new StorageCommand(
                code,
                "BOS 前广帧图",
                StorageType.BOS,
                env.get("BOS_ENDPOINT").trim(),
                blankTo(env.get("BOS_REGION"), ""),
                env.getOrDefault("BOS_BUCKET", "").trim(),
                env.get("BOS_ACCESS_KEY_ID").trim(),
                env.get("BOS_SECRET_ACCESS_KEY").trim(),
                "受控初始化按环境配置登记，用于帧图代理读取",
                true
        ));
    }

    private static List<String> missingBosKeys(Map<String, String> env) {
        List<String> missing = new ArrayList<>();
        for (String key : new String[]{"BOS_ACCESS_KEY_ID", "BOS_SECRET_ACCESS_KEY", "BOS_ENDPOINT"}) {
            if (env.getOrDefault(key, "").trim().isEmpty()) {
                missing.add(key);
            }
        }
        return missing;
    }

    private RetrievalIndexConfig ensureIndex(Map<String, String> env, Long datasourceId, Long modelId,
                                            ObjectStorageConfig storage) {
        Optional<RetrievalIndexConfig> found = config.listIndexes().stream()
                .filter(index -> INDEX_CODE.equals(index.code()))
                .findFirst();
        if (found.isPresent()) {
            return bindStorage(found.get(), storage);
        }
        return config.createIndex(new IndexCommand(
                INDEX_CODE,
                "前广主摄 · SelectDB",
                datasourceId,
                blankTo(env.get("SELECTDB_TABLE"), "dwd_mining_clip_frame_di"),
                EMBEDDING_VER_FILTER,
                modelId,
                modelId,
                storage == null ? null : storage.id(),
                null,
                "默认检索索引，绑定 SelectDB 前广帧表",
                true
        ));
    }

    private RetrievalIndexConfig ensureClipIndex(Map<String, String> env, Long datasourceId, Long modelId,
                                                 Long storageId) {
        Optional<RetrievalIndexConfig> found = config.listIndexes().stream()
                .filter(index -> CLIP_INDEX_CODE.equals(index.code()))
                .findFirst();
        if (found.isPresent()) {
            return found.get().storageId() == null && storageId != null
                    ? bindStorageTo(found.get(), storageId)
                    : found.get();
        }
        return config.createIndex(new IndexCommand(
                CLIP_INDEX_CODE,
                "前广主摄 · Clip 行为",
                datasourceId,
                blankTo(env.get("SELECTDB_CLIP_TABLE"), "dwd_mining_clip_di"),
                EMBEDDING_VER_FILTER,
                modelId,
                modelId,
                storageId,
                CLIP_FIELD_MAPPING_JSON,
                "默认 Clip 维度检索索引，绑定 SelectDB 整段驾驶行为表",
                true
        ));
    }

    /** 索引已存在但没绑存储时补绑一次，可重复执行。 */
    private RetrievalIndexConfig bindStorage(RetrievalIndexConfig index, ObjectStorageConfig storage) {
        if (index.storageId() != null || storage == null) {
            return index;
        }
        return bindStorageTo(index, storage.id());
    }

    private RetrievalIndexConfig bindStorageTo(RetrievalIndexConfig index, Long storageId) {
        log.info("检索索引 {} 未绑定对象存储，受控初始化补绑 storageId={}", index.code(), storageId);
        return config.updateIndex(index.id(), new IndexCommand(
                index.code(), index.name(), index.datasourceId(), index.collectionOrTable(),
                index.embeddingVerFilter(), index.imageEmbeddingModelId(), index.textEmbeddingModelId(),
                storageId, index.fieldMappingJson(), index.description(), index.enabled()
        ));
    }

    /**
     * 受控初始化关心的键。进程环境变量与 MSE（Nacos）远端配置在 Spring Environment 里
     * 已经是同一份视图，所以键名保持这种大写形态，Nacos 配置里也按同名顶层键写。
     */
    static final List<String> CONFIG_KEYS = List.of(
            "SELECTDB_HOST", "SELECTDB_PORT", "SELECTDB_DATABASE", "SELECTDB_USER", "SELECTDB_PASSWORD",
            "SELECTDB_TABLE", "SELECTDB_CLIP_TABLE", "QWEN3_VL_ENDPOINT",
            "BOS_ENDPOINT", "BOS_REGION", "BOS_BUCKET", "BOS_ACCESS_KEY_ID", "BOS_SECRET_ACCESS_KEY",
            "BOS_STORAGE_CODE");

    /**
     * 取值来源：Spring Environment（已按 Spring 规则合并 Nacos 远端配置、进程环境变量、yml 默认值）为底，
     * 本地若真有 .env 再叠加到它之上 —— 沿用已拍板的「工作区 .env 覆盖进程环境变量」口径。
     * 线上镜像里没有 .env，自然全走 Spring Environment，MSE 里配的 SELECTDB、BOS、QWEN3 系列键才读得到。
     */
    static Map<String, String> mergedEnv(Environment environment, Path workDir) {
        List<Map<String, String>> layers = new ArrayList<>();
        Path dir = workDir.toAbsolutePath();
        for (int i = 0; i < 6 && dir != null; i++) {
            Path file = dir.resolve(".env");
            if (Files.isRegularFile(file)) {
                layers.add(parseDotEnv(file));
            }
            dir = dir.getParent();
        }
        // layers 是「工作区 → 文件系统根」，合并要反过来，让工作区那份最终生效
        Collections.reverse(layers);
        return merge(fromEnvironment(environment), layers);
    }

    /** 只挑受控初始化要用的键；Environment 里没有的键不入表，由下游按默认值兜。 */
    static Map<String, String> fromEnvironment(Environment environment) {
        Map<String, String> values = new HashMap<>();
        for (String key : CONFIG_KEYS) {
            String value = environment.getProperty(key);
            if (value != null) {
                values.put(key, value);
            }
        }
        return values;
    }

    /**
     * 合并优先级（后者覆盖前者）：进程环境变量 < 上层目录 .env < 工作区 .env。
     * 抽成纯函数便于对「.env 覆盖进程环境变量」这条口径直接断言。
     */
    static Map<String, String> merge(Map<String, String> processEnv, List<Map<String, String>> dotEnvLayers) {
        Map<String, String> merged = new HashMap<>();
        if (processEnv != null) {
            merged.putAll(processEnv);
        }
        for (Map<String, String> layer : dotEnvLayers) {
            if (layer != null) {
                merged.putAll(layer);
            }
        }
        return merged;
    }

    static Map<String, String> parseDotEnv(Path file) {
        Map<String, String> values = new HashMap<>();
        try {
            for (String raw : Files.readAllLines(file)) {
                String line = raw.trim();
                if (line.isEmpty() || line.startsWith("#") || !line.contains("=")) {
                    continue;
                }
                int split = line.indexOf('=');
                String key = line.substring(0, split).trim();
                String value = line.substring(split + 1).trim();
                if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
                    value = value.substring(1, value.length() - 1);
                }
                if (!key.isEmpty()) {
                    values.put(key, value);
                }
            }
        } catch (IOException ex) {
            throw new DomainException("DOTENV_READ_FAILED", "读取 " + file + " 失败：" + ex.getMessage());
        }
        return values;
    }

    private static int parsePort(String raw) {
        try {
            return raw == null || raw.isBlank() ? 9030 : Integer.parseInt(raw.trim());
        } catch (NumberFormatException ex) {
            return 9030;
        }
    }

    private static String blankTo(String value, String fallback) {
        return value == null || value.isBlank() ? fallback : value.trim();
    }
}
