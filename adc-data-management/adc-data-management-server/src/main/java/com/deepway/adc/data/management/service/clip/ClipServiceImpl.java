package com.deepway.adc.data.management.service.clip;

import com.baidubce.services.bos.model.BosObjectSummary;
import com.baidubce.services.bos.model.ListObjectsResponse;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipAnnotationCallbackReqVO;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipArtifactGroupRespVO;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipArtifactItemRespVO;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipBySourceRefRespVO;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipGtRevokeReqVO;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipPageReqVO;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipLabelStatusDeleteReqVO;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipSearchExportReqVO;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipSearchExportPageRespVO;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipSearchExportRespVO;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipRespVO;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipStatisticsRespVO;
import com.deepway.adc.data.management.convert.ClipDataConvert;
import com.deepway.adc.data.management.dal.dataobject.clip.ArtifactDO;
import com.deepway.adc.data.management.dal.dataobject.clip.ClipDO;
import com.deepway.adc.data.management.dal.mysql.clip.ArtifactMapper;
import com.deepway.adc.data.management.dal.mysql.clip.ClipMapper;
import com.deepway.adc.data.management.dal.redis.RedisKeyConstants;
import com.deepway.adc.data.management.enums.clip.ArtifactStatusEnum;
import com.deepway.adc.data.management.enums.clip.ClipArtifactGroupEnum;
import com.deepway.adc.data.management.enums.clip.ClipArtifactTypeEnum;
import com.deepway.adc.data.management.enums.clip.ClipSourceTypeEnum;
import com.deepway.adc.data.management.enums.clip.ClipLabelStatusEnum;
import com.deepway.adc.data.management.enums.clip.ClipLifecycleStatusEnum;
import com.deepway.adc.data.management.enums.clip.ClipProcessStatusEnum;
import com.deepway.adc.data.management.enums.clip.ClipQualityStatusEnum;
import com.deepway.adc.data.management.mq.message.ClipGtCopyMessage;
import com.deepway.adc.data.management.mq.producer.DataLakeEventProducer;
import com.deepway.adc.data.management.framework.biz.config.DataBizProperties;
import com.deepway.adc.data.management.framework.pingcode.config.PingCodeProperties;
import com.deepway.adc.data.management.service.pipeline.PipelineService;
import com.deepway.adc.data.management.service.pipeline.clip.ClipCameraLossyPipelineRequest;
import com.deepway.adc.data.management.service.pipeline.clip.ClipStandardizePipelineRequest;
import com.deepway.adc.data.management.util.BosUtil;
import com.deepway.adc.data.management.util.StoragePathUtil;
import com.deepway.pipelineplatform.client.pipeline.PipelineRunRemoteResponse;
import cn.hutool.core.collection.CollUtil;
import cn.hutool.core.util.StrUtil;
import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONObject;
import com.deepway.adc.framework.common.exception.ServiceException;
import com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil;
import com.deepway.adc.framework.tenant.core.context.TenantContextHolder;
import com.deepway.adc.framework.tenant.core.util.TenantUtils;
import com.deepway.adc.framework.common.pojo.PageResult;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.redisson.api.RAtomicLong;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.net.SocketTimeoutException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.stream.Collectors;

import static com.deepway.adc.data.management.enums.ErrorCodeConstants.*;
import static com.deepway.adc.framework.security.core.util.SecurityFrameworkUtils.getLoginUserId;

/**
 * Clip Service 实现
 */
@Service
@Slf4j
@RequiredArgsConstructor
public class ClipServiceImpl implements ClipService {

    private static final DateTimeFormatter DATE_FORMATTER = DateTimeFormatter.ofPattern("yyyy-MM-dd");

    /**
     * 计数器保留天数（次日自动过期）
     */
    private static final long DAILY_NEW_COUNT_TTL_DAYS = 1L;

    /**
     * 标注回传抢锁等待时间（秒）
     */
    private static final long LOCK_WAIT_SECONDS = 5L;

    /**
     * GT 验收导出回写单批 clip 数（VALUES 行数上限，防止单条 SQL 过大）
     */
    private static final int GT_EXPORT_INFO_BATCH_SIZE = 100;

    private final ClipMapper clipMapper;
    private final ArtifactMapper artifactMapper;
    private final ArtifactService artifactService;
    private final RedissonClient redissonClient;
    private final BosUtil bosUtil;
    private final DataLakeEventProducer dataLakeEventProducer;
    private final DataBizProperties dataBizProperties;
    private final PipelineService pipelineService;
    private final PingCodeProperties pingCodeProperties;

    @Override
    public ClipDO getByClipNo(String clipNo) {
        return clipMapper.selectOne(ClipDO::getClipNo, clipNo);
    }

    @Override
    public int createClip(ClipDO clipDO) {
        int rows = clipMapper.insert(clipDO);
        if (rows > 0) {
            // 真正插入成功才递增当日计数，MQ 重复投递走 DuplicateKeyException 不会到这里
            incrDailyNewCount();
        }
        return rows;
    }

    @Override
    public int updateClipById(ClipDO clipDO) {
        return clipMapper.updateById(clipDO);
    }

