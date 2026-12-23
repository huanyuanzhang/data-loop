package com.deepway.mining.boot;

import com.deepway.mining.application.ConfigApplicationService;
import com.deepway.mining.application.ConfigApplicationService.DatasourceCommand;
import com.deepway.mining.application.ConfigApplicationService.EmbeddingModelCommand;
import com.deepway.mining.application.ConfigApplicationService.IndexCommand;
import com.deepway.mining.application.ConfigApplicationService.StorageCommand;
import com.deepway.mining.domain.MiningDomain.DomainException;
import com.deepway.mining.domain.MiningDomain.EmbeddingModelConfig;
import com.deepway.mining.domain.MiningDomain.EngineType;
import com.deepway.mining.domain.MiningDomain.ObjectStorageConfig;
import com.deepway.mining.domain.MiningDomain.RetrievalIndexConfig;
import com.deepway.mining.domain.MiningDomain.StorageType;
import com.deepway.mining.domain.MiningDomain.VectorDatasourceConfig;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.DefaultApplicationArguments;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.core.env.EnumerablePropertySource;
import org.springframework.core.env.Environment;
import org.springframework.core.env.MapPropertySource;
import org.springframework.core.env.PropertySource;
import org.springframework.core.env.StandardEnvironment;
import org.springframework.core.io.ClassPathResource;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.dao.DuplicateKeyException;

