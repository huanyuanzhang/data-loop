package com.deepway.adc.data.management.service.clip;

import com.deepway.adc.data.management.dal.dataobject.clip.ClipFrameDO;
import com.deepway.adc.data.management.enums.clip.ClipFrameBackfillResultEnum;
import com.deepway.adc.data.management.repository.clip.ClipFrameRepository;
import com.deepway.adc.data.management.util.BosUtil;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.nio.charset.StandardCharsets;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * CLIP 帧索引单测：纯 Mockito，不依赖 Spring / DB / MQ / BOS。
 *
 * <p>覆盖两条链路的共同要害：BOS 路径拼接（bos:/ 与 bos:// 两种前缀、尾斜杠有无）、只取帧级 frame_id
 * （index.json 里 channels 下每个通道还有一个同名键，取错数量会翻几十倍）、按 clip_no 覆盖写入时
 * 必须 new 出新 DO（否则审计填充会跳过 updater），以及刷数链路 latest.json 缺失时回退 dm_clip 上的版本。</p>
 */
@ExtendWith(MockitoExtension.class)
class ClipFrameServiceTest {

    /** 取自真实回调报文的 CLIP 全名与标准化版本。 */
    private static final String EXPECT_CLIP_NO = "clip_E2521_1454_20260805_20260805161554978_20260805161624978";
    private static final String EXPECT_VERSION = "20260917152549143";
    /** 不带 bos 前缀的 CLIP 根路径，两种前缀写法都由它拼出来。 */
    private static final String CLIP_ROOT = "adc-data-process-prod/clips/l4/20260805/E2521_1454/" + EXPECT_CLIP_NO;
    /** dm_clip.clip_path 入库时被 @NormalizeBosPath 统一成单斜杠，这是刷数链路实际拿到的形态。 */
    private static final String CLIP_PATH_SINGLE_SLASH = "bos:/" + CLIP_ROOT;
    /** 消息里带的形态：双斜杠且以 / 结尾，用来证明两种写法拼出同一个对象 key。 */
    private static final String CLIP_PATH_DOUBLE_SLASH_TRAILING = "bos://" + CLIP_ROOT + "/";
    private static final String INDEX_RELATIVE = "/clip_standardization/" + EXPECT_VERSION + "/aligned/label_10hz/index.json";
    private static final String EXPECT_INDEX_URI = CLIP_PATH_SINGLE_SLASH + INDEX_RELATIVE;
    private static final String EXPECT_INDEX_URI_DOUBLE_SLASH = "bos://" + CLIP_ROOT + INDEX_RELATIVE;
    private static final String EXPECT_LATEST_URI = CLIP_PATH_SINGLE_SLASH + "/clip_standardization/latest.json";
    private static final String TRACE_TAG = "test-trace";

    /** 取自真实 index.json 的两帧结构：帧级 frame_id 与 channels 下每个通道的 frame_id 值不同，用于证明只取帧级那个。 */
    private static final String INDEX_JSON = "{\"schema_version\":\"aligned/v3\",\"alignment_profile\":\"label_10hz\",\"frame_count\":2,\"frames\":[{\"frame_index\":0,\"frame_id\":\"1791530244300021000\",\"effective_timestamp_ns\":1791530244300021000,\"channels\":{\"front_long_lidar\":{\"frame_id\":\"1791530244299441000\",\"path\":\"parsed/lidar/front_long_lidar/payload.tar\"},\"left_lidar\":{\"frame_id\":\"1791530244300368000\",\"path\":\"parsed/lidar/left_lidar/payload.tar\"}}},{\"frame_index\":1,\"frame_id\":\"1791530244400027000\",\"effective_timestamp_ns\":1791530244400027000,\"channels\":{\"front_long_lidar\":{\"frame_id\":\"1791530244399655000\",\"path\":\"parsed/lidar/front_long_lidar/payload.tar\"}}}]}";
    private static final List<String> EXPECT_FRAME_IDS = List.of("1791530244300021000", "1791530244400027000");
    /** 只有 channels 下的同名 frame_id，没有帧级 frame_id：一个都不该取到。 */
    private static final String INDEX_JSON_WITHOUT_FRAME_LEVEL_ID = "{\"frame_count\":1,\"frames\":[{\"frame_index\":0,\"channels\":{\"front_long_lidar\":{\"frame_id\":\"1791530244299441000\"}}}]}";
    /** latest.json 真实格式，version 就是当前生效的标准化版本。 */
    private static final String LATEST_JSON = "{\"schema_version\":\"clip-standardization-latest/v1\",\"version\":\"" + EXPECT_VERSION + "\",\"path\":\"clip_standardization/" + EXPECT_VERSION + "\",\"clip_no\":\"" + EXPECT_CLIP_NO + "\",\"manifest_sha256\":\"255c6e750cb449960673799adeb2124567559f6e36ef1e7ec572991711c0b3fe\"}";

