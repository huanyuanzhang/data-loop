package com.deepway.adc.data.management.service.slice;

import cn.hutool.core.bean.BeanUtil;
import cn.hutool.core.collection.CollectionUtil;
import cn.hutool.core.util.StrUtil;
import com.alibaba.fastjson.JSONObject;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.deepway.adc.data.management.controller.admin.slice.vo.SliceDataPageReqVO;
import com.deepway.adc.data.management.controller.admin.slice.vo.SliceDataRespVO;
import com.deepway.adc.data.management.controller.admin.vo.ClipRetryResultRespVO;
import com.deepway.adc.data.management.controller.admin.viz.vo.VizDataRespVO;
import com.deepway.adc.data.management.convert.SliceDataConvert;
import com.deepway.adc.data.management.dal.dataobject.slice.SliceDataDO;
import com.deepway.adc.data.management.dal.dataobject.viz.VizDataDO;
import com.deepway.adc.data.management.dal.mysql.slice.SliceDataMapper;
import com.deepway.adc.data.management.dal.redis.RedisKeyConstants;
import com.deepway.adc.data.management.enums.clip.ClipCutSourceTypeEnum;
import com.deepway.adc.data.management.enums.clip.ClipSourceTypeEnum;
import com.deepway.adc.data.management.enums.dict.DictTypeEnum;
import com.deepway.adc.data.management.enums.pipeline.PipelineInstanceStatusEnum;
import com.deepway.adc.data.management.enums.slice.SliceDataModuleNameEnum;
import com.deepway.adc.data.management.enums.slice.SliceDataStatusEnum;
import com.deepway.adc.data.management.enums.slice.SliceDataTypeEnum;
import com.deepway.adc.data.management.enums.slice.SliceFileTypeEnum;
import com.deepway.adc.data.management.enums.viz.VizConvertStatusEnum;
import com.deepway.adc.data.management.enums.viz.VizSourceTypeEnum;
import com.deepway.adc.data.management.framework.biz.config.DataBizProperties;
import com.deepway.adc.data.management.framework.datalake.DataLakeTenantResolver;
import com.deepway.adc.data.management.framework.datalake.config.DataLakeProperties;
import com.deepway.adc.data.management.framework.pingcode.config.PingCodeProperties;
import com.deepway.adc.data.management.mq.message.SliceDataCreatedMessage;
import com.deepway.adc.data.management.mq.producer.DataLakeEventProducer;
import com.deepway.adc.data.management.service.pipeline.PipelineService;
import com.deepway.adc.data.management.service.pipeline.clip.ClipPipelineRequest;
import com.deepway.adc.data.management.service.pipeline.slice.McapConvertPipelineRequest;
import com.deepway.adc.data.management.service.viz.VizDataService;
import com.deepway.adc.data.management.util.BosUtil;
import com.deepway.adc.data.management.util.StoragePathUtil;
import com.deepway.adc.data.management.util.TimeUtils;
import com.deepway.adc.framework.common.biz.system.dict.DictDataCommonApi;
import com.deepway.adc.framework.common.biz.system.dict.dto.DictDataRespDTO;
import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.tenant.core.context.TenantContextHolder;
import com.deepway.pipelineplatform.client.pipeline.PipelineRunRemoteResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Lazy;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.retry.annotation.Recover;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;

/**
 * 切片数据 Service 实现
 */
@Service
@Slf4j
@RequiredArgsConstructor
public class SliceDataServiceImpl implements SliceDataService {

    private static final long LOCK_WAIT_SECONDS = 0;
    private static final long LOCK_LEASE_SECONDS = 30;

    private static final String CLIP_BACKFILL_LAST_TRIGGER_TIME_KEY = "data:clip:backfill:last_trigger_time";
    private static final long CLIP_BACKFILL_LAST_TRIGGER_TIME_TTL_DAYS = 7L;

    private final SliceDataMapper sliceDataMapper;
    private final DataLakeEventProducer dataLakeEventProducer;
    private final RedissonClient redissonClient;
    private final PingCodeProperties pingCodeProperties;
    private final BosUtil bosUtil;
    private final VizDataService vizDataService;
    private final DataBizProperties dataBizProperties;
    private final DictDataCommonApi dictDataApi;
    private final PipelineService pipelineService;
    private final DataLakeProperties dataLakeProperties;
    private final DataLakeTenantResolver dataLakeTenantResolver;
    private final StringRedisTemplate stringRedisTemplate;