    @Override
    public ClipStatisticsRespVO getStatistics() {
        ClipStatisticsRespVO vo = new ClipStatisticsRespVO();
        Long totalCount = safeValue(clipMapper.selectCount(null));
        vo.setTotalCount(totalCount);

        // 今日新增：优先读 Redis 日计数器，key 丢失时回源 SQL 初始化
        vo.setTodayNewCount(getTodayNewCount());

        Long standardizedCount = safeValue(clipMapper.selectCountByProcessStatus(
                ClipProcessStatusEnum.STANDARDIZED.getStatus()));
        vo.setStandardizedCount(standardizedCount);
        vo.setStandardizedRate(calcRate(standardizedCount, totalCount));

        // 各质检状态数量，GROUP BY 一条 SQL 聚合，缺失的状态补 0
        Map<String, Long> qualityMap = new LinkedHashMap<>();
        for (ClipQualityStatusEnum status : ClipQualityStatusEnum.values()) {
            qualityMap.put(status.getStatus(), 0L);
        }
        qualityMap.putAll(clipMapper.selectCountGroupByQualityStatus());
        vo.setQualityStatusCountMap(qualityMap);
        // 质检通过率分母为已有质检结果（PASS+WARNING+FAIL）
        Long qualityPassCount = qualityMap.get(ClipQualityStatusEnum.PASS.getStatus());
        Long qualityWarningCount = qualityMap.get(ClipQualityStatusEnum.WARNING.getStatus());
        Long qualityFailCount = qualityMap.get(ClipQualityStatusEnum.FAIL.getStatus());
        vo.setQualityPassRate(calcRate(qualityPassCount,
                qualityPassCount + qualityWarningCount + qualityFailCount));

        // 各生命周期状态数量，GROUP BY 一条 SQL 聚合
        Map<String, Long> lifecycleMap = new LinkedHashMap<>();
        for (ClipLifecycleStatusEnum status : ClipLifecycleStatusEnum.values()) {
            lifecycleMap.put(status.getStatus(), 0L);
        }
        lifecycleMap.putAll(clipMapper.selectCountGroupByLifecycleStatus());
        vo.setLifecycleStatusCountMap(lifecycleMap);
        return vo;
    }

    /**
     * Long 安全取值，null 转为 0L
     */
    private static Long safeValue(Long value) {
        return value == null ? 0L : value;
    }

    /**
     * 计算百分比（保留两位小数），分母为 0 时返回 0
     */
    private Double calcRate(Long numerator, Long denominator) {
        if (denominator == null || denominator == 0L || numerator == null) {
            return 0.0;
        }
        return BigDecimal.valueOf(numerator)
                .multiply(BigDecimal.valueOf(100))
                .divide(BigDecimal.valueOf(denominator), 2, RoundingMode.HALF_UP)
                .doubleValue();
    }

    /**
     * 当日新增计数 +1（仅在 Clip 真正插入成功时调用）
     */
    private void incrDailyNewCount() {
        try {
            String key = RedisKeyConstants.CLIP_STAT_DAILY_PREFIX + LocalDate.now().format(DATE_FORMATTER);
            RAtomicLong counter = redissonClient.getAtomicLong(key);
            counter.incrementAndGet();
            counter.expire(DAILY_NEW_COUNT_TTL_DAYS, TimeUnit.DAYS);
        } catch (Exception e) {
            // Redis 异常不影响主流程
            log.warn("incrDailyNewCount 失败, error:{}", e.getMessage());
        }
    }

    /**
     * 获取今日新增 Clip 数。Redis 计数器存在则直接读取；
     * 不存在（Redis 丢失/首次部署）时用 SQL 回源并写回计数器。
     */
    private Long getTodayNewCount() {
        String today = LocalDate.now().format(DATE_FORMATTER);
        String key = RedisKeyConstants.CLIP_STAT_DAILY_PREFIX + today;
        try {
            RAtomicLong counter = redissonClient.getAtomicLong(key);
            if (counter.isExists()) {
                return counter.get();
            }
            // key 丢失，SQL 回源：统计今日 00:00:00 之后创建的 Clip
            LocalDateTime todayStart = LocalDateTime.of(LocalDate.now(), LocalTime.MIN);
            Long count = clipMapper.selectCountByCreateTimeGe(todayStart);
            counter.compareAndSet(0L, count == null ? 0L : count);
            counter.expire(DAILY_NEW_COUNT_TTL_DAYS, TimeUnit.DAYS);
            return count == null ? 0L : count;
        } catch (Exception e) {
            log.warn("getTodayNewCount 读取 Redis 失败，回退 SQL, error:{}", e.getMessage());
            LocalDateTime todayStart = LocalDateTime.of(LocalDate.now(), LocalTime.MIN);
            return safeValue(clipMapper.selectCountByCreateTimeGe(todayStart));
        }
    }

    @Override
    public PageResult<ClipRespVO> getClipPage(ClipPageReqVO reqVO) {
        PageResult<ClipDO> pageResult = clipMapper.selectPage(reqVO);
        List<ClipDO> clipList = pageResult.getList();
        if (clipList == null || clipList.isEmpty()) {
            return new PageResult<>(new ArrayList<>(), pageResult.getTotal() == null ? 0L : pageResult.getTotal());
        }
        List<ClipRespVO> respVOList = ClipDataConvert.INSTANCE.convertList(clipList);

        // 批量查询可用产物数量
        List<Long> clipIds = respVOList.stream()
                .map(ClipRespVO::getId)
                .collect(Collectors.toList());
        List<ArtifactDO> artifacts = artifactMapper.selectAvailableByClipIds(clipIds);
        Map<Long, Long> countMap = artifacts == null ? new HashMap<>() :
                artifacts.stream()
                        .collect(Collectors.groupingBy(ArtifactDO::getClipId, Collectors.counting()));
        respVOList.forEach(vo -> vo.setArtifactCount(countMap.getOrDefault(vo.getId(), 0L)));

        // PINGCODE 来源：pingCodeId 已在创建时冗余到 clip，直接拼接跳转链接，查询时无需反查切片表
        for (ClipRespVO vo : respVOList) {
            if (vo.getPingCodeId() != null && vo.getSourceRefId() != null) {
                vo.setPingCodeUrl(pingCodeProperties.getUrlPattern()
                        .replace("{id}", vo.getPingCodeId())
                        .replace("{identifier}", vo.getSourceRefId()));
            }
        }

        // gtPath/deliveryDate 已随标注回传、GT 验收导出回写进 label_status，直接返回字段内容，不再查 gt 产物表
        return new PageResult<>(respVOList, pageResult.getTotal());
    }

    /**
     * 仿真导出游标分批：默认每批条数 / 单批上限（防 OOM 与恶意大 limit）
     */
    private static final int EXPORT_BATCH_SIZE_DEFAULT = 5000;
    private static final int EXPORT_BATCH_SIZE_MAX = 20000;

    @Override
    public List<ClipSearchExportRespVO> exportSearchClips(ClipSearchExportReqVO reqVO) {
        return buildExportRows(clipMapper.selectSearchExportList(reqVO));
    }

