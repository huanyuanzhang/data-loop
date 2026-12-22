package com.deepway.adc.data.management.mq.consumer.strategy;

import cn.hutool.core.collection.CollectionUtil;
import cn.hutool.core.util.ObjectUtil;
import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONArray;
import com.alibaba.fastjson.JSONObject;
import com.deepway.adc.data.management.dal.dataobject.trigger.TriggerDataDO;
import com.deepway.adc.data.management.dal.redis.RedisKeyConstants;
import com.deepway.adc.data.management.framework.biz.config.DataBizProperties;
import com.deepway.adc.data.management.framework.datalake.DataLakeTenantResolver;
import com.deepway.adc.data.management.framework.datalake.config.DataLakeProperties;
import com.deepway.adc.data.management.mq.message.TriggerUploadCompletedMessage;
import com.deepway.adc.data.management.service.pipeline.PipelineService;
import com.deepway.adc.data.management.service.pipeline.bagmerge.EbagMergePipelineRequest;
import com.deepway.adc.data.management.service.trigger.TriggerDataService;
import com.deepway.adc.data.management.util.BosUtil;
import com.deepway.adc.framework.tenant.core.context.TenantContextHolder;
import com.deepway.pipelineplatform.client.pipeline.PipelineRunRemoteResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang.StringUtils;
import org.apache.rocketmq.client.apis.consumer.ConsumeResult;
import org.apache.rocketmq.client.apis.message.MessageView;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import java.util.zip.CRC32;