    /**
     * 自注入代理：类内部调用 triggerClipPipeline 需走代理才能生效 @Retryable
     */
    @Autowired
    @Lazy
    private SliceDataService self;

    @Override
    public List<SliceDataDO> createSliceDataBatch(List<SliceDataDO> sliceDataList) {
        List<SliceDataDO> createdList = new ArrayList<>(sliceDataList.size());
        for (SliceDataDO sliceData : sliceDataList) {
            SliceDataDO result = insertIfAbsent(sliceData);
            if (result != null) {
                createdList.add(result);
                // 非bag包新插入后直接发送创建完成消息，bag包走解压流程后发送
//                if (result == sliceData && !SliceDataTypeEnum.BAG.getDataType().equals(sliceData.getDataType())) {
//                    SliceDataCreatedMessage createdMessage = buildCreatedMessage(sliceData);
//                    dataLakeEventProducer.sendSliceDataCreated(createdMessage);
//                    log.info("[createSliceDataBatch][非bag包发送创建完成消息, sliceDataNo:{}, filePath:{}]",
//                            sliceData.getSliceDataNo(), sliceData.getFilePath());
//                }
                if (SliceDataTypeEnum.EBAG.getDataType().equals(sliceData.getDataType())) {
                    //若是ebag文件则直接进行可视化转换
                    // 根据模块配置获取需要生成的可视化类型列表
                    List<String> vizTypes = parseVizTypes(
                            dataBizProperties.getModuleVizTypes() != null
                                    ? dataBizProperties.getModuleVizTypes().get(sliceData.getModuleName())
                                    : null);
                    for (String vizType : vizTypes) {
                        String pipelineInstanceCode = null;
                        String convertStatus = VizConvertStatusEnum.FAILED.getStatus();
                        try {
                            McapConvertPipelineRequest pipelineRequest = new McapConvertPipelineRequest();
                            //ebag的路径是具体到文件 要取上层目录
                            pipelineRequest.setUnzipPath(bosUtil.getParentDirectoryPath(result.getFilePath()));
                            pipelineRequest.setVehicleId(result.getVehicleId());
                            pipelineRequest.setCollectDate(result.getCollectDate());
                            pipelineRequest.setSourceDataNo(result.getSliceDataNo());
                            pipelineRequest.setTopicProfile(vizType);
                            String topicConfigJson = dataBizProperties.getVizTopicProfileConfig() != null
                                    ? dataBizProperties.getVizTopicProfileConfig().get(vizType)
                                    : null;
                            if (org.apache.commons.lang.StringUtils.isNotEmpty(topicConfigJson)) {
                                pipelineRequest.setTopicProfileConfig(JSONObject.parseObject(topicConfigJson));
                            }
                            pipelineRequest.setSourceType(VizSourceTypeEnum.SLICE.getType());
                            pipelineRequest.setPipelineId(dataBizProperties.getMcapPipelineId());
                            pipelineRequest.setVizDataDir(StoragePathUtil.normalizeDirectory(StoragePathUtil.buildUri("bos", dataBizProperties.getMcapPipelineOutputBucket(), StoragePathUtil.join("visual", dataLakeTenantResolver.resolvePathSegment(result.getTenantId()), result.getCollectDate(), result.getVehicleId(), vizType))));
                            pipelineRequest.setTenantId(result.getTenantId());
                            pipelineRequest.setAnchorTimeNs(TimeUtils.toNanos(sliceData.getPingCodeIssueTime()));
                            PipelineRunRemoteResponse pipelineResponse = pipelineService.start(pipelineRequest);
                            pipelineInstanceCode = pipelineResponse.instanceCode();
                            String pipelineStatusStr = pipelineResponse.status();
                            PipelineInstanceStatusEnum pipelineInstanceStatus = PipelineInstanceStatusEnum.valueOf(pipelineStatusStr.toUpperCase());
                            convertStatus = VizConvertStatusEnum.fromPipelineStatus(pipelineInstanceStatus).getStatus();
                            log.info("SliceDataServiceImpl,触发ebag可视化流水线成功,sliceDataNo:{}, vizType:{}, instanceCode:{}",
                                    result.getSliceDataNo(), vizType, pipelineInstanceCode);
                        } catch (Exception e) {
                            log.error("SliceDataServiceImpl,触发ebag可视化流水线失败,sliceDataNo:{}, vizType:{}, error:{}",
                                    result.getSliceDataNo(), vizType, e.getMessage(), e);
                        } finally {
                            // 插入可视化数据记录
                            VizDataDO vizData = new VizDataDO();
                            vizData.setType(vizType);
                            vizData.setSourceType(VizSourceTypeEnum.SLICE.getType());
                            vizData.setSourceId(result.getSliceDataNo());
                            vizData.setConvertStatus(convertStatus);
                            vizData.setPipelineInstanceCode(pipelineInstanceCode);
                            vizData.setConvertStartTime(LocalDateTime.now());
                            vizData.setCreateTime(LocalDateTime.now());
                            vizData.setTenantId(result.getTenantId());
                            vizData.setCreator("slice-create-consumer");
                            vizDataService.createVizDataIfAbsent(vizData);
                            log.info("SliceDataServiceImpl,插入可视化数据记录完成,sliceDataNo:{}, vizType:{}, convertStatus:{}, instanceCode:{}",
                                    result.getSliceDataNo(), vizType, convertStatus, pipelineInstanceCode);
                        }
                    }
                    // 触发切clip流水线（仅PingCode来源且module为alg的切片）
                    if (StringUtils.hasText(result.getPingCodeNo())
                            && SliceDataModuleNameEnum.ALG.getDataType().equals(result.getModuleName())) {
                        self.triggerClipPipeline(result);
                    }
                }
            }
        }
        return createdList;
    }

