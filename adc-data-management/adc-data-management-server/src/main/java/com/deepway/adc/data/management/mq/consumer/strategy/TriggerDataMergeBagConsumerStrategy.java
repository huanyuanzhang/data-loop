package com.deepway.adc.data.management.mq.consumer.strategy;

import cn.hutool.core.date.DateUtil;
import cn.hutool.core.util.ObjectUtil;
import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONObject;
import com.deepway.adc.data.management.dal.dataobject.trigger.TriggerDataDO;
import com.deepway.adc.data.management.dal.dataobject.viz.VizDataDO;
import com.deepway.adc.data.management.dal.redis.RedisKeyConstants;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import com.deepway.adc.data.management.enums.pipeline.PipelineInstanceStatusEnum;
import com.deepway.adc.data.management.enums.viz.VizConvertStatusEnum;
import com.deepway.adc.data.management.enums.viz.VizSourceTypeEnum;
import com.deepway.adc.data.management.framework.biz.config.DataBizProperties;
import com.deepway.adc.data.management.framework.datalake.DataLakeTenantResolver;
import com.deepway.adc.data.management.framework.datalake.config.DataLakeProperties;
import com.deepway.adc.data.management.framework.pingcode.config.PingCodeProperties;
import com.deepway.adc.data.management.framework.pingcode.core.PingCodeFeignClient;
import com.deepway.adc.data.management.framework.pingcode.core.ProjectWorkItemResp;
import com.deepway.adc.data.management.framework.pingcode.core.WorkItemReq;
import com.deepway.adc.data.management.service.pipeline.PipelineService;
import com.deepway.adc.data.management.service.pipeline.response.PipelineCallBackResponse;
import com.deepway.adc.data.management.service.pipeline.slice.McapConvertPipelineRequest;
import com.deepway.adc.data.management.service.trigger.TriggerDataService;
import com.deepway.adc.data.management.service.viz.VizDataService;
import com.deepway.adc.data.management.util.BosUtil;
import com.deepway.adc.data.management.util.StoragePathUtil;
import com.deepway.adc.data.management.util.PingCodeUtils;
import com.deepway.adc.framework.tenant.core.context.TenantContextHolder;
import com.deepway.pipelineplatform.client.pipeline.PipelineRunRemoteResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang.StringUtils;
import org.apache.rocketmq.client.apis.consumer.ConsumeResult;
import org.apache.rocketmq.client.apis.message.MessageView;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