    @Override
    public int deleteLabelStatusKey(ClipLabelStatusDeleteReqVO reqVO) {
        log.info("[deleteLabelStatusKey][入参 clipNos:{}, taskType:{}]", reqVO.getClipNos(), reqVO.getTaskType());
        String taskType = reqVO.getTaskType().trim();
        List<String> clipNos = reqVO.getClipNos().stream()
                .map(String::trim)
                .filter(StrUtil::isNotBlank)
                .distinct()
                .collect(Collectors.toList());
        if (clipNos.isEmpty()) {
            return 0;
        }
        // 分批提交防单条 SQL 过大（与 GT_EXPORT_INFO_BATCH_SIZE 同口径 100）；jsonb_exists 过滤后仅含键的行会被更新
        int affected = 0;
        for (List<String> batch : CollUtil.split(clipNos, GT_EXPORT_INFO_BATCH_SIZE)) {
            affected += clipMapper.deleteLabelStatusKeyByClipNos(batch, taskType);
        }
        log.info("[deleteLabelStatusKey][taskType:{}, clipNos:{}, affected:{}]", taskType, clipNos.size(), affected);
        return affected;
    }

    @Override
    public int revokeGtArtifact(ClipGtRevokeReqVO reqVO) {
        String taskType = reqVO.getTaskType().trim();
        // taskType 白名单以 Nacos 配置 adc.data.biz.gt-revoke-task-type-whitelist 为准；未配置时跳过校验，避免影响存量调用
        List<String> allowedTaskTypes = dataBizProperties.getGtRevokeTaskTypeWhitelist();
        if (CollUtil.isEmpty(allowedTaskTypes)) {
            log.warn("[revokeGtArtifact][未配置 adc.data.biz.gt-revoke-task-type-whitelist，跳过 taskType 白名单校验, taskType:{}]", taskType);
        } else if (allowedTaskTypes.stream().noneMatch(item -> item != null && taskType.equals(item.trim()))) {
            throw ServiceExceptionUtil.exception(CLIP_GT_TASK_TYPE_INVALID, taskType);
        }
        // 产物 producer_version 入库时统一转小写，这里同口径归一
        String gtVersion = reqVO.getGtVersion().trim().toLowerCase();
        String clipNo = reqVO.getClipNo().trim();
        // 操作人：接口已加登录鉴权，正常都有登录态；取不到时置空，不覆盖产物原 updater
        Long loginUserId = getLoginUserId();
        String updater = loginUserId == null ? null : String.valueOf(loginUserId);
        log.info("[revokeGtArtifact][入参 clipNo:{}, taskType:{}, gtVersion:{}, operator:{}]",
                clipNo, taskType, gtVersion, updater);

        List<ClipDO> clips = clipMapper.selectListByClipNos(Collections.singletonList(clipNo));
        if (clips == null || clips.isEmpty()) {
            log.info("[revokeGtArtifact][Clip 不存在, clipNo:{}, operator:{}]", clipNo, updater);
            return 0;
        }
        Map<Long, String> clipNoByClipId = clips.stream()
                .collect(Collectors.toMap(ClipDO::getId, ClipDO::getClipNo, (oldVal, newVal) -> oldVal));
        // 只查当前可用的 GT 产物，再在内存中按 gtVersion 匹配，避免复杂 SQL
        List<ArtifactDO> artifacts = artifactMapper.selectAvailableByClipIdsAndTypeName(
                clipNoByClipId.keySet(), ClipArtifactTypeEnum.GT.getType(), taskType);
        List<Long> artifactIds = new ArrayList<>();
        for (ArtifactDO artifact : artifacts) {
            if (!gtVersion.equalsIgnoreCase(StrUtil.trimToEmpty(artifact.getProducerVersion()))) {
                continue;
            }
            artifactIds.add(artifact.getId());
        }
        if (artifactIds.isEmpty()) {
            log.info("[revokeGtArtifact][无匹配当前可用 GT 版本, clipNo:{}, taskType:{}, gtVersion:{}, operator:{}]",
                    clipNo, taskType, gtVersion, updater);
            return 0;
        }
        // 产物置为废弃（条件更新，仅 AVAILABLE 生效），同时记录操作人；版本匹配成功后再删除 label_status 明细，删除走主键 id
        int revoked = artifactMapper.updateStatusByIds(artifactIds, ArtifactStatusEnum.DEPRECATED.getStatus(), updater);
        int deleted = clipMapper.deleteLabelStatusKeyByClipIds(new ArrayList<>(clipNoByClipId.keySet()), taskType);
        log.info("[revokeGtArtifact][完成, clipNo:{}, taskType:{}, gtVersion:{}, operator:{}, matchedArtifacts:{}, deprecated:{}, labelStatusDeleted:{}]",
                clipNo, taskType, gtVersion, updater, artifactIds.size(), revoked, deleted);
        return revoked;
    }

    @Override
    public ClipSearchExportPageRespVO exportSearchClipsPage(ClipSearchExportReqVO reqVO) {
        long lastClipId = reqVO.getCursor() != null && reqVO.getCursor().getLastClipId() != null
                ? reqVO.getCursor().getLastClipId() : 0L;
        int limit = reqVO.getCursor() != null && reqVO.getCursor().getLimit() != null
                ? reqVO.getCursor().getLimit() : EXPORT_BATCH_SIZE_DEFAULT;
        limit = Math.min(Math.max(limit, 1), EXPORT_BATCH_SIZE_MAX);

        List<ClipDO> clips = clipMapper.selectSearchExportPage(reqVO, lastClipId, limit);
        ClipSearchExportPageRespVO page = new ClipSearchExportPageRespVO();
        page.setClips(buildExportRows(clips));
        // 游标推进到本批最后扫描到的 clip id（db3 在行组装时剔除，不影响推进）；扫描满 limit 条即视为还有下一批
        page.setLastClipId(clips.isEmpty() ? lastClipId : clips.get(clips.size() - 1).getId());
        page.setHasMore(clips.size() >= limit);
        if (lastClipId <= 0) {
            // 总数已按 db3 剔除规则过滤，与导出行同口径；仅首批查询一次
            page.setTotal(clipMapper.selectCountSearchExport(reqVO));
        }
        return page;
    }