    /**
     * 幂等插入：分布式锁 → 查重 → 插入，保证同一 filePath 只有一条记录
     * 新插入数据后发送 slice_data_created MQ 消息
     */
    @Override
    public SliceDataDO createSliceDataIfAbsentWithMq(SliceDataDO sliceData) {
        // 设置租户ID
        TenantContextHolder.setTenantId(1l);
        SliceDataDO result = insertIfAbsent(sliceData);
        // 引用相同说明是新插入的（已存在时返回的是查询出的exists对象）
//        if (result == sliceData) {
//            SliceDataCreatedMessage createdMessage = buildCreatedMessage(sliceData);
//            dataLakeEventProducer.sendSliceDataCreated(createdMessage);
//        }
        return result;
    }

    private SliceDataDO insertIfAbsent(SliceDataDO sliceData) {
        String filePath = BosUtil.normalizePrefix(sliceData.getFilePath());
        sliceData.setFilePath(filePath);
        RLock lock = redissonClient.getLock(RedisKeyConstants.LOCK_SLICE_DATA_FILE_PATH_PREFIX + filePath);
        boolean locked = false;
        try {
            locked = lock.tryLock(LOCK_WAIT_SECONDS, LOCK_LEASE_SECONDS, TimeUnit.SECONDS);
            if (!locked) {
                log.warn("SliceDataServiceImpl.insertIfAbsent,[filePath={} 获取分布式锁超时]", filePath);
                return sliceDataMapper.selectByFilePath(filePath);
            }
            // 锁内查重
            SliceDataDO exists = sliceDataMapper.selectByFilePath(filePath);
            if (exists != null) {
                log.info("[insertIfAbsent][filePath={} 已存在，跳过]", filePath);
                return exists;
            }
            // 插入数据
            sliceData.setCreateTime(LocalDateTime.now());
            sliceDataMapper.insert(sliceData);
            return sliceData;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            log.error("SliceDataServiceImpl.insertIfAbsent,[filePath={} 获取锁被中断]", filePath, e);
            return sliceDataMapper.selectByFilePath(filePath);
        } finally {
            if (locked && lock.isHeldByCurrentThread()) {
                lock.unlock();
            }
        }
    }

    @Override
    public PageResult<SliceDataRespVO> getSliceDataPage(SliceDataPageReqVO reqVO) {
        if (StrUtil.isNotEmpty(reqVO.getPingCodeNo())) {
            reqVO.setPingCodeNoList(Arrays.stream(reqVO.getPingCodeNo().split(","))
                    .map(String::trim)
                    .filter(StrUtil::isNotEmpty)
                    .collect(Collectors.toList()));
        }
        PageResult<SliceDataDO> pageResult = sliceDataMapper.selectPage(reqVO);
        List<SliceDataRespVO> sliceDataRespVOS = SliceDataConvert.INSTANCE.convertToRespVOList(pageResult.getList());
        fillComputedFields(sliceDataRespVOS);
        return new PageResult<>(sliceDataRespVOS, pageResult.getTotal());
    }

