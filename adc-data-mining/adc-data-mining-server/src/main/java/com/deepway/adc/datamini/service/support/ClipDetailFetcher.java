package com.deepway.adc.datamini.service.support;

import com.deepway.adc.datamini.controller.vo.clip.ClipLabelStatusItemRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipRespVO;
import com.deepway.adc.datamini.controller.vo.clip.DatasetRefReqVO;
import com.deepway.adc.datamini.dal.dataobject.DatasetPreheatStatusDO;
import com.deepway.adc.datamini.enums.*;
import com.deepway.adc.datamini.dal.dataobject.ArtifactDO;
import com.deepway.adc.datamini.dal.dataobject.ClipDO;
import com.deepway.adc.datamini.dal.dataobject.TagStatResponseDO;
import com.deepway.adc.datamini.repository.ArtifactRepository;
import com.deepway.adc.datamini.repository.ClipRepository;
import com.deepway.adc.datamini.repository.selectdb.ClipSelectdbRepository;
import com.deepway.adc.datamini.repository.selectdb.TagStatRepository;
import com.deepway.adc.framework.common.util.json.JsonUtils;
import com.fasterxml.jackson.core.type.TypeReference;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.util.CollectionUtils;

import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;

/**
 * Phase 4 详情拉取 — PG 基础信息 + SelectDB Metadata + SelectDB Tagging → ClipRespVO
 */
@Slf4j
@Component
public class ClipDetailFetcher {

    /** GT 产物类型（dm_artifact.artifact_type），GT 地址回填专用 */
    private static final String ARTIFACT_TYPE_GT = "gt";
    /** label_status（JSONB）响应结构：{taskType: 明细} */
    private static final TypeReference<Map<String, ClipLabelStatusItemRespVO>> LABEL_STATUS_TYPE =
            new TypeReference<>() {};
    /** gt_preheat_status（jsonb 原文 string）响应结构：{labelType: {status, error}} */
    private static final TypeReference<Map<String, ClipRespVO.GtPreheatStatusItemRespVO>> GT_PREHEAT_STATUS_TYPE =
            new TypeReference<>() {};

    @Resource
    private ClipRepository clipRepository;
    @Resource
    private ClipSelectdbRepository clipSelectdbRepository;
    @Resource
    private TagStatRepository tagStatRepository;
    @Resource
    private TagCategoryPathResolver tagCategoryPathResolver;
    @Resource
    private ArtifactRepository artifactRepository;
    /**
     * PingCode 缺陷链接模板，用 {id} 和 {identifier} 占位。
     * <p>
     * 模板含 "#{"（SpEL 模板前缀）：普通 @Value 注入会被 SpEL 按表达式求值报 EL1008E，
     * 外层 #{'...'} 用于将解析结果包成字符串字面量，勿删除包裹（删掉后启动失败）。
     */
    @Value("#{'${dataclip.clip.pincodeUrlPattern:https://pingcode.deepway.com/pjm/items/{id}?#{identifier}}'}")
    private String pincodeUrlPattern;

