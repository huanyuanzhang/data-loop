package com.deepway.adc.data.management.service.slice;

import cn.hutool.core.util.ObjectUtil;
import cn.hutool.core.util.RandomUtil;
import cn.hutool.core.util.StrUtil;
import com.alibaba.fastjson.JSONObject;
import com.deepway.adc.data.management.controller.admin.bos.vo.BosEventVO;
import com.deepway.adc.data.management.dal.dataobject.slice.SliceDataDO;
import com.deepway.adc.data.management.enums.ErrorCodeConstants;
import com.deepway.adc.data.management.enums.slice.SliceDataModuleNameEnum;
import com.deepway.adc.data.management.enums.slice.SliceDataQcStatusEnum;
import com.deepway.adc.data.management.enums.slice.SliceDataStatusEnum;
import com.deepway.adc.data.management.enums.slice.SliceDataTypeEnum;
import com.deepway.adc.data.management.framework.biz.config.DataBizProperties;
import com.deepway.adc.data.management.framework.pingcode.config.PingCodeProperties;
import com.deepway.adc.data.management.framework.dingtalk.DingTalkAlertSender;
import com.deepway.adc.data.management.framework.pingcode.core.PingCodeFeignClient;
import com.deepway.adc.data.management.framework.pingcode.core.PingCodePageResult;
import com.deepway.adc.data.management.framework.pingcode.core.PingCodeWorkItemResp;
import com.deepway.adc.data.management.service.slice.dto.SliceMetadataDTO;
import com.deepway.adc.data.management.util.FileSizeUtils;
import com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.math.BigInteger;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 切片元数据解析器
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class SliceMetadataParser {

    private final ObjectMapper objectMapper;
    private final PingCodeFeignClient pingCodeFeignClient;
    private final PingCodeProperties pingCodeProperties;
    private final DingTalkAlertSender dingTalkAlertSender;
    private final DataBizProperties dataBizProperties;

    /**
     * 匹配文件名中的开始和结束时间：yyyyMMddHHmmss_yyyyMMddHHmmss.
     */
    private static final Pattern FILE_NAME_TIME_PATTERN = Pattern.compile("(\\d{14})_(\\d{14})");
    private static final DateTimeFormatter FILE_TIME_FORMATTER = DateTimeFormatter.ofPattern("yyyyMMddHHmmss");

    public SliceMetadataDTO parse(byte[] content) {
        try {
            return objectMapper.readValue(content, SliceMetadataDTO.class);
        } catch (Exception ex) {
            log.error("[parse][切片元数据 JSON 解析失败]", ex);
            throw ServiceExceptionUtil.exception(ErrorCodeConstants.SLICE_METADATA_PARSE_FAILED);
        }
    }

    public List<SliceDataDO> buildSliceDataList(SliceMetadataDTO metadata, BosEventVO event, Long tenantId) {
        SliceMetadataDTO.SliceJobInfoDTO jobInfo = metadata.getSliceJobInfo();
        if (jobInfo == null || StrUtil.isBlank(jobInfo.getJobId()) || metadata.getFiles() == null) {
            throw ServiceExceptionUtil.exception(ErrorCodeConstants.SLICE_METADATA_INVALID);
        }
        LocalDateTime startTime = toLocalDateTime(jobInfo.getStartTime());
        LocalDateTime endTime = toLocalDateTime(jobInfo.getEndTime());
        int sliceTotalTime = parseDurationSec(jobInfo.getTotalTime(), jobInfo.getStartTime(), jobInfo.getEndTime());
        Integer durationSec = null;
        List<SliceDataDO> result = new ArrayList<>(metadata.getFiles().size());
        for (SliceMetadataDTO.SliceFileDTO file : metadata.getFiles()) {
            if (file == null || StrUtil.isBlank(file.getFilePath())) {
                log.error("SliceMetadataParser.buildSliceDataList,解析切片数据时缺少filePath,BosEventVO:{}", JSONObject.toJSONString(event));
                continue;
            }
            try {
                String dataType = resolveDataType(file);

                SliceDataDO sliceData = new SliceDataDO();
                sliceData.setTenantId(tenantId);
                sliceData.setSliceDataNo(generateSliceDataNo(jobInfo.getVehicleId(), dataType, jobInfo.getIssueTime()));
                sliceData.setFileName(StrUtil.blankToDefault(file.getFileName(), extractFileName(file.getFilePath())));
                sliceData.setFileType(StrUtil.blankToDefault(file.getFileType(), dataType));
                sliceData.setDataType(dataType);
                sliceData.setSize(file.getSize());
                sliceData.setFilePath(file.getFilePath());
                sliceData.setVehicleId(jobInfo.getVehicleId());
                sliceData.setCollectDate(jobInfo.getCollectDate());
                //填充module_name字段根据文件名前缀判断
                if (file.getFileName().startsWith(SliceDataModuleNameEnum.ALG.getDataType())) {
                    sliceData.setModuleName(SliceDataModuleNameEnum.ALG.getDataType());
                } else if (file.getFileName().startsWith(SliceDataModuleNameEnum.PNC.getDataType())) {
                    sliceData.setModuleName(SliceDataModuleNameEnum.PNC.getDataType());
                }

                sliceData.setAgentName(jobInfo.getAgentName());
                sliceData.setStartTime(startTime);
                sliceData.setEndTime(endTime);
                sliceData.setSliceJobId(jobInfo.getJobId());
                sliceData.setSliceTotalTime(sliceTotalTime);
                JSONObject metadataJson = file.getMetadataJson();
                if (ObjectUtil.isNotEmpty(metadataJson)
                        && ObjectUtil.isNotEmpty(metadataJson.getJSONObject("rosbag2_bagfile_information"))
                        && ObjectUtil.isNotEmpty(metadataJson.getJSONObject("rosbag2_bagfile_information").getJSONObject("duration"))
                        && ObjectUtil.isNotEmpty(metadataJson.getJSONObject("rosbag2_bagfile_information").getJSONObject("duration").getString("nanoseconds"))) {
                    String nanoseconds = metadataJson.getJSONObject("rosbag2_bagfile_information").getJSONObject("duration").getString("nanoseconds");
                    // 纳秒转秒（四舍五入）
                    BigInteger nanoBig = new BigInteger(nanoseconds);
                    BigDecimal secDecimal = new BigDecimal(nanoBig).divide(
                            BigDecimal.valueOf(1_000_000_000), 0, RoundingMode.HALF_UP);
                    durationSec = secDecimal.intValue();
                    sliceData.setDurationSec(durationSec);
                } else {
                    // metadataJson为空时，从文件名中正则提取开始结束时间计算时长
                    String fileName = sliceData.getFileName();
                    if (StrUtil.isNotBlank(fileName)) {
                        Matcher matcher = FILE_NAME_TIME_PATTERN.matcher(fileName);
                        if (matcher.find()) {
                            try {
                                LocalDateTime fileStartTime = LocalDateTime.parse(matcher.group(1), FILE_TIME_FORMATTER);
                                LocalDateTime fileEndTime = LocalDateTime.parse(matcher.group(2), FILE_TIME_FORMATTER);
                                long seconds = java.time.Duration.between(fileStartTime, fileEndTime).getSeconds();
                                durationSec = (int) seconds;
                                sliceData.setDurationSec(durationSec);
                            } catch (Exception e) {
                                log.warn("[buildSliceDataList][从文件名解析录制时间失败, fileName:{}]", fileName, e);
                            }
                        }
                    }
                }
                sliceData.setMetadataJson(metadataJson != null ? metadataJson.toJSONString() : null);
                sliceData.setSliceJobJson(JSONObject.toJSONString(metadata.getSliceJobInfo()));
                sliceData.setStatus(SliceDataTypeEnum.BAG.getDataType().equals(dataType) ? SliceDataStatusEnum.NEW.getStatus() : SliceDataStatusEnum.CREATED.getStatus());
                sliceData.setQcStatus(SliceDataQcStatusEnum.PENDING.getStatus());
                // 通过 identifier 查 PingCode API 获取真实 ID
                resolvePingCodeFields(sliceData, jobInfo);
                // alg 包小于阈值：打印告警并推送钉钉（疑似异常数据），不阻断入库；放在 PingCode 字段解析后以便带任务链接
                if (SliceDataModuleNameEnum.ALG.getDataType().equals(sliceData.getModuleName())
                        && file.getSize() != null && file.getSize() < algPackageWarnSizeBytes()) {
                    log.warn("[buildSliceDataList][alg包小于{}GB,疑似异常数据, sliceDataNo:{}, fileName:{}, filePath:{}, size:{}]",
                            dataBizProperties.getAlgPackageWarnSizeGb(), sliceData.getSliceDataNo(),
                            sliceData.getFileName(), sliceData.getFilePath(), FileSizeUtils.formatSize(file.getSize()));
                    sendAlgSmallPackageAlert(sliceData, file.getSize());
                }
                sliceData.setCreator("bos-event");
                sliceData.setUpdater("bos-event");
                result.add(sliceData);
            } catch (Exception e) {
                log.error("SliceMetadataParser.buildSliceDataList,解析slice_info组装sliceDataDO异常,file:{},Exception:{}", JSONObject.toJSONString(file), e.getMessage(), e);
            }
        }
        if (result.isEmpty()) {
            throw ServiceExceptionUtil.exception(ErrorCodeConstants.SLICE_METADATA_INVALID);
        }
        //由于只有bag/ebag包存在metadataJson，因此其他数据类型的切片时长继承bag包的切片时长
        if (ObjectUtil.isNotEmpty(durationSec)) {
            Integer finalDurationSec = durationSec;
            result.forEach(x -> x.setDurationSec(finalDurationSec));
        }
        return result;
    }

    /**
     * alg 包小于阈值推送钉钉告警（markdown，带 PingCode 任务链接）；发送失败由发送器内部兜底，不影响主流程
     */
    private void sendAlgSmallPackageAlert(SliceDataDO sliceData, Long sizeBytes) {
        String warnSizeGb = BigDecimal.valueOf(dataBizProperties.getAlgPackageWarnSizeGb())
                .stripTrailingZeros().toPlainString();
        StringBuilder text = new StringBuilder()
                .append("- **告警类型**: alg包小于").append(warnSizeGb).append("GB，疑似异常数据\n")
                .append("- **车架号**: ").append(StrUtil.nullToEmpty(sliceData.getVehicleId())).append("\n")
                .append("- **采集日期**: ").append(StrUtil.nullToEmpty(sliceData.getCollectDate())).append("\n")
                .append("- **切片编号**: ").append(sliceData.getSliceDataNo()).append("\n")
                .append("- **文件路径**: ").append(StrUtil.nullToEmpty(sliceData.getFilePath())).append("\n")
                .append("- **文件名**: ").append(sliceData.getFileName()).append("\n")
                .append("- **文件大小**: ").append(FileSizeUtils.formatSize(sizeBytes));
        if (sliceData.getPingCodeId() != null && StrUtil.isNotBlank(sliceData.getPingCodeNo())) {
            String pingCodeUrl = pingCodeProperties.getUrlPattern()
                    .replace("{id}", String.valueOf(sliceData.getPingCodeId()))
                    .replace("{identifier}", sliceData.getPingCodeNo());
            text.append("\n- **PingCode**: [").append(sliceData.getPingCodeNo()).append("](").append(pingCodeUrl).append(")");
        }
        dingTalkAlertSender.sendIngestAlertMarkdown("alg包小于" + warnSizeGb + "GB", text.toString(), null, false);
    }

    /**
     * 阈值配置（GB）转字节数
     */
    private long algPackageWarnSizeBytes() {
        return BigDecimal.valueOf(dataBizProperties.getAlgPackageWarnSizeGb())
                .multiply(BigDecimal.valueOf(FileSizeUtils.BYTES_PER_GB)).longValue();
    }

    /**
     * 通过 identifier 调用 PingCode API 获取工作项真实 ID，填充到 SliceDataDO。
     * API 失败或未配置时降级使用 metadata 原始值。
     */
    private void resolvePingCodeFields(SliceDataDO sliceData, SliceMetadataDTO.SliceJobInfoDTO jobInfo) {
        sliceData.setPingCodeIssueTime(jobInfo.getIssueTime());
        // 先填降级值，API 成功后覆盖
        sliceData.setPingCodeNo(jobInfo.getPingcodeNo());
        sliceData.setPingCodeTitle(jobInfo.getPingcodeTitle());
        String identifier = jobInfo.getPingcodeNo();
        List<String> projectIds = pingCodeProperties.getProjectIds();
        if (StrUtil.isBlank(identifier) || ObjectUtil.isEmpty(projectIds)) {
            return;
        }
        try {
            PingCodePageResult<PingCodeWorkItemResp> page = pingCodeFeignClient.listWorkItems(
                    String.join(",", projectIds), identifier, 0, 1);
            if (page != null && page.getValues() != null && !page.getValues().isEmpty()) {
                PingCodeWorkItemResp item = page.getValues().get(0);
                sliceData.setPingCodeId(item.getId());
                sliceData.setPingCodeNo(item.getIdentifier());
                sliceData.setPingCodeTitle(item.getTitle());
            }
        } catch (Exception e) {
            log.warn("[resolvePingCodeFields][identifier={} PingCode 查询异常，降级使用 metadata 值]", identifier, e);
        }
    }

    private static String resolveDataType(SliceMetadataDTO.SliceFileDTO file) {
        if (StrUtil.isNotBlank(file.getDataType())) {
            return file.getDataType();
        }
        return StrUtil.blankToDefault(file.getFileType(), "unknown");
    }

    /**
     * SL-{vehicle_id}_{data_type}_{issue_time}_randomNum
     *
     * @param vehicleId 车辆ID
     * @param dataType  数据类型（会转换为大写）
     * @param issueTime 时间戳（毫秒）
     * @return 拼接后的切片编号
     */
    private static String generateSliceDataNo(String vehicleId, String dataType, Long issueTime) {
        // 格式化时间戳为可读字符
        String formattedTime = "";
        if (issueTime != null) {
            // 通过位数判断时间戳是秒还是毫秒
            String timeStr = String.valueOf(issueTime);
            Instant instant;
            if (timeStr.length() <= 10) { // 10位或以下通常是秒级时间戳
                instant = Instant.ofEpochSecond(issueTime);
            } else { // 13位通常是毫秒级时间戳
                instant = Instant.ofEpochMilli(issueTime);
            }

            LocalDateTime dateTime = LocalDateTime.ofInstant(instant, ZoneId.systemDefault());
            // 格式化为 202606171209523 这种格式（年月日时分秒毫秒）
            formattedTime = dateTime.format(DateTimeFormatter.ofPattern("yyyyMMddHHmmssSSS"));
        }

        // 生成随机数
        int randomNum = RandomUtil.randomInt(1, 1000);
        String randomNumStr = String.format("%03d", randomNum); // 固定三位，不足补0

        // 拼接：SL-{vehicle_id}_{data_type大写}_{formattedTime}_{randomNum}
        return String.format("SL-%s_%s_%s_%s",
                vehicleId != null ? vehicleId : "",
                dataType != null ? dataType.toUpperCase() : "",
                formattedTime,
                randomNumStr);
    }

    private static String extractFileName(String filePath) {
        int index = filePath.lastIndexOf('/');
        return index >= 0 ? filePath.substring(index + 1) : filePath;
    }

    private static int parseDurationSec(Integer totalTime, Long startTime, Long endTime) {
        if (ObjectUtil.isNotEmpty(totalTime)) {
            return totalTime;
        }
        if (startTime != null && endTime != null && endTime >= startTime) {
            return (int) (endTime - startTime);
        }
        return 0;
    }

    private static LocalDateTime toLocalDateTime(Long epochSecond) {
        if (epochSecond == null) {
            return null;
        }
        return LocalDateTime.ofInstant(Instant.ofEpochSecond(epochSecond), ZoneId.systemDefault());
    }

}