    @Override
    public CommonResult<List<SliceDataRespVO>> getSliceData(SliceDataPageReqVO reqVO) {
        // 批量查询最大返回数量限制
        final int MAX_LIMIT = 2000;
        if (StrUtil.isNotEmpty(reqVO.getPingCodeNo())) {
            reqVO.setPingCodeNoList(Arrays.stream(reqVO.getPingCodeNo().split(","))
                    .map(String::trim)
                    .filter(StrUtil::isNotEmpty)
                    .collect(Collectors.toList()));
        }
        // 使用QueryWrapper支持动态排序
        QueryWrapper<SliceDataDO> queryWrapper = new QueryWrapper<>();
        // 构建查询条件
        queryWrapper.like(StringUtils.hasText(reqVO.getSliceDataNo()), "slice_data_no", reqVO.getSliceDataNo())
                .eq(reqVO.getRawDataId() != null, "raw_data_id", reqVO.getRawDataId())
                .like(StringUtils.hasText(reqVO.getFileName()), "file_name", reqVO.getFileName())
                .eq(StringUtils.hasText(reqVO.getFileType()), "file_type", reqVO.getFileType())
                .eq(StringUtils.hasText(reqVO.getDataType()), "data_type", reqVO.getDataType())
                .like(StringUtils.hasText(reqVO.getVehicleId()), "vehicle_id", reqVO.getVehicleId())
                .eq(StringUtils.hasText(reqVO.getModuleName()), "module_name", reqVO.getModuleName())
                .ge(StringUtils.hasText(reqVO.getCollectDateStart()), "collect_date", reqVO.getCollectDateStart())
                .le(StringUtils.hasText(reqVO.getCollectDateEnd()), "collect_date", reqVO.getCollectDateEnd())
                .eq(StringUtils.hasText(reqVO.getQcStatus()), "qc_status", reqVO.getQcStatus())
                .eq(StringUtils.hasText(reqVO.getPingCodeId()), "ping_code_id", reqVO.getPingCodeId())
                .in(CollectionUtil.isNotEmpty(reqVO.getPingCodeNoList()), "ping_code_no", reqVO.getPingCodeNoList())
                .like(StringUtils.hasText(reqVO.getPingCodeTitle()), "ping_code_title", reqVO.getPingCodeTitle())
                //todo 后续有多租户时需要请求头添加对应的租户id  目前仅L4直接默认租户
                .eq("tenant_id",TenantContextHolder.getTenantId())
                .orderByDesc("id")
                .select("slice_data_no", "file_name", "file_type", "data_type", "vehicle_id",
                        "module_name", "collect_date", "ping_code_id", "ping_code_no", "size", "unzip_size", "file_path", "unzip_path", "ping_code_issue_time")
                .last("limit " + MAX_LIMIT);
        List<SliceDataDO> sliceDataDOS = sliceDataMapper.selectList(queryWrapper);
        List<SliceDataRespVO> sliceDataRespVOS = SliceDataConvert.INSTANCE.convertToRespVOList(sliceDataDOS);
        String msg = sliceDataDOS.size() == MAX_LIMIT ? "查询结果已达上限" + MAX_LIMIT + "条，仅返回前" + MAX_LIMIT + "条数据，请缩小查询范围获取完整结果" : "成功";
        return CommonResult.success(sliceDataRespVOS).setMsg(msg);
    }