    /**
     * 组装导出行：批量查 raw_segment/gt 产物、仅保留存在 ebag 形态产物的 Clip、拼接 ebag/gt 路径
     */
    private List<ClipSearchExportRespVO> buildExportRows(List<ClipDO> clips) {
        if (clips.isEmpty()) {
            return new ArrayList<>();
        }
        List<Long> clipIds = clips.stream().map(ClipDO::getId).collect(Collectors.toList());
        List<ArtifactDO> artifacts = artifactMapper.selectAvailableByClipIdsAndTypes(clipIds,
                List.of(ClipArtifactTypeEnum.RAW_SEGMENT.getType(), ClipArtifactTypeEnum.GT.getType()));

        // raw_segment：每 clip 取 id 最小的一条（db3 形态不参与，仅 ebag 形态交付），
        // 其 storage_uri 拼接 clip_no.ebag 即 ebag_bos_path；gt：按 clip 分组（type=gt，name=taskType）
        Map<Long, ArtifactDO> rawSegmentByClipId = new HashMap<>();
        Map<Long, List<ArtifactDO>> gtByClipId = new HashMap<>();
        for (ArtifactDO artifact : artifacts) {
            if (ClipArtifactTypeEnum.RAW_SEGMENT.getType().equals(artifact.getArtifactType())) {
                if (isDb3RawSegment(artifact)) {
                    continue;
                }
                rawSegmentByClipId.merge(artifact.getClipId(), artifact, (oldA, newA) ->
                        newA.getId() != null && (oldA.getId() == null || newA.getId() < oldA.getId()) ? newA : oldA);
            } else if (ClipArtifactTypeEnum.GT.getType().equals(artifact.getArtifactType())) {
                gtByClipId.computeIfAbsent(artifact.getClipId(), k -> new ArrayList<>()).add(artifact);
            }
        }
        gtByClipId.values().forEach(list -> list.sort(Comparator.comparing(ArtifactDO::getId,
                Comparator.nullsLast(Comparator.naturalOrder()))));

        List<ClipSearchExportRespVO> result = new ArrayList<>(clips.size());
        for (ClipDO clip : clips) {
            ArtifactDO raw = rawSegmentByClipId.get(clip.getId());
            // 无 ebag 形态 raw_segment 产物（缺失或仅 db3）的 Clip 整行剔除（rosbag 原始格式，非 ebag 交付形态）
            if (raw == null) {
                continue;
            }
            ClipSearchExportRespVO vo = new ClipSearchExportRespVO();
            vo.setClipNo(clip.getClipNo());
            // PingCode 来源的 Clip 透出其编号（source_ref_id），其余来源置空
            vo.setPingcode(ClipSourceTypeEnum.PINGCODE.getType().equals(clip.getSourceType())
                    ? StrUtil.trimToEmpty(clip.getSourceRefId()) : "");
            // PingCode 跳转链接：按平台配置的 url-pattern 拼接（pingCodeId 未冗余或来源不符时输出空）
            vo.setPingcodeUrl(clip.getPingCodeId() != null && StrUtil.isNotBlank(clip.getSourceRefId())
                    ? pingCodeProperties.getUrlPattern()
                    .replace("{id}", clip.getPingCodeId())
                    .replace("{identifier}", clip.getSourceRefId())
                    : "");
            vo.setEbagBosPath(buildEbagBosPath(raw.getStorageUri(), clip.getClipNo()));

            List<ArtifactDO> gts = gtByClipId.getOrDefault(clip.getId(), List.of());
            if (!gts.isEmpty()) {
                // gt_bos_path = clip_path 拼接 gt 目录；gt_task_type 输出全部 gt 产物名称（即任务类型）
                String clipPath = BosUtil.normalizePrefix(clip.getClipPath());
                if (StrUtil.isNotBlank(clipPath)) {
                    vo.setGtBosPath(clipPath + "/gt/");
                } else {
                    log.warn("[exportSearchClips][clip_path 为空，无法拼接 gt_bos_path, clipNo:{}]", clip.getClipNo());
                }
                vo.setGtTaskType(gts.stream()
                        .map(ArtifactDO::getArtifactName)
                        .filter(StrUtil::isNotBlank)
                        .distinct()
                        .collect(Collectors.toList()));
            } else {
                vo.setGtBosPath("");
                vo.setGtTaskType(List.of());
            }
            result.add(vo);
        }
        return result;
    }

    /**
     * ebag_bos_path = raw_segment 产物路径（目录前缀）拼接 clip_no.ebag，
     * 兼容产物路径结尾带 / 或不带 /（统一去掉结尾斜杠后以单斜杠拼接）
     */
    private String buildEbagBosPath(String storageUri, String clipNo) {
        String base = StrUtil.trimToEmpty(storageUri);
        if (StrUtil.isBlank(base)) {
            return "";
        }
        return StoragePathUtil.join(base, clipNo + ".ebag");
    }

    /**
     * raw_segment 是否为 db3 文件：storage_format 为 db3 或路径以 .db3 结尾（不区分大小写）
     */
    private boolean isDb3RawSegment(ArtifactDO raw) {
        return "db3".equalsIgnoreCase(raw.getStorageFormat())
                || (raw.getStorageUri() != null && raw.getStorageUri().toLowerCase().endsWith(".db3"));
    }

    @Override
    public List<ClipBySourceRefRespVO> getClipListByPingCodeNos(List<String> pingCodeNoList) {
        List<ClipDO> clipList = clipMapper.selectListByPingCodeNos(pingCodeNoList);
        return ClipDataConvert.INSTANCE.convertSourceRefList(clipList);
    }