/**
 * 触发数据上传完成消费策略
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class TriggerUploadCompletedConsumerStrategy implements DataLakeEventConsumerStrategy {

    private final TriggerDataService triggerDataService;
    private final DataLakeProperties dataLakeProperties;
    private final DataLakeTenantResolver dataLakeTenantResolver;
    private final DataBizProperties dataBizProperties;
    private final PipelineService pipelineService;
    private final StringRedisTemplate stringRedisTemplate;
    private final RedissonClient redissonClient;
    private final BosUtil bosUtil;

    @Override
    public String getTag() {
        return dataLakeProperties.getMqTagTriggerUploadCompleted();
    }

    @Override
    public ConsumeResult consume(MessageView messageView) {
        try {
            ByteBuffer bodyBuffer = messageView.getBody();
            byte[] bodyBytes = new byte[bodyBuffer.remaining()];
            bodyBuffer.get(bodyBytes);
            TriggerUploadCompletedMessage message = JSON.parseObject(bodyBytes, TriggerUploadCompletedMessage.class);
            log.info("TriggerUploadCompletedConsumer,开始消费,event:{} ", JSONObject.toJSONString(message));
            if (ObjectUtil.isEmpty(message) || CollectionUtil.isEmpty(message.getFiles())) {
                return ConsumeResult.SUCCESS;
            }
            List<TriggerUploadCompletedMessage.FileItem> files = message.getFiles();
            // 根据触发数据路径解析租户（l2/l4），无匹配时默认L4
            Long tenantId = dataLakeProperties.getDefaultTenantId();
            for (TriggerUploadCompletedMessage.FileItem file : files) {
                if (StringUtils.isNotEmpty(file.getOssPath())) {
                    tenantId = dataLakeTenantResolver.resolveTenantId(
                            bosUtil.getBucketName(file.getOssPath()), bosUtil.getPathNoBucket(file.getOssPath()));
                    break;
                }
            }
            TenantContextHolder.setTenantId(tenantId);
            Set<String> ebagBosPathSet = new HashSet<>();
            String ebagCheckSum = "abcd";
            String ebagPathForHash = null;
            String ebagTriggerDataNo = null;
            // 先收集所有ebag分片路径，非ebag文件直接入库
            for (TriggerUploadCompletedMessage.FileItem file : files) {
                boolean isEbag = "ebag".equals(file.getFileType()) || (StringUtils.isNotEmpty(file.getFileName()) && StringUtils.containsIgnoreCase(file.getFileName(), ".ebag"));
                if (isEbag) {
                    if (StringUtils.isNotEmpty(file.getOssPath())) {
                        ebagBosPathSet.add(BosUtil.normalizePrefix(file.getOssPath()));
                        if (ebagPathForHash == null) {
                            ebagPathForHash = file.getOssPath();
                        }
                    }
                    ebagCheckSum = file.getChecksum();
                } else {
                    //非ebag数据直接入库
                    TriggerDataDO triggerDataDO = new TriggerDataDO();
                    triggerDataDO.setPingCodeId(message.getPingCodeId());
                    triggerDataDO.setPingCodeNo(message.getPingCodeNo());
                    triggerDataDO.setTaskId(message.getTaskId());
                    triggerDataDO.setEventId(message.getEventId());
                    triggerDataDO.setFileType(file.getFileType());
                    triggerDataDO.setVin(message.getVin());
                    triggerDataDO.setTriggerId(message.getTriggerId());
                    triggerDataDO.setTriggerName(message.getTriggerName());
                    //判断下非ebag文件的数据类型  log/can数据
                    if (StringUtils.isNotEmpty(file.getFileName())) {
                        if (StringUtils.containsIgnoreCase(file.getFileName(), "log")) {
                            triggerDataDO.setDataType("log");
                        } else if (StringUtils.containsIgnoreCase(file.getFileName(), "can")) {
                            triggerDataDO.setDataType("can");
                        } else if (StringUtils.containsIgnoreCase(file.getFileName(), "db3")) {
                            triggerDataDO.setDataType("bag");
                        } else if (StringUtils.containsIgnoreCase(file.getFileName(), "bag")) {
                            triggerDataDO.setDataType("bag");
                        }
                    }
                    if (StringUtils.isEmpty(triggerDataDO.getDataType())) {
                        triggerDataDO.setDataType(file.getFileType());
                    }
                    triggerDataDO.setVehicleId(message.getVehicleId());
                    triggerDataDO.setFilePath(file.getFilePath());
                    triggerDataDO.setOssPath(file.getOssPath());
                    triggerDataDO.setFileSize(file.getFileSize());
                    triggerDataDO.setFileName(file.getFileName());
                    triggerDataDO.setTenantId(tenantId);
                    triggerDataDO.setCreator("trigger-server");
                    triggerDataDO.setTriggerTime(message.getTriggerTime());
                    triggerDataDO.setTriggerDataNo(generateTriggerDataNo(message.getVehicleId(), message.getTriggerId(), triggerDataDO.getDataType(),
                            message.getTriggerTime().atZone(ZoneId.systemDefault()).toInstant().toEpochMilli(), file.getChecksum(),
                            file.getOssPath()));
                    try {
                        //eventId+ossPath作为唯一索引，重复插入时会抛异常
                        triggerDataService.createData(triggerDataDO);
                    } catch (Exception e) {
                        log.error("TriggerUploadCompletedConsumer,插入非ebag文件时报错,file:{},Exception:{}", JSONObject.toJSONString(file), e.getMessage(), e);
                    }
                }
            }

            //ebag列表为空则不需要合包
            if (CollectionUtil.isEmpty(ebagBosPathSet)) {
                log.info("TriggerUploadCompletedConsumer,无ebag文件不需要合包,eventId:{}", message.getEventId());
                log.info("TriggerUploadCompletedConsumer,消费完成,event:{} ", JSONObject.toJSONString(message));
                return ConsumeResult.SUCCESS;
            }

            // 加分布式锁，防止并发重复创建ebag记录，保证redis对比更新原子性
            String lockKey = RedisKeyConstants.LOCK_TRIGGER_EBAG_PREFIX + message.getEventId();
            RLock lock = redissonClient.getLock(lockKey);
            boolean needTriggerPipeline = false;
            try {
                // 尝试加锁，最多等待3秒，锁持有时间30秒自动释放
                boolean locked = lock.tryLock(3, 30, TimeUnit.SECONDS);
                if (!locked) {
                    log.warn("TriggerUploadCompletedConsumer,获取ebag处理锁失败,eventId:{}", message.getEventId());
                    return ConsumeResult.FAILURE;
                }
                // 先查询该事件下是否已存在ebag记录，存在则直接使用现有ID，不存在再插入占位记录
                TriggerDataDO existEbagData = triggerDataService.getByEventIdAndDataTypeIgnoreDelete(message.getEventId(), "ebag");
                if (existEbagData != null) {
                    ebagTriggerDataNo = existEbagData.getTriggerDataNo();
                    log.info("TriggerUploadCompletedConsumer,ebag记录已存在，直接使用现有ID,eventId:{},id:{}", message.getEventId(), ebagTriggerDataNo);
                } else {
                    // 插入一条ebag占位记录，合包完成后再更新
                    TriggerDataDO ebagTriggerDataDO = new TriggerDataDO();
                    ebagTriggerDataDO.setPingCodeId(message.getPingCodeId());
                    ebagTriggerDataDO.setPingCodeNo(message.getPingCodeNo());
                    ebagTriggerDataDO.setTaskId(message.getTaskId());
                    ebagTriggerDataDO.setEventId(message.getEventId());
                    ebagTriggerDataDO.setFileType("ebag");
                    ebagTriggerDataDO.setDataType("ebag");
                    ebagTriggerDataDO.setVehicleId(message.getVehicleId());
                    ebagTriggerDataDO.setVin(message.getVin());
                    ebagTriggerDataDO.setTenantId(tenantId);
                    ebagTriggerDataDO.setCreator("trigger-server");
                    ebagTriggerDataDO.setTriggerTime(message.getTriggerTime());
                    ebagTriggerDataDO.setTriggerId(message.getTriggerId());
                    ebagTriggerDataDO.setTriggerName(message.getTriggerName());
                    ebagTriggerDataDO.setTriggerDataNo(generateTriggerDataNo(message.getVehicleId(), message.getTriggerId(), "ebag",
                            message.getTriggerTime().atZone(ZoneId.systemDefault()).toInstant().toEpochMilli(), ebagCheckSum,
                            ebagPathForHash));
                    try {
                        triggerDataService.createData(ebagTriggerDataDO);
                        triggerDataService.deleteById(ebagTriggerDataDO.getId());
                        ebagTriggerDataNo = ebagTriggerDataDO.getTriggerDataNo();
                        log.info("TriggerUploadCompletedConsumer,新建ebag占位记录成功,eventId:{},id:{}", message.getEventId(), ebagTriggerDataNo);
                    } catch (Exception e) {
                        // 兜底：唯一键冲突时再次查询，避免并发插入报错
                        existEbagData = triggerDataService.getByEventIdAndDataTypeIgnoreDelete(message.getEventId(), "ebag");
                        if (existEbagData != null) {
                            ebagTriggerDataNo = existEbagData.getTriggerDataNo();
                            log.info("TriggerUploadCompletedConsumer,插入ebag记录冲突，查询到已存在记录,eventId:{},id:{}", message.getEventId(), ebagTriggerDataNo);
                        } else {
                            log.error("TriggerUploadCompletedConsumer,插入ebag占位记录时报错,eventId:{},Exception:{}", message.getEventId(), e.getMessage(), e);
                        }
                    }
                }

                // 只有成功获取到ebag记录ID才继续后续逻辑
                if (ebagTriggerDataNo == null) {
                    log.error("TriggerUploadCompletedConsumer,获取ebag记录ID失败,eventId:{}", message.getEventId());
                    return ConsumeResult.FAILURE;
                }

                //按eventId维度存储已上传ebag路径列表
                String redisKey = RedisKeyConstants.TRIGGER_UPLOADED_EBAG_PREFIX + message.getEventId();
                String ebagPathListStr = stringRedisTemplate.opsForValue().get(redisKey);
                Set<String> lastEbagPathSet = new HashSet<>();
                if (StringUtils.isNotEmpty(ebagPathListStr)) {
                    List<String> lastEbagPathList = JSONArray.parseArray(ebagPathListStr, String.class);
                    lastEbagPathSet.addAll(lastEbagPathList);
                }

                //比较两次ebag路径列表是否一致
                boolean isSame = ebagBosPathSet.equals(lastEbagPathSet);
                if (isSame) {
                    log.info("TriggerUploadCompletedConsumer,ebag路径列表无变化，跳过合包流水线,eventId:{},ebagPaths:{}", message.getEventId(), ebagBosPathSet);
                } else {
                    //路径不一致，更新redis缓存1天，标记需要触发合包流水线
                    log.info("TriggerUploadCompletedConsumer,ebag路径列表变化，更新缓存,eventId:{},oldPaths:{},newPaths:{}",
                            message.getEventId(), lastEbagPathSet, ebagBosPathSet);
                    needTriggerPipeline = true;
                }
            } catch (InterruptedException e) {
                log.error("TriggerUploadCompletedConsumer,获取锁被中断,eventId:{},error:{}", message.getEventId(), e.getMessage(), e);
                Thread.currentThread().interrupt();
                return ConsumeResult.FAILURE;
            } finally {
                if (lock.isHeldByCurrentThread()) {
                    lock.unlock();
                }
                TenantContextHolder.clear();
            }

            // 锁外触发合包流水线
            if (needTriggerPipeline) {
                //触发ebag合包流水线
                try {
                    EbagMergePipelineRequest pipelineRequest = new EbagMergePipelineRequest();
                    pipelineRequest.setPipelineId(dataBizProperties.getEbagMergePipelineId());
                    pipelineRequest.setTriggerPathList(new ArrayList<>(ebagBosPathSet));
                    pipelineRequest.setEventId(message.getEventId());
                    pipelineRequest.setTenantId(tenantId);
                    PipelineRunRemoteResponse pipelineResponse = pipelineService.start(pipelineRequest);
                    String instanceCode = pipelineResponse.instanceCode();
                    log.info("TriggerUploadCompletedConsumer,触发ebag合包流水线成功,eventId:{},pipelineId:{},triggerDataNo:{},instanceCode:{},pipelineRequest:{}",
                            message.getEventId(), pipelineRequest.getPipelineId(), ebagTriggerDataNo, instanceCode, JSONObject.toJSONString(pipelineRequest));
                    //触发成功时将合包流水线实例编码存入redis，保存1个月
                    String instanceRedisKey = RedisKeyConstants.TRIGGER_EBAG_PIPELINE_INSTANCE_PREFIX + message.getEventId();
                    stringRedisTemplate.opsForValue().set(instanceRedisKey, instanceCode, 30, TimeUnit.DAYS);
                    stringRedisTemplate.opsForValue().set(RedisKeyConstants.TRIGGER_UPLOADED_EBAG_PREFIX + message.getEventId(), JSON.toJSONString(ebagBosPathSet), 1, TimeUnit.DAYS);
                } catch (Exception e) {
                    log.error("TriggerUploadCompletedConsumer,触发ebag合包流水线失败,eventId:{},error:{}",
                            message.getEventId(), e.getMessage(), e);
                    return ConsumeResult.FAILURE;
                }
            }

            log.info("TriggerUploadCompletedConsumer,消费完成,event:{} ", JSONObject.toJSONString(message));
            return ConsumeResult.SUCCESS;
        } catch (Exception e) {
            log.error("TriggerUploadCompletedConsumer,消费失败,messageId:{},Exception:{} ", messageView.getMessageId(), e.getMessage(), e);
            return ConsumeResult.FAILURE;
        }
    }

    /**
     * TRIG-{vehicleId}_{triggerId}_{triggerTime秒级}_{dataType大写}_{checkSum}
     * 当 checkSum 为空时，使用 ossPath 的 4 位 CRC32 哈希填充。
     *
     * @param vehicleId   车辆ID
     * @param triggerId   触发器ID
     * @param dataType    数据类型
     * @param triggerTime 时间戳（毫秒）
     * @param checkSum    校验和
     * @param ossPath     文件OSS路径，用于 checkSum 为空时生成哈希
     * @return 拼接后的触发数据编号
     */
    private String generateTriggerDataNo(String vehicleId, String triggerId, String dataType, Long triggerTime,
                                         String checkSum, String ossPath) {
        // 格式化时间戳为秒级可读字符
        String formattedTime = "";
        if (triggerTime != null) {
            String timeStr = String.valueOf(triggerTime);
            Instant instant;
            if (timeStr.length() <= 10) {
                instant = Instant.ofEpochSecond(triggerTime);
            } else {
                instant = Instant.ofEpochMilli(triggerTime);
            }
            LocalDateTime dateTime = LocalDateTime.ofInstant(instant, ZoneId.systemDefault());
            formattedTime = dateTime.format(DateTimeFormatter.ofPattern("yyyyMMddHHmmss"));
        }

        String finalCheckSum = checkSum;
        if (StringUtils.isEmpty(finalCheckSum)) {
            // checkSum 为空时使用 ossPath 的 8 位 CRC32 哈希，降低唯一索引碰撞概率
            String hashSource = ossPath != null ? ossPath : "";
            CRC32 crc32 = new CRC32();
            crc32.update(hashSource.getBytes(StandardCharsets.UTF_8));
            finalCheckSum = String.format("%08x", crc32.getValue());
        }
        return String.format("TRIG-%s_%s_%s_%s_%s",
                vehicleId != null ? vehicleId : "",
                triggerId != null ? triggerId : "",
                formattedTime,
                dataType != null ? dataType.toUpperCase() : "",
                finalCheckSum);
    }

}