    /**
     * 填充非持久化计算字段：pingCodeUrl、downloadUrlList、vizDataList、statusDict
     */
    private void fillComputedFields(List<SliceDataRespVO> sliceDataRespVOS) {
        // 1. 批量查询可视化数据
        List<String> sliceDataNos = sliceDataRespVOS.stream()
                .map(SliceDataRespVO::getSliceDataNo)
                .filter(java.util.Objects::nonNull)
                .collect(Collectors.toList());
        Map<String, List<VizDataDO>> vizDataMap = sliceDataNos.isEmpty()
                ? Collections.emptyMap()
                : vizDataService.getBySourceIds(sliceDataNos);

        // 2. 获取状态字典数据，构建value->label映射
        Map<String, String> statusDictMap = Collections.emptyMap();
        CommonResult<List<DictDataRespDTO>> dictResult = dictDataApi.getDictDataList(DictTypeEnum.SLICE_DATA_STATUS.getDictType());
        if (dictResult != null && dictResult.isSuccess() && dictResult.getData() != null) {
            statusDictMap = dictResult.getData().stream()
                    .collect(Collectors.toMap(DictDataRespDTO::getValue, DictDataRespDTO::getLabel, (v1, v2) -> v1));
        }

        // 获取质检状态字典数据，构建value->label映射
        Map<String, String> qcStatusDictMap = Collections.emptyMap();
        CommonResult<List<DictDataRespDTO>> qcDictResult = dictDataApi.getDictDataList(DictTypeEnum.SLICE_DATA_QC_STATUS.getDictType());
        if (qcDictResult != null && qcDictResult.isSuccess() && qcDictResult.getData() != null) {
            qcStatusDictMap = qcDictResult.getData().stream()
                    .collect(Collectors.toMap(DictDataRespDTO::getValue, DictDataRespDTO::getLabel, (v1, v2) -> v1));
        }

        for (SliceDataRespVO sliceDataRespVO : sliceDataRespVOS) {
            if (sliceDataRespVO.getPingCodeId() != null && sliceDataRespVO.getPingCodeNo() != null) {
                sliceDataRespVO.setPingCodeUrl(
                        pingCodeProperties.getUrlPattern()
                                .replace("{id}", sliceDataRespVO.getPingCodeId())
                                .replace("{identifier}", sliceDataRespVO.getPingCodeNo()));
            }
            // 填充状态字典文本
            sliceDataRespVO.setStatusDict(statusDictMap.get(sliceDataRespVO.getStatus()));
            // 填充质检状态字典文本
            sliceDataRespVO.setQcStatusDict(qcStatusDictMap.get(sliceDataRespVO.getQcStatus()));
            if (sliceDataRespVO.getFilePath() != null && sliceDataRespVO.getFilePath().startsWith("bos:/")) {
                if (SliceFileTypeEnum.DIR.getFileType().equals(sliceDataRespVO.getFileType())) {
                    // 目录类型，列出目录下所有文件生成下载链接，使用默认过期时间
                    sliceDataRespVO.setDownloadUrlList(bosUtil.generatePresignedDownloadUrlsForDir(sliceDataRespVO.getFilePath(), bosUtil.getDefaultExpireSeconds()));
                } else {
                    // 非目录类型，直接生成单个文件下载链接，使用默认过期时间
                    sliceDataRespVO.setDownloadUrlList(Collections.singletonList(bosUtil.generatePresignedDownloadUrl(sliceDataRespVO.getFilePath(), bosUtil.getDefaultExpireSeconds())));
                }
            }
            // 填充 vizDataList
            List<VizDataDO> vizDataList = vizDataMap.get(sliceDataRespVO.getSliceDataNo());
            if (vizDataList != null && !vizDataList.isEmpty()) {
                sliceDataRespVO.setVizDataList(convertToVizDataRespVOList(vizDataList));
            }
        }
    }

    private List<VizDataRespVO> convertToVizDataRespVOList(List<VizDataDO> list) {
        return list.stream().map(source -> {
            VizDataRespVO target = BeanUtil.copyProperties(source, VizDataRespVO.class);
            // 拼接 Foxglove 访问地址
            if (source.getVizDataPath() != null && source.getVizDataPath().startsWith("bos:/")) {
                String presignedUrl = bosUtil.generatePresignedDownloadUrl(source.getVizDataPath(), bosUtil.getDefaultExpireSeconds());
                target.setFoxgloveUrl(dataBizProperties.getFoxgloveUrlPrefix() + presignedUrl);
            }
            return target;
        }).collect(Collectors.toList());
    }

    @Override
    public SliceDataDO updateUnzipFile(String filePath, String unzipPath, Long fileSize) {
        // update(null, wrapper) 绕过 StoragePathInterceptor，需手动按入库口径规范化（比对 filePath 用同一格式）
        filePath = StoragePathUtil.normalize(filePath);
        unzipPath = StoragePathUtil.normalize(unzipPath);
        LambdaUpdateWrapper<SliceDataDO> updateWrapper =
                new LambdaUpdateWrapper<SliceDataDO>()
                        .eq(SliceDataDO::getFilePath, filePath)
                        .set(SliceDataDO::getUnzipPath, unzipPath)
                        .set(SliceDataDO::getStatus, SliceDataStatusEnum.CREATED.getStatus())
                        .set(SliceDataDO::getUpdateTime,LocalDateTime.now())
                        .set(SliceDataDO::getUnzipSize, fileSize);

        int affectedRows = sliceDataMapper.update(null, updateWrapper);
        if (affectedRows > 0) {
            log.info("[updateUnzipFile][filePath={}, unzipPath={}] 更新成功", filePath, unzipPath);
            return sliceDataMapper.selectByFilePath(filePath);
        } else {
            log.warn("[updateUnzipFile][filePath={}] 找不到对应的切片数据", filePath);
            return null;
        }
    }