    /**
     * 按 mergedClipIds 拉取完整详情，组装 ClipRespVO 列表
     */
    public List<ClipRespVO> fetch(List<String> clipIds) {
        if (CollectionUtils.isEmpty(clipIds)) {
            return List.of();
        }

        // PG: Clip 基础信息
        List<Long> longClipIds = clipIds.stream().map(Long::parseLong).collect(Collectors.toList());
        List<ClipDO> clipList = clipRepository.selectAndArtifactByClipIds(longClipIds);
        Map<String, ClipDO> clipMap = clipList.stream()
                .collect(Collectors.toMap(ClipDO::getClipId, c -> c, (a, b) -> a));
        //遍历获取clipNos
        List<String> clipNos = clipList.stream().map(ClipDO::getClipNo).collect(Collectors.toList());

        // PG: Tagging 标签
        List<TagStatResponseDO> tagRows = tagStatRepository.selectTagsByClipNos(clipNos);
        Map<String, List<String>> tagMap = new HashMap<>();
        for (TagStatResponseDO tag : tagRows) {
            String value = StringUtils.isBlank(tag.getTagValue()) ? tag.getTagName() : tag.getTagValue();
            tagMap.computeIfAbsent(tag.getClipId(), k -> new ArrayList<>()).add(value);
        }
        // 标签详情（tagDetails）暂时不回填；恢复时删掉空 Map 那行、启用注释掉的 buildTagDetailMap 那行
        Map<String, List<ClipRespVO.TagInfoVO>> tagDetailMap = new HashMap<>();
//        Map<String, List<ClipRespVO.TagInfoVO>> tagDetailMap = buildTagDetailMap(tagRows);

        // 组装 ClipRespVO
        List<ClipRespVO> respVOList = clipIds.stream().map(id -> {
            ClipDO clip = clipMap.get(id);
            if (clip == null) {
                return null;
            }
            return ClipRespVO.builder()
                    .clipId(String.valueOf(clip.getId()))
                    .clipNo(clip.getClipNo())
                    .sourceType(parseEnum(ClipSourceTypeEnum.class, clip.getSourceType()))
                    .sourceRefId(clip.getSourceRefId())
                    .pingCodeId(clip.getPingCodeId())
                    .cutSourceType(clip.getCutSourceType())
                    .cutSourceId(clip.getCutSourceId())
                    .vehicleId(clip.getVehicleId())
                    .startTime(Optional.ofNullable(clip.getStartTime())
                            .map(Instant::toEpochMilli)
                            .orElse(null))
                    .endTime(Optional.ofNullable(clip.getEndTime())
                            .map(Instant::toEpochMilli)
                            .orElse(null))
                    .durationSec(clip.getDurationSec())
                    .processStatus(parseEnum(ProcessStatusEnum.class, clip.getProcessStatus()))
                    .qualityStatus(parseEnum(QualityStatusEnum.class, clip.getQualityStatus()))
                    .artifacts(extractArtifactTypes(clip.getClipArtifactList()))
                    .artifactCount(artifactItemCount(clip.getClipArtifactList()))
                    .tags(tagMap.getOrDefault(clip.getClipNo(), List.of()))
                    .tagDetails(tagDetailMap.getOrDefault(clip.getClipNo(), List.of()))
                    .labelingStatus(Boolean.FALSE)
                    .labelStatus(parseLabelStatus(clip.getLabelStatus()))
                    .datasetStatus(Boolean.FALSE)
                    .clipPath(clip.getClipPath())
                    .playbackUrl("videoPlayUrl")
                    .lifecycleStatus(parseEnum(LifecycleStatusEnum.class, clip.getLifecycleStatus()))
                    .createTime(Optional.ofNullable(clip.getCreateTime())
                            .map(Instant::toEpochMilli)
                            .orElse(null))
                    .build();

        }).filter(Objects::nonNull).toList();

        // GT 产物地址按 taskType 并入 labelStatus 明细（与 label_status 的 key 匹配）
//        fillGtPath(respVOList);
        fillPingCodeUrl(respVOList);
        return respVOList;
    }

    public List<ClipRespVO> fetchByClipNo(List<String> clipNos) {
        return assembleByClipNo(clipNos, true);
    }

    /**
     * 按 clipNo 拉取详情；查询来源为数据集/检索导出时跳过标签查询，响应不返回标签信息。
     */
    public List<ClipRespVO> fetchByClipNo(List<String> clipNos, DatasetRefReqVO dataset,
                                          ClipQuerySourceEnum querySource) {
        List<ClipRespVO> respVOList = assembleByClipNo(clipNos, ClipQuerySourceEnum.needTagInfo(querySource));
        fillPreheatStatus(respVOList, dataset);
        return respVOList;
    }

    /**
     * 按 clipNo 拉取详情并回填数据集预热状态（dataset 非空且 datasetId 非空时生效）。
     * 预热状态以 (dataset_id[, version_id]) 为维度存储，必须携带请求的 dataset 上下文取数。
     */
    public List<ClipRespVO> fetchByClipNo(List<String> clipNos, DatasetRefReqVO dataset) {
        List<ClipRespVO> respVOList = fetchByClipNo(clipNos);
        fillPreheatStatus(respVOList, dataset);
        return respVOList;
    }