import java.nio.ByteBuffer;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * ebag合包完成回调消费策略
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class TriggerDataMergeBagConsumerStrategy implements DataLakeEventConsumerStrategy {

    private static final DateTimeFormatter COLLECT_DATE_FORMATTER = DateTimeFormatter.ofPattern("yyyyMMdd");

    private final TriggerDataService triggerDataService;
    private final DataLakeProperties dataLakeProperties;
    private final DataLakeTenantResolver dataLakeTenantResolver;
    private final DataBizProperties dataBizProperties;
    private final PipelineService pipelineService;
    private final VizDataService vizDataService;
    private final StringRedisTemplate stringRedisTemplate;
    private final PingCodeFeignClient pingCodeFeignClient;
    private final PingCodeProperties pingCodeProperties;
    private final BosUtil bosUtil;
    private final RedissonClient redissonClient;

    @Override
    public String getTag() {
        return dataLakeProperties.getMqTagEbagMergePipelineCallBack();
    }

    @Override
    public ConsumeResult consume(MessageView messageView) {
        try {
            ByteBuffer bodyBuffer = messageView.getBody();
            byte[] bodyBytes = new byte[bodyBuffer.remaining()];
            bodyBuffer.get(bodyBytes);
            PipelineCallBackResponse message = JSON.parseObject(bodyBytes, PipelineCallBackResponse.class);
            log.info("TriggerDataMergeBagConsumer,开始消费,message:{}", JSONObject.toJSONString(message));

            // 只处理ebag合包流水线的回调
            if (!dataBizProperties.getEbagMergePipelineId().equals(message.getPipelineId())) {
                return ConsumeResult.SUCCESS;
            }

            // 只处理执行成功的回调
            if (!"SUCCEEDED".equalsIgnoreCase(message.getStatus())) {
                log.info("TriggerDataMergeBagConsumer,ebag合包流水线执行失败，跳过处理,instanceCode:{},status:{},errorMsg:{}",
                        message.getInstanceCode(), message.getStatus(), message.getErrorMessage());
                return ConsumeResult.SUCCESS;
            }

            if (ObjectUtil.isEmpty(message) || ObjectUtil.isEmpty(message.getInputs())) {
                log.info("TriggerDataMergeBagConsumer,消息内容缺失,message:{}", JSONObject.toJSONString(message));
                return ConsumeResult.SUCCESS;
            }
            JSONObject inputs = message.getInputs();
            // 优先使用input中的租户ID，没有则默认L4租户
            Long tenantId = dataLakeTenantResolver.resolveCallbackTenantId(inputs.getLong("tenant_id"));
            TenantContextHolder.setTenantId(tenantId);
            //获取eventId，查询对应的ebag记录
            String eventId = inputs.getString("event_id");
            if (ObjectUtil.isEmpty(eventId)) {
                log.info("TriggerDataMergeBagConsumer,消息内容缺失eventId,message:{}", JSONObject.toJSONString(message));
                return ConsumeResult.SUCCESS;
            }

            JSONObject outputs = message.getOutputs();
            if (ObjectUtil.isEmpty(outputs) || StringUtils.isEmpty(outputs.getString("merged_path"))) {
                log.info("TriggerDataMergeBagConsumer,消息内容缺失合包后的ebag路径,message:{}", JSONObject.toJSONString(message));
                return ConsumeResult.SUCCESS;
            }
            //根据eventId查询ebag记录（包含逻辑删除的占位记录）
            TriggerDataDO triggerDataDO = triggerDataService.getByEventIdAndDataTypeIgnoreDelete(eventId, "ebag");
            if (ObjectUtil.isEmpty(triggerDataDO)) {
                log.error("TriggerDataMergeBagConsumer,triggerData记录不存在,eventId:{}", eventId);
                return ConsumeResult.SUCCESS;
            }

            // 更新记录：设置合包后的OSS路径，恢复逻辑删除为0（前端可见）
            String mergeEbagPath = outputs.getString("merged_path");
            triggerDataDO.setOssPath(mergeEbagPath);
            triggerDataDO.setFileName(bosUtil.getFileName(mergeEbagPath));
            // 如果返回了合包后文件大小则更新
            Long mergeEbagSize = outputs.getLong("merged_size");
            if (mergeEbagSize != null) {
                triggerDataDO.setFileSize(mergeEbagSize);
            }
            triggerDataDO.setUpdater("ebag-merge-consumer");
            triggerDataService.updateByIdIgnoreDelete(triggerDataDO);
            log.info("TriggerDataMergeBagConsumer,ebag合包完成更新记录成功,triggerDataNo:{},mergeEbagPath:{}", eventId, mergeEbagPath);

            // 删除Redis中缓存的合包流水线实例编码
            String instanceRedisKey = RedisKeyConstants.TRIGGER_EBAG_PIPELINE_INSTANCE_PREFIX + eventId;
            stringRedisTemplate.delete(instanceRedisKey);
            log.info("TriggerDataMergeBagConsumer,删除合包流水线实例缓存成功,eventId:{}", eventId);

            //2、合包完成后把合包文件地址贴到pingCode上
            String pingCodeId = triggerDataDO.getPingCodeId();
            // PingCode问题发生时间（纳秒），用于可视化流水线锚点
            Long anchorTimeNanos = null;
            if (StringUtils.isNotEmpty(pingCodeId)) {
                try {
                    // 同一工作项的属性读改写加锁，防止并发贴链接互相覆盖丢链接（锁内一次查询完成解析与更新，避免重复查询）
                    RLock lock = redissonClient.getLock(RedisKeyConstants.LOCK_PINGCODE_PROPERTY_PREFIX + pingCodeId);
                    if (!lock.tryLock(10, 60, TimeUnit.SECONDS)) {
                        log.warn("TriggerDataMergeBagConsumer,获取PingCode属性锁失败,跳过本次贴链接,pingCodeId:{}", pingCodeId);
                    } else {
                        try {
                            // 锁内查询最新工作项，解析锚点时间与属性key，并基于最新内容追加
                            ProjectWorkItemResp workItem = pingCodeFeignClient.getWorkItem(pingCodeId);
                            if (ObjectUtil.isEmpty(workItem)) {
                                log.error("TriggerDataMergeBagConsumer,获取不到对应的pingCode信息,pingCodeId:{}", pingCodeId);
                            } else {
                                // 从工作项属性中提取问题发生时间
                                anchorTimeNanos = resolveIssueTimeNanos(workItem.getProperties());
                                // 从工作项中解析项目ID，获取该项目配置的数据地址属性 key
                                String projectId = workItem.getProject() != null ? workItem.getProject().getId() : null;
                                String dataAddressPropertyKey = pingCodeProperties.getDataAddressPropertyKey(projectId);
                                if (StringUtils.isEmpty(dataAddressPropertyKey)) {
                                    log.error("TriggerDataMergeBagConsumer,未找到项目[{}]的数据地址属性key配置,pingCodeId:{}", projectId, pingCodeId);
                                } else {
                                    // 构建新的数据地址内容
                                    Map<String, Object> properties = workItem.getProperties();
                                    if (properties == null) {
                                        properties = new HashMap<>();
                                    }
                                    String originalContent = "";
                                    Object originalAddrObj = properties.get(dataAddressPropertyKey);
                                    if (originalAddrObj != null) {
                                        originalContent = String.valueOf(originalAddrObj);
                                    }
                                    log.info("[TriggerDataMergeBagConsumer] 获取PingCode数据地址，workItemId:{}, 原内容:{}",
                                            pingCodeId, originalContent);

                                    // 提取文件名
                                    String fileName = triggerDataDO.getFileName();
                                    if (StringUtils.isEmpty(fileName)) {
                                        fileName = bosUtil.getFileName(mergeEbagPath);
                                    }
                                    String moduleName = "[TRIGGER]";
                                    // 生成BOS临时下载链接
                                    String downloadUrl = bosUtil.generatePresignedDownloadUrl(mergeEbagPath, -1);
                                    // 拼接ebag地址HTML（完全匹配你提供的格式，a标签内带上文件名）
                                    String ebagHtml = String.format("<p><b>%s</b><br>%s</p><p>点击下载：<a href=\"%s\">%s</a></p>",
                                            moduleName, mergeEbagPath, downloadUrl, fileName);

                                    // 转义文件名特殊字符，精准匹配完整的两个p标签ebag块
                                    String escapedFileName = Pattern.quote(fileName);
                                    String escapedModuleName = Pattern.quote(moduleName);
                                    // 匹配规则：完全匹配从<p><b>文件名</b>开始，到下载链接</a></p>结束的两个连续p块
                                    String ebagBlockRegex = String.format("<p><b>%s</b><br>bos:/.*?</p><p>点击下载：<a href=\\\"https?://.*?\\\">%s</a></p>",
                                            escapedModuleName, escapedFileName);
                                    String newContent;
                                    Matcher matcher = Pattern.compile(ebagBlockRegex, Pattern.DOTALL).matcher(originalContent);
                                    if (matcher.find()) {
                                        // 已存在相同文件名的ebag块，替换为新内容
                                        newContent = matcher.replaceAll(Matcher.quoteReplacement(ebagHtml));
                                        log.info("[TriggerDataMergeBagConsumer] 已存在相同文件名[{}]的ebag地址，执行覆盖", fileName);
                                    } else {
                                        // 不存在，追加到最后
                                        newContent = originalContent + ebagHtml;
                                        log.info("[TriggerDataMergeBagConsumer] 不存在文件名[{}]的ebag地址，执行追加", fileName);
                                    }

                                    Map<String, Object> newProperties = new HashMap<>();
                                    newProperties.put(dataAddressPropertyKey, newContent);
                                    log.info("[TriggerDataMergeBagConsumer] 开始更新PingCode数据地址，workItemId:{}, 新内容:{}",
                                            pingCodeId, newContent);
                                    // 调用PingCode接口更新工作项
                                    WorkItemReq updateReq = new WorkItemReq();
                                    updateReq.setId(pingCodeId);
                                    updateReq.setProperties(newProperties);
                                    pingCodeFeignClient.patchWorkItem(pingCodeId, updateReq);
                                    log.info("[TriggerDataMergeBagConsumer] 更新PingCode数据地址成功,workItemId:{}", pingCodeId);
                                }
                            }
                        } finally {
                            lock.unlock();
                        }
                    }
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    log.error("TriggerDataMergeBagConsumer,获取PingCode属性锁被中断,pingCodeId:{}", pingCodeId, e);
                } catch (Exception e) {
                    log.error("TriggerDataMergeBagConsumer,更新PingCode数据地址失败,pingCodeId:{},error:{}", pingCodeId, e.getMessage(), e);
                }
            }


            // 3、触发可视化流水线
            String pipelineInstanceCode = null;
            String convertStatus = VizConvertStatusEnum.FAILED.getStatus();
            String vizType = "alg";
            try {
                // 提取采集日期，从triggerTime中获取yyyyMMdd格式
                String collectDate = null;
                if (triggerDataDO.getTriggerTime() != null) {
                    collectDate = triggerDataDO.getTriggerTime().format(COLLECT_DATE_FORMATTER);
                } else {
                    // 没有触发时间则使用当前日期
                    collectDate = LocalDateTime.now().format(COLLECT_DATE_FORMATTER);
                }

                McapConvertPipelineRequest pipelineRequest = new McapConvertPipelineRequest();
                // unzipPath设置为合包后的ebag路径
                pipelineRequest.setUnzipPath(bosUtil.getParentDirectoryPath(mergeEbagPath));
                pipelineRequest.setVehicleId(triggerDataDO.getVehicleId());
                pipelineRequest.setCollectDate(collectDate);
                // sourceDataNo使用triggerDataNo
                pipelineRequest.setSourceDataNo(triggerDataDO.getTriggerDataNo());
                // topicProfile设置为alg
                pipelineRequest.setTopicProfile("alg");
                String topicConfigJson = dataBizProperties.getVizTopicProfileConfig() != null
                        ? dataBizProperties.getVizTopicProfileConfig().get("alg")
                        : null;
                if (StringUtils.isNotEmpty(topicConfigJson)) {
                    pipelineRequest.setTopicProfileConfig(JSONObject.parseObject(topicConfigJson));
                }
                // sourceType设置为trigger
                pipelineRequest.setSourceType(VizSourceTypeEnum.TRIGGER.getType());
                pipelineRequest.setPipelineId(dataBizProperties.getMcapPipelineId());
                pipelineRequest.setVizDataDir(StoragePathUtil.normalizeDirectory(StoragePathUtil.buildUri("bos", dataBizProperties.getMcapPipelineOutputBucket(), StoragePathUtil.join("visual", dataLakeTenantResolver.resolvePathSegment(tenantId), collectDate, triggerDataDO.getVehicleId(), vizType))));
                pipelineRequest.setTenantId(tenantId);
                pipelineRequest.setAnchorTimeNs(anchorTimeNanos);
                PipelineRunRemoteResponse pipelineResponse = pipelineService.start(pipelineRequest);
                pipelineInstanceCode = pipelineResponse.instanceCode();
                String pipelineStatusStr = pipelineResponse.status();
                PipelineInstanceStatusEnum pipelineInstanceStatus = PipelineInstanceStatusEnum.valueOf(pipelineStatusStr.toUpperCase());
                convertStatus = VizConvertStatusEnum.fromPipelineStatus(pipelineInstanceStatus).getStatus();
                log.info("TriggerDataMergeBagConsumer,触发可视化流水线成功,eventId:{},triggerDataNo:{}, instanceCode:{}",
                        eventId, triggerDataDO.getTriggerDataNo(), pipelineInstanceCode);
            } catch (Exception e) {
                log.error("TriggerDataMergeBagConsumer,触发可视化流水线失败,eventId:{},triggerDataNo:{}, error:{}",
                        eventId, triggerDataDO.getTriggerDataNo(), e.getMessage(), e);
            } finally {
                // 插入可视化数据记录
                VizDataDO vizData = new VizDataDO();
                vizData.setType(vizType);
                vizData.setSourceType(VizSourceTypeEnum.TRIGGER.getType());
                vizData.setSourceId(triggerDataDO.getTriggerDataNo());
                vizData.setConvertStatus(convertStatus);
                vizData.setPipelineInstanceCode(pipelineInstanceCode);
                vizData.setConvertStartTime(LocalDateTime.now());
                vizData.setCreateTime(LocalDateTime.now());
                vizData.setTenantId(tenantId);
                vizData.setCreator("ebag-merge-consumer");
                vizDataService.createVizDataIfAbsent(vizData);
                log.info("TriggerDataMergeBagConsumer,插入可视化数据记录完成,eventId:{},triggerDataNo:{}, convertStatus:{}, instanceCode:{}",
                        eventId, triggerDataDO.getTriggerDataNo(), convertStatus, pipelineInstanceCode);
            }
            log.info("TriggerDataMergeBagConsumer,消费完成,eventId:{}", eventId);
            return ConsumeResult.SUCCESS;
        } catch (Exception e) {
            log.error("TriggerDataMergeBagConsumer,消费失败,messageId:{},Exception:{} ", messageView.getMessageId(), e.getMessage(), e);
            return ConsumeResult.FAILURE;
        } finally {
            TenantContextHolder.clear();
        }
    }

    /**
     * 从PingCode工作项属性中解析问题发生时间，转为纳秒时间戳，解析失败返回null
     */
    private Long resolveIssueTimeNanos(Map<String, Object> properties) {
        String issueTimeStr = null;
        try {
            issueTimeStr = PingCodeUtils.propertyAsString(properties, PingCodeUtils.ISSUE_TIME_PROPERTY_KEY);
            if (StringUtils.isEmpty(issueTimeStr)) {
                return null;
            }

            long timestamp;
            if (issueTimeStr.chars().allMatch(Character::isDigit)) {
                long value = Long.parseLong(issueTimeStr);
                // 秒级时间戳小于 10^12，毫秒级时间戳大于 10^12
                timestamp = value < 1_000_000_000_000L ? value * 1000L : value;
            } else {
                timestamp = DateUtil.parse(issueTimeStr).getTime();
            }
            // 毫秒转纳秒
            return timestamp * 1_000_000L;
        } catch (Exception e) {
            log.warn("[resolveIssueTimeNanos][解析PingCode问题发生时间失败:{}]", issueTimeStr);
            return null;
        }
    }

}