    @Override
    public SliceDataDO getBySliceDataNo(String sliceDataNo) {
        return sliceDataMapper.selectBySliceDataNo(sliceDataNo);
    }

    @Override
    public int updateStatusBySliceDataNo(String sliceDataNo, String status, String errorMessage) {
        LambdaUpdateWrapper<SliceDataDO> updateWrapper = new LambdaUpdateWrapper<SliceDataDO>()
                .eq(SliceDataDO::getSliceDataNo, sliceDataNo)
                .set(SliceDataDO::getStatus, status)
                .set(SliceDataDO::getErrorMessage, errorMessage);
        return sliceDataMapper.update(null, updateWrapper);
    }

    /**
     * 构建切片数据创建完成消息
     */
    private SliceDataCreatedMessage buildCreatedMessage(SliceDataDO sliceData) {
        SliceDataCreatedMessage message = new SliceDataCreatedMessage();
        message.setSliceDataId(sliceData.getId());
        message.setSliceDataNo(sliceData.getSliceDataNo());
        message.setSliceJobId(sliceData.getSliceJobId());
        message.setFilePath(sliceData.getFilePath());
        message.setFileName(sliceData.getFileName());
        message.setFileType(sliceData.getFileType());
        message.setDataType(sliceData.getDataType());
        message.setVehicleId(sliceData.getVehicleId());
        message.setCollectDate(sliceData.getCollectDate());
        message.setSize(sliceData.getSize());
        message.setModuleName(sliceData.getModuleName());
        message.setAgentName(sliceData.getAgentName());
        message.setStartTime(toEpochMilli(sliceData.getStartTime()));
        message.setEndTime(toEpochMilli(sliceData.getEndTime()));
        message.setDurationSec(sliceData.getDurationSec());
        message.setSliceTotalTime(sliceData.getSliceTotalTime());
        message.setFileSize(sliceData.getSize());
        message.setUnzipPath(sliceData.getUnzipPath());
        message.setUnzipSize(sliceData.getUnzipSize());
        message.setSliceJobJson(sliceData.getSliceJobJson());
        message.setMetadataJson(sliceData.getMetadataJson());
        message.setStatus(sliceData.getStatus());
        message.setQcStatus(sliceData.getQcStatus());
        message.setQcReportPath(sliceData.getQcReportPath());
        message.setPingCodeId(sliceData.getPingCodeId());
        message.setPingCodeNo(sliceData.getPingCodeNo());
        message.setPingCodeTitle(sliceData.getPingCodeTitle());
        message.setPingCodeIssueTime(sliceData.getPingCodeIssueTime());
        return message;
    }

    private static Long toEpochMilli(LocalDateTime dateTime) {
        if (dateTime == null) {
            return null;
        }
        return dateTime.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli();
    }