    private static final byte[] INDEX_JSON_BYTES = INDEX_JSON.getBytes(StandardCharsets.UTF_8);
    private static final byte[] LATEST_JSON_BYTES = LATEST_JSON.getBytes(StandardCharsets.UTF_8);

    @Mock
    private BosUtil bosUtil;
    @Mock
    private ClipFrameRepository clipFrameRepository;

    @InjectMocks
    private ClipFrameServiceImpl clipFrameService;

    @Test
    void saveClipFrames_singleSlashClipPath_buildsIndexUriAndInsertsFrameLevelIds() {
        when(bosUtil.getBytesIfPresent(anyString())).thenReturn(INDEX_JSON_BYTES);
        when(clipFrameRepository.selectByClipNo(EXPECT_CLIP_NO)).thenReturn(null);

        clipFrameService.saveClipFrames(EXPECT_CLIP_NO, CLIP_PATH_SINGLE_SLASH, EXPECT_VERSION, TRACE_TAG);

        ArgumentCaptor<String> uriCaptor = ArgumentCaptor.forClass(String.class);
        verify(bosUtil).getBytesIfPresent(uriCaptor.capture());
        assertEquals(EXPECT_INDEX_URI, uriCaptor.getValue());

        ArgumentCaptor<ClipFrameDO> doCaptor = ArgumentCaptor.forClass(ClipFrameDO.class);
        verify(clipFrameRepository).insert(doCaptor.capture());
        ClipFrameDO saved = doCaptor.getValue();
        assertEquals(EXPECT_CLIP_NO, saved.getClipNo());
        assertEquals(EXPECT_VERSION, saved.getStandardizationVersion());
        assertEquals(EXPECT_FRAME_IDS, saved.getFrameIds());
        assertEquals("system", saved.getCreator());
        assertEquals("system", saved.getUpdater());
        verify(clipFrameRepository, never()).updateById(any());
    }

    @Test
    void saveClipFrames_doubleSlashClipPathWithTrailingSlash_buildsSameObjectKey() {
        when(bosUtil.getBytesIfPresent(anyString())).thenReturn(INDEX_JSON_BYTES);
        when(clipFrameRepository.selectByClipNo(EXPECT_CLIP_NO)).thenReturn(null);

        clipFrameService.saveClipFrames(EXPECT_CLIP_NO, CLIP_PATH_DOUBLE_SLASH_TRAILING, EXPECT_VERSION, TRACE_TAG);

        ArgumentCaptor<String> uriCaptor = ArgumentCaptor.forClass(String.class);
        verify(bosUtil).getBytesIfPresent(uriCaptor.capture());
        // 双斜杠 + 尾斜杠只允许出现一个分隔符，拼错会在 BOS 上变成另一个不存在的 key。
        assertEquals(EXPECT_INDEX_URI_DOUBLE_SLASH, uriCaptor.getValue());
        verify(clipFrameRepository).insert(any());
    }

