package com.deepway.adc.data.management.mq.consumer.strategy;

import cn.hutool.core.util.ObjectUtil;
import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONObject;
import com.deepway.adc.data.management.controller.admin.bos.vo.BosEventContentVO;
import com.deepway.adc.data.management.controller.admin.bos.vo.BosEventVO;
import com.deepway.adc.data.management.dal.dataobject.slice.SliceDataDO;
import com.deepway.adc.data.management.dal.dataobject.viz.VizDataDO;
import com.deepway.adc.data.management.enums.pipeline.PipelineInstanceStatusEnum;
import com.deepway.adc.data.management.enums.slice.SliceDataModuleNameEnum;
import com.deepway.adc.data.management.enums.viz.VizConvertStatusEnum;
import com.deepway.adc.data.management.enums.viz.VizSourceTypeEnum;
import com.deepway.adc.data.management.framework.biz.config.DataBizProperties;
import com.deepway.adc.data.management.framework.datalake.DataLakeTenantResolver;
import com.deepway.adc.data.management.framework.datalake.config.DataLakeProperties;
import com.deepway.adc.data.management.mq.message.SliceDataCreatedMessage;
import com.deepway.adc.data.management.mq.message.SliceDataUnzipMessage;
import com.deepway.adc.data.management.mq.producer.DataLakeEventProducer;
import com.deepway.adc.data.management.service.pipeline.PipelineService;
import com.deepway.adc.data.management.service.pipeline.slice.McapConvertPipelineRequest;
import com.deepway.adc.data.management.service.slice.SliceDataIngestService;
import com.deepway.adc.data.management.service.slice.SliceDataService;
import com.deepway.adc.data.management.service.viz.VizDataService;
import com.deepway.adc.data.management.util.BosUtil;
import com.deepway.adc.data.management.util.StoragePathUtil;
import com.deepway.adc.data.management.util.TimeUtils;
import com.deepway.adc.framework.tenant.core.context.TenantContextHolder;
import com.deepway.pipelineplatform.client.pipeline.PipelineRunRemoteResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang.StringUtils;
import org.apache.rocketmq.client.apis.consumer.ConsumeResult;
import org.apache.rocketmq.client.apis.message.MessageView;
import org.springframework.stereotype.Component;

import java.nio.ByteBuffer;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.Arrays;
import java.util.List;
import java.util.stream.Collectors;

