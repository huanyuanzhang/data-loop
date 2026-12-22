package com.deepway.adc.data.management.mq.consumer.strategy;

import com.deepway.adc.data.management.dal.dataobject.clip.ClipDO;
import com.deepway.adc.data.management.framework.biz.config.DataBizProperties;
import com.deepway.adc.data.management.framework.datalake.DataLakeTenantResolver;
import com.deepway.adc.data.management.framework.datalake.config.DataLakeProperties;
import com.deepway.adc.data.management.service.clip.ArtifactService;
import com.deepway.adc.data.management.service.clip.ClipFrameService;
import com.deepway.adc.data.management.service.clip.ClipService;
import com.deepway.adc.data.management.service.slice.SliceDataService;
import org.apache.rocketmq.client.apis.consumer.ConsumeResult;
import org.apache.rocketmq.client.apis.message.MessageView;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import org.springframework.test.util.ReflectionTestUtils;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 帧索引旁路分支的隔离性单测：证明它挂在 ClipStandardizeCallbackConsumerStrategy 里不会改变消费结果。
 *
 * <p>这条分支加在「产物落库 + Clip 状态置为已标准化」之后，共用 consume 的兜底 catch。一旦它把异常抛出去，
 * 整条消息会被判 FAILURE 重投，而重投意味着 Redisson 加锁、产物覆盖写入、Clip 状态更新整套主链路白跑一遍。
 * 所以这里用一个真实形态的回调报文跑通主链路，再让帧索引分支抛异常，断言消费结果仍是 SUCCESS。</p>
 */
@ExtendWith(MockitoExtension.class)
class ClipStandardizeCallbackConsumerStrategyTest {

    private static final String CLIP_NO = "clip_E2521_1454_20260805_20260805161554978_20260805161624978";
    private static final String CLIP_PATH = "bos:/adc-data-process-prod/clips/l4/20260805/E2521_1454/" + CLIP_NO;
    private static final String VERSION = "20260917152549143";
    private static final String FINGERPRINT = "255c6e750cb449960673799adeb2124567559f6e36ef1e7ec572991711c0b3fe";
    private static final String INSTANCE_CODE = "pipe_run_20261012120801161";
    private static final Long TENANT_ID = 4L;
    private static final Long CLIP_ID = 77L;
    /** 真实形态的成功回调报文：inputs 带 clip_no 与 tenant_id，outputs 带版本、指纹与一条产物。 */
    private static final String CALLBACK_BODY = "{\"status\":\"SUCCEEDED\",\"instanceCode\":\"" + INSTANCE_CODE + "\",\"pipelineInstanceId\":1001,\"inputs\":{\"clip_no\":\"" + CLIP_NO + "\",\"tenant_id\":" + TENANT_ID + "},\"outputs\":{\"standardization_version\":\"" + VERSION + "\",\"standardization_fingerprint\":\"" + FINGERPRINT + "\",\"artifacts\":[{\"path\":\"" + CLIP_PATH + "/clip_standardization/" + VERSION + "/manifest.json\",\"type\":\"clip.standardization\",\"name\":\"manifest.json\",\"format\":\"json\",\"size_bytes\":2048,\"checksum\":\"abc123\"}]}}";

    @Mock
    private DataLakeProperties dataLakeProperties;
    @Mock
    private DataLakeTenantResolver dataLakeTenantResolver;
    @Mock
    private DataBizProperties dataBizProperties;
    @Mock
    private ClipService clipService;
    @Mock
    private ArtifactService artifactService;
    @Mock
    private RedissonClient redissonClient;
    @Mock
    private SliceDataService sliceDataService;
    @Mock
    private RLock artifactLock;
    @Mock
    private ClipFrameService clipFrameService;
    @Mock
    private MessageView messageView;

    private ClipStandardizeCallbackConsumerStrategy strategy;

    @BeforeEach
    void setUp() throws InterruptedException {
        // 策略类是 @RequiredArgsConstructor，帧索引 Service 是后加的 @Resource 字段，@InjectMocks 只会走构造注入，这里显式塞进去。
        strategy = new ClipStandardizeCallbackConsumerStrategy(dataLakeProperties, dataLakeTenantResolver, dataBizProperties, clipService, artifactService, redissonClient, sliceDataService);
        ReflectionTestUtils.setField(strategy, "clipFrameService", clipFrameService);
        when(messageView.getBody()).thenReturn(ByteBuffer.wrap(CALLBACK_BODY.getBytes(StandardCharsets.UTF_8)));
        when(dataLakeTenantResolver.resolveCallbackTenantId(anyLong())).thenReturn(TENANT_ID);
        ClipDO clipDO = new ClipDO();
        clipDO.setId(CLIP_ID);
        clipDO.setClipNo(CLIP_NO);
        clipDO.setClipPath(CLIP_PATH);
        when(clipService.getByClipNo(CLIP_NO)).thenReturn(clipDO);
        when(redissonClient.getLock(anyString())).thenReturn(artifactLock);
        when(artifactLock.tryLock(5, 30, TimeUnit.SECONDS)).thenReturn(true);
        when(artifactLock.isHeldByCurrentThread()).thenReturn(true);
        when(artifactService.replaceArtifactWithLineage(any(), any())).thenReturn(1L);
    }

    @Test
    void consume_frameBranchThrows_stillReturnsSuccessAndMainChainAlreadyDone() {
        doThrow(new IllegalStateException("BOS 挂了")).when(clipFrameService).saveClipFrames(anyString(), anyString(), anyString(), anyString());

        assertEquals(ConsumeResult.SUCCESS, strategy.consume(messageView), "帧索引分支抛异常不能把消费结果变成 FAILURE，否则整条消息重投会把产物落库再跑一遍");

        // 主链路确实跑完了：Clip 状态更新在帧索引之前，帧索引炸了也不能回滚它。
        verify(clipService).updateClipById(any(ClipDO.class));
        verify(artifactLock).unlock();
    }

    @Test
    void consume_frameBranchGetsClipPathAndVersionFromUpdatedClip() {
        assertEquals(ConsumeResult.SUCCESS, strategy.consume(messageView));

        // clip_path 取库里已归一化的值（bos:/ 单斜杠），版本取刚写进 clipDO 的那个，不依赖 outputs 里有没有带 clip_path。
        verify(clipFrameService).saveClipFrames(CLIP_NO, CLIP_PATH, VERSION, INSTANCE_CODE);
    }
}