    @Override
    public List<ClipArtifactGroupRespVO> getClipArtifacts(Long clipId) {
        List<ArtifactDO> artifacts = artifactMapper.selectAvailableByClipId(clipId);

        // 按分组枚举初始化，保持固定顺序
        Map<ClipArtifactGroupEnum, List<ClipArtifactItemRespVO>> grouped = new EnumMap<>(ClipArtifactGroupEnum.class);
        for (ClipArtifactGroupEnum group : ClipArtifactGroupEnum.values()) {
            grouped.put(group, new ArrayList<>());
        }
        if (artifacts != null) {
            for (ArtifactDO artifact : artifacts) {
                if (artifact == null) {
                    continue;
                }
                ClipArtifactGroupEnum group = ClipArtifactGroupEnum.ofType(artifact.getArtifactType());
                if (group == null) {
                    continue;
                }
                ClipArtifactItemRespVO item = new ClipArtifactItemRespVO();
                item.setId(artifact.getId());
                item.setType(artifact.getArtifactType());
                item.setName(artifact.getArtifactName());
                item.setFormat(artifact.getStorageFormat());
                item.setSize(artifact.getSizeBytes());
                item.setStatus(artifact.getStatus());
                item.setStorageUri(artifact.getStorageUri());
                fillArtifactMetadata(item, artifact.getMetadata());
                grouped.get(group).add(item);
            }
        }

        List<ClipArtifactGroupRespVO> result = new ArrayList<>();
        for (ClipArtifactGroupEnum group : ClipArtifactGroupEnum.values()) {
            ClipArtifactGroupRespVO groupVO = new ClipArtifactGroupRespVO();
            groupVO.setGroupKey(group.getKey());
            groupVO.setGroupName(group.getName());
            groupVO.setItems(grouped.get(group));
            result.add(groupVO);
        }
        return result;
    }

    /**
     * 从产物 metadata（JSONB，即流水线回传的 metadata.json 内容）中仅提取展示需要的键：
     * 帧数 frame_count、帧率 frequency_hz、topic 名称 topic，其余键不透出；
     * 无 metadata 或解析失败时三项留空，不影响清单其余字段
     */
    private void fillArtifactMetadata(ClipArtifactItemRespVO item, String metadata) {
        if (!StringUtils.hasText(metadata)) {
            return;
        }
        try {
            JSONObject json = JSON.parseObject(metadata);
            item.setFrameCount(json.getLong("frame_count"));
            // 帧率四舍五入取整后字符串返回（如 15.00076 -> "15"），去掉小数点
            BigDecimal hz = json.getBigDecimal("frequency_hz");
            item.setFrequencyHz(hz == null ? null : hz.setScale(0, RoundingMode.HALF_UP).toPlainString());
            item.setTopic(json.getString("topic"));
        } catch (Exception e) {
            log.warn("[getClipArtifacts][metadata解析失败, artifactId:{}, error:{}]", item.getId(), e.getMessage());
        }
    }

    @Override
    public void annotationCallback(List<ClipAnnotationCallbackReqVO> reqVOs) {
        // 逐条独立处理：单项非法/异常跳过并记日志，不影响同批其他项
        for (ClipAnnotationCallbackReqVO reqVO : reqVOs) {
            try {
                annotationCallback(reqVO);
            } catch (Exception e) {
                log.warn("[annotationCallback][单项回传失败跳过, clipNo:{}, taskType:{}, error:{}]",
                        reqVO.getClipNo(), reqVO.getTaskType(), e.getMessage());
            }
        }
    }

    private void annotationCallback(ClipAnnotationCallbackReqVO reqVO) {
        Integer labelStatus = reqVO.getLabelStatus();
        if (!ClipLabelStatusEnum.isValid(labelStatus)) {
            throw ServiceExceptionUtil.exception(CLIP_LABEL_STATUS_INVALID, labelStatus);
        }
        boolean accepted = ClipLabelStatusEnum.ACCEPTED.getStatus().equals(labelStatus);
        if (accepted && (!StringUtils.hasText(reqVO.getGtVersion()) || !StringUtils.hasText(reqVO.getGtPath()))) {
            throw ServiceExceptionUtil.exception(CLIP_LABEL_GT_REQUIRED);
        }
        // 回调无登录态/租户头：按 clipNo 跨租户查出 Clip，将其租户注入上下文
        ClipDO probe = TenantUtils.executeIgnore(() -> getByClipNo(reqVO.getClipNo()));
        if (probe == null) {
            throw ServiceExceptionUtil.exception(CLIP_NOT_EXISTS, reqVO.getClipNo());
        }
        TenantContextHolder.setTenantId(probe.getTenantId());
        try {
            // jsonb_set 在数据库端对每行原子读改写（|| 保留 taskType 明细已有键，如 gtPath/deliveryDate），无需应用层锁
            clipMapper.updateLabelStatusByClipNo(reqVO.getClipNo(), reqVO.getTaskType(), labelStatus);
        } finally {
            TenantContextHolder.clear();
        }
        // 已验收：状态先落库并立即返回，GT 拷贝与产物登记走 MQ 异步执行，消费失败由 MQ 重投
        if (accepted) {
            dataLakeEventProducer.sendClipGtCopy(new ClipGtCopyMessage()
                    .setClipNo(reqVO.getClipNo())
                    .setSkipCopy(true)
                    .setTaskType(reqVO.getTaskType())
                    .setGtVersion(reqVO.getGtVersion())
                    .setGtPath(reqVO.getGtPath())
                    .setTenantId(probe.getTenantId()));
        }
    }

    @Override
    public void copyGtArtifacts(String clipNo, String taskType, String gtVersion, String gtPath) {
        // 锁：clipNo:taskType —— 同一 taskType 的拷贝串行，不同 taskType 可并行，避免 BOS 慢 IO 占用全 clip 锁
        RLock copyLock = redissonClient.getLock(RedisKeyConstants.LOCK_CLIP_LABEL_CALLBACK_PREFIX
                + clipNo + ":" + taskType);
        lockAndRun(copyLock, () -> {
            ClipDO clip = getByClipNo(clipNo);
            if (clip == null) {
                throw ServiceExceptionUtil.exception(CLIP_NOT_EXISTS, clipNo);
            }
            copyGtArtifacts(clip, taskType, gtVersion, gtPath);
        });
    }

    @Override
    public void registerGtArtifacts(String clipNo, String taskType, String gtVersion, String gtPath) {
        // 锁：clipNo:taskType —— 同一 taskType 的登记串行，不同 taskType 可并行
        RLock registerLock = redissonClient.getLock(RedisKeyConstants.LOCK_CLIP_LABEL_CALLBACK_PREFIX
                + clipNo + ":" + taskType);
        lockAndRun(registerLock, () -> {
            ClipDO clip = getByClipNo(clipNo);
            if (clip == null) {
                throw ServiceExceptionUtil.exception(CLIP_NOT_EXISTS, clipNo);
            }
            registerGtArtifacts(clip, taskType, gtVersion, gtPath);
        });
    }