    @Test
    void saveClipFrames_existingRow_updatesWithNewObjectCarryingOnlyChangedColumns() {
        ClipFrameDO existing = new ClipFrameDO();
        existing.setId(77L);
        existing.setClipNo(EXPECT_CLIP_NO);
        existing.setStandardizationVersion("20260101000000000");
        existing.setFrameIds(List.of("stale"));
        existing.setCreator("system");
        existing.setUpdater("system");
        when(bosUtil.getBytesIfPresent(anyString())).thenReturn(INDEX_JSON_BYTES);
        when(clipFrameRepository.selectByClipNo(EXPECT_CLIP_NO)).thenReturn(existing);

        clipFrameService.saveClipFrames(EXPECT_CLIP_NO, CLIP_PATH_SINGLE_SLASH, EXPECT_VERSION, TRACE_TAG);

        ArgumentCaptor<ClipFrameDO> doCaptor = ArgumentCaptor.forClass(ClipFrameDO.class);
        verify(clipFrameRepository).updateById(doCaptor.capture());
        ClipFrameDO updated = doCaptor.getValue();
        assertEquals(77L, updated.getId());
        assertEquals(EXPECT_VERSION, updated.getStandardizationVersion());
        assertEquals(EXPECT_FRAME_IDS, updated.getFrameIds());
        assertEquals("system", updated.getUpdater());
        assertNull(updated.getClipNo(), "覆盖更新不带 clip_no，避免改唯一键");
        assertNull(updated.getCreator(), "覆盖更新必须 new 出新对象，否则 updater 审计填充会被跳过");
        verify(clipFrameRepository, never()).insert(any());
    }

    @Test
    void saveClipFrames_indexJsonAbsent_skipsWithoutWriting() {
        when(bosUtil.getBytesIfPresent(anyString())).thenReturn(null);

        clipFrameService.saveClipFrames(EXPECT_CLIP_NO, CLIP_PATH_SINGLE_SLASH, EXPECT_VERSION, TRACE_TAG);

        verify(clipFrameRepository, never()).insert(any());
        verify(clipFrameRepository, never()).updateById(any());
    }

    @Test
    void saveClipFrames_noFrameLevelId_skipsWithoutWriting() {
        when(bosUtil.getBytesIfPresent(anyString())).thenReturn(INDEX_JSON_WITHOUT_FRAME_LEVEL_ID.getBytes(StandardCharsets.UTF_8));

        clipFrameService.saveClipFrames(EXPECT_CLIP_NO, CLIP_PATH_SINGLE_SLASH, EXPECT_VERSION, TRACE_TAG);

        verify(clipFrameRepository, never()).insert(any());
        verify(clipFrameRepository, never()).updateById(any());
    }

    @Test
    void saveClipFrames_blankArgs_skipsBeforeTouchingBos() {
        clipFrameService.saveClipFrames(null, CLIP_PATH_SINGLE_SLASH, EXPECT_VERSION, TRACE_TAG);
        clipFrameService.saveClipFrames(EXPECT_CLIP_NO, " ", EXPECT_VERSION, TRACE_TAG);
        clipFrameService.saveClipFrames(EXPECT_CLIP_NO, CLIP_PATH_SINGLE_SLASH, null, TRACE_TAG);

        verify(bosUtil, never()).getBytesIfPresent(anyString());
        verify(clipFrameRepository, never()).insert(any());
        verify(clipFrameRepository, never()).updateById(any());
    }

    @Test
    void backfillClipFrames_latestJsonPresent_usesItsVersion() {
        when(bosUtil.getBytesIfPresent(EXPECT_LATEST_URI)).thenReturn(LATEST_JSON_BYTES);
        when(bosUtil.getBytesIfPresent(EXPECT_INDEX_URI)).thenReturn(INDEX_JSON_BYTES);
        when(clipFrameRepository.selectByClipNo(EXPECT_CLIP_NO)).thenReturn(null);

        // dm_clip 上的版本故意给成一个过期值，证明刷数确实以 latest.json 为准。
        ClipFrameBackfillResultEnum result = clipFrameService.backfillClipFrames(EXPECT_CLIP_NO, CLIP_PATH_SINGLE_SLASH, "20260101000000000", TRACE_TAG);

        assertEquals(ClipFrameBackfillResultEnum.SAVED, result);
        ArgumentCaptor<ClipFrameDO> doCaptor = ArgumentCaptor.forClass(ClipFrameDO.class);
        verify(clipFrameRepository).insert(doCaptor.capture());
        assertEquals(EXPECT_VERSION, doCaptor.getValue().getStandardizationVersion());
        assertEquals(EXPECT_FRAME_IDS, doCaptor.getValue().getFrameIds());
    }