    private static List<String> parseVizTypes(String config) {
        if (org.apache.commons.lang.StringUtils.isEmpty(config)) {
            return List.of("nn");
        }
        return Arrays.stream(config.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .collect(Collectors.toList());
    }

    @Override
    public boolean triggerClipPipeline(SliceDataDO sliceData) {
        // L2数据暂不进行clip切分
        if (dataLakeTenantResolver.isL2(sliceData.getTenantId())) {
            log.info("[triggerClipPipeline] L2数据暂不切clip,跳过触发,sliceDataNo:{}", sliceData.getSliceDataNo());
            return true;
        }
        if (StringUtils.isEmpty(dataBizProperties.getClipSegmentPipelineId())) {
            log.warn("[triggerClipPipeline] clip流水线ID未配置,跳过触发,sliceDataNo:{}", sliceData.getSliceDataNo());
            return true;
        }
        // ebag场景下unzipPath可能为空，取filePath上层目录
        String inputPath = StrUtil.isNotBlank(sliceData.getUnzipPath())
                ? sliceData.getUnzipPath()
                : bosUtil.getParentDirectoryPath(sliceData.getFilePath());
        ClipPipelineRequest request = new ClipPipelineRequest();
        request.setPipelineId(dataBizProperties.getClipSegmentPipelineId());
        request.setVehicleId(sliceData.getVehicleId());
        request.setCollectDate(sliceData.getCollectDate());
        request.setInputPathList(Collections.singletonList(inputPath));
        request.setSourceType(ClipSourceTypeEnum.PINGCODE.getType());
        request.setSourceRefId(sliceData.getPingCodeNo());
        request.setCutSourceType(ClipCutSourceTypeEnum.SLICE_DATA.getType());
        request.setCutSourceId(sliceData.getSliceDataNo());
        request.setAnchorTimeNs(TimeUtils.toNanos(sliceData.getPingCodeIssueTime()));
        // 拼接clip输出前缀路径：bos:/{bucket}/clips/{l2|l4}/{collectDate}/{vehicleId}/
        String clipPrefixPath = StoragePathUtil.normalizeDirectory(StoragePathUtil.buildUri("bos", dataBizProperties.getClipOutputBucket(), StoragePathUtil.join("clips", dataLakeTenantResolver.resolvePathSegment(sliceData.getTenantId()), sliceData.getCollectDate(), sliceData.getVehicleId())));
        request.setClipPrefixPath(clipPrefixPath);
        request.setTenantId(sliceData.getTenantId());
        PipelineRunRemoteResponse response = pipelineService.start(request);
        // 触发成功标记 clip 化状态（兜底任务据此区分已触发/漏触发）
        markClipStatus(sliceData.getId(), SliceDataStatusEnum.CLIP_TRIGGERED);
        log.info("[triggerClipPipeline] 触发切clip流水线成功,sliceDataNo:{}, pingCodeNo:{}, instanceCode:{}",
                sliceData.getSliceDataNo(), sliceData.getPingCodeNo(), response.instanceCode());
        return true;
    }
    /**
     * 重试耗尽兜底：仅告警日志，状态保持 created，由 ClipPipelineRecoveryJob 兜底重触发
     */
    @Recover
    public boolean triggerClipPipelineRecover(Exception e, SliceDataDO sliceData) {
        log.error("[triggerClipPipelineRecover][触发切clip流水线重试耗尽,待兜底任务重试, sliceDataNo:{}, pingCodeNo:{}]",
                sliceData == null ? null : sliceData.getSliceDataNo(),
                sliceData == null ? null : sliceData.getPingCodeNo(), e);
        return false;
    }

    private void markClipStatus(Long id, SliceDataStatusEnum status) {
        SliceDataDO update = new SliceDataDO();
        update.setId(id);
        update.setStatus(status.getStatus());
        sliceDataMapper.updateById(update);
    }

    /**
     * 将时间戳转为纳秒，自动判断是秒级还是毫秒级
     */
    private static Long toNanos(Long timestamp) {
        if (timestamp == null) {
            return null;
        }
        // 秒级时间戳小于 10^11，毫秒级时间戳大于 10^11
        if (timestamp < 1_000_000_0000L) {
            return timestamp * 1_000_000_000L;
        } else {
            return timestamp * 1_000_000L;
        }
    }

    @Override
    public int triggerClipPipelineForAlgSince(LocalDateTime createTimeAfter, LocalDateTime createTimeBefore) {
        if (!Boolean.TRUE.equals(dataBizProperties.getClipBackfillEnabled())) {
            log.warn("[triggerClipPipelineForAlgSince] 批量触发开关已关闭, 跳过执行");
            return 0;
        }
        List<SliceDataDO> sliceDataList = sliceDataMapper.selectByCreateTimeBetweenAndModuleName(
                createTimeAfter, createTimeBefore, SliceDataModuleNameEnum.ALG.getDataType());
        if (CollectionUtil.isEmpty(sliceDataList)) {
            log.info("[triggerClipPipelineForAlgSince] 查询无数据, createTimeAfter:{}", createTimeAfter);
            return 0;
        }
        int intervalSec = dataBizProperties.getClipBackfillIntervalSec() != null
                ? dataBizProperties.getClipBackfillIntervalSec() : 0;
        int count = 0;
        for (SliceDataDO sliceData : sliceDataList) {
            // 每条触发前再次检查开关，便于在nacos上动态暂停
            if (!Boolean.TRUE.equals(dataBizProperties.getClipBackfillEnabled())) {
                log.warn("[triggerClipPipelineForAlgSince] 开关已关闭, 暂停触发, 已触发:{}, 最后处理sliceDataNo:{}",
                        count, sliceData.getSliceDataNo());
                break;
            }
            if (StringUtils.isEmpty(sliceData.getPingCodeNo())) {
                continue;
            }
            if (SliceDataTypeEnum.BAG.getDataType().equalsIgnoreCase(sliceData.getDataType()) && StrUtil.isEmpty(sliceData.getUnzipPath())) {
                continue;
            }
            try {
                if (self.triggerClipPipeline(sliceData)) {
                    count++;
                }
                // 记录最新触发的创建时间到redis，7天过期，便于断点续传
                stringRedisTemplate.opsForValue().set(
                        CLIP_BACKFILL_LAST_TRIGGER_TIME_KEY,
                        sliceData.getCreateTime().toString(),
                        CLIP_BACKFILL_LAST_TRIGGER_TIME_TTL_DAYS,
                        TimeUnit.DAYS);
                if (intervalSec > 0) {
                    TimeUnit.SECONDS.sleep(intervalSec);
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                log.warn("[triggerClipPipelineForAlgSince] 休眠被中断, 已触发:{}, createTimeAfter:{}",
                        count, createTimeAfter);
                break;
            } catch (Exception e) {
                log.error("[triggerClipPipelineForAlgSince] 触发失败, sliceDataNo:{}, error:{}",
                        sliceData.getSliceDataNo(), e.getMessage(), e);
            }
        }
        log.info("[triggerClipPipelineForAlgSince] 触发完成, createTimeAfter:{}, total:{}, success:{}",
                createTimeAfter, sliceDataList.size(), count);
        return count;
    }

    @Override
    public ClipRetryResultRespVO retryClipPipeline(List<String> sliceDataNos) {
        ClipRetryResultRespVO result = new ClipRetryResultRespVO();
        List<ClipRetryResultRespVO.Item> items = new ArrayList<>(sliceDataNos.size());
        int successCount = 0;
        for (String sliceDataNo : sliceDataNos) {
            ClipRetryResultRespVO.Item item = new ClipRetryResultRespVO.Item();
            item.setSourceNo(sliceDataNo);
            SliceDataDO sliceData = null;
            boolean casDone = false;
            try {
                sliceData = sliceDataMapper.selectBySliceDataNo(sliceDataNo);
                if (sliceData == null) {
                    item.setSuccess(false);
                    item.setMessage("记录不存在");
                } else if (!SliceDataStatusEnum.CLIP_FAILED.getStatus().equals(sliceData.getStatus())) {
                    item.setSuccess(false);
                    item.setMessage("当前状态为" + sliceData.getStatus() + "，仅clip_failed允许重试");
                } else if (sliceDataMapper.casUpdateStatus(sliceData.getId(),
                        SliceDataStatusEnum.CLIP_FAILED.getStatus(),
                        SliceDataStatusEnum.CLIP_TRIGGERED.getStatus()) == 0) {
                    item.setSuccess(false);
                    item.setMessage("状态已变化，请刷新后重试");
                } else {
                    casDone = true;
                    if (self.triggerClipPipeline(sliceData)) {
                        // 触发成功：triggerClipPipeline 内部已标记 clip_triggered
                        successCount++;
                        item.setSuccess(true);
                        item.setMessage("触发成功");
                    } else {
                        // 重试耗尽回退状态，由兜底任务继续扫描
                        sliceDataMapper.casUpdateStatus(sliceData.getId(),
                                SliceDataStatusEnum.CLIP_TRIGGERED.getStatus(),
                                SliceDataStatusEnum.CLIP_FAILED.getStatus());
                        casDone = false;
                        item.setSuccess(false);
                        item.setMessage("触发失败（已自动重试3次），稍后可再次重试");
                    }
                }
            } catch (Exception e) {
                log.error("[retryClipPipeline] 重试异常, sliceDataNo:{}", sliceDataNo, e);
                if (casDone && sliceData != null) {
                    sliceDataMapper.casUpdateStatus(sliceData.getId(),
                            SliceDataStatusEnum.CLIP_TRIGGERED.getStatus(),
                            SliceDataStatusEnum.CLIP_FAILED.getStatus());
                }
                item.setSuccess(false);
                item.setMessage("触发异常：" + e.getMessage());
            }
            items.add(item);
        }
        result.setTotal(items.size());
        result.setSuccessCount(successCount);
        result.setItems(items);
        log.info("[retryClipPipeline] 人工重试完成, total:{}, success:{}", items.size(), successCount);
        return result;
    }

}