    @Override
    public void updateGtExportInfo(String taskType, Map<String, String> gtPathByClipNo,
                                   Map<String, String> deliveryDateByClipNo, Map<String, String> gtUsageByClipNo) {
        if (!StringUtils.hasText(taskType) || gtPathByClipNo == null || gtPathByClipNo.isEmpty()) {
            return;
        }
        // jsonb_set 在数据库端对每行原子读改写（保留原有键），无需应用层锁；clipNo 无匹配行自然跳过
        List<Map<String, String>> items = new ArrayList<>(gtPathByClipNo.size());
        for (Map.Entry<String, String> entry : gtPathByClipNo.entrySet()) {
            if (!StringUtils.hasText(entry.getKey())) {
                continue;
            }
            String deliveryDate = deliveryDateByClipNo == null ? null : deliveryDateByClipNo.get(entry.getKey());
            String gtUsage = gtUsageByClipNo == null ? null : gtUsageByClipNo.get(entry.getKey());
            // 三字段全空才跳过：gtPath 为空（产物未导出）不再拦掉整条，
            // deliveryDate/gtUsage 照常回写；SQL 侧对空 gtPath 是保留旧值/不建键的防护写法，不会产生 NULL
            if (!StringUtils.hasText(entry.getValue()) && !StringUtils.hasText(deliveryDate) && !StringUtils.hasText(gtUsage)) {
                continue;
            }
            Map<String, String> item = new HashMap<>(4);
            item.put("clipNo", entry.getKey().trim());
            item.put("gtPath", StringUtils.hasText(entry.getValue()) ? StoragePathUtil.normalize(entry.getValue().trim()) : null);
            item.put("deliveryDate", StringUtils.hasText(deliveryDate) ? deliveryDate.trim() : null);
            item.put("gtUsage", StringUtils.hasText(gtUsage) ? gtUsage.trim() : null);
            items.add(item);
        }
        for (int i = 0; i < items.size(); i += GT_EXPORT_INFO_BATCH_SIZE) {
            List<Map<String, String>> chunk = items.subList(i, Math.min(i + GT_EXPORT_INFO_BATCH_SIZE, items.size()));
            int rows = clipMapper.updateGtExportInfo(taskType, chunk);
            if (rows < chunk.size()) {
                log.warn("[updateGtExportInfo][部分 clipNo 无匹配行, taskType:{}, expect:{}, updated:{}]",
                        taskType, chunk.size(), rows);
            }
        }
    }

