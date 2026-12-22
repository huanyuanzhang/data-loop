package com.deepway.adc.data.management.mq.consumer.strategy;

import cn.hutool.core.bean.BeanUtil;
import cn.hutool.core.util.StrUtil;
import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONObject;
import com.deepway.adc.data.management.dal.dataobject.slice.SliceDataDO;
import com.deepway.adc.data.management.dal.dataobject.trigger.TriggerDataDO;
import com.deepway.adc.data.management.dal.dataobject.viz.VizDataDO;
import com.deepway.adc.data.management.dal.redis.RedisKeyConstants;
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
import com.deepway.adc.data.management.mq.message.VizDataCreatedMessage;
import com.deepway.adc.data.management.mq.producer.DataLakeEventProducer;
import com.deepway.adc.data.management.service.pipeline.response.PipelineCallBackResponse;
import com.deepway.adc.data.management.service.slice.SliceDataService;
import com.deepway.adc.data.management.service.trigger.TriggerDataService;
import com.deepway.adc.data.management.service.viz.VizDataService;
import com.deepway.adc.data.management.util.BosUtil;
import com.deepway.adc.framework.tenant.core.context.TenantContextHolder;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.rocketmq.client.apis.consumer.ConsumeResult;
import org.apache.rocketmq.client.apis.message.MessageView;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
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
 * MCAP转换流水线节点回调消费策略
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class McapConvertPipelineCreateConsumerStrategy implements DataLakeEventConsumerStrategy {

    private static final DateTimeFormatter DATETIME_FORMATTER = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
    private static final String BOS_URI_PREFIX = "bos:/";

    private final VizDataService vizDataService;
    private final DataLakeProperties dataLakeProperties;
    private final DataLakeTenantResolver dataLakeTenantResolver;
    private final DataLakeEventProducer dataLakeEventProducer;
    private final SliceDataService sliceDataService;
    private final PingCodeFeignClient pingCodeFeignClient;
    private final DataBizProperties dataBizProperties;
    private final BosUtil bosUtil;
    private final PingCodeProperties pingCodeProperties;
    private final TriggerDataService triggerDataService;
    private final RedissonClient redissonClient;

    @Override
    public String getTag() {
        return dataLakeProperties.getMqTagMcapConvertPipelineCreate();
    }

    @Override
    public ConsumeResult consume(MessageView messageView) {
        try {
            ByteBuffer bodyBuffer = messageView.getBody();
            byte[] bodyBytes = new byte[bodyBuffer.remaining()];
            bodyBuffer.get(bodyBytes);
            PipelineCallBackResponse message = JSON.parseObject(bodyBytes, PipelineCallBackResponse.class);

            log.info("McapConvertPipelineCreateConsumer,开始消费,message:{}", JSONObject.toJSONString(message));

            // 从inputs中获取原始业务参数
            JSONObject inputs = message.getInputs();
            if (inputs == null) {
                log.error("McapConvertPipelineCreateConsumer,inputs为空,instanceCode:{}", message.getInstanceCode());
                return ConsumeResult.SUCCESS;
            }

            // 优先使用input中的租户ID，没有则默认L4租户
            Long tenantId = dataLakeTenantResolver.resolveCallbackTenantId(inputs.getLong("tenant_id"));
            TenantContextHolder.setTenantId(tenantId);

            // 校验必填字段
            String type = inputs.getString("topic_profile");
            String sourceId = inputs.getString("source_data_no");
            if (StrUtil.hasBlank(type, sourceId)) {
                log.error("McapConvertPipelineCreateConsumer,必填字段为空,instanceCode:{}, type:{}, sourceId:{}",
                        message.getInstanceCode(), type, sourceId);
                return ConsumeResult.SUCCESS;
            }

            VizDataDO vizData = buildVizData(message, tenantId);
            // 根据instanceCode更新已存在的记录，不存在则创建
            VizDataDO result = vizDataService.createVizDataIfAbsent(vizData);
            //将可视化连接贴到pingCode上
            if (result != null && VizConvertStatusEnum.COMPLETED.getStatus().equals(result.getConvertStatus())) {
                updatePingCodeWithVizUrl(result);
            }

//            if (result != null) {
//                VizDataCreatedMessage createdMessage = BeanUtil.copyProperties(result, VizDataCreatedMessage.class);
//                createdMessage.setVizDataId(result.getId());
//                dataLakeEventProducer.sendVizDataCreated(createdMessage);
//            }

            log.info("McapConvertPipelineCreateConsumer,消费完成,instanceCode:{},status:{},id:{}",
                    message.getInstanceCode(), message.getStatus(), result != null ? result.getId() : null);

            return ConsumeResult.SUCCESS;
        } catch (Exception e) {
            log.error("McapConvertPipelineCreateConsumer,消费失败,messageId:{},Exception:{}",
                    messageView.getMessageId(), e.getMessage(), e);
            return ConsumeResult.FAILURE;
        } finally {
            TenantContextHolder.clear();
        }
    }

    private VizDataDO buildVizData(PipelineCallBackResponse message, Long tenantId) {
        VizDataDO vizData = new VizDataDO();
        JSONObject inputs = message.getInputs();
        JSONObject outputs = message.getOutputs();

        // 来源相关字段从inputs中获取（下划线命名）
        if (inputs != null) {
            vizData.setType(inputs.getString("topic_profile"));
            vizData.setSourceType(inputs.getString("source_type"));
            vizData.setSourceId(inputs.getString("source_data_no"));
        }

        String convertStatus = null;
        // 转换结果字段从outputs中获取（下划线命名）
        if (outputs != null) {
            vizData.setVizNo(outputs.getString("viz_no"));
            vizData.setVizFormat(outputs.getString("viz_format"));
            vizData.setFileSize(outputs.getLong("file_size"));
            vizData.setConvertTool(outputs.getString("convert_tool"));
            // convert_config是JSON对象，序列化为字符串存储
            JSONObject convertConfig = outputs.getJSONObject("convert_config");
            if (convertConfig != null) {
                vizData.setConvertConfig(convertConfig.toJSONString());
            }
            vizData.setVizDataPath(outputs.getString("viz_data_path"));
            vizData.setVizDataVersion(outputs.getString("viz_data_version"));
            // 从outputs中获取转换开始/结束时间（字段带_ms后缀，毫秒级时间戳）
            vizData.setConvertStartTime(parseDateTime(outputs.get("convert_start_time_ms")));
            vizData.setConvertEndTime(parseDateTime(outputs.get("convert_end_time_ms")));
        }

        // 流水线相关字段
        vizData.setPipelineInstanceId(message.getPipelineInstanceId());
        vizData.setPipelineTaskId(message.getPipelineTaskId());
        vizData.setPipelineInstanceCode(message.getInstanceCode());

        // 状态转换：节点状态 -> 转换状态
        if (StrUtil.isNotEmpty(message.getStatus())) {
            try {
                PipelineInstanceStatusEnum pipelineStatus = PipelineInstanceStatusEnum.valueOf(message.getStatus().toUpperCase());
                convertStatus = VizConvertStatusEnum.fromPipelineStatus(pipelineStatus).getStatus();
            } catch (IllegalArgumentException e) {
                log.warn("[McapConvertPipelineCreateConsumer] 未知流水线状态:{}", message.getStatus());
                convertStatus = VizConvertStatusEnum.UNKNOW.getStatus();
            }
            vizData.setConvertStatus(convertStatus);
        }
        vizData.setTenantId(tenantId);
        vizData.setCreator("pipeline-callback");
        vizData.setUpdater("pipeline-callback");
        return vizData;
    }

    private LocalDateTime parseDateTime(Object timeObj) {
        if (timeObj == null) {
            return null;
        }
        try {
            if (timeObj instanceof Number) {
                long timestamp = ((Number) timeObj).longValue();
                return parseTimestamp(timestamp);
            }
            String timeStr = String.valueOf(timeObj).trim();
            if (StrUtil.isBlank(timeStr)) {
                return null;
            }
            // 尝试解析时间戳字符串
            if (timeStr.matches("\\d+")) {
                long timestamp = Long.parseLong(timeStr);
                return parseTimestamp(timestamp);
            }
            // 尝试解析格式化时间字符串
            return LocalDateTime.parse(timeStr, DATETIME_FORMATTER);
        } catch (Exception e) {
            log.warn("[parseDateTime][解析时间失败:{}]", timeObj);
            return null;
        }
    }

    /**
     * 自动识别秒/毫秒时间戳
     */
    private LocalDateTime parseTimestamp(long timestamp) {
        // 10位是秒级，转毫秒；13位是毫秒级直接使用
        if (String.valueOf(timestamp).length() == 10) {
            timestamp = timestamp * 1000;
        }
        return LocalDateTime.ofInstant(java.time.Instant.ofEpochMilli(timestamp), java.time.ZoneId.systemDefault());
    }

    /**
     * 将可视化地址更新到PingCode工作项的数据地址字段
     *
     * @param vizData 可视化数据
     */
    public void updatePingCodeWithVizUrl(VizDataDO vizData) {
        try {
            if (vizData == null) {
                log.warn("[updatePingCodeWithVizUrl] vizData为空，跳过更新");
                return;
            }
            String sourceId = vizData.getSourceId();
            if (StrUtil.isBlank(sourceId) || StrUtil.isBlank(vizData.getVizDataPath())) {
                log.warn("[updatePingCodeWithVizUrl] sourceId或vizDataPath为空，跳过更新，vizId:{}", vizData.getId());
                return;
            }

            // 生成Foxglove可视化地址
            String foxgloveUrl = generateFoxgloveUrl(vizData.getVizDataPath());
            if (StrUtil.isBlank(foxgloveUrl)) {
                log.warn("[updatePingCodeWithVizUrl] 生成可视化地址失败，vizPath:{}", vizData.getVizDataPath());
                return;
            }

            //TODO 后续数据类型增多可以修改为策略模式
            //根据sourceType获取对应数据关联的pingCodeId和moduleName
            String pingCodeId = null;
            String moduleName = null;
            if (VizSourceTypeEnum.TRIGGER.getType().equals(vizData.getSourceType())) {
                TriggerDataDO dataNo = triggerDataService.getDataByDataNo(vizData.getSourceId());
                pingCodeId = dataNo.getPingCodeId();
                moduleName = "TRIGGER";
            } else if (VizSourceTypeEnum.SLICE.getType().equals(vizData.getSourceType())) {
                SliceDataDO sliceData = sliceDataService.getBySliceDataNo(sourceId);
                pingCodeId = sliceData.getPingCodeId();
                moduleName = sliceData.getModuleName();
            }
            if ( StrUtil.isBlank(pingCodeId)) {
                log.warn("[updatePingCodeWithVizUrl] 未找到关联的PingCodeId，sourceId:{}", sourceId);
                return;
            }

            // 同一工作项的属性读改写加锁，防止并发贴链接互相覆盖丢链接（锁内一次查询完成解析与更新，避免重复查询）
            RLock lock = redissonClient.getLock(RedisKeyConstants.LOCK_PINGCODE_PROPERTY_PREFIX + pingCodeId);
            if (!lock.tryLock(10, 60, TimeUnit.SECONDS)) {
                log.warn("[updatePingCodeWithVizUrl] 获取PingCode属性锁失败，跳过本次更新，workItemId:{}", pingCodeId);
                return;
            }
            try {
                // 锁内查询最新工作项，解析项目ID与属性key，并基于最新内容追加可视化链接
                ProjectWorkItemResp workItem = pingCodeFeignClient.getWorkItem(pingCodeId);
                if (workItem == null) {
                    log.warn("[updatePingCodeWithVizUrl] 查询PingCode工作项失败，workItemId:{}", pingCodeId);
                    return;
                }
                String projectId = workItem.getProject() != null ? workItem.getProject().getId() : null;
                String dataAddressPropertyKey = pingCodeProperties.getDataAddressPropertyKey(projectId);
                if (StrUtil.isBlank(dataAddressPropertyKey)) {
                    log.error("[updatePingCodeWithVizUrl] 未找到项目[{}]的数据地址属性key配置，workItemId:{}", projectId, pingCodeId);
                    return;
                }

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
                log.info("[updatePingCodeWithVizUrl] 获取PingCode数据地址地址，workItemId:{}, 数据地址:{}",
                        pingCodeId, originalContent);

                // 模块名用于定位PingCode中的模块段落
                String moduleSectionName = moduleName != null ? moduleName.toUpperCase() : "PNC";
                // vizType用于可视化链接的显示文本
                String vizType = vizData.getType() != null ? vizData.getType().toUpperCase() : moduleSectionName;

                if(VizSourceTypeEnum.TRIGGER.getType().equals(vizData.getSourceType())) {
                    vizType = VizSourceTypeEnum.TRIGGER.getType().toUpperCase() + "_" + vizType;
                }

                String vizLinkHtml = String.format("<p>可视化：<a href=\"%s\">%s 可视化链接</a></p>", foxgloveUrl, vizType);

                String newContent = insertVizLinkAfterModule(originalContent, moduleSectionName, vizType, vizLinkHtml);
                Map<String, Object> newProperties = new HashMap<>();
                newProperties.put(dataAddressPropertyKey, newContent);
                log.info("[updatePingCodeWithVizUrl] 开始更新PingCode可视化地址，workItemId:{}, module:{}, vizType:{}, 数据地址:{}",
                        pingCodeId, moduleSectionName, vizType, newContent);
                // 调用PingCode接口更新工作项
                WorkItemReq updateReq = new WorkItemReq();
                updateReq.setId(pingCodeId);
                updateReq.setProperties(newProperties);
                pingCodeFeignClient.patchWorkItem(pingCodeId, updateReq);

                log.info("[updatePingCodeWithVizUrl] 成功更新PingCode可视化地址，workItemId:{}, module:{}, vizType:{}, foxgloveUrl:{}",
                        pingCodeId, moduleSectionName, vizType, foxgloveUrl);
            } finally {
                lock.unlock();
            }
        } catch (Exception e) {
            log.error("[updatePingCodeWithVizUrl] 更新PingCode可视化地址失败，vizId:{}, error:{}", vizData.getId(), e.getMessage(), e);
        }
    }

    /**
     * 将可视化链接插入到对应模块段落的末尾，替换已存在的同类型链接,找不到对应模块段落，追加到末尾
     *
     * @param originalContent 原始HTML内容
     * @param moduleName      模块名称（ALG/PNC等），用于定位模块段落
     * @param vizType         可视化类型（NN/ALG/PNC等），用于匹配和显示链接
     * @param vizLinkHtml     可视化链接HTML
     * @return 处理后的HTML内容
     */
    private String insertVizLinkAfterModule(String originalContent, String moduleName, String vizType, String vizLinkHtml) {
        // 边界情况防护
        if (StrUtil.isBlank(vizLinkHtml)) {
            return StrUtil.blankToDefault(originalContent, "");
        }
        String content = StrUtil.blankToDefault(originalContent, "");
        String safeModuleName = StrUtil.blankToDefault(moduleName, "PNC").toUpperCase();
        String safeVizType = StrUtil.blankToDefault(vizType, safeModuleName).toUpperCase();

        // 转义名称中的正则特殊字符
        String escapedVizType = Pattern.quote(safeVizType);
        String escapedModuleName = Pattern.quote(safeModuleName);

        // 先移除已存在的同类型可视化链接，避免重复（按vizType匹配）
        String existingVizRegex = "<p>可视化：<a href=\"[^\"]+\">" + escapedVizType + " 可视化链接</a></p>";
        String contentWithoutOldViz = content.replaceAll("(?s)" + existingVizRegex, "");

        // 查找模块起始位置：核心特征是<b>[模块名]，兼容<br>换行、多b标签换行等各种格式
        // 兼容p标签和b标签带任意属性（如style、class等），兼容任意空白字符、换行
        String moduleStartRegex = "<p[^>]*>\\s*<b[^>]*>\\s*\\[" + escapedModuleName + "\\]";
        Pattern startPattern = Pattern.compile("(?s)(" + moduleStartRegex + ")");
        Matcher startMatcher = startPattern.matcher(contentWithoutOldViz);

        if (startMatcher.find()) {
            // 查找下一个模块的起始位置（核心特征是<p>开头后接<b>[xxx]），或者到字符串末尾
            String nextModuleRegex = "<p[^>]*>\\s*<b[^>]*>\\s*\\[[^\\]]+\\]";
            Pattern nextPattern = Pattern.compile("(?s)" + nextModuleRegex);
            Matcher nextMatcher = nextPattern.matcher(contentWithoutOldViz);

            int insertPos;
            if (nextMatcher.find(startMatcher.end())) {
                // 找到下一个模块，插入到下一个模块之前（即当前模块末尾）
                insertPos = nextMatcher.start();
                // 跳过插入位置前的空白字符，避免在模块间留太多空行
                while (insertPos > 0 && Character.isWhitespace(contentWithoutOldViz.charAt(insertPos - 1))) {
                    insertPos--;
                }
            } else {
                // 没有下一个模块，插入到整个内容末尾
                insertPos = contentWithoutOldViz.length();
            }

            return contentWithoutOldViz.substring(0, insertPos) + vizLinkHtml + contentWithoutOldViz.substring(insertPos);
        } else {
            // 找不到对应模块段落，追加到末尾
            return contentWithoutOldViz + vizLinkHtml;
        }
    }

    /**
     * 生成Foxglove可视化访问地址
     *
     * @param vizDataPath BOS路径
     * @return 完整的Foxglove访问地址
     */
    private String generateFoxgloveUrl(String vizDataPath) {
        try {
            // 拼接Foxglove地址前缀
            return dataBizProperties.getFoxgloveUrlPrefix() + bosUtil.generatePresignedDownloadUrl(vizDataPath, -1);
        } catch (Exception e) {
            log.error("[generateFoxgloveUrl] 生成可视化地址失败，path:{}, error:{}", vizDataPath, e.getMessage(), e);
            return null;
        }
    }

}