/**
 * 切片数据解压完成消费策略
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class SliceDataUnzipConsumerStrategy implements DataLakeEventConsumerStrategy {

    private final SliceDataService sliceDataService;
    private final DataLakeEventProducer dataLakeEventProducer;
    private final DataLakeProperties dataLakeProperties;
    private final DataLakeTenantResolver dataLakeTenantResolver;
    private final PipelineService pipelineService;
    private final VizDataService vizDataService;
    private final DataBizProperties dataBizProperties;
    private final SliceDataIngestService sliceDataIngestService;
    private final BosUtil bosUtil;

    @Override
    public String getTag() {
        return dataLakeProperties.getMqTagSliceDataUnzip();
    }

    @Override
    public ConsumeResult consume(MessageView messageView) {
        try {
            ByteBuffer bodyBuffer = messageView.getBody();
            byte[] bodyBytes = new byte[bodyBuffer.remaining()];
            bodyBuffer.get(bodyBytes);
            SliceDataUnzipMessage message = JSON.parseObject(bodyBytes, SliceDataUnzipMessage.class);

            log.info("SliceDataUnzipConsumer,开始消费,message:{} ", JSONObject.toJSONString(message));

            if ("success".equals(message.getStatus()) && message.getFiles() != null && !message.getFiles().isEmpty()) {
                for (SliceDataUnzipMessage.UnzipFileInfo fileInfo : message.getFiles()) {
                    String sourceZip = fileInfo.getSourceZip();
                    String targetDir = fileInfo.getTargetDir();
                    // 根据切片路径解析租户；补偿入湖会清理租户上下文，因此每个文件处理前重新设置
                    Long tenantId = dataLakeTenantResolver.resolveTenantId(
                            bosUtil.getBucketName(sourceZip), bosUtil.getPathNoBucket(sourceZip));
                    TenantContextHolder.setTenantId(tenantId);
                    log.info("SliceDataUnzipConsumer,处理文件,sourceZip:{}, targetDir:{}, tenantId:{}", sourceZip, targetDir, tenantId);

                    SliceDataDO sliceData = sliceDataService.updateUnzipFile(sourceZip, targetDir, fileInfo.getFileSize());
                    if (ObjectUtil.isEmpty(sliceData)) {
                        log.warn("SliceDataUnzipConsumer,未找到对应切片数据,尝试补偿入湖,sourceZip:{}, sliceInfoPath:{}", sourceZip, message.getSliceInfoPath());
                        if (StringUtils.isNotEmpty(message.getSliceInfoPath())) {
                            // 如果为空则表明百度云事件通知延时,直接补偿触发入库
                            BosEventVO bosEventVO = new BosEventVO();
                            bosEventVO.setEventId("delay-slice-data-insert");
                            BosEventContentVO bosEventContentVO = new BosEventContentVO();
                            String sliceInfoBucket = bosUtil.getBucketName(message.getSliceInfoPath());
                            if (StringUtils.isEmpty(sliceInfoBucket)) {
                                sliceInfoBucket = bosUtil.getBucketName(sourceZip);
                            }
                            String sliceInfoObject = bosUtil.getPathNoBucket(message.getSliceInfoPath());
                            bosEventContentVO.setBucket(sliceInfoBucket);
                            bosEventContentVO.setObject(sliceInfoObject);
                            bosEventVO.setContent(bosEventContentVO);
                            log.info("SliceDataUnzipConsumer,开始补偿入湖,bucket:{}, object:{}", sliceInfoBucket, sliceInfoObject);
                            try {
                                sliceDataIngestService.ingest(bosEventVO);
                                log.info("SliceDataUnzipConsumer,补偿入湖完成,bucket:{}, object:{}", sliceInfoBucket, sliceInfoObject);
                            } catch (Exception e) {
                                log.error("SliceDataUnzipConsumer,补偿入湖失败,bucket:{}, object:{}, messageId:{}, error:{}", sliceInfoBucket, sliceInfoObject, messageView.getMessageId(), e.getMessage(), e);
                            } finally {
                                // 补偿入湖内部会清理租户上下文，恢复为当前文件的租户
                                TenantContextHolder.setTenantId(tenantId);
                            }
                            sliceData = sliceDataService.updateUnzipFile(sourceZip, targetDir, fileInfo.getFileSize());
                            if (ObjectUtil.isEmpty(sliceData)) {
                                log.error("SliceDataUnzipConsumer,补偿入湖后仍未找到对应切片数据,sourceZip:{}, targetDir:{}, messageId:{}", sourceZip, targetDir, messageView.getMessageId());
                                continue;
                            }
                        } else {
                            log.error("SliceDataUnzipConsumer,sliceInfoPath为空,无法补偿入湖,sourceZip:{},messageId:{},", sourceZip, messageView.getMessageId());
                            continue;
                        }
                    }
                    if (sliceData != null) {
//                        SliceDataCreatedMessage createdMessage = buildCreatedMessage(sliceData);
//                        dataLakeEventProducer.sendSliceDataCreated(createdMessage);
                        log.info("SliceDataUnzipConsumer,发送创建完成消息,sliceDataNo:{}, filePath:{}",
                                sliceData.getSliceDataNo(), sliceData.getFilePath());
                        // 解压成功后根据配置触发可视化流水线，无论成功失败都插入dm_viz_data记录
                        List<String> vizTypes = parseVizTypes(
                                dataBizProperties.getModuleVizTypes() != null
                                        ? dataBizProperties.getModuleVizTypes().get(sliceData.getModuleName())
                                        : null);
                        for (String vizType : vizTypes) {
                            String pipelineInstanceCode = null;
                            String convertStatus = VizConvertStatusEnum.FAILED.getStatus();
                            try {
                                McapConvertPipelineRequest pipelineRequest = new McapConvertPipelineRequest();
                                pipelineRequest.setUnzipPath(sliceData.getUnzipPath());
                                pipelineRequest.setVehicleId(sliceData.getVehicleId());
                                pipelineRequest.setCollectDate(sliceData.getCollectDate());
                                pipelineRequest.setSourceDataNo(sliceData.getSliceDataNo());
                                pipelineRequest.setTopicProfile(vizType);
                                String topicConfigJson = dataBizProperties.getVizTopicProfileConfig() != null
                                        ? dataBizProperties.getVizTopicProfileConfig().get(vizType)
                                        : null;
                                if (StringUtils.isNotEmpty(topicConfigJson)) {
                                    pipelineRequest.setTopicProfileConfig(JSONObject.parseObject(topicConfigJson));
                                }
                                pipelineRequest.setSourceType(VizSourceTypeEnum.SLICE.getType());
                                pipelineRequest.setPipelineId(dataBizProperties.getMcapPipelineId());
                                pipelineRequest.setVizDataDir(StoragePathUtil.normalizeDirectory(StoragePathUtil.buildUri("bos", dataBizProperties.getMcapPipelineOutputBucket(), StoragePathUtil.join("visual", dataLakeTenantResolver.resolvePathSegment(tenantId), sliceData.getCollectDate(), sliceData.getVehicleId(), vizType))));
                                pipelineRequest.setTenantId(tenantId);
                                pipelineRequest.setAnchorTimeNs(TimeUtils.toNanos(sliceData.getPingCodeIssueTime()));
                                PipelineRunRemoteResponse pipelineResponse = pipelineService.start(pipelineRequest);
                                pipelineInstanceCode = pipelineResponse.instanceCode();
                                String pipelineStatusStr = pipelineResponse.status();
                                PipelineInstanceStatusEnum pipelineInstanceStatus = PipelineInstanceStatusEnum.valueOf(pipelineStatusStr.toUpperCase());
                                convertStatus = VizConvertStatusEnum.fromPipelineStatus(pipelineInstanceStatus).getStatus();
                                log.info("SliceDataUnzipConsumer,触发解压后处理流水线成功,sliceDataNo:{}, vizType:{}, instanceCode:{}",
                                        sliceData.getSliceDataNo(), vizType, pipelineInstanceCode);
                            } catch (Exception e) {
                                log.error("SliceDataUnzipConsumer,触发解压后处理流水线失败,sliceDataNo:{}, vizType:{}, error:{}",
                                        sliceData.getSliceDataNo(), vizType, e.getMessage(), e);
                            } finally {
                                // 插入可视化数据记录
                                VizDataDO vizData = new VizDataDO();
                                vizData.setType(vizType);
                                vizData.setSourceType(VizSourceTypeEnum.SLICE.getType());
                                vizData.setSourceId(sliceData.getSliceDataNo());
                                vizData.setConvertStatus(convertStatus);
                                vizData.setPipelineInstanceCode(pipelineInstanceCode);
                                vizData.setConvertStartTime(LocalDateTime.now());
                                vizData.setCreateTime(LocalDateTime.now());
                                vizData.setTenantId(tenantId);
                                vizData.setCreator("slice-unzip-consumer");
                                vizDataService.createVizDataIfAbsent(vizData);
                                log.info("SliceDataUnzipConsumer,插入可视化数据记录完成,sliceDataNo:{}, vizType:{}, convertStatus:{}, instanceCode:{}",
                                        sliceData.getSliceDataNo(), vizType, convertStatus, pipelineInstanceCode);
                            }
                        }
                        // 触发切clip流水线（仅PingCode来源且module为alg的切片）
                        if (StringUtils.isNotEmpty(sliceData.getPingCodeNo())
                                && SliceDataModuleNameEnum.ALG.getDataType().equals(sliceData.getModuleName())) {
                            sliceDataService.triggerClipPipeline(sliceData);
                        }

                    }
                }
            } else {
                log.error("SliceDataUnzipConsumer,解压失败,message:{} ", JSONObject.toJSONString(message));
            }

            log.info("SliceDataUnzipConsumer,消费完成,message:{} ", JSONObject.toJSONString(message));

            return ConsumeResult.SUCCESS;
        } catch (Exception e) {
            log.error("SliceDataUnzipConsumer,消费失败,messageId:{},Exception:{} ", messageView.getMessageId(), e.getMessage(), e);
            return ConsumeResult.FAILURE;
        } finally {
            TenantContextHolder.clear();
        }
    }

    private static SliceDataCreatedMessage buildCreatedMessage(SliceDataDO sliceData) {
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
        if (StringUtils.isEmpty(config)) {
            return List.of("nn");
        }
        return Arrays.stream(config.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .collect(Collectors.toList());
    }


}