    private void lockAndRun(RLock lock, Runnable action) {
        boolean locked;
        try {
            locked = lock.tryLock(LOCK_WAIT_SECONDS, -1, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw ServiceExceptionUtil.exception(CLIP_LABEL_CALLBACK_LOCK_FAILED);
        }
        if (!locked) {
            throw ServiceExceptionUtil.exception(CLIP_LABEL_CALLBACK_LOCK_FAILED);
        }
        try {
            action.run();
        } finally {
            if (lock.isHeldByCurrentThread()) {
                lock.unlock();
            }
        }
    }

    /**
     * 将 gtPath 下的 GT JSON 拷贝到 clip_path/gt/{taskType}/{gtVersion}/ 层级，并登记 gt 产物
     */
    private void copyGtArtifacts(ClipDO clip, String taskType, String gtVersion, String srcGtPath) {
        // 目录层级约定为小写版本号：gt/3d_fusion/v1/
        String version = gtVersion.trim().toLowerCase();
        String clipPath = BosUtil.normalizePrefix(clip.getClipPath());
        if (StrUtil.isBlank(clipPath)) {
            throw ServiceExceptionUtil.exception(CLIP_GT_COPY_FAILED, "clip_path 为空");
        }
        String dstBucket = bosUtil.getBucketName(clipPath);
        String dstKeyBase = bosUtil.getPathNoBucket(clipPath);
        if (dstBucket == null || StrUtil.isBlank(dstKeyBase)) {
            throw ServiceExceptionUtil.exception(CLIP_GT_COPY_FAILED, "clip_path 格式非法：" + clipPath);
        }
        if (dstKeyBase.endsWith("/")) {
            dstKeyBase = dstKeyBase.substring(0, dstKeyBase.length() - 1);
        }
        String gtDirKey = StoragePathUtil.join(dstKeyBase, "gt", taskType, version);

        // 外部回传路径统一到 StoragePathUtil 口径（scheme + 目录补尾斜杠），与入库/比较侧一致
        String gtPath = StoragePathUtil.normalize(srcGtPath);
        try {
            long totalSizeBytes = 0L;
            int fileCount = 0;
            if (gtPath.endsWith(".json")) {
                // 单文件回传：拷贝后按目标目录下全部 .json 累加大小（多次单文件回传累积到同一目录）
                String srcBucket = bosUtil.getBucketName(gtPath);
                String srcKey = bosUtil.getPathNoBucket(gtPath);
                if (srcBucket == null || StrUtil.isBlank(srcKey)) {
                    throw ServiceExceptionUtil.exception(CLIP_GT_COPY_FAILED, "gt_path 格式非法：" + gtPath);
                }
                String fileName = bosUtil.getFileName(gtPath);
                bosUtil.copyObject(srcBucket, srcKey, dstBucket, StoragePathUtil.join(gtDirKey, fileName));
                String dstDirPath = StoragePathUtil.buildUri("bos", dstBucket, gtDirKey);
                String marker = null;
                do {
                    ListObjectsResponse page = bosUtil.listObjectsPage(dstDirPath, marker);
                    if (page == null) {
                        throw ServiceExceptionUtil.exception(CLIP_GT_COPY_FAILED, "gt 目录列举失败：" + dstDirPath);
                    }
                    for (BosObjectSummary summary : page.getContents()) {
                        String key = summary.getKey();
                        if (key.endsWith("/") || !key.endsWith(".json")) {
                            continue;
                        }
                        totalSizeBytes += summary.getSize();
                        fileCount++;
                    }
                    marker = page.isTruncated() ? page.getNextMarker() : null;
                } while (marker != null);
                if (fileCount == 0) {
                    throw ServiceExceptionUtil.exception(CLIP_GT_COPY_FAILED, "gt 目录下未找到 .json 文件：" + dstDirPath);
                }
            } else {
                // 目录回传：do-while 分页列举（每页最多 1000 条）边拷贝，保留文件名，内存不随文件数增长
                String srcBucket = bosUtil.getBucketName(gtPath);
                String marker = null;
                do {
                    ListObjectsResponse page = bosUtil.listObjectsPage(gtPath, marker);
                    if (page == null) {
                        throw ServiceExceptionUtil.exception(CLIP_GT_COPY_FAILED, "gt_path 列举失败：" + gtPath);
                    }
                    for (BosObjectSummary summary : page.getContents()) {
                        String key = summary.getKey();
                        // 跳过目录占位符，仅拷贝 .json 文件
                        if (key.endsWith("/") || !key.endsWith(".json")) {
                            continue;
                        }
                        String fileName = key.substring(key.lastIndexOf('/') + 1);
                        bosUtil.copyObject(srcBucket, key, dstBucket, StoragePathUtil.join(gtDirKey, fileName));
                        totalSizeBytes += summary.getSize();
                        fileCount++;
                    }
                    marker = page.isTruncated() ? page.getNextMarker() : null;
                } while (marker != null);
                if (fileCount == 0) {
                    throw ServiceExceptionUtil.exception(CLIP_GT_COPY_FAILED, "gt_path 下未找到 .json 文件：" + gtPath);
                }
            }
            // 一个 taskType 一条 artifact：type=gt，name=taskType，storageUri 指向 frame.json 上层目录
            upsertGtArtifact(clip, taskType, version, dstBucket, gtDirKey, totalSizeBytes);
        } catch (ServiceException e) {
            throw e;
        } catch (Exception e) {
            log.error("[copyGtArtifacts][GT 拷贝失败，clipNo:{}, taskType:{}, gtPath:{}]",
                    clip.getClipNo(), taskType, gtPath, e);
            throw ServiceExceptionUtil.exception(CLIP_GT_COPY_FAILED, e.getMessage());
        }
    }

    /**
     * GT 已按 clip_path/gt/{taskType}/{gtVersion}/ 规则放置（不拷贝）：列举该目录统计 .json 大小并登记 gt 产物
     */
    private void registerGtArtifacts(ClipDO clip, String taskType, String gtVersion, String gtPath) {
        // 目录层级约定为小写版本号：gt/3d_fusion/v1/，桶与 key 的解析方式与 copyGtArtifacts 保持一致
        String version = gtVersion.trim().toLowerCase();
        String clipPath = BosUtil.normalizePrefix(clip.getClipPath());
        if (StrUtil.isBlank(clipPath)) {
            throw ServiceExceptionUtil.exception(CLIP_GT_COPY_FAILED, "clip_path 为空");
        }
        String dstBucket = bosUtil.getBucketName(clipPath);
        String dstKeyBase = bosUtil.getPathNoBucket(clipPath);
        if (dstBucket == null || StrUtil.isBlank(dstKeyBase)) {
            throw ServiceExceptionUtil.exception(CLIP_GT_COPY_FAILED, "clip_path 格式非法：" + clipPath);
        }
        if (dstKeyBase.endsWith("/")) {
            dstKeyBase = dstKeyBase.substring(0, dstKeyBase.length() - 1);
        }
        String gtDirKey = StoragePathUtil.join(dstKeyBase, "gt", taskType, version);
        String gtDirPath = StoragePathUtil.buildUri("bos", dstBucket, gtDirKey);
        try {
            // GT 已按规则放置：仅列举统计 .json 大小，天然覆盖单文件与目录两种回传形态
            BosUtil.DirectorySuffixStat stat = bosUtil.statDirectoryFilesBySuffix(gtDirPath, ".json");
            if (stat == null) {
                throw ServiceExceptionUtil.exception(CLIP_GT_COPY_FAILED, "gt 目录列举失败：" + gtDirPath);
            }
            if (stat.fileCount() == 0) {
                throw ServiceExceptionUtil.exception(CLIP_GT_COPY_FAILED, "gt 目录下未找到 .json 文件：" + gtDirPath);
            }
            // 一个 taskType 一条 artifact：type=gt，name=taskType，storageUri 指向 frame.json 上层目录
            upsertGtArtifact(clip, taskType, version, dstBucket, gtDirKey, stat.totalSizeBytes());
        } catch (ServiceException e) {
            throw e;
        } catch (Exception e) {
            log.error("[registerGtArtifacts][GT 产物登记失败，clipNo:{}, taskType:{}, gtPath:{}]",
                    clip.getClipNo(), taskType, gtPath, e);
            throw ServiceExceptionUtil.exception(CLIP_GT_COPY_FAILED, e.getMessage());
        }
    }

    private void upsertGtArtifact(ClipDO clip, String taskType, String gtVersion,
                                  String dstBucket, String gtDirKey, long sizeBytes) {
        // 与标准化回调一致：废弃旧产物 + 插入新产物 + 血缘（gt 派生自 raw_segment；返工新版本 VERSION_OF 旧 GT）
        ArtifactDO rawSegmentArtifact = artifactService.getByClipIdAndType(
                clip.getId(), ClipArtifactTypeEnum.RAW_SEGMENT.getType());
        ArtifactDO gtArtifact = new ArtifactDO();
        gtArtifact.setArtifactType("gt");
        gtArtifact.setArtifactName(taskType);
        gtArtifact.setStorageUri(StoragePathUtil.buildUri("bos", dstBucket, gtDirKey));
        gtArtifact.setStorageFormat("json");
        gtArtifact.setSizeBytes(sizeBytes);
        gtArtifact.setProducerVersion(gtVersion);
        gtArtifact.setClipId(clip.getId());
        gtArtifact.setStatus(ArtifactStatusEnum.AVAILABLE.getStatus());
        gtArtifact.setCreator("annotation-callback");
        gtArtifact.setUpdater("annotation-callback");
        // 同版本同路径（单文件回流逐帧累积）：仅更新 artifact 大小，不产生新版本与血缘
        ArtifactDO existing = artifactService.getAvailableByClipIdAndTypeName(clip.getId(), "gt", taskType);
        if (existing != null
                && gtVersion.equals(existing.getProducerVersion())
                && StoragePathUtil.normalize(gtArtifact.getStorageUri()).equals(existing.getStorageUri())) {
            if (existing.getSizeBytes() == null || existing.getSizeBytes() != sizeBytes) {
                existing.setSizeBytes(sizeBytes);
                artifactService.updateArtifactById(existing);
                log.info("[upsertGtArtifact][GT Artifact 大小更新, clipNo:{}, taskType:{}, gtVersion:{}, sizeBytes:{}, id:{}]",
                        clip.getClipNo(), taskType, gtVersion, sizeBytes, existing.getId());
            }
            return;
        }
        // 与标准化回调一致：废弃旧产物 + 插入新产物 + 血缘（gt 派生自 raw_segment；返工新版本 VERSION_OF 旧 GT）
        Long artifactId = artifactService.replaceArtifactWithLineage(gtArtifact, rawSegmentArtifact);
        log.info("[upsertGtArtifact][GT Artifact 处理完成, clipNo:{}, taskType:{}, gtVersion:{}, artifactId:{}]",
                clip.getClipNo(), taskType, gtVersion, artifactId);
    }

    @Override
    public boolean triggerStandardize(ClipDO clip, String rawSegmentPath) {
        String pipelineId = dataBizProperties.getClipStandardizePipelineId();
        if (StrUtil.isBlank(pipelineId)) {
            log.warn("[triggerStandardize][Clip标准化流水线ID未配置,跳过触发, clipNo:{}]", clip.getClipNo());
            return false;
        }
        ClipStandardizePipelineRequest request = new ClipStandardizePipelineRequest();
        request.setPipelineId(pipelineId);
        request.setClipNo(clip.getClipNo());
        request.setClipPath(bosUtil.getParentDirectoryPath(rawSegmentPath));
        request.setTenantId(clip.getTenantId());
        // 触发异常由 @Retryable 重试（见接口注释），耗尽走 recover 方法返回 false
        PipelineRunRemoteResponse response = pipelineService.start(request);
        log.info("[triggerStandardize][触发Clip标准化流水线成功, clipNo:{}, instanceCode:{}]",
                clip.getClipNo(), response.instanceCode());

        // 触发成功即视为成功：状态更新失败只记日志，不重试（重试会重复触发流水线）
        updateStatusStandardizing(clip);
        return true;
    }

    /**
     * 通过接口 @Retryable(recover = "...") 按方法名绑定到 triggerStandardize，
     * 不使用 @Recover 注解，避免按签名误匹配到本类其他 boolean 返回的重试方法
     */
    public boolean triggerStandardizeRecover(Exception e, ClipDO clip, String rawSegmentPath) {
        log.error("[triggerStandardize][触发Clip标准化流水线最终失败,待兜底任务重试, clipNo:{}]",
                clip == null ? null : clip.getClipNo(), e);
        return false;
    }

    @Override
    public boolean triggerCameraLossy(ClipDO clip) {
        String pipelineId = dataBizProperties.getClipCameraLossyPipelineId();
        if (StrUtil.isBlank(pipelineId)) {
            log.warn("[triggerCameraLossy][相机有损压缩流水线ID未配置,跳过触发, clipNo:{}]", clip.getClipNo());
            return false;
        }
        ClipCameraLossyPipelineRequest request = new ClipCameraLossyPipelineRequest();
        request.setPipelineId(pipelineId);
        request.setClipNo(clip.getClipNo());
        request.setClipPath(clip.getClipPath());
        request.setTenantId(clip.getTenantId());
        try {
            // 触发异常由 @Retryable 重试（见接口注释），耗尽走 recover 方法返回 false
            PipelineRunRemoteResponse response = pipelineService.start(request);
            log.info("[triggerCameraLossy][触发相机有损压缩流水线成功, clipNo:{}, instanceCode:{}]",
                    clip.getClipNo(), response.instanceCode());
            return true;
        } catch (Exception e) {
            if (isResponseTimeout(e)) {
                // 响应超时：请求可能已到达流水线平台并成功触发，重试会导致重复触发，直接放弃
                log.error("[triggerCameraLossy][触发相机有损压缩流水线响应超时,可能已触发成功,不重试, clipNo:{}]",
                        clip.getClipNo(), e);
                return false;
            }
            throw e;
        }
    }

    /**
     * 沿异常因果链判断是否为响应超时（读超时/网关超时）
     */
    private static boolean isResponseTimeout(Throwable e) {
        Throwable cur = e;
        while (cur != null) {
            if (cur instanceof SocketTimeoutException || cur instanceof TimeoutException) {
                return true;
            }
            cur = cur.getCause() == cur ? null : cur.getCause();
        }
        return false;
    }

    /**
     * 通过接口 @Retryable(recover = "...") 按方法名绑定到 triggerCameraLossy，
     * 不使用 @Recover 注解，避免按签名误匹配到本类其他 boolean 返回的重试方法
     */
    public boolean triggerCameraLossyRecover(Exception e, ClipDO clip) {
        log.error("[triggerCameraLossy][触发相机有损压缩流水线最终失败, clipNo:{}]",
                clip == null ? null : clip.getClipNo(), e);
        return false;
    }

    private void updateStatusStandardizing(ClipDO clip) {
        try {
            ClipDO newClipDo = new ClipDO();
            newClipDo.setId(clip.getId());
            newClipDo.setProcessStatus(ClipProcessStatusEnum.STANDARDIZING.getStatus());
            clipMapper.updateById(newClipDo);
            log.info("[triggerStandardize][Clip状态更新为STANDARDIZING, clipNo:{}, id:{}]", clip.getClipNo(), clip.getId());
        } catch (Exception e) {
            log.error("[triggerStandardize][Clip状态更新为STANDARDIZING失败,由兜底任务/回调纠正, clipNo:{}, id:{}]",
                    clip.getClipNo(), clip.getId(), e);
        }
    }

}