import java.io.IOException;
import java.lang.reflect.Constructor;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class DefaultSelectDbBootstrapTest {

    private ConfigApplicationService config;
    private DefaultSelectDbBootstrap bootstrap;
    /** 受控初始化真正的配置来源（等价于 Nacos 远端配置 + 进程环境变量的合并视图）。 */
    private MockEnvironment springEnv;
    private final Map<String, String> env = new HashMap<>();

    private static VectorDatasourceConfig ds() {
        return new VectorDatasourceConfig(1L, "selectdb-main", "SelectDB", EngineType.SELECTDB,
                "h", 9030, "test", "root", null, "{}", "", true, "UNKNOWN", "", null, null, null);
    }

    private static EmbeddingModelConfig model() {
        return new EmbeddingModelConfig(10L, "qwen3-vl-emb-8b-1024d", "Qwen3", null, "http://m",
                "qwen3-vl-embedding-8b", null, "MULTIMODAL", 1024, true, "", "", 60000, "{}", "",
                true, null, null);
    }

    private static ObjectStorageConfig storage(Long id, String code) {
        return new ObjectStorageConfig(id, code, "BOS", StorageType.BOS, "https://bj.bcebos.com",
                "", "bucket", "ak", "cipher", "", true, null, null);
    }

    private static RetrievalIndexConfig index(Long id, String code, String table, Long storageId, String mapping) {
        return new RetrievalIndexConfig(id, code, code, 1L, table, "qwen3-vl-emb-8b-1024d",
                10L, 10L, storageId, mapping, "", true, null, null);
    }

    @BeforeEach
    void setUp() {
        config = mock(ConfigApplicationService.class);
        springEnv = new MockEnvironment();
        bootstrap = new DefaultSelectDbBootstrap(config, true, false, springEnv);
        env.put("SELECTDB_HOST", "selectdb.internal");
        env.put("SELECTDB_USER", "root");
        env.put("SELECTDB_PASSWORD", "pw");
        env.put("BOS_ACCESS_KEY_ID", "ak");
        env.put("BOS_SECRET_ACCESS_KEY", "sk");
        env.put("BOS_ENDPOINT", "https://bj.bcebos.com");
        env.put("BOS_BUCKET", "ad-frame");
    }

    @Test
    void skipsEverythingWithoutAnyConfiguration() {
        Map<String, String> empty = Map.of();

        bootstrap.run(empty);

        verify(config, never()).createDatasource(any());
        verify(config, never()).createStorage(any());
        verify(config, never()).createIndex(any());
    }

    @Test
    void disabledSwitchKeepsBootstrapOff() {
        // 即便要求存储绑定，总开关关掉就什么都不做（线上若要关 bootstrap 需自行保证配置已登记）
        new DefaultSelectDbBootstrap(config, false, true, springEnv).run(env);
        verify(config, never()).listDatasources();
    }

    @Test
    void registersBosStorageAndBindsItToUnboundIndexes() {
        RetrievalIndexConfig frameIdx = index(100L, "selectdb-front-wide-qwen3", "dwd_mining_clip_frame_di", null, "{}");
        RetrievalIndexConfig clipIdx = index(101L, "selectdb-front-wide-clip-qwen3", "dwd_mining_clip_di", null,
                DefaultSelectDbBootstrap.CLIP_FIELD_MAPPING_JSON);
        ObjectStorageConfig created = storage(7L, "bos-default");
        when(config.listDatasources()).thenReturn(List.of(ds()));
        when(config.listEmbeddingModels()).thenReturn(List.of(model()));
        when(config.listStorages()).thenReturn(List.of(), List.of(created));
        when(config.createStorage(any())).thenReturn(created);
        when(config.listIndexes()).thenReturn(List.of(frameIdx, clipIdx));
        when(config.updateIndex(anyLong(), any())).thenAnswer(inv -> {
            IndexCommand cmd = inv.getArgument(1);
            return index(inv.getArgument(0), cmd.code(), cmd.collectionOrTable(), cmd.storageId(), cmd.fieldMappingJson());
        });

        bootstrap.run(env);

        ArgumentCaptor<StorageCommand> storageCmd = ArgumentCaptor.forClass(StorageCommand.class);
        verify(config).createStorage(storageCmd.capture());
        assertThat(storageCmd.getValue().code()).isEqualTo("bos-default");
        assertThat(storageCmd.getValue().storageType()).isEqualTo(StorageType.BOS);
        assertThat(storageCmd.getValue().accessKey()).isEqualTo("ak");
        assertThat(storageCmd.getValue().secretKey()).isEqualTo("sk");
        assertThat(storageCmd.getValue().defaultBucket()).isEqualTo("ad-frame");

        verify(config).updateIndex(eq(100L), any());
        verify(config).updateIndex(eq(101L), any());
    }

    @Test
    void createsBothIndexesWithStorageBoundWhenCatalogIsEmpty() {
        ObjectStorageConfig created = storage(7L, "bos-default");
        when(config.listDatasources()).thenReturn(List.of());
        when(config.createDatasource(any())).thenReturn(ds());
        when(config.listEmbeddingModels()).thenReturn(List.of());
        when(config.createEmbeddingModel(any())).thenReturn(model());
        when(config.listStorages()).thenReturn(List.of(), List.of(created));
        when(config.createStorage(any())).thenReturn(created);
        when(config.listIndexes()).thenReturn(List.of());
        when(config.createIndex(any())).thenAnswer(inv -> {
            IndexCommand cmd = inv.getArgument(0);
            return index(cmd.code().equals("selectdb-front-wide-qwen3") ? 100L : 101L,
                    cmd.code(), cmd.collectionOrTable(), cmd.storageId(), cmd.fieldMappingJson());
        });

        bootstrap.run(env);

        ArgumentCaptor<IndexCommand> captor = ArgumentCaptor.forClass(IndexCommand.class);
        verify(config, org.mockito.Mockito.times(2)).createIndex(captor.capture());
        assertThat(captor.getAllValues()).allSatisfy(cmd -> assertThat(cmd.storageId()).isEqualTo(7L));
        assertThat(captor.getAllValues()).extracting(IndexCommand::collectionOrTable)
                .containsExactly("dwd_mining_clip_frame_di", "dwd_mining_clip_di");
    }

    /**
     * 钉住「缺 QWEN3_VL_ENDPOINT 就回落镜像内置默认端点」这条既有行为：本地 .env 没这个键，
     * 开箱即用全靠它，所以改成空端点或启动失败都会砸掉本地调试；本轮只要求把它变成可见的 WARN。
     */
    @Test
    void keepsBundledEmbeddingEndpointWhenKeyMissingOrBlank() {
        when(config.listDatasources()).thenReturn(List.of(ds()));
        when(config.listEmbeddingModels()).thenReturn(List.of());
        when(config.createEmbeddingModel(any())).thenReturn(model());
        when(config.listStorages()).thenReturn(List.of(storage(7L, "bos-prod")));
        when(config.listIndexes()).thenReturn(List.of(
                index(100L, "selectdb-front-wide-qwen3", "dwd_mining_clip_frame_di", 7L, "{}"),
                index(101L, "selectdb-front-wide-clip-qwen3", "dwd_mining_clip_di", 7L, "{}")));

        bootstrap.run(env);                       // 键完全缺失
        env.put("QWEN3_VL_ENDPOINT", "   ");      // 只有空白，等同缺失
        bootstrap.run(env);
        env.put("QWEN3_VL_ENDPOINT", "http://in-cluster:8000/qwen3-vl-embedding-8b");
        bootstrap.run(env);

        ArgumentCaptor<EmbeddingModelCommand> captor = ArgumentCaptor.forClass(EmbeddingModelCommand.class);
        verify(config, org.mockito.Mockito.times(3)).createEmbeddingModel(captor.capture());
        assertThat(captor.getAllValues()).extracting(EmbeddingModelCommand::endpointUrl)
                .containsExactly(DefaultSelectDbBootstrap.DEFAULT_EMBEDDING_ENDPOINT,
                        DefaultSelectDbBootstrap.DEFAULT_EMBEDDING_ENDPOINT,
                        "http://in-cluster:8000/qwen3-vl-embedding-8b");
    }

    @Test
    void rerunIsNoOpWhenEverythingIsAlreadyBound() {
        ObjectStorageConfig existing = storage(7L, "bos-manual");
        when(config.listDatasources()).thenReturn(List.of(ds()));
        when(config.listEmbeddingModels()).thenReturn(List.of(model()));
        when(config.listStorages()).thenReturn(List.of(existing));
        when(config.listIndexes()).thenReturn(List.of(
                index(100L, "selectdb-front-wide-qwen3", "dwd_mining_clip_frame_di", 7L, "{}"),
                index(101L, "selectdb-front-wide-clip-qwen3", "dwd_mining_clip_di", 7L, "{}")
        ));

        bootstrap.run(env);

        verify(config, never()).createDatasource(any());
        verify(config, never()).createEmbeddingModel(any());
        verify(config, never()).createStorage(any());
        verify(config, never()).createIndex(any());
        verify(config, never()).updateIndex(anyLong(), any());
    }

    @Test
    void prefersConfiguredStorageCodeOverNewerOtherBosStorage() {
        env.put("BOS_STORAGE_CODE", "bos-prod");
        when(config.listDatasources()).thenReturn(List.of(ds()));
        when(config.listEmbeddingModels()).thenReturn(List.of(model()));
        // 与 mapper 的 ORDER BY id DESC 一致：库里多了一条更新的、编码不同的 BOS 配置
        when(config.listStorages()).thenReturn(List.of(storage(9L, "bos-temp"), storage(3L, "bos-prod")));
        when(config.listIndexes()).thenReturn(List.of(
                index(100L, "selectdb-front-wide-qwen3", "dwd_mining_clip_frame_di", null, "{}"),
                index(101L, "selectdb-front-wide-clip-qwen3", "dwd_mining_clip_di", null, "{}")
        ));
        when(config.updateIndex(anyLong(), any())).thenAnswer(inv ->
                index(inv.getArgument(0), "x", "y", ((IndexCommand) inv.getArgument(1)).storageId(), "{}"));

        bootstrap.run(env);

        ArgumentCaptor<IndexCommand> captor = ArgumentCaptor.forClass(IndexCommand.class);
        verify(config, org.mockito.Mockito.times(2)).updateIndex(anyLong(), captor.capture());
        assertThat(captor.getAllValues()).extracting(IndexCommand::storageId).containsOnly(3L);
        verify(config, never()).createStorage(any());
    }

    @Test
    void keepsExistingBosStorageWithoutCreatingDuplicate() {
        ObjectStorageConfig existing = storage(7L, "bos-manual");
        when(config.listDatasources()).thenReturn(List.of(ds()));
        when(config.listEmbeddingModels()).thenReturn(List.of(model()));
        when(config.listStorages()).thenReturn(List.of(existing));
        when(config.listIndexes()).thenReturn(List.of(
                index(100L, "selectdb-front-wide-qwen3", "dwd_mining_clip_frame_di", null, "{}"),
                index(101L, "selectdb-front-wide-clip-qwen3", "dwd_mining_clip_di", null, "{}")
        ));
        when(config.updateIndex(anyLong(), any())).thenAnswer(inv ->
                index(inv.getArgument(0), "x", "y", 7L, "{}"));

        bootstrap.run(env);

        verify(config, never()).createStorage(any());
        verify(config).updateIndex(eq(100L), any());
    }

    @Test
    void registersIndexesWithoutStorageWhenBosKeysAreMissing() {
        // 开关默认 false（本地口径）：缺 BOS 凭据只警告跳过，不能拦住本地起服务
        env.remove("BOS_SECRET_ACCESS_KEY");
        RetrievalIndexConfig frameIdx = index(100L, "selectdb-front-wide-qwen3", "dwd_mining_clip_frame_di", null, "{}");
        when(config.listDatasources()).thenReturn(List.of(ds()));
        when(config.listEmbeddingModels()).thenReturn(List.of(model()));
        when(config.listStorages()).thenReturn(List.of());
        when(config.listIndexes()).thenReturn(List.of(
                frameIdx,
                index(101L, "selectdb-front-wide-clip-qwen3", "dwd_mining_clip_di", null, "{}")
        ));

        bootstrap.run(env);

        verify(config, never()).createStorage(any());
        verify(config, never()).updateIndex(anyLong(), any());
    }

    @Test
    void requireStorageFailsFastWhenNoBindingAndCredentialMissing() {
        env.remove("BOS_SECRET_ACCESS_KEY");
        when(config.listDatasources()).thenReturn(List.of(ds()));
        when(config.listEmbeddingModels()).thenReturn(List.of(model()));
        when(config.listStorages()).thenReturn(List.of());

        assertThatThrownBy(() -> new DefaultSelectDbBootstrap(config, true, true, springEnv).run(env))
                .isInstanceOf(DomainException.class)
                .hasMessageContaining("受控初始化失败")
                .hasMessageContaining("缺少 BOS_SECRET_ACCESS_KEY");

        // 缺存储就直接拦下，不能把无帧图的索引登记完再放行
        verify(config, never()).createIndex(any());
        verify(config, never()).updateIndex(anyLong(), any());
    }

    @Test
    void requireStorageNamesEveryMissingCredentialKey() {
        env.remove("BOS_ACCESS_KEY_ID");
        env.remove("BOS_ENDPOINT");
        when(config.listDatasources()).thenReturn(List.of(ds()));
        when(config.listEmbeddingModels()).thenReturn(List.of(model()));
        when(config.listStorages()).thenReturn(List.of());

        assertThatThrownBy(() -> new DefaultSelectDbBootstrap(config, true, true, springEnv).run(env))
                .isInstanceOf(DomainException.class)
                .hasMessageContaining("BOS_ACCESS_KEY_ID")
                .hasMessageContaining("BOS_ENDPOINT")
                // 仍配着的键不该被当成缺失
                .hasMessageNotContaining("缺少 BOS_SECRET_ACCESS_KEY");
    }

    @Test
    void requireStorageAcceptsExistingBindingEvenWithoutCredentials() {
        // 库里已有可用 BOS 配置时线上照样能出帧图，缺 env 凭据不该误杀
        env.remove("BOS_SECRET_ACCESS_KEY");
        when(config.listDatasources()).thenReturn(List.of(ds()));
        when(config.listEmbeddingModels()).thenReturn(List.of(model()));
        when(config.listStorages()).thenReturn(List.of(storage(7L, "bos-manual")));
        when(config.listIndexes()).thenReturn(List.of(
                index(100L, "selectdb-front-wide-qwen3", "dwd_mining_clip_frame_di", null, "{}"),
                index(101L, "selectdb-front-wide-clip-qwen3", "dwd_mining_clip_di", null, "{}")
        ));
        when(config.updateIndex(anyLong(), any())).thenAnswer(inv ->
                index(inv.getArgument(0), "x", "y", ((IndexCommand) inv.getArgument(1)).storageId(), "{}"));

        new DefaultSelectDbBootstrap(config, true, true, springEnv).run(env);

        verify(config, never()).createStorage(any());
        verify(config, org.mockito.Mockito.times(2)).updateIndex(anyLong(), any());
    }

    @Test
    void toleratesConcurrentRegistrationByAnotherReplicaAndReReads() {
        // 第一趟：查不到 → 去建 → 被并发副本抢先，唯一编码冲突
        when(config.listDatasources()).thenReturn(List.of(), List.of(ds()));
        when(config.createDatasource(any())).thenThrow(new DomainException("DATASOURCE_CODE_EXISTS", "已存在"));
        when(config.listEmbeddingModels()).thenReturn(List.of(model()));
        when(config.listStorages()).thenReturn(List.of(storage(7L, "bos-prod")));
        when(config.listIndexes()).thenReturn(List.of(
                index(100L, "selectdb-front-wide-qwen3", "dwd_mining_clip_frame_di", 7L, "{}"),
                index(101L, "selectdb-front-wide-clip-qwen3", "dwd_mining_clip_di", 7L, "{}")
        ));

        bootstrap.run(env);

        verify(config).createDatasource(any());
        verify(config, never()).createIndex(any());
    }

    @Test
    void recoversWhenConcurrentReplicaWinsTheDbUniqueKey() {
        // 真并发下「先查后建」的预检挡不住：另一副本先 INSERT 成功，本副本 INSERT 撞
        // UNIQUE(code)，MyBatis-Spring 翻译为 DuplicateKeyException（不是 DomainException）
        when(config.listDatasources()).thenReturn(List.of(), List.of(ds()));
        when(config.createDatasource(any())).thenThrow(new DuplicateKeyException(
                "duplicate key value violates unique constraint \"mining_vector_datasource_code_key\""));
        when(config.listEmbeddingModels()).thenReturn(List.of(model()));
        when(config.listStorages()).thenReturn(List.of(storage(7L, "bos-prod")));
        when(config.listIndexes()).thenReturn(List.of(
                index(100L, "selectdb-front-wide-qwen3", "dwd_mining_clip_frame_di", null, "{}"),
                index(101L, "selectdb-front-wide-clip-qwen3", "dwd_mining_clip_di", null, "{}")
        ));
        when(config.updateIndex(anyLong(), any())).thenAnswer(inv ->
                index(inv.getArgument(0), "x", "y", ((IndexCommand) inv.getArgument(1)).storageId(), "{}"));

        bootstrap.run(env);

        verify(config).createDatasource(any());
        verify(config, org.mockito.Mockito.times(2)).updateIndex(anyLong(), any());
    }

    @Test
    void stillFailsAfterRetriesExhaustedOnPersistentConflict() {
        when(config.listDatasources()).thenReturn(List.of());
        when(config.createDatasource(any())).thenThrow(new DuplicateKeyException("always conflicts"));

        assertThatThrownBy(() -> bootstrap.run(env))
                .isInstanceOf(DomainException.class)
                .hasMessageContaining("受控初始化失败");
    }

    @Test
    void surfacesRegistrationFailureInsteadOfContinuingSilently() {
        when(config.listDatasources()).thenThrow(new DomainException("DB_DOWN", "元数据库不可用"));

        assertThatThrownBy(() -> bootstrap.run(env))
                .isInstanceOf(DomainException.class)
                .hasMessageContaining("受控初始化失败");
    }

    @Test
    void dotEnvLayerOverridesProcessEnvironment() {
        Map<String, String> process = Map.of("SELECTDB_HOST", "from-process", "SELECTDB_PORT", "9030");
        Map<String, String> outerDir = Map.of("SELECTDB_HOST", "from-outer-dotenv");
        Map<String, String> workspace = Map.of("SELECTDB_HOST", "from-workspace-dotenv", "BOS_BUCKET", "inner");

        // 层序与 mergedEnv 一致：外层在前、工作区在后，后者覆盖前者
        Map<String, String> merged = DefaultSelectDbBootstrap.merge(process, List.of(outerDir, workspace));

        assertThat(merged).containsEntry("SELECTDB_HOST", "from-workspace-dotenv");
        assertThat(merged).containsEntry("BOS_BUCKET", "inner");
        // .env 没写的键仍从进程环境变量取（线上无 .env 时全靠这条）
        assertThat(merged).containsEntry("SELECTDB_PORT", "9030");
    }

    @Test
    void processEnvironmentAloneIsEnoughOnline() {
        Map<String, String> merged = DefaultSelectDbBootstrap.merge(Map.of("SELECTDB_HOST", "h"), List.of());
        assertThat(merged).containsEntry("SELECTDB_HOST", "h");
    }

    @Test
    void parsesDotEnvQuotesCommentsAndInlineEquals() {
        Map<String, String> parsed = DefaultSelectDbBootstrap.parseDotEnv(
                java.nio.file.Path.of("src/test/resources/sample-bootstrap.env"));
        assertThat(parsed).containsEntry("SELECTDB_HOST", "from-dot-env");
        assertThat(parsed).containsEntry("QUOTED", "with = sign");
        assertThat(parsed).doesNotContainKey("#comment");
    }

    /**
     * 线上配置全在 MSE（对进程而言只是 Spring Environment 的一个来源），受控初始化若还去读
     * System.getenv，MSE 里配了也读不到 —— 这条走的是 ApplicationRunner 的真实入口。
     */
    @Test
    void runTakesConfigFromSpringEnvironmentWithoutProcessLookup(@TempDir Path workDir) {
        springEnv.withProperty("SELECTDB_HOST", "selectdb.from-nacos")
                .withProperty("SELECTDB_USER", "nacos-reader")
                .withProperty("SELECTDB_PORT", "9031")
                .withProperty("SELECTDB_DATABASE", "mining");
        when(config.createDatasource(any())).thenReturn(ds());
        when(config.createEmbeddingModel(any())).thenReturn(model());
        when(config.createIndex(any())).thenAnswer(inv -> {
            IndexCommand cmd = inv.getArgument(0);
            return index(100L, cmd.code(), cmd.collectionOrTable(), null, "{}");
        });

        inDir(workDir, () -> bootstrap.run(new DefaultApplicationArguments(new String[0])));

        ArgumentCaptor<DatasourceCommand> captor = ArgumentCaptor.forClass(DatasourceCommand.class);
        verify(config).createDatasource(captor.capture());
        assertThat(captor.getValue().host()).isEqualTo("selectdb.from-nacos");
        assertThat(captor.getValue().username()).isEqualTo("nacos-reader");
        assertThat(captor.getValue().port()).isEqualTo(9031);
        assertThat(captor.getValue().databaseName()).isEqualTo("mining");
    }

    /** 本地口径不能翻转：工作区 .env 依旧压过 Spring Environment / 进程环境变量。 */
    @Test
    void dotEnvStillOverridesSpringEnvironmentLocally(@TempDir Path workDir) throws IOException {
        Files.writeString(workDir.resolve(".env"), "SELECTDB_HOST=from-local-dot-env\n");
        springEnv.withProperty("SELECTDB_HOST", "from-nacos").withProperty("BOS_BUCKET", "from-nacos-bucket");

        Map<String, String> merged = DefaultSelectDbBootstrap.mergedEnv(springEnv, workDir);

        assertThat(merged).containsEntry("SELECTDB_HOST", "from-local-dot-env");
        // .env 没写的键仍从 Spring Environment 取
        assertThat(merged).containsEntry("BOS_BUCKET", "from-nacos-bucket");
    }

    /** 线上镜像里没有 .env：找不到文件就当作没有，不能报错也不能漏掉远端配置。 */
    @Test
    void missingDotEnvFileIsTolerated(@TempDir Path workDir) {
        springEnv.withProperty("SELECTDB_HOST", "selectdb.internal");

        assertThat(DefaultSelectDbBootstrap.mergedEnv(springEnv, workDir))
                .containsEntry("SELECTDB_HOST", "selectdb.internal");
    }

    @Test
    void nacosStaysOffWithoutTheAliAdcTestProfile() throws IOException {
        // 本地（无 profile）绝不连 Nacos：主配置里既不能开启，也不能出现 nacos import
        Map<String, Object> main = rawProps("application.yml");
        assertThat(main).containsEntry("spring.application.name", "knn-search");
        assertThat(main).containsEntry("spring.cloud.nacos.config.enabled", false);
        assertThat(main).doesNotContainKey("spring.config.import");

        // 云上引导文件只负责「去哪儿拉」：Data ID 拼法、命名空间、group 写错就拉不到配置
        Map<String, Object> online = rawProps("application-ali-adc-test.yaml");
        assertThat(online).containsEntry("spring.cloud.nacos.server-addr",
                "mse-21ecb6b0-nacos-ans.mse.aliyuncs.com:8848");
        assertThat(online).containsEntry("spring.cloud.nacos.config.enabled", true);
        assertThat(online).containsEntry("spring.cloud.nacos.config.namespace",
                "96487482-0f5f-432f-9306-050c833a5e52");
        assertThat(online).containsEntry("spring.cloud.nacos.config.group", "DEFAULT_GROUP");
        assertThat(online).containsEntry("spring.cloud.nacos.config.file-extension", "yaml");
        assertThat(online).containsEntry("spring.config.import[0]",
                "nacos:${spring.application.name}-${spring.profiles.active}.yaml");
        // 凭据只能由环境变量注入，仓库里不留明文默认值
        assertThat(online).containsEntry("spring.cloud.nacos.config.access-key", "${NACOS_ACCESS_KEY:}");
        assertThat(online).containsEntry("spring.cloud.nacos.config.secret-key", "${NACOS_SECRET_KEY:}");
    }

    /** 取 yml 里的原始值（不做占位符解析），键名与取值要和线上一字不差。 */
    private static Map<String, Object> rawProps(String resource) throws IOException {
        Map<String, Object> values = new HashMap<>();
        for (PropertySource<?> source : new YamlPropertySourceLoader()
                .load(resource, new ClassPathResource(resource))) {
            if (source instanceof EnumerablePropertySource<?> enumerable) {
                for (String name : enumerable.getPropertyNames()) {
                    values.put(name, enumerable.getProperty(name));
                }
            }
        }
        return values;
    }

    /** mergedEnv 从 user.dir 起向上找 .env，用例得自己指定工作目录才不会读到开发机的 .env。 */
    private static void inDir(Path dir, Runnable action) {
        String original = System.getProperty("user.dir");
        System.setProperty("user.dir", dir.toAbsolutePath().toString());
        try {
            action.run();
        } finally {
            System.setProperty("user.dir", original);
        }
    }

    /**
     * 开关只有「yml 声明的键」与「构造器读的键」完全一致才会生效：
     * 任一处写错，线上置 true 也仍是缺凭据只警告，且不会有任何报错。
     */
    @Test
    void requireStorageSwitchIsDeclaredInYmlAndOverridableByEnvVar() throws java.io.IOException {
        StandardEnvironment env = new StandardEnvironment();
        // 去掉本机环境变量，避免开发机恰好设了同名变量把断言带偏
        env.getPropertySources().remove("systemEnvironment");
        new YamlPropertySourceLoader().load("application", new ClassPathResource("application.yml"))
                .forEach(source -> env.getPropertySources().addFirst(source));

        assertThat(Binder.get(env).bind("mining.bootstrap.require-storage", Boolean.class).get()).isFalse();

        env.getPropertySources().addFirst(
                new MapPropertySource("online", Map.of("MINING_BOOTSTRAP_REQUIRE_STORAGE", "true")));
        assertThat(Binder.get(env).bind("mining.bootstrap.require-storage", Boolean.class).get()).isTrue();

        Constructor<?> ctor = ctor();
        Value annotation = ctor.getParameters()[2].getAnnotation(Value.class);
        assertThat(annotation).isNotNull();
        assertThat(annotation.value()).isEqualTo("${mining.bootstrap.require-storage:false}");
    }

    private static Constructor<?> ctor() {
        try {
            return DefaultSelectDbBootstrap.class
                    .getConstructor(ConfigApplicationService.class, boolean.class, boolean.class, Environment.class);
        } catch (NoSuchMethodException ex) {
            throw new AssertionError("受控初始化构造器签名被改动", ex);
        }
    }
}