    private List<ClipRespVO> assembleByClipNo(List<String> clipNos, boolean includeTagInfo) {
        if (CollectionUtils.isEmpty(clipNos)) {
            return List.of();
        }

        // PG: Clip 基础信息
        List<ClipDO> clipList = clipRepository.selectAndArtifactByClipNos(clipNos);
        Map<String, ClipDO> clipMap = clipList.stream()
                .collect(Collectors.toMap(ClipDO::getClipNo, c -> c, (a, b) -> a));

        // PG: Tagging 标签（数据集/检索导出链路不消费标签，跳过查询）
        Map<String, List<String>> tagMap = new HashMap<>();
        Map<String, List<ClipRespVO.TagInfoVO>> tagDetailMap = new HashMap<>();
        if (includeTagInfo) {
            List<TagStatResponseDO> tagRows = tagStatRepository.selectTagsByClipNos(clipNos);
            for (TagStatResponseDO tag : tagRows) {
                String value = StringUtils.isBlank(tag.getTagValue()) ? tag.getTagName() : tag.getTagValue();
                tagMap.computeIfAbsent(tag.getClipId(), k -> new ArrayList<>()).add(value);
            }
            // 标签详情（tagDetails）暂时不回填；恢复时启用下面这行
//            tagDetailMap.putAll(buildTagDetailMap(tagRows));
        }

        // 组装 ClipRespVO
        List<ClipRespVO> respVOList = clipNos.stream().map(id -> {
            ClipDO clip = clipMap.get(id);
            if (clip == null) {
                return null;
            }
            return ClipRespVO.builder()
                    .clipId(String.valueOf(clip.getId()))
                    .clipNo(clip.getClipNo())
                    .sourceType(parseEnum(ClipSourceTypeEnum.class, clip.getSourceType()))
                    .sourceRefId(clip.getSourceRefId())
                    .pingCodeId(clip.getPingCodeId())
                    .cutSourceType(clip.getCutSourceType())
                    .cutSourceId(clip.getCutSourceId())
                    .vehicleId(clip.getVehicleId())
                    .startTime(Optional.ofNullable(clip.getStartTime())
                            .map(Instant::toEpochMilli)
                            .orElse(null))
                    .endTime(Optional.ofNullable(clip.getEndTime())
                            .map(Instant::toEpochMilli)
                            .orElse(null))
                    .durationSec(clip.getDurationSec())
                    .processStatus(parseEnum(ProcessStatusEnum.class, clip.getProcessStatus()))
                    .qualityStatus(parseEnum(QualityStatusEnum.class, clip.getQualityStatus()))
                    .artifacts(extractArtifactTypes(clip.getClipArtifactList()))
                    .artifactCount(artifactItemCount(clip.getClipArtifactList()))
                    .tags(tagMap.getOrDefault(clip.getClipNo(), List.of()))
                    .tagDetails(tagDetailMap.getOrDefault(clip.getClipNo(), List.of()))
                    .labelingStatus(Boolean.FALSE)
                    .labelStatus(parseLabelStatus(clip.getLabelStatus()))
                    .datasetStatus(Boolean.FALSE)
                    .clipPath(clip.getClipPath())
                    .playbackUrl("videoPlayUrl")
                    .lifecycleStatus(parseEnum(LifecycleStatusEnum.class, clip.getLifecycleStatus()))
                    .createTime(Optional.ofNullable(clip.getCreateTime())
                            .map(Instant::toEpochMilli)
                            .orElse(null))
                    .build();

        }).filter(Objects::nonNull).toList();

        // GT 产物地址按 taskType 并入 labelStatus 明细（与 label_status 的 key 匹配）
//        fillGtPath(respVOList);
        fillPingCodeUrl(respVOList);
        return respVOList;
    }

