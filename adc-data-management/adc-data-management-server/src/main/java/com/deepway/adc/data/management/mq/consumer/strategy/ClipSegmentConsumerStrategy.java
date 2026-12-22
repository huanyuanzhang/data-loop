package com.deepway.adc.data.management.mq.consumer.strategy;

import cn.hutool.core.util.StrUtil;
import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONArray;
import com.alibaba.fastjson.JSONObject;
import com.deepway.adc.data.management.dal.dataobject.clip.ArtifactDO;
import com.deepway.adc.data.management.dal.dataobject.clip.ClipBagFileRefDO;
import com.deepway.adc.data.management.dal.dataobject.clip.ClipDO;
import com.deepway.adc.data.management.dal.dataobject.rawdata.BagFileDO;
import com.deepway.adc.data.management.dal.dataobject.slice.SliceDataDO;
import com.deepway.adc.data.management.dal.mysql.rawdata.BagFileMapper;
import com.deepway.adc.data.management.dal.mysql.rawdata.RawDataMapper;
import com.deepway.adc.data.management.enums.clip.*;
import com.deepway.adc.data.management.enums.pipeline.PipelineInstanceStatusEnum;
import com.deepway.adc.data.management.enums.rawdata.RawDataStatusEnum;
import com.deepway.adc.data.management.framework.datalake.DataLakeTenantResolver;
import com.deepway.adc.data.management.framework.datalake.config.DataLakeProperties;
import com.deepway.adc.data.management.service.clip.ArtifactService;
import com.deepway.adc.data.management.service.clip.ClipBagFileRefService;
import com.deepway.adc.data.management.service.clip.ClipService;
import com.deepway.adc.data.management.service.pipeline.response.PipelineCallBackResponse;
import com.deepway.adc.data.management.service.slice.SliceDataService;
import com.deepway.adc.data.management.util.StoragePathUtil;
import com.deepway.adc.framework.tenant.core.context.TenantContextHolder;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.rocketmq.client.apis.consumer.ConsumeResult;
import org.apache.rocketmq.client.apis.message.MessageView;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.math.BigInteger;
import java.math.RoundingMode;
import java.nio.ByteBuffer;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * input:
 * {
 * "vechile_id": "",
 * "collaect_date": "",
 * "input_path_list": [
 * "bos://adc-raw-prod/l4/20260714/E2521_1042"
 * // "bos://adc-raw-prod/l4/20260714/E2521_1042/Master",
 * // "bos://adc-raw-prod/l4/20260714/E2521_1042/Slave"
 * ],
 * "source_type": "PINGCODE",
 * "source_ref_id": "L4-1334",
 * "cut_source_type": "raw/slice",
 * "cut_source_id": "data_no1",
 * "anchor_time_ns": "纳秒" // 纳秒，可能为空或者null，为空时表示表示转全量时间的数据
 * }
 */

/**
 * output:
 * {
 *     "bag_files": [ // 该clip 实际上的输入的bag文件列表，包含每个bag的路径和时间范围,
 *         {
 *             "bag_path": "bos://adc-raw-prod/l4/20260714/E2521_1042/xxx_20260714112200_20260714112300.db3",
 *             "start_ns": 1720930950123000000,
 *             "end_ns": 1720930980456000000
 *         },
 *         {
 *
 *         }
 *     ],
 *     "clip":{
 *         "clip_no": "clip_{vehicle_id}_{YYYYMMDD}_{start}_{end}", //  -- start/end 格式：YYYYMMDDHHmmssSSS（毫秒精度) {start}_{end}均为输出clip的时间
 *         "clip_path": "bos:/adc-data-process-prod/clips/l4/20260714/E2521_1042/clip_{vehicle_id}_{YYYYMMDD}_{start}_{end}/",
 *         "start_ns": "纳秒", // 输出clip的起始时间，单位纳秒
 *         "end_ns": "纳秒", // 输出clip的结束时间，单位纳秒
 *     },
 *     "raw_segment": {
 *         "raw_segment_path": "bos:/adc-data-process-prod/clips/l4/20260714/E2521_1042/clip_{vehicle_id}_{YYYYMMDD}_{start}_{end}/raw_segment/clip_{vehicle_id}_{YYYYMMDD}_{start}_{end}.db3",
 *         "raw_segment_format": "db3", // 输出raw_segment的格式，db3/ebag
 *         "size_bytes": 52428800, // 输出raw_segment文件的大小，单位字节
 *         "start_ns": "纳秒", // 输出raw_segment文件的起始时间，单位纳秒
 *         "end_ns": "纳秒", // 输出raw_segment文件的结束时间，单位纳秒
 *         "topic_count": 42,
 *         "message_count": 185000,
 *     },
 *     "time_window": { // 切分数据的时间窗口，单位秒，slice为anchor_time前22后10s，左闭右开，如果不传anchor_time，则去除time_window
 *         "before_sec": 22,
 *         "after_sec": 10
 *     }
 * }
 */

