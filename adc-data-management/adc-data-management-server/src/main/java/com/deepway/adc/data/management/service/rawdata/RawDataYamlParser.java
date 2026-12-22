package com.deepway.adc.data.management.service.rawdata;

import cn.hutool.core.collection.CollectionUtil;
import cn.hutool.core.util.ObjectUtil;
import cn.hutool.core.util.RandomUtil;
import cn.hutool.core.util.StrUtil;
import com.alibaba.fastjson.JSONObject;
import com.deepway.adc.data.management.controller.admin.bos.vo.BosEventVO;
import com.deepway.adc.data.management.dal.dataobject.rawdata.RawDataDO;
import com.deepway.adc.data.management.enums.ErrorCodeConstants;
import com.deepway.adc.data.management.enums.rawdata.DeviceTypeEnum;
import com.deepway.adc.data.management.service.rawdata.dto.RawDataYamlDTO;
import com.deepway.adc.data.management.util.BosUtil;
import com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.dataformat.yaml.YAMLFactory;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.CRC32;

/**
 * 原始数据 YAML 解析器
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class RawDataYamlParser {

    private final ObjectMapper objectMapper;
    private final BosUtil bosUtil;

    public RawDataYamlDTO parse(byte[] content) {
        try {
            ObjectMapper yamlMapper = new ObjectMapper(new YAMLFactory());
            return yamlMapper.readValue(content, RawDataYamlDTO.class);
        } catch (Exception ex) {
            log.error("[parse][原始数据 YAML 解析失败]", ex);
            throw ServiceExceptionUtil.exception(ErrorCodeConstants.SLICE_METADATA_PARSE_FAILED);
        }
    }

    public RawDataDO buildRawData(RawDataYamlDTO yaml, BosEventVO event, Long tenantId, String metadataPath, String dataSource) {
        RawDataDO rawData = new RawDataDO();
        rawData.setTenantId(tenantId);
        rawData.setDataSource(dataSource);
        rawData.setDataType("bag");

        String storagePath = buildStoragePath(event);
        rawData.setStoragePath(storagePath);

        // 提取最后一级目录作为recordingName
        String recordingName = "";
        int lastSlash = storagePath.lastIndexOf('/');
        if (lastSlash >= 0 && lastSlash < storagePath.length() - 1) {
            recordingName = storagePath.substring(lastSlash + 1);
        }
        rawData.setRecordingName(recordingName);

        // 判断主从设备
        if (recordingName.toLowerCase().contains(DeviceTypeEnum.MASTER.getDevice())) {
            rawData.setDevice(DeviceTypeEnum.MASTER.getDevice());
        } else if (recordingName.toLowerCase().contains(DeviceTypeEnum.SLAVE.getDevice())) {
            rawData.setDevice(DeviceTypeEnum.SLAVE.getDevice());
        }

        rawData.setMetadataPath(metadataPath);
        rawData.setRawDataNo(generateRawDataNo(recordingName, storagePath));

        // 从录制名称解析车辆ID和采集日期
        parseRecordingNameInfo(recordingName, rawData);

        rawData.setMetadataJson(JSONObject.toJSONString(yaml));
        if (yaml.getRosbag2_bagfile_information() != null) {
            RawDataYamlDTO.Rosbag2BagfileInformation info = yaml.getRosbag2_bagfile_information();

            //原始数据中metadata.yaml文件顶层总时长、开始时间值填充逻辑修正：遍历files各分片计算全局起止时间
            Long bagStartTimeNs = null;
            Long bagEndTimeNs = null;
            if (CollectionUtil.isNotEmpty(info.getFiles())) {
                for (RawDataYamlDTO.BagFile file : info.getFiles()) {
                    // 分片起始时间对象非空，且纳秒时间戳有值
                    if (ObjectUtil.isNotEmpty(file.getStarting_time())
                            && ObjectUtil.isNotEmpty(file.getStarting_time().getNanoseconds_since_epoch())) {

                        // 抽取变量，避免重复get
                        long fileStartNs = file.getStarting_time().getNanoseconds_since_epoch();
                        // 全局最小起始时间
                        if (bagStartTimeNs == null) {
                            bagStartTimeNs = fileStartNs;
                        } else {
                            bagStartTimeNs = Math.min(fileStartNs, bagStartTimeNs);
                        }

                        // 有持续时间才能算出分片结束时间
                        if (ObjectUtil.isNotEmpty(file.getDuration())
                                && ObjectUtil.isNotEmpty(file.getDuration().getNanoseconds())) {
                            long durationNano = file.getDuration().getNanoseconds();
                            // 时长不能为负数，非法数据跳过
                            if (durationNano < 0) {
                                continue;
                            }
                            long fileEndNs = fileStartNs + durationNano;
                            // 全局最大结束时间
                            if (bagEndTimeNs == null) {
                                bagEndTimeNs = fileEndNs;
                            } else {
                                bagEndTimeNs = Math.max(fileEndNs, bagEndTimeNs);
                            }
                        }
                    }
                }
            }

            if (ObjectUtil.isNotEmpty(bagStartTimeNs)) {
                rawData.setStartTimestampNs(bagStartTimeNs);
                LocalDateTime startTime = nanosToLocalDateTime(bagStartTimeNs);
                rawData.setStartTime(startTime);
                // 采集日期取录制开始日期，格式yyyyMMdd
                rawData.setCollectDate(startTime.format(DateTimeFormatter.ofPattern("yyyyMMdd")));

                // 存在有效结束时间，填充结束时间与总时长
                if (ObjectUtil.isNotEmpty(bagEndTimeNs)) {
                    rawData.setEndTimestampNs(bagEndTimeNs);
                    rawData.setEndTime(nanosToLocalDateTime(bagEndTimeNs));

                    // 纳秒转秒，四舍五入取整数秒
                    BigDecimal totalNano = BigDecimal.valueOf(bagEndTimeNs - bagStartTimeNs);
                    BigDecimal secDecimal = totalNano.divide(BigDecimal.valueOf(1_000_000_000), 0, RoundingMode.HALF_UP);
                    rawData.setDurationSec(secDecimal.intValue());
                }
            }
//            if (info.getStarting_time() != null) {
//                Long startNs = info.getStarting_time().getNanoseconds_since_epoch();
//                rawData.setStartTimestampNs(startNs);
//                LocalDateTime startTime = nanosToLocalDateTime(startNs);
//                rawData.setStartTime(startTime);
//                // 采集日期取录制开始日期，格式yyyyMMdd
//                rawData.setCollectDate(startTime.format(DateTimeFormatter.ofPattern("yyyyMMdd")));
//
//                // 只有duration存在时才计算结束时间
//                if (info.getDuration() != null && info.getDuration().getNanoseconds() != null) {
//                    Long endNs = startNs + info.getDuration().getNanoseconds();
//                    rawData.setEndTimestampNs(endNs);
//                    rawData.setEndTime(nanosToLocalDateTime(endNs));
//                }
//            }
//            if (info.getDuration() != null && info.getDuration().getNanoseconds() != null) {
//                // 纳秒转秒（四舍五入）
//                BigDecimal secDecimal = BigDecimal.valueOf(info.getDuration().getNanoseconds())
//                        .divide(BigDecimal.valueOf(1_000_000_000), 0, RoundingMode.HALF_UP);
//                rawData.setDurationSec(secDecimal.intValue());
//            }
            rawData.setFileCount(info.getFiles() != null ? info.getFiles().size() : 0);
        }
        // 计算存储目录下所有文件总大小
        Long totalSize = bosUtil.calculateDirectoryTotalSize(storagePath);
        rawData.setTotalSize(totalSize);
        rawData.setStatus("uploaded");
        rawData.setUploadStatus("pending");
        rawData.setCreator("bos-event");
        rawData.setUpdater("bos-event");
        return rawData;
    }

    private String buildStoragePath(BosEventVO event) {
        return bosUtil.buildParentStoragePath(event.getContent().getBucket(), event.getContent().getObject());
    }

    /**
     * 目录名称格式示例：
     * E1801_1742_Master_bag_2026_06_22-14_13_00_423
     * E2521_2288_Master_Pavaro_2026_07_15-17_33_22_565
     * Point_E2521_2291_Master_2026_08_01-17_50_37（无毫秒）
     * 生成规则：RAW-{车架号}-{Master/Slave}-{时间戳(yyyyMMddHHmmss[SSS])}-{存储路径4位哈希}
     * 追加存储路径哈希，避免同名目录移动到不同路径后编号重复
     */
    public String generateRawDataNo(String recordingName, String storagePath) {
        String pathHash = shortPathHash(storagePath);
        if (StrUtil.isBlank(recordingName)) {
            // 兜底逻辑，目录为空时使用原随机生成规则
            long timestamp = System.currentTimeMillis();
            int randomNum = RandomUtil.randomInt(1, 1000);
            return String.format("RAW-%d-%03d-%s", timestamp, randomNum, pathHash);
        }

        // 正则匹配：(车架号)_(Master/Slave)_(bag|Pavaro)?_(年)_(月)_(日)-(时)_(分)_(秒)(_毫秒)?
        // 毫秒部分可选，兼容 Point_E2521_2291_Master_2026_08_01-17_50_37 这类无毫秒的目录
        Pattern pattern = Pattern.compile(
                "^(.+)_(Master|Slave)(?:_Pavaro|_bag)?_(\\d{4})_(\\d{2})_(\\d{2})-(\\d{2})_(\\d{2})_(\\d{2})(?:_(\\d{3}))?$",
                Pattern.CASE_INSENSITIVE
        );
        Matcher matcher = pattern.matcher(recordingName);

        if (matcher.matches()) {
            String vin = matcher.group(1);
            String deviceType = matcher.group(2);
            String year = matcher.group(3);
            String month = matcher.group(4);
            String day = matcher.group(5);
            String hour = matcher.group(6);
            String minute = matcher.group(7);
            String second = matcher.group(8);
            String millis = matcher.group(9);

            // 编号中去掉 Point_ 前缀（如 Point_E2521_2291 -> E2521_2291）
            if (vin.startsWith("Point_")) {
                vin = vin.substring("Point_".length());
            }

            String timestamp = year + month + day + hour + minute + second + (millis != null ? millis : "000");
            return String.format("RAW-%s_%s_%s_%s", vin, deviceType, timestamp, pathHash);
        }

        // 匹配失败兜底
        long timestamp = System.currentTimeMillis();
        int randomNum = RandomUtil.randomInt(1, 1000);
        return String.format("RAW-%d-%03d-%s", timestamp, randomNum, pathHash);
    }

    /**
     * 基于存储路径生成 4 位十六进制短哈希，用于区分同名目录的不同路径
     */
    private String shortPathHash(String storagePath) {
        if (StrUtil.isBlank(storagePath)) {
            storagePath = "";
        }
        CRC32 crc32 = new CRC32();
        crc32.update(storagePath.getBytes(StandardCharsets.UTF_8));
        return String.format("%04x", crc32.getValue() & 0xFFFF);
    }

    /**
     * 从录制名称解析车辆ID和采集日期
     * 录制名称格式示例：
     * E1801_1742_Master_bag_2026_06_22-14_13_00_423
     * E2521_2288_Master_Pavaro_2026_07_15-17_33_22_565
     * Point_E2521_2291_Master_2026_08_01-17_50_37（无毫秒）
     */
    public void parseRecordingNameInfo(String recordingName, RawDataDO rawData) {
        if (StrUtil.isBlank(recordingName)) {
            return;
        }
        Pattern pattern = Pattern.compile(
                "^(.+)_(Master|Slave)(?:_Pavaro|_bag)?_(\\d{4})_(\\d{2})_(\\d{2})-(\\d{2})_(\\d{2})_(\\d{2})(?:_(\\d{3}))?$",
                Pattern.CASE_INSENSITIVE
        );
        Matcher matcher = pattern.matcher(recordingName);
        if (matcher.matches()) {
            String vin = matcher.group(1);
            String year = matcher.group(3);
            String month = matcher.group(4);
            String day = matcher.group(5);
            // 去掉 Point_ 前缀（如 Point_E2521_2291 -> E2521_2291）
            if (vin.startsWith("Point_")) {
                vin = vin.substring("Point_".length());
            }
            // 设置车辆ID
            rawData.setVehicleId(vin);
            // 设置采集日期，格式yyyyMMdd
            rawData.setCollectDate(year + month + day);
        }
    }

    private static LocalDateTime nanosToLocalDateTime(Long nanos) {
        if (nanos == null) {
            return null;
        }
        long seconds = nanos / 1_000_000_000L;
        long nanoAdjustment = nanos % 1_000_000_000L;
        return LocalDateTime.ofInstant(Instant.ofEpochSecond(seconds, nanoAdjustment), ZoneId.systemDefault());
    }

}