    /**
     * 数据集条目预热状态回填：一次查询取 (dataset_id[, version_id]) 下 CLIP 条目的
     * preheat_status / gt_preheat_status 原文，按 clipNo 写入响应；gt 原文解析失败仅置 null，不阻断主流程。
     */
    private void fillPreheatStatus(List<ClipRespVO> respVOList, DatasetRefReqVO dataset) {
        if (dataset == null || dataset.getDatasetId() == null || CollectionUtils.isEmpty(respVOList)) {
            return;
        }
        List<String> clipNos = respVOList.stream()
                .map(ClipRespVO::getClipNo)
                .filter(Objects::nonNull)
                .toList();
        if (clipNos.isEmpty()) {
            return;
        }
        Map<String, DatasetPreheatStatusDO> rowByItemNo =
                clipSelectdbRepository.selectPreheatStatusByItemNos(dataset.getDatasetId(), dataset.getVersionId(), clipNos)
                        .stream()
                        .collect(Collectors.toMap(DatasetPreheatStatusDO::getItemNo,
                                row -> row, (a, b) -> a));
        for (ClipRespVO vo : respVOList) {
            DatasetPreheatStatusDO row = rowByItemNo.get(vo.getClipNo());
            if (row == null) {
                continue;
            }
            vo.setPreheatStatus(row.getPreheatStatus());
            vo.setGtPreheatStatus(parseGtPreheatStatus(row.getGtPreheatStatus()));
        }
    }

    /**
     * gt_preheat_status（jsonb 原文 string）→ {labelType: {status, error}}；
     * 空白/非法 JSON 返回 null（降级不阻断主流程）。
     */
    private Map<String, ClipRespVO.GtPreheatStatusItemRespVO> parseGtPreheatStatus(String gtPreheatStatusJson) {
        if (StringUtils.isBlank(gtPreheatStatusJson)) {
            return null;
        }
        try {
            Map<String, ClipRespVO.GtPreheatStatusItemRespVO> statusMap =
                    JsonUtils.parseObject(gtPreheatStatusJson, GT_PREHEAT_STATUS_TYPE);
            return CollectionUtils.isEmpty(statusMap) ? null : statusMap;
        } catch (RuntimeException e) {
            // 数仓原文非合法 JSON（历史脏数据）时仅不展示 GT 预热明细
            log.warn("Failed to parse gt_preheat_status json: {}", e.getMessage());
            return null;
        }
    }

    /**
     * 构建 clipId -> TagInfoVO 列表映射，并补充 tagPath 与 categoryNamePath：
     * <ol>
     *     <li>按 tagCode 查询标签定义表（infra_tag_definition）拿到 tag_path</li>
     *     <li>小数点分割 tag_path，取前面各段 category_code，查询标签类别表（infra_tag_category）拿到 category_name</li>
     *     <li>将 category_name 按路径顺序用 "." 拼接为 categoryNamePath</li>
     * </ol>
     * 路径解析已抽到 {@link TagCategoryPathResolver}（与 Clip 标签汇总链路共用），
     * 标签定义表 / 类别表未登记的 tagCode 对应路径为 null。
     */
    private Map<String, List<ClipRespVO.TagInfoVO>> buildTagDetailMap(List<TagStatResponseDO> tagRows) {
        Map<String, List<ClipRespVO.TagInfoVO>> tagDetailMap = new HashMap<>();
        if (CollectionUtils.isEmpty(tagRows)) {
            return tagDetailMap;
        }

        List<String> tagCodes = tagRows.stream()
                .map(TagStatResponseDO::getTagCode)
                .filter(StringUtils::isNotBlank)
                .distinct()
                .toList();
        Map<String, TagCategoryPathResolver.TagPath> pathMap = tagCategoryPathResolver.resolve(tagCodes);

        for (TagStatResponseDO tag : tagRows) {
            TagCategoryPathResolver.TagPath path = pathMap.get(tag.getTagCode());
            tagDetailMap.computeIfAbsent(tag.getClipId(), k -> new ArrayList<>())
                    .add(new ClipRespVO.TagInfoVO(tag.getTagCode(), tag.getTagName(), tag.getTagValue(),
                            path == null ? null : path.getTagPath(),
                            path == null ? null : path.getCategoryNamePath()));
        }
        return tagDetailMap;
    }