/**
 * 切Clip流水线回调消费策略
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class ClipSegmentConsumerStrategy implements DataLakeEventConsumerStrategy {

    private static final long NANOS_PER_SECOND = 1_000_000_000L;

    /** 回写来源数据的失败原因最大长度（对应 error_message varchar(1024)） */
    private static final int ERROR_MESSAGE_MAX_LENGTH = 1000;

    private final DataLakeProperties dataLakeProperties;
    private final DataLakeTenantResolver dataLakeTenantResolver;
    private final ClipService clipService;
    private final ArtifactService artifactService;
    private final BagFileMapper bagFileMapper;
    private final ClipBagFileRefService clipBagFileRefService;
    private final SliceDataService sliceDataService;
    private final RawDataMapper rawDataMapper;

    @Override
    public String getTag() {
        return dataLakeProperties.getMqTagClipSegmentCallBack();
    }

    @Override
    public ConsumeResult consume(MessageView messageView) {
        try {
            ByteBuffer bodyBuffer = messageView.getBody();
            byte[] bodyBytes = new byte[bodyBuffer.remaining()];
            bodyBuffer.get(bodyBytes);
            PipelineCallBackResponse message = JSON.parseObject(bodyBytes, PipelineCallBackResponse.class);

            log.info("ClipSegmentConsumer,开始消费,instanceCode:{}, status:{},message:{}",
                    message.getInstanceCode(), message.getStatus(), JSONObject.toJSONString(message));
            JSONObject inputs = message.getInputs();
            if (message.getInputs() == null) {
                log.error("ClipSegmentConsumer,inputs为空,instanceCode:{}", message.getInstanceCode());
                return ConsumeResult.SUCCESS;
            }

            // 优先使用input中的租户ID，没有则默认L4租户
            Long tenantId = dataLakeTenantResolver.resolveCallbackTenantId(inputs.getLong("tenant_id"));
            TenantContextHolder.setTenantId(tenantId);

            if (!PipelineInstanceStatusEnum.SUCCEEDED.getStatus().equalsIgnoreCase(message.getStatus())) {
                // 终态失败/取消：回写来源数据（slice/raw）为 clip_failed 并记录失败原因，暴露给人工排查
                if (isTerminalFailure(message.getStatus())) {
                    updateSourceClipStatus(message.getInputs(), false, message.getErrorMessage());
                }
                log.info("ClipSegmentConsumer,流水线未成功,跳过,instanceCode:{}, status:{}",
                        message.getInstanceCode(), message.getStatus());
                return ConsumeResult.SUCCESS;
            }

//            if (!StrUtil.equals(message.getPipelineId(), dataBizProperties.getClipSegmentPipelineId())) {
//                log.warn("ClipSegmentConsumer,pipelineId不匹配,跳过,expected:{}, actual:{}",
//                        dataBizProperties.getClipSegmentPipelineId(), message.getPipelineId());
//                return ConsumeResult.SUCCESS;
//            }

            if (message.getInputs() == null || message.getOutputs() == null) {
                log.error("ClipSegmentConsumer,inputs或outputs为空,instanceCode:{}", message.getInstanceCode());
                return ConsumeResult.SUCCESS;
            }

            JSONObject clipJson = message.getOutputs();
            // 实际完成切分入库才视为成功；关键字段缺失等未处理场景回写 clip_failed，暴露给人工排查
            boolean processed = processClip(clipJson, message, tenantId);
            updateSourceClipStatus(message.getInputs(), processed, null);

            log.info("ClipSegmentConsumer,消费完成,instanceCode:{}", message.getInstanceCode());
            return ConsumeResult.SUCCESS;
        } catch (Exception e) {
            log.error("ClipSegmentConsumer,消费失败,messageId:{}, error:{}",
                    messageView.getMessageId(), e.getMessage(), e);
            return ConsumeResult.FAILURE;
        } finally {
            TenantContextHolder.clear();
        }
    }

    /**
     * 流水线终态失败判定：FAILED（失败）与 CANCELED（取消）均视为切分失败。
     */
    private static boolean isTerminalFailure(String status) {
        return PipelineInstanceStatusEnum.FAILED.getStatus().equalsIgnoreCase(status)
                || PipelineInstanceStatusEnum.CANCELED.getStatus().equalsIgnoreCase(status);
    }

    /**
     * 回写切分来源数据状态：根据 input 中的 cut_source_type/cut_source_id，
     * 将 slice/raw 记录状态置为 clip_completed（成功）或 clip_failed（失败/取消）。
     * 失败时同时保存流水线 errorMessage 到 clip_error_message（成功时置空），供页面排查展示。
     * 回写失败仅记日志，不影响主消费流程。
     */
    private void updateSourceClipStatus(JSONObject inputs, boolean success, String errorMessage) {
        if (inputs == null) {
            return;
        }
        String cutSourceType = inputs.getString("cut_source_type");
        String cutSourceId = inputs.getString("cut_source_id");
        if (StrUtil.isBlank(cutSourceType) || StrUtil.isBlank(cutSourceId)) {
            log.warn("ClipSegmentConsumer,cut_source_type或cut_source_id为空,跳过来源状态回写");
            return;
        }
        String status = success ? RawDataStatusEnum.CLIP_COMPLETED.getStatus()
                : RawDataStatusEnum.CLIP_FAILED.getStatus();
        // 防御性截断，避免超长 errorMessage 超出列宽导致回写失败
        String errorMessageToSave = StrUtil.isBlank(errorMessage) ? null
                : (errorMessage.length() > ERROR_MESSAGE_MAX_LENGTH
                        ? errorMessage.substring(0, ERROR_MESSAGE_MAX_LENGTH) : errorMessage);
        try {
            int updated;
            if (ClipCutSourceTypeEnum.SLICE_DATA.getType().equalsIgnoreCase(cutSourceType)) {
                updated = sliceDataService.updateStatusBySliceDataNo(cutSourceId, status, errorMessageToSave);
            } else if (ClipCutSourceTypeEnum.RAW_DATA.getType().equalsIgnoreCase(cutSourceType)) {
                updated = rawDataMapper.updateStatusByRawDataNo(cutSourceId, status, errorMessageToSave);
            } else {
                log.warn("ClipSegmentConsumer,未知cut_source_type:{},跳过来源状态回写", cutSourceType);
                return;
            }
            if (updated == 0) {
                // 终态保护：raw 数据已是 clip_completed 时，迟到/重投的失败回调不允许降级终态
                log.warn("ClipSegmentConsumer,来源数据状态未更新(不存在或已终态),cutSourceType:{}, cutSourceId:{}, status:{}",
                        cutSourceType, cutSourceId, status);
                return;
            }
            log.info("ClipSegmentConsumer,回写来源数据状态完成,cutSourceType:{}, cutSourceId:{}, status:{}",
                    cutSourceType, cutSourceId, status);
        } catch (Exception e) {
            log.error("ClipSegmentConsumer,回写来源数据状态失败,cutSourceType:{}, cutSourceId:{}, status:{}",
                    cutSourceType, cutSourceId, status, e);
        }
    }

    /**
     * 处理切分回调：入库 clip、保存 bag 关联、处理 raw_segment artifact 并按需重触发标准化。
     *
     * @return true 表示实际完成处理（走到标准化判断环节）；false 表示关键字段缺失未处理
     */
    private boolean processClip(JSONObject clipJson, PipelineCallBackResponse message, Long tenantId) {
        JSONObject clipInfo = clipJson.getJSONObject("clip");
        if (clipInfo == null) {
            log.warn("ClipSegmentConsumer,clip对象为空,跳过");
            return false;
        }

        String clipNo = clipInfo.getString("clip_no");
        if (StrUtil.isBlank(clipNo)) {
            log.warn("ClipSegmentConsumer,clip_no为空,跳过");
            return false;
        }

        // raw_segment 提前解析：路径与 checksum 供 artifact 落库及标准化重触发判断
        JSONObject rawSegment = clipJson.getJSONObject("raw_segment");
        String rawSegmentPath = rawSegment != null ? rawSegment.getString("raw_segment_path") : null;

        //组装clipDO
        ClipDO incoming = buildClipDO(clipInfo, clipJson, message, tenantId);
        boolean clipNewlyCreated = false;
        ClipDO clipDO;
        try {
            clipService.createClip(incoming);
            clipNewlyCreated = true;
            clipDO = incoming;
        } catch (DuplicateKeyException e) {
            // 重切回调：覆盖时间范围、路径、元数据等可变字段，保留 id 与已流转的状态
            clipDO = clipService.getByClipNo(clipNo);
            if (clipDO != null && clipDO.getId() != null) {
                updateExistingClip(clipDO, incoming);
            }
        }

        if (clipDO == null || clipDO.getId() == null) {
            log.error("ClipSegmentConsumer,Clip记录不存在且无法获取ID,跳过,clipNo:{}", clipNo);
            return false;
        }
        log.info("ClipSegmentConsumer,{}Clip记录,clipNo:{}, id:{}",
                clipNewlyCreated ? "插入" : "更新", clipNo, clipDO.getId());

        // 首次创建 clip 时，保存 clip 与 bag_file 的关联关系
        if (clipNewlyCreated) {
            if (ClipCutSourceTypeEnum.RAW_DATA.getType().equalsIgnoreCase(clipDO.getCutSourceType())) {
                saveClipBagFileRefs(clipJson, clipDO.getId());
            }
        }

        if (rawSegment == null) {
            log.warn("ClipSegmentConsumer,raw_segment为空,跳过Artifact,clipNo:{}", clipNo);
            return false;
        }

        if (StrUtil.isBlank(rawSegmentPath)) {
            log.warn("ClipSegmentConsumer,raw_segment_path为空,跳过Artifact,clipNo:{}", clipNo);
            return false;
        }

        handleArtifactAndStandardize(rawSegment, clipDO, rawSegmentPath, message, tenantId);
        return true;
    }

    /**
     * clip 已存在（重切回调）：仅覆盖时间范围、路径、元数据等可变字段，
     * 保留 id、processStatus/qualityStatus/lifecycleStatus（可能已流转到标准化、标注等后续状态）。
     */
    private void updateExistingClip(ClipDO existing, ClipDO incoming) {
        if (!isClipFieldChanged(existing, incoming)) {
            log.info("ClipSegmentConsumer,Clip已存在且可变字段无变化,跳过更新,clipNo:{}, id:{}",
                    existing.getClipNo(), existing.getId());
            return;
        }

        // 局部更新：新对象仅携带 id + 可变字段，避免把查询出的完整实体回写，
        // 覆盖其他逻辑（标准化、标注等）刚更新过的状态类字段
        ClipDO update = new ClipDO();
        update.setId(existing.getId());
        update.setVehicleId(incoming.getVehicleId());
        update.setSourceType(incoming.getSourceType());
        update.setSourceRefId(incoming.getSourceRefId());
        update.setPingCodeId(incoming.getPingCodeId());
        update.setCutSourceType(incoming.getCutSourceType());
        update.setCutSourceId(incoming.getCutSourceId());
        update.setStartTimeNs(incoming.getStartTimeNs());
        update.setEndTimeNs(incoming.getEndTimeNs());
        update.setStartTime(incoming.getStartTime());
        update.setEndTime(incoming.getEndTime());
        update.setDurationSec(incoming.getDurationSec());
        update.setClipPath(incoming.getClipPath());
        update.setMetadata(incoming.getMetadata());
        update.setUpdater("clip-segment-callback");
        clipService.updateClipById(update);
        log.info("ClipSegmentConsumer,Clip已存在,更新可变字段,clipNo:{}, id:{}", existing.getClipNo(), existing.getId());
    }

    /**
     * 重切回调可变字段是否有变化：全部一致则无需触发 DB 更新（避免无意义的写放大与 update_time 刷新）。
     */
    private boolean isClipFieldChanged(ClipDO existing, ClipDO incoming) {
        return !Objects.equals(existing.getVehicleId(), incoming.getVehicleId())
                || !Objects.equals(existing.getSourceType(), incoming.getSourceType())
                || !Objects.equals(existing.getSourceRefId(), incoming.getSourceRefId())
                || !Objects.equals(existing.getCutSourceType(), incoming.getCutSourceType())
                || !Objects.equals(existing.getCutSourceId(), incoming.getCutSourceId())
                || !Objects.equals(existing.getStartTimeNs(), incoming.getStartTimeNs())
                || !Objects.equals(existing.getEndTimeNs(), incoming.getEndTimeNs())
                || !Objects.equals(existing.getStartTime(), incoming.getStartTime())
                || !Objects.equals(existing.getEndTime(), incoming.getEndTime())
                || !Objects.equals(existing.getDurationSec(), incoming.getDurationSec())
                || !Objects.equals(existing.getClipPath(), StoragePathUtil.normalize(incoming.getClipPath()))
                || !Objects.equals(existing.getMetadata(), incoming.getMetadata());
    }

    /**
     * 统一处理 raw_segment artifact 与标准化触发（不区分 clip 是否新插入）：
     * artifact 不存在 → 插入，成功则触发标准化（DuplicateKey 说明其他线程正在插入并会触发标准化，此处不做处理）；
     * artifact 存在 → checksum 与本次 output 不一致说明 raw_segment 重新生成过，覆盖更新 artifact 并重触发标准化；
     * checksum 一致或本次未输出 checksum → 不做任何事。
     */
    private void handleArtifactAndStandardize(JSONObject rawSegment, ClipDO clipDO, String rawSegmentPath,
                                              PipelineCallBackResponse message, Long tenantId) {
        ArtifactDO existing = artifactService.getByClipIdAndType(
                clipDO.getId(), ClipArtifactTypeEnum.RAW_SEGMENT.getType());
        if (existing == null) {
            ArtifactDO artifactDO = buildArtifactDO(rawSegment, clipDO.getId(), clipDO.getClipNo(), message, tenantId);
            try {
                artifactService.createArtifact(artifactDO);
                log.info("ClipSegmentConsumer,插入Artifact记录,clipNo:{}, rawSegmentPath:{}, artifactId:{}",
                        clipDO.getClipNo(), rawSegment.getString("raw_segment_path"), artifactDO.getId());
            } catch (DuplicateKeyException e) {
                log.info("ClipSegmentConsumer,raw_segment Artifact已被并发插入,跳过,clipId:{}", clipDO.getId());
                return;
            }
            triggerStandardizePipeline(clipDO, rawSegmentPath);
            return;
        }

        String incomingChecksum = rawSegment.getString("checksum");
        if (StrUtil.isBlank(incomingChecksum) || incomingChecksum.equals(existing.getChecksum())) {
            return;
        }

        // checksum 变化：条件更新（仅当 checksum 仍为读取到的旧值时生效），
        // 更新行数为 0 说明已被并发回调覆盖，本线程放弃重触发标准化
        ArtifactDO fresh = buildArtifactDO(rawSegment, clipDO.getId(), clipDO.getClipNo(), message, tenantId);
        fresh.setId(existing.getId());
        int updated = artifactService.updateArtifactByIdAndOldChecksum(fresh, existing.getChecksum());
        if (updated == 0) {
            log.info("ClipSegmentConsumer,checksum已被并发更新,放弃重触发标准化,clipNo:{}, oldChecksum:{}",
                    clipDO.getClipNo(), existing.getChecksum());
            return;
        }
        log.info("ClipSegmentConsumer,checksum变化,重触发标准化,clipNo:{}, oldChecksum:{}, newChecksum:{}",
                clipDO.getClipNo(), existing.getChecksum(), incomingChecksum);
        triggerStandardizePipeline(clipDO, rawSegmentPath);
    }

    /**
     * 解析 clips[].bag_files，根据 relative_path 提取文件名查询 dm_bag_file，
     * 再通过去除 bos:/ 或 bos:// 前缀后的路径进行精确匹配，写入 dm_clip_bag_file_ref。
     * start_ns/end_ns 取 clip 与 bag_file 时间范围的交集：max(clip.start, bag.start) ~ min(clip.end, bag.end)。
     * bag_file 的时间优先从 bag_files JSON 中获取，JSON 中没有时回退到 dm_bag_file 表中的时间。
     */
    private void saveClipBagFileRefs(JSONObject clipJson, Long clipId) {
        JSONObject clipInfo = clipJson.getJSONObject("clip");
        String clipNo = clipInfo != null ? clipInfo.getString("clip_no") : null;
        Long clipStartNs = clipInfo != null ? clipInfo.getLong("start_ns") : null;
        Long clipEndNs = clipInfo != null ? clipInfo.getLong("end_ns") : null;

        JSONArray bagFiles = clipJson.getJSONArray("bag_files");
        if (bagFiles == null || bagFiles.isEmpty()) {
            log.info("ClipSegmentConsumer,bag_files为空,跳过关联,clipNo:{}", clipNo);
            return;
        }
        // 从 relative_path 中提取文件名，用于批量查询 dm_bag_file
        List<String> fileNames = new ArrayList<>(bagFiles.size());
        for (int i = 0; i < bagFiles.size(); i++) {
            JSONObject bf = bagFiles.getJSONObject(i);
            String relativePath = bf.getString("relative_path");
            String fileName = extractFileName(relativePath);
            if (StrUtil.isNotBlank(fileName)) {
                fileNames.add(fileName);
            }
        }
        if (fileNames.isEmpty()) {
            log.warn("ClipSegmentConsumer,bag_files中无有效relative_path,跳过关联,clipNo:{}", clipNo);
            return;
        }
        // 批量查询 dm_bag_file
        List<BagFileDO> bagFileDOs = bagFileMapper.selectByFileNames(fileNames);
        if (bagFileDOs.isEmpty()) {
            log.warn("ClipSegmentConsumer,未匹配到dm_bag_file记录,clipNo:{}, fileNameCount:{}", clipNo, fileNames.size());
            return;
        }
        // 按去除 bos:/ 或 bos:// 前缀后的 fileUri 建立索引，用于精确路径匹配
        Map<String, BagFileDO> bagFileMap = bagFileDOs.stream()
                .collect(Collectors.toMap(
                        bf -> normalizeBosPath(bf.getFileUri()),
                        Function.identity(), (a, b) -> a));

        List<ClipBagFileRefDO> refs = new ArrayList<>();
        for (int i = 0; i < bagFiles.size(); i++) {
            JSONObject bf = bagFiles.getJSONObject(i);
            String sourceUri = bf.getString("source_uri");
            String relativePath = bf.getString("relative_path");
            // source_uri 拼接 relative_path 才是完整的 bag 文件路径
            String fullBagPath = concatPath(sourceUri, relativePath);
            String normalizedPath = normalizeBosPath(fullBagPath);
            BagFileDO bagFile = bagFileMap.get(normalizedPath);
            if (bagFile == null) {
                log.warn("ClipSegmentConsumer,relative_path未精确匹配到bag_file,clipNo:{}, sourceUri:{}, relativePath:{}, fullBagPath:{}, normalized:{}",
                        clipNo, sourceUri, relativePath, fullBagPath, normalizedPath);
                continue;
            }
            // 优先从 JSON 获取 bag 的起止时间，没有则回退到数据库
            Long bagStartNs = bf.getLong("start_ns");
            Long bagEndNs = bf.getLong("end_ns");
            if (bagStartNs == null && bagFile.getStartTime() != null) {
                bagStartNs = bagFile.getStartTime().atZone(ZoneId.systemDefault()).toInstant().toEpochMilli() * 1_000_000L;
            }
            if (bagEndNs == null && bagFile.getEndTime() != null) {
                bagEndNs = bagFile.getEndTime().atZone(ZoneId.systemDefault()).toInstant().toEpochMilli() * 1_000_000L;
            }
            // 取 clip 和 bag 时间范围的交集
            Long refStartNs = maxNs(clipStartNs, bagStartNs);
            Long refEndNs = minNs(clipEndNs, bagEndNs);
            if (refStartNs == null || refEndNs == null || refStartNs > refEndNs) {
                log.warn("ClipSegmentConsumer,bag_file与clip时间无交集,跳过,clipNo:{}, bagPath:{}, clipStart:{}, clipEnd:{}, bagStart:{}, bagEnd:{}",
                        clipNo, fullBagPath, clipStartNs, clipEndNs, bagStartNs, bagEndNs);
                continue;
            }
            ClipBagFileRefDO ref = new ClipBagFileRefDO();
            ref.setClipId(clipId);
            ref.setBagFileId(bagFile.getId());
            ref.setStartNs(refStartNs);
            ref.setEndNs(refEndNs);
            refs.add(ref);
        }
        if (!refs.isEmpty()) {
            clipBagFileRefService.saveBatchIfNotExist(refs);
            log.info("ClipSegmentConsumer,保存ClipBagFileRef完成,clipNo:{}, refCount:{}", clipNo, refs.size());
        }
    }

    /**
     * 从相对路径中提取文件名（最后一个 / 之后的部分）。
     */
    private static String extractFileName(String relativePath) {
        if (StrUtil.isBlank(relativePath)) {
            return null;
        }
        int idx = relativePath.lastIndexOf('/');
        return idx >= 0 ? relativePath.substring(idx + 1) : relativePath;
    }

    /**
     * 拼接基础路径和相对路径，自动处理 / 分隔符。
     */
    private static String concatPath(String base, String relative) {
        if (StrUtil.isBlank(base)) {
            return relative;
        }
        if (StrUtil.isBlank(relative)) {
            return base;
        }
        return StoragePathUtil.join(base, relative);
    }

    /**
     * 去除 BOS 路径前缀（bos:// 或 bos:/），返回标准化后的路径用于精确匹配。
     */
    private static String normalizeBosPath(String path) {
        if (StrUtil.isBlank(path)) {
            return null;
        }
        if (path.startsWith("bos://")) {
            return path.substring("bos://".length());
        }
        if (path.startsWith("bos:/")) {
            return path.substring("bos:/".length());
        }
        return path;
    }

    private static Long maxNs(Long a, Long b) {
        if (a == null) return b;
        if (b == null) return a;
        return Math.max(a, b);
    }

    private static Long minNs(Long a, Long b) {
        if (a == null) return b;
        if (b == null) return a;
        return Math.min(a, b);
    }

    private void triggerStandardizePipeline(ClipDO clipDO, String rawSegmentPath) {
        // 触发失败由 ClipService.triggerStandardize 内部重试；最终失败仅记日志，
        // 由 ClipStandardizeRecoveryJob 兜底扫描重触发（MQ 重投因 clip 已存在不会再触发）
        boolean success = clipService.triggerStandardize(clipDO, rawSegmentPath);
        if (!success) {
            log.error("ClipSegmentConsumer,触发Clip标准化流水线最终失败,待兜底任务重试,clipNo:{}", clipDO.getClipNo());
        }
    }

    private ClipDO buildClipDO(JSONObject clipInfo, JSONObject clipJson, PipelineCallBackResponse message,
                               Long tenantId) {
        JSONObject inputs = message.getInputs();
        String clipNo = clipInfo.getString("clip_no");
        String vehicleId = inputs.getString("vehicle_id");
        String sourceType = inputs.getString("source_type");
        String sourceRefId = inputs.getString("source_ref_id");
        String cutSourceType = inputs.getString("cut_source_type");
        String cutSourceId = inputs.getString("cut_source_id");
        Long anchorTimeNs = inputs.getLong("anchor_time_ns");
        Long startNs = clipInfo.getLong("start_ns");
        Long endNs = clipInfo.getLong("end_ns");

        ClipDO clipDO = new ClipDO();
        clipDO.setClipNo(clipNo);
        clipDO.setVehicleId(vehicleId);
        clipDO.setSourceType(sourceType);
        clipDO.setSourceRefId(sourceRefId);
        clipDO.setCutSourceType(cutSourceType);
        clipDO.setCutSourceId(cutSourceId);
        // PINGCODE 来源时从切片数据反查一次 pingCodeId 冗余存储，避免查询列表时再回查
        if (ClipSourceTypeEnum.PINGCODE.getType().equals(sourceType)
                && ClipCutSourceTypeEnum.SLICE_DATA.getType().equals(cutSourceType)
                && StrUtil.isNotBlank(cutSourceId)) {
            SliceDataDO sliceData = sliceDataService.getBySliceDataNo(cutSourceId);
            if (sliceData != null) {
                clipDO.setPingCodeId(sliceData.getPingCodeId());
            }
        }
        clipDO.setStartTimeNs(startNs);
        clipDO.setEndTimeNs(endNs);
        if (startNs != null) {
            clipDO.setStartTime(nanosToLocalDateTime(startNs));
        }
        if (endNs != null) {
            clipDO.setEndTime(nanosToLocalDateTime(endNs));
        }
        if (startNs != null && endNs != null) {
            long durationNs = endNs - startNs;
            BigDecimal secDecimal = new BigDecimal(BigInteger.valueOf(durationNs))
                    .divide(BigDecimal.valueOf(NANOS_PER_SECOND), 0, RoundingMode.HALF_UP);
            clipDO.setDurationSec(secDecimal.intValue());
        }
        clipDO.setProcessStatus(ClipProcessStatusEnum.SEGMENTED.getStatus());
        clipDO.setQualityStatus(ClipQualityStatusEnum.UNKNOWN.getStatus());
        clipDO.setLifecycleStatus(ClipLifecycleStatusEnum.ACTIVE.getStatus());

        // 构建元数据：anchor、time_window、bag_files
        JSONObject clipMetaDataJson = new JSONObject();
        if (anchorTimeNs != null) {
            JSONObject anchorJson = new JSONObject();
            anchorJson.put("type", sourceType);
            anchorJson.put("ref_id", sourceRefId);
            anchorJson.put("time_ns", anchorTimeNs);
            clipMetaDataJson.put("anchor", anchorJson);
        }
        JSONObject timeWindow = clipJson.getJSONObject("time_window");
        if (timeWindow != null) {
            clipMetaDataJson.put("window", timeWindow);
        }
        if (!clipMetaDataJson.isEmpty()) {
            clipDO.setMetadata(clipMetaDataJson.toJSONString());
        }
        clipDO.setClipPath(clipInfo.getString("clip_path"));
        clipDO.setTenantId(tenantId);
        clipDO.setCreator("clip-segement-callback");
        clipDO.setUpdater("clip-segement-callback");
        return clipDO;
    }

    private ArtifactDO buildArtifactDO(JSONObject rawSegment, Long clipId, String clipNo,
                                       PipelineCallBackResponse message, Long tenantId) {
        ArtifactDO artifactDO = new ArtifactDO();
        artifactDO.setArtifactType(ClipArtifactTypeEnum.RAW_SEGMENT.getType());
        artifactDO.setArtifactName(clipNo);
        artifactDO.setStorageUri(rawSegment.getString("raw_segment_path"));
        artifactDO.setStorageFormat(rawSegment.getString("raw_segment_format"));
        artifactDO.setSizeBytes(rawSegment.getLong("size_bytes"));
        artifactDO.setChecksum(rawSegment.getString("checksum"));
        artifactDO.setClipId(clipId);
        artifactDO.setPipelineInstanceId(message.getPipelineInstanceId());
        artifactDO.setPipelineInstanceCode(message.getInstanceCode());
        artifactDO.setProducerVersion(message.getInstanceCode());
        artifactDO.setStatus(ArtifactStatusEnum.AVAILABLE.getStatus());

        // 将raw_segment的扩展信息存入metadata
        JSONObject metadata = new JSONObject();
        if (rawSegment.getLong("start_ns") != null) {
            metadata.put("start_ns", rawSegment.getLong("start_ns"));
        }
        if (rawSegment.getLong("end_ns") != null) {
            metadata.put("end_ns", rawSegment.getLong("end_ns"));
        }
        if (rawSegment.getInteger("topic_count") != null) {
            metadata.put("topic_count", rawSegment.getInteger("topic_count"));
        }
        if (rawSegment.getLong("message_count") != null) {
            metadata.put("message_count", rawSegment.getLong("message_count"));
        }
        if (!metadata.isEmpty()) {
            artifactDO.setMetadata(metadata.toJSONString());
        }

        artifactDO.setTenantId(tenantId);
        artifactDO.setCreator("clip-segment-callback");
        artifactDO.setUpdater("clip-segment-callback");
        return artifactDO;
    }

    private LocalDateTime nanosToLocalDateTime(long nanos) {
        long seconds = nanos / NANOS_PER_SECOND;
        long nanosOfSecond = nanos % NANOS_PER_SECOND;
        return LocalDateTime.ofInstant(
                Instant.ofEpochSecond(seconds, nanosOfSecond),
                ZoneId.systemDefault());
    }

}