    @Test
    void backfillClipFrames_latestJsonAbsent_fallsBackToClipVersion() {
        when(bosUtil.getBytesIfPresent(EXPECT_LATEST_URI)).thenReturn(null);
        when(bosUtil.getBytesIfPresent(EXPECT_INDEX_URI)).thenReturn(INDEX_JSON_BYTES);
        when(clipFrameRepository.selectByClipNo(EXPECT_CLIP_NO)).thenReturn(null);

        ClipFrameBackfillResultEnum result = clipFrameService.backfillClipFrames(EXPECT_CLIP_NO, CLIP_PATH_SINGLE_SLASH, EXPECT_VERSION, TRACE_TAG);

        assertEquals(ClipFrameBackfillResultEnum.SAVED_BY_FALLBACK, result);
        verify(clipFrameRepository).insert(any());
    }

    @Test
    void backfillClipFrames_latestJsonWithoutVersionField_fallsBackToClipVersion() {
        when(bosUtil.getBytesIfPresent(EXPECT_LATEST_URI)).thenReturn("{\"schema_version\":\"clip-standardization-latest/v1\"}".getBytes(StandardCharsets.UTF_8));
        when(bosUtil.getBytesIfPresent(EXPECT_INDEX_URI)).thenReturn(INDEX_JSON_BYTES);
        when(clipFrameRepository.selectByClipNo(EXPECT_CLIP_NO)).thenReturn(null);

        ClipFrameBackfillResultEnum result = clipFrameService.backfillClipFrames(EXPECT_CLIP_NO, CLIP_PATH_SINGLE_SLASH, EXPECT_VERSION, TRACE_TAG);

        assertEquals(ClipFrameBackfillResultEnum.SAVED_BY_FALLBACK, result);
        verify(clipFrameRepository).insert(any());
    }

    @Test
    void backfillClipFrames_noVersionAnywhere_returnsVersionMissingWithoutReadingIndex() {
        when(bosUtil.getBytesIfPresent(EXPECT_LATEST_URI)).thenReturn(null);

        ClipFrameBackfillResultEnum result = clipFrameService.backfillClipFrames(EXPECT_CLIP_NO, CLIP_PATH_SINGLE_SLASH, "", TRACE_TAG);

        assertEquals(ClipFrameBackfillResultEnum.VERSION_MISSING, result);
        // 版本都没定下来，就不该去试 index.json，白下载一次 3.6MB。
        verify(bosUtil, never()).getBytesIfPresent(EXPECT_INDEX_URI);
        verify(clipFrameRepository, never()).insert(any());
    }

    @Test
    void backfillClipFrames_indexJsonAbsent_returnsIndexMissing() {
        when(bosUtil.getBytesIfPresent(EXPECT_LATEST_URI)).thenReturn(LATEST_JSON_BYTES);
        when(bosUtil.getBytesIfPresent(EXPECT_INDEX_URI)).thenReturn(null);

        ClipFrameBackfillResultEnum result = clipFrameService.backfillClipFrames(EXPECT_CLIP_NO, CLIP_PATH_SINGLE_SLASH, null, TRACE_TAG);

        assertEquals(ClipFrameBackfillResultEnum.INDEX_MISSING, result);
        verify(clipFrameRepository, never()).insert(any());
        verify(clipFrameRepository, never()).updateById(any());
    }

    @Test
    void backfillClipFrames_noFrameLevelId_returnsFrameEmpty() {
        when(bosUtil.getBytesIfPresent(EXPECT_LATEST_URI)).thenReturn(LATEST_JSON_BYTES);
        when(bosUtil.getBytesIfPresent(EXPECT_INDEX_URI)).thenReturn(INDEX_JSON_WITHOUT_FRAME_LEVEL_ID.getBytes(StandardCharsets.UTF_8));

        ClipFrameBackfillResultEnum result = clipFrameService.backfillClipFrames(EXPECT_CLIP_NO, CLIP_PATH_SINGLE_SLASH, null, TRACE_TAG);

        assertEquals(ClipFrameBackfillResultEnum.FRAME_EMPTY, result);
        verify(clipFrameRepository, never()).insert(any());
    }

    @Test
    void backfillClipFrames_blankClipPath_returnsClipPathMissingWithoutTouchingBos() {
        ClipFrameBackfillResultEnum result = clipFrameService.backfillClipFrames(EXPECT_CLIP_NO, null, EXPECT_VERSION, TRACE_TAG);

        assertEquals(ClipFrameBackfillResultEnum.CLIP_PATH_MISSING, result);
        verify(bosUtil, never()).getBytesIfPresent(anyString());
        verify(clipFrameRepository, never()).insert(any());
    }
}