    /**
     * 产物明细 → 去重的产物类型枚举列表：一个 type 对应多个 name 时仅保留一次（artifacts 字段语义不变）。
     */
    private List<ArtifactTypeEnum> extractArtifactTypes(List<ClipDO.ClipArtifactItem> artifactItems) {
        if (CollectionUtils.isEmpty(artifactItems)) {
            return List.of();
        }
        return artifactItems.stream()
                .map(ClipDO.ClipArtifactItem::getArtifactType)
                .distinct()
                .map(ArtifactTypeEnum::fromCode)
                .filter(Objects::nonNull)
                .toList();
    }

    /**
     * 产物数量 = (type, name) 去重对数量：同一 type 对应多个 name 时分别计数。
     */
    private int artifactItemCount(List<ClipDO.ClipArtifactItem> artifactItems) {
        return CollectionUtils.isEmpty(artifactItems) ? 0 : artifactItems.size();
    }

    /**
     * label_status（JSONB 字符串）→ {taskType: 明细} 响应结构，空白或空对象返回 null。
     */
    private Map<String, ClipLabelStatusItemRespVO> parseLabelStatus(String labelStatusJson) {
        if (StringUtils.isBlank(labelStatusJson)) {
            return null;
        }
        Map<String, ClipLabelStatusItemRespVO> labelStatusMap = JsonUtils.parseObject(labelStatusJson, LABEL_STATUS_TYPE);
        return CollectionUtils.isEmpty(labelStatusMap) ? null : labelStatusMap;
    }

    /**
     * PINGCODE 来源：pingCodeId 已在创建时冗余到 clip，直接拼接跳转链接，查询时无需反查切片表。
     */
    private void fillPingCodeUrl(List<ClipRespVO> respVOList) {
        for (ClipRespVO vo : respVOList) {
            if (StringUtils.isNotBlank(vo.getPingCodeId()) && StringUtils.isNotBlank(vo.getSourceRefId())) {
                vo.setPingCodeUrl(pincodeUrlPattern
                        .replace("{id}", vo.getPingCodeId())
                        .replace("{identifier}", vo.getSourceRefId()));
            }
        }
    }

    /**
     * GT 产物地址按 taskType 并入 labelStatus 明细（与 label_status 的 key 匹配）。
     * <p>
     * 先判断 clip 列表的 labelStatus 是否有不为空的，仅对有标注明细的 clipIds 查询 GT 产物；
     * GT 拷贝未完成（无可用产物）时 gtPath 保持 null。
     */
    private void fillGtPath(List<ClipRespVO> respVOList) {
        Map<Long, ClipRespVO> labeledClipMap = respVOList.stream()
                .filter(vo -> !CollectionUtils.isEmpty(vo.getLabelStatus()))
                .collect(Collectors.toMap(vo -> Long.valueOf(vo.getClipId()), vo -> vo, (a, b) -> a));
        if (labeledClipMap.isEmpty()) {
            return;
        }
        List<ArtifactDO> gtArtifacts = artifactRepository.selectAvailableByClipIdsAndType(labeledClipMap.keySet(), ARTIFACT_TYPE_GT);
        Map<Long, List<ArtifactDO>> gtByClip = gtArtifacts.stream()
                .collect(Collectors.groupingBy(ArtifactDO::getClipId));
        labeledClipMap.forEach((clipId, vo) -> {
            Map<String, ClipLabelStatusItemRespVO> labelMap = vo.getLabelStatus();
            for (ArtifactDO gt : gtByClip.getOrDefault(clipId, Collections.emptyList())) {
                ClipLabelStatusItemRespVO item = labelMap.get(gt.getArtifactName());
                if (item != null) {
                    item.setGtPath(gt.getStorageUri());
                }
            }
        });
    }

    @SuppressWarnings("unchecked")
    private <E extends Enum<E>> E parseEnum(Class<E> enumClass, String value) {
        if (value == null) {
            return null;
        }
        try {
            return Enum.valueOf(enumClass, value);
        } catch (IllegalArgumentException e) {
            return null;
        }
    }
}
