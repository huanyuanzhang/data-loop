package com.deepway.adc.data.management.service.rawdata;

import cn.hutool.core.util.ObjectUtil;
import cn.hutool.core.util.StrUtil;
import com.baidubce.services.bos.BosClient;
import com.baidubce.services.bos.model.BosObject;
import com.baidubce.services.bos.model.GetObjectRequest;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.deepway.adc.data.management.controller.admin.bos.vo.BosEventContentVO;
import com.deepway.adc.data.management.controller.admin.bos.vo.BosEventVO;
import com.deepway.adc.data.management.dal.dataobject.rawdata.BagFileDO;
import com.deepway.adc.data.management.dal.dataobject.rawdata.RawDataDO;
import com.deepway.adc.data.management.dal.mysql.rawdata.BagFileMapper;
import com.deepway.adc.data.management.dal.redis.RedisKeyConstants;
import com.deepway.adc.data.management.enums.ErrorCodeConstants;
import com.deepway.adc.data.management.enums.rawdata.DeviceTypeEnum;
import com.deepway.adc.data.management.framework.datalake.DataLakeTenantResolver;
import com.deepway.adc.data.management.service.rawdata.dto.RawDataYamlDTO;
import com.deepway.adc.data.management.util.BosUtil;
import com.deepway.adc.data.management.util.StoragePathUtil;
import com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil;
import com.deepway.adc.framework.tenant.core.context.TenantContextHolder;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang.StringUtils;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.concurrent.TimeUnit;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * 原始数据入湖消费逻辑
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class RawDataIngestService {

    private static final long PENDING_SIZE_TTL_DAYS = 7L;

    private static final String BOS_DELETE_EVENT_PREFIX = "DeleteObject";
    private static final String BOS_COPY_EVENT = "CopyObject";

    private static final long BAG_FILE_LOCK_WAIT_SECONDS = 0;
    private static final long BAG_FILE_LOCK_LEASE_SECONDS = 5;

    /**
     * createRawData 返回 null 时按 storagePath 重试查询的次数与间隔
     */
    private static final int RAW_DATA_QUERY_RETRY_TIMES = 5;
    private static final long RAW_DATA_QUERY_RETRY_INTERVAL_MS = 500L;

    private static final Pattern TIME_PATTERN_1 = Pattern.compile("_(\\d{4}-\\d{2}-\\d{2}-\\d{2}:\\d{2}:\\d{2})_(\\d{4}-\\d{2}-\\d{2}-\\d{2}:\\d{2}:\\d{2})\\.ebag$");
    private static final Pattern TIME_PATTERN_2 = Pattern.compile("_(\\d{14})_(\\d{14})\\.ebag$");
    private static final Pattern TIME_PATTERN_3 = Pattern.compile("_(\\d{4}-\\d{2}-\\d{2}-\\d{2}_\\d{2}_\\d{2})_(\\d{4}-\\d{2}-\\d{2}-\\d{2}_\\d{2}_\\d{2})\\.ebag$");
    private static final DateTimeFormatter FORMATTER_1 = DateTimeFormatter.ofPattern("yyyy-MM-dd-HH:mm:ss");
    private static final DateTimeFormatter FORMATTER_2 = DateTimeFormatter.ofPattern("yyyyMMddHHmmss");
    private static final DateTimeFormatter FORMATTER_3 = DateTimeFormatter.ofPattern("yyyy-MM-dd-HH_mm_ss");

    /**
     * 从 ebag 文件名中提取序列号：时间戳前一个下划线与再前一个下划线之间的数字
     * 示例：E2521_2288_Master_Pavaro_0_2026-... → 0
     *       E2521_2288_Master_Pavaro_100_2026-... → 100
     */
    private static final Pattern SEQ_INDEX_PATTERN = Pattern.compile("_(\\d+)_\\d{4}");

    private final BosUtil bosUtil;
    private final RawDataYamlParser rawDataYamlParser;
    private final RawDataService rawDataService;
    private final RawDataPairingService rawDataPairingService;
    private final DataLakeTenantResolver dataLakeTenantResolver;
    private final StringRedisTemplate stringRedisTemplate;
    private final BagFileMapper bagFileMapper;
    private final RedissonClient redissonClient;

    public void ingest(BosEventVO event, String dataSource) {
        BosEventContentVO content = event.getContent();
        if (content == null || StrUtil.isBlank(content.getObject())) {
            log.warn("[RawDataIngestService.ingest][eventId={}] content/object 为空，跳过", event.getEventId());
            return;
        }
        Long tenantId = dataLakeTenantResolver.resolveTenantId(content.getBucket(), content.getObject());
        TenantContextHolder.setTenantId(tenantId);
        try {
            String objectKey = content.getObject();

            // 排除路径中含有 trigger 的文件，避免触发数据被当作原始数据入库
            if (objectKey.toLowerCase().contains("trigger")) {
                log.info("[RawDataIngestService.ingest][eventId={}, object={}] 路径包含 trigger，跳过",
                        event.getEventId(), objectKey);
                return;
            }

            // 删除事件分支：只删除，不插入
            if (event.getEventType() != null && event.getEventType().startsWith(BOS_DELETE_EVENT_PREFIX)) {
                if (objectKey.endsWith(".yaml")) {
                    handleYamlDelete(event, content);
                } else if (objectKey.endsWith(".ebag")) {
                    handleEbagDelete(event, content);
                } else {
                    log.info("[RawDataIngestService.ingest][eventId={}, object={}] 删除事件但非 yaml/ebag，忽略",
                            event.getEventId(), objectKey);
                }
                return;
            }

            //先判断是否是metadata.yaml还是ebag
            if (objectKey.endsWith(".yaml")) {
                byte[] fileBytes = downloadObject(content);
                RawDataYamlDTO yaml = rawDataYamlParser.parse(fileBytes);
                String metadataPath = StoragePathUtil.buildUri("bos", content.getBucket(), content.getObject());
                RawDataDO rawData = rawDataYamlParser.buildRawData(yaml, event, tenantId, metadataPath, dataSource);
                if (ObjectUtil.isEmpty(rawData.getFileCount()) || rawData.getFileCount().equals(0)) {
                    return;
                }
                // 移动复制事件：同录制名称+设备的旧记录若路径下已无对应数据文件则删除，避免脏路径记录残留
                cleanupStaleRecordForCopy(rawData.getRecordingName(), rawData.getDevice(),
                        rawData.getDataType(), rawData.getStoragePath(), event.getEventType());
                RawDataDO rawDataDO = rawDataService.createRawData(rawData);
                log.info("[RawDataIngestService.ingest][eventId={}, rawDataNo={}, recordingName={}, dataSource={}] 入湖完成",
                        event.getEventId(), rawData.getRawDataNo(), rawData.getRecordingName(), dataSource);
                markPendingSizeCorrection(rawData);
                saveBagFilesFromYaml(yaml, rawDataDO);
                // 配对触发放在分片清单（bag_file）落库之后，确保配对检查时所有 metadata.yaml 分片记录已可见
                if (rawDataDO != null && rawDataDO.getId() != null) {
                    if (DeviceTypeEnum.MASTER.getDevice().equals(rawDataDO.getDevice())) {
                        rawDataPairingService.addMasterToPendingPair(rawDataDO);
                    } else if (DeviceTypeEnum.SLAVE.getDevice().equals(rawDataDO.getDevice())) {
                        rawDataPairingService.pairGroupOnSlaveArrived(rawDataDO.getVehicleId(), rawDataDO.getCollectDate());
                    }
                }
            } else if (objectKey.endsWith(".ebag")) {
                // ebag文件，取上级目录作为录制目录构建rawData
                String storagePath = bosUtil.buildParentStoragePath(content.getBucket(), content.getObject());
                // 提取最后一级目录作为recordingName
                String recordingName = "";
                if (content.getObject().lastIndexOf('/') >= 0) {
                    recordingName = bosUtil.getFileName(storagePath);
                }

                RawDataDO rawData = new RawDataDO();
                rawData.setTenantId(tenantId);
                rawData.setDataSource(dataSource);
                rawData.setDataType("ebag");
                rawData.setStoragePath(storagePath);
                rawData.setRecordingName(recordingName);

                // 判断主从设备
                if (recordingName.toLowerCase().contains(DeviceTypeEnum.MASTER.getDevice())) {
                    rawData.setDevice(DeviceTypeEnum.MASTER.getDevice());
                } else if (recordingName.toLowerCase().contains(DeviceTypeEnum.SLAVE.getDevice())) {
                    rawData.setDevice(DeviceTypeEnum.SLAVE.getDevice());
                }

                rawData.setRawDataNo(rawDataYamlParser.generateRawDataNo(recordingName, storagePath));

                // 从录制名称解析车辆ID和采集日期
                rawDataYamlParser.parseRecordingNameInfo(recordingName, rawData);

                // 计算存储目录下所有文件总大小和文件数量
                Long totalSize = bosUtil.calculateDirectoryTotalSize(storagePath);
                Integer fileCount = bosUtil.countDirectoryFiles(storagePath);
                rawData.setTotalSize(totalSize);
                rawData.setFileCount(fileCount);
                if (ObjectUtil.isEmpty(rawData.getTotalSize()) || rawData.getTotalSize().equals(0L)) {
                    return;
                }

                // 解析所有ebag文件的时间，获取最小开始时间和最大结束时间
                List<String> ebagFiles = bosUtil.listDirectoryFilesBySuffix(storagePath, ".ebag");
                parseEbagTimeRange(ebagFiles, rawData);

                rawData.setStatus("uploaded");
                rawData.setUploadStatus("pending");
                rawData.setCreator("bos-event");
                rawData.setUpdater("bos-event");

                // copyObject 事件：同录制名称+设备的旧记录若路径下已无对应数据文件则删除，避免脏路径记录残留
                cleanupStaleRecordForCopy(recordingName, rawData.getDevice(),
                        rawData.getDataType(), rawData.getStoragePath(), event.getEventType());
                RawDataDO rawDataDO = rawDataService.createRawData(rawData);
                log.info("[ingest][eventId={}, rawDataNo={}, recordingName={}, dataSource={}] ebag文件入湖完成",
                        event.getEventId(), rawData.getRawDataNo(), rawData.getRecordingName(), dataSource);
                // 并发场景下 createRawData 可能因锁竞争返回 null（前一个事务尚未提交），等待重试查询
                rawDataDO = ensureRawDataExists(rawDataDO, storagePath);
                saveBagFilesFromEbag(content.getBucket(), objectKey, rawDataDO);
            }
        } finally {
            TenantContextHolder.clear();
        }
    }

    /**
     * 将 storagePath 与 fileCount 写入 Redis，供定时任务校正 totalSize
     */
    private void markPendingSizeCorrection(RawDataDO rawData) {
        if (rawData == null || StrUtil.isBlank(rawData.getStoragePath()) || rawData.getFileCount() == null) {
            return;
        }
        try {
            String storagePath = BosUtil.normalizePrefix(rawData.getStoragePath());
            stringRedisTemplate.opsForHash().put(
                    RedisKeyConstants.RAW_DATA_PENDING_SIZE,
                    storagePath,
                    String.valueOf(rawData.getFileCount()));
            stringRedisTemplate.expire(RedisKeyConstants.RAW_DATA_PENDING_SIZE, PENDING_SIZE_TTL_DAYS, TimeUnit.DAYS);
        } catch (Exception e) {
            log.warn("[markPendingSizeCorrection][写入Redis失败 storagePath={}]", rawData.getStoragePath(), e);
        }
    }

    /**
     * 根据 metadata.yaml 中的 files 列表插入 bag_file 记录（仅插入不存在的）
     */
    private void saveBagFilesFromYaml(RawDataYamlDTO yaml, RawDataDO rawData) {
        log.info("[saveBagFilesFromYaml][开始处理, rawDataId={}, storagePath={}]",
                rawData == null ? null : rawData.getId(),
                rawData == null ? null : rawData.getStoragePath());
        if (yaml == null || yaml.getRosbag2_bagfile_information() == null
                || yaml.getRosbag2_bagfile_information().getFiles() == null
                || rawData == null || rawData.getId() == null) {
            log.warn("[saveBagFilesFromYaml][参数不完整，跳过, rawData={}]", rawData);
            return;
        }
        // 查询已有记录的 fileName 集合，快速过滤
        List<BagFileDO> existingList = bagFileMapper.selectList(
                new LambdaQueryWrapper<BagFileDO>().eq(BagFileDO::getRawDataId, rawData.getId()));
        Set<String> existingFileNames = existingList.stream()
                .map(BagFileDO::getFileName)
                .collect(Collectors.toSet());

        List<RawDataYamlDTO.BagFile> files = yaml.getRosbag2_bagfile_information().getFiles();
        int insertCount = 0;
        for (int i = 0; i < files.size(); i++) {
            RawDataYamlDTO.BagFile file = files.get(i);
            String path = file.getPath();
            String fileName = path != null && path.contains("/") ? path.substring(path.lastIndexOf('/') + 1) : path;
            if (existingFileNames.contains(fileName)) {
                continue;
            }
            // 对单个文件加锁，锁内双重检查防止并发重复插入
            RLock lock = redissonClient.getLock(RedisKeyConstants.LOCK_BAG_FILE_PREFIX + rawData.getId() + ":" + fileName);
            boolean locked = false;
            try {
                locked = lock.tryLock(BAG_FILE_LOCK_WAIT_SECONDS, BAG_FILE_LOCK_LEASE_SECONDS, TimeUnit.SECONDS);
                if (!locked) {
                    log.warn("[saveBagFilesFromYaml][rawDataId={}, fileName={} 获取锁失败，跳过]", rawData.getId(), fileName);
                    continue;
                }
                // 锁内再次检查
                Long count = bagFileMapper.selectCount(
                        new LambdaQueryWrapper<BagFileDO>()
                                .eq(BagFileDO::getRawDataId, rawData.getId())
                                .eq(BagFileDO::getFileName, fileName));
                if (count != null && count > 0) {
                    continue;
                }
                BagFileDO bagFile = new BagFileDO();
                bagFile.setRawDataId(rawData.getId());
                bagFile.setSeqIndex(i);
                bagFile.setFileName(fileName);
                bagFile.setFileUri(StoragePathUtil.join(rawData.getStoragePath(), path));
                if (file.getStarting_time() != null && file.getStarting_time().getNanoseconds_since_epoch() != null) {
                    bagFile.setStartTime(nanosToLocalDateTime(file.getStarting_time().getNanoseconds_since_epoch()));
                }
                if (file.getStarting_time() != null && file.getStarting_time().getNanoseconds_since_epoch() != null
                        && file.getDuration() != null && file.getDuration().getNanoseconds() != null) {
                    bagFile.setEndTime(nanosToLocalDateTime(
                            file.getStarting_time().getNanoseconds_since_epoch() + file.getDuration().getNanoseconds()));
                }
                // 判断 BOS 上文件是否存在，不存在则标记为上传中
                String fileUri = bagFile.getFileUri();
                boolean exists = false;
                try {
                    exists = bosUtil.getClient().doesObjectExist(
                            bosUtil.getBucketName(fileUri), bosUtil.getPathNoBucket(fileUri));
                } catch (Exception e) {
                    log.error("[saveBagFilesFromYaml][rawDataId={}, fileName={} ,判断分片数据是否上传异常,Exception:{}]", rawData.getId(), fileName, e.getMessage(),e);
                }
                //todo 若没上传需要有时机进行状态变更 后续再修改状态变更 现在先写死
                bagFile.setUploadStatus( "SUCCESS");
                bagFile.setCreator("bos-event");
                bagFile.setUpdater("bos-event");
                bagFileMapper.insert(bagFile);
                insertCount++;
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                log.error("[saveBagFilesFromYaml][rawDataId={}, fileName={} 获取锁被中断]", rawData.getId(), fileName, e);
            } finally {
                if (locked && lock.isHeldByCurrentThread()) {
                    lock.unlock();
                }
            }
        }
        if (insertCount > 0) {
            log.info("[saveBagFilesFromYaml][rawDataId={}, 新增{}条bag_file记录]", rawData.getId(), insertCount);
        }
    }

    /**
     * 仅插入当前事件通知的 ebag 文件对应的 bag_file 记录（已存在则跳过）
     */
    private void saveBagFilesFromEbag(String bucket, String ebagKey, RawDataDO rawData) {
        log.info("[saveBagFilesFromEbag][开始处理, rawDataId={}, bucket={}, ebagKey={}]",
                rawData == null ? null : rawData.getId(), bucket, ebagKey);
        if (StrUtil.isBlank(bucket) || StrUtil.isBlank(ebagKey) || rawData == null || rawData.getId() == null) {
            log.warn("[saveBagFilesFromEbag][参数不完整，跳过, bucket={}, ebagKey={}, rawDataId={}]",
                    bucket, ebagKey, rawData == null ? null : rawData.getId());
            return;
        }
        String fileName = ebagKey.substring(ebagKey.lastIndexOf('/') + 1);
        // 对单个文件加锁，锁内双重检查防止并发重复插入
        RLock lock = redissonClient.getLock(RedisKeyConstants.LOCK_BAG_FILE_PREFIX + rawData.getId() + ":" + fileName);
        boolean locked = false;
        try {
            locked = lock.tryLock(BAG_FILE_LOCK_WAIT_SECONDS, BAG_FILE_LOCK_LEASE_SECONDS, TimeUnit.SECONDS);
            if (!locked) {
                log.warn("[saveBagFilesFromEbag][rawDataId={}, fileName={} 获取锁失败，跳过]", rawData.getId(), fileName);
                return;
            }
            // 锁内再次检查
            Long count = bagFileMapper.selectCount(
                    new LambdaQueryWrapper<BagFileDO>()
                            .eq(BagFileDO::getRawDataId, rawData.getId())
                            .eq(BagFileDO::getFileName, fileName));
            if (count != null && count > 0) {
                return;
            }
            BagFileDO bagFile = new BagFileDO();
            bagFile.setRawDataId(rawData.getId());
            bagFile.setSeqIndex(extractSeqIndex(fileName));
            bagFile.setFileName(fileName);
            bagFile.setFileUri(bosUtil.buildStoragePath(bucket, ebagKey));
            LocalDateTime[] timeRange = parseEbagFileTimeRange(fileName);
            if (timeRange != null) {
                bagFile.setStartTime(timeRange[0]);
                bagFile.setEndTime(timeRange[1]);
            }
            bagFile.setUploadStatus("SUCCESS");
            bagFile.setCreator("bos-event");
            bagFile.setUpdater("bos-event");
            bagFileMapper.insert(bagFile);
            log.info("[saveBagFilesFromEbag][rawDataId={}, 新增1条bag_file记录, fileName={}]", rawData.getId(), fileName);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            log.error("[saveBagFilesFromEbag][rawDataId={}, fileName={} 获取锁被中断]", rawData.getId(), fileName, e);
        } finally {
            if (locked && lock.isHeldByCurrentThread()) {
                lock.unlock();
            }
        }
    }

    /**
     * 并发场景下 createRawData 可能因锁竞争返回 null（前一个事务尚未提交），
     * 此时按 storagePath 等待重试查询，确保后续 bag_file 插入能拿到 rawDataId。
     */
    private RawDataDO ensureRawDataExists(RawDataDO rawData, String storagePath) {
        if (rawData != null && rawData.getId() != null) {
            return rawData;
        }
        for (int i = 0; i < RAW_DATA_QUERY_RETRY_TIMES; i++) {
            try {
                Thread.sleep(RAW_DATA_QUERY_RETRY_INTERVAL_MS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                log.warn("[ensureRawDataExists][等待被中断, storagePath={}]", storagePath);
                return rawData;
            }
            RawDataDO exists = rawDataService.getByStoragePath(storagePath);
            if (exists != null && exists.getId() != null) {
                log.info("[ensureRawDataExists][重试查询成功, storagePath={}, rawDataId={}, retry={}]",
                        storagePath, exists.getId(), i + 1);
                return exists;
            }
        }
        log.error("[ensureRawDataExists][重试{}次仍未查询到rawData, storagePath={}]",
                RAW_DATA_QUERY_RETRY_TIMES, storagePath);
        return rawData;
    }

    private static LocalDateTime nanosToLocalDateTime(Long nanos) {
        if (nanos == null) {
            return null;
        }
        long seconds = nanos / 1_000_000_000L;
        long nanoAdjustment = nanos % 1_000_000_000L;
        return LocalDateTime.ofInstant(Instant.ofEpochSecond(seconds, nanoAdjustment), ZoneId.systemDefault());
    }

    /**
     * 从 ebag 文件名中提取序列号，解析失败返回 0
     */
    private static Integer extractSeqIndex(String fileName) {
        Matcher matcher = SEQ_INDEX_PATTERN.matcher(fileName);
        if (matcher.find()) {
            try {
                return Integer.parseInt(matcher.group(1));
            } catch (NumberFormatException e) {
                log.warn("[extractSeqIndex][序列号解析失败, fileName={}]", fileName);
            }
        }
        return null;
    }

    /**
     * 从 ebag 文件名解析起止时间，返回 [startTime, endTime]，解析失败返回 null
     */
    private LocalDateTime[] parseEbagFileTimeRange(String fileName) {
        Matcher matcher1 = TIME_PATTERN_1.matcher(fileName);
        if (matcher1.find()) {
            try {
                return new LocalDateTime[]{
                        LocalDateTime.parse(matcher1.group(1), FORMATTER_1),
                        LocalDateTime.parse(matcher1.group(2), FORMATTER_1)
                };
            } catch (Exception e) {
                log.warn("[parseEbagFileTimeRange][解析时间(格式1)失败, fileName={}]", fileName, e);
            }
        }
        Matcher matcher2 = TIME_PATTERN_2.matcher(fileName);
        if (matcher2.find()) {
            try {
                return new LocalDateTime[]{
                        LocalDateTime.parse(matcher2.group(1), FORMATTER_2),
                        LocalDateTime.parse(matcher2.group(2), FORMATTER_2)
                };
            } catch (Exception e) {
                log.warn("[parseEbagFileTimeRange][解析时间(格式2)失败, fileName={}]", fileName, e);
            }
        }
        Matcher matcher3 = TIME_PATTERN_3.matcher(fileName);
        if (matcher3.find()) {
            try {
                return new LocalDateTime[]{
                        LocalDateTime.parse(matcher3.group(1), FORMATTER_3),
                        LocalDateTime.parse(matcher3.group(2), FORMATTER_3)
                };
            } catch (Exception e) {
                log.warn("[parseEbagFileTimeRange][解析时间(格式3)失败, fileName={}]", fileName, e);
            }
        }
        return null;
    }

    /**
     * copyObject 事件下，根据录制名称+设备类型查询旧 rawdata 记录，
     * 若旧记录对应的存储目录下已不存在对应类型的数据文件（bag判断yaml，ebag判断ebag），
     * 则删除该脏记录，避免后续正常插表冲突。
     *
     * @param recordingName 录制名称
     * @param device        设备类型
     * @param dataType      数据类型：bag/ebag
     * @param storagePath   当前事件对应的存储路径
     * @param eventType     事件类型
     */
    private void cleanupStaleRecordForCopy(String recordingName, String device, String dataType,
                                           String storagePath, String eventType) {
        log.info("[cleanupStaleRecordForCopy][开始处理, recordingName={}, device={}, dataType={}, storagePath={}, eventType={}]",
                recordingName, device, dataType, storagePath, eventType);
        //大文件移动时并没有上报copyObject事件
//        if (!BOS_COPY_EVENT.equalsIgnoreCase(eventType)) {
//            return;
//        }
        if (StrUtil.isBlank(recordingName) || StrUtil.isBlank(device)) {
            log.warn("[cleanupStaleRecordForCopy][recordingName 或 device 为空，跳过, recordingName={}, device={}]",
                    recordingName, device);
            return;
        }
        // 根据数据类型确定需要检查的文件后缀：bag 类型判断 yaml，ebag 类型判断 ebag
        String fileSuffix = null;
        if ("ebag".equalsIgnoreCase(dataType)) {
            fileSuffix = ".ebag";
        } else if ("bag".equalsIgnoreCase(dataType)) {
            fileSuffix = ".yaml";
        }
        if (StringUtils.isEmpty(fileSuffix)) {
            return;
        }
        try {
            RawDataDO exists = rawDataService.getByRecordingNameAndDevice(recordingName, device);
            if (exists == null) {
                return;
            }
            String oldStoragePath = exists.getStoragePath();
            if (StrUtil.isBlank(oldStoragePath)) {
                log.info("[cleanupStaleRecordForCopy][recordingName={}, device={}] 旧记录存储路径为空，跳过",
                        recordingName, device);
                return;
            }
            // 旧路径与当前路径相同，无需清理
            if (oldStoragePath.equals(storagePath)) {
                log.info("[cleanupStaleRecordForCopy][recordingName={}, device={}, storagePath={}] 旧路径与当前路径相同，跳过",
                        recordingName, device, oldStoragePath);
                return;
            }
            boolean hasFile = bosUtil.existsOtherDirectoryFileBySuffix(oldStoragePath, fileSuffix, null);
            if (hasFile) {
                log.info("[cleanupStaleRecordForCopy][recordingName={}, device={}, oldStoragePath={}] 旧路径仍存在{}文件，保留记录",
                        recordingName, device, oldStoragePath, fileSuffix);
                return;
            }
            rawDataService.deleteRawDataByStoragePath(oldStoragePath);
            log.info("[cleanupStaleRecordForCopy][recordingName={}, device={}, oldStoragePath={}] 旧路径已无{}文件，删除旧记录",
                    recordingName, device, oldStoragePath, fileSuffix);
        } catch (Exception e) {
            log.warn("[cleanupStaleRecordForCopy][recordingName={}, device={}] 清理旧记录异常: {}",
                    recordingName, device, e.getMessage(), e);
        }
    }

    private void handleYamlDelete(BosEventVO event, BosEventContentVO content) {
        String storagePath = bosUtil.buildParentStoragePath(content.getBucket(), content.getObject());
        log.info("[handleYamlDelete][eventId={}, object={}, storagePath={}] yaml 删除事件，准备删除 raw_data",
                event.getEventId(), content.getObject(), storagePath);
        rawDataService.deleteRawDataByStoragePath(storagePath);
    }

    private void handleEbagDelete(BosEventVO event, BosEventContentVO content) {
        String storagePath = bosUtil.buildParentStoragePath(content.getBucket(), content.getObject());
        String deletedKey = content.getObject();

        // 检查目录下是否还存在其他 ebag 文件（排除刚被删除的），找到即返回，不列举全部
        boolean hasOtherEbag = bosUtil.existsOtherDirectoryFileBySuffix(storagePath, ".ebag", deletedKey);
        if (hasOtherEbag) {
            log.info("[handleEbagDelete][eventId={}, storagePath={}] 目录仍有其他 ebag 文件，保留记录",
                    event.getEventId(), storagePath);
            return;
        }

        log.info("[handleEbagDelete][eventId={}, storagePath={}] 目录已无 ebag 文件，删除 raw_data",
                event.getEventId(), storagePath);
        rawDataService.deleteRawDataByStoragePath(storagePath);
    }

    private byte[] downloadObject(BosEventContentVO content) {
        BosClient client = bosUtil.getClient();
        try {
            BosObject bosObject = client.getObject(new GetObjectRequest(content.getBucket(), content.getObject()));
            try (InputStream inputStream = bosObject.getObjectContent();
                 ByteArrayOutputStream outputStream = new ByteArrayOutputStream()) {
                inputStream.transferTo(outputStream);
                return outputStream.toByteArray();
            }
        } catch (Exception ex) {
            log.error("[downloadObject][bucket={}, object={}] 下载失败", content.getBucket(), content.getObject(), ex);
            throw ServiceExceptionUtil.exception(ErrorCodeConstants.BOS_FILE_DOWNLOAD_FAILED);
        }
    }

    /**
     * ebag文件名格式示例：
     * 1. E2521_2288_Master_Pavaro_0_2026-07-15-17:38:49_2026-07-15-17:39:49.ebag
     * 2. E2521_2288_Master_Pavaro_0_20260715173849_20260715173949.ebag
     * 3. E2521_2288_Master_Pavaro_100_2026-07-15-15_42_08_2026-07-15-15_43_08.ebag
     * 解析所有ebag文件的时间范围，设置最小开始时间、最大结束时间和总时长
     */
    private void parseEbagTimeRange(List<String> ebagFiles, RawDataDO rawData) {
        if (ebagFiles == null || ebagFiles.isEmpty()) {
            return;
        }
        LocalDateTime minStartTime = null;
        LocalDateTime maxEndTime = null;

        for (String ebagKey : ebagFiles) {
            String fileName = ebagKey.substring(ebagKey.lastIndexOf('/') + 1);
            LocalDateTime startTime = null;
            LocalDateTime endTime = null;

            // 先尝试匹配格式1
            Matcher matcher1 = TIME_PATTERN_1.matcher(fileName);
            if (matcher1.find()) {
                try {
                    startTime = LocalDateTime.parse(matcher1.group(1), FORMATTER_1);
                    endTime = LocalDateTime.parse(matcher1.group(2), FORMATTER_1);
                } catch (Exception e) {
                    log.warn("[parseEbagTimeRange][解析ebag文件时间(格式1)失败，fileName={}]", fileName, e);
                }
            } else {
                // 尝试匹配格式2
                Matcher matcher2 = TIME_PATTERN_2.matcher(fileName);
                if (matcher2.find()) {
                    try {
                        startTime = LocalDateTime.parse(matcher2.group(1), FORMATTER_2);
                        endTime = LocalDateTime.parse(matcher2.group(2), FORMATTER_2);
                    } catch (Exception e) {
                        log.warn("[parseEbagTimeRange][解析ebag文件时间(格式2)失败，fileName={}]", fileName, e);
                    }
                } else {
                    // 尝试匹配格式3
                    Matcher matcher3 = TIME_PATTERN_3.matcher(fileName);
                    if (matcher3.find()) {
                        try {
                            startTime = LocalDateTime.parse(matcher3.group(1), FORMATTER_3);
                            endTime = LocalDateTime.parse(matcher3.group(2), FORMATTER_3);
                        } catch (Exception e) {
                            log.warn("[parseEbagTimeRange][解析ebag文件时间(格式3)失败，fileName={}]", fileName, e);
                        }
                    }
                }
            }

            if (startTime != null && endTime != null) {
                // 更新最小开始时间
                if (minStartTime == null || startTime.isBefore(minStartTime)) {
                    minStartTime = startTime;
                }
                // 更新最大结束时间
                if (maxEndTime == null || endTime.isAfter(maxEndTime)) {
                    maxEndTime = endTime;
                }
            }
        }

        if (minStartTime != null && maxEndTime != null) {
            rawData.setStartTime(minStartTime);
            rawData.setEndTime(maxEndTime);
            // 转换为纳秒级时间戳
            long startNs = minStartTime.atZone(java.time.ZoneId.systemDefault()).toInstant().getEpochSecond() * 1_000_000_000L
                    + minStartTime.atZone(java.time.ZoneId.systemDefault()).toInstant().getNano();
            long endNs = maxEndTime.atZone(java.time.ZoneId.systemDefault()).toInstant().getEpochSecond() * 1_000_000_000L
                    + maxEndTime.atZone(java.time.ZoneId.systemDefault()).toInstant().getNano();
            rawData.setStartTimestampNs(startNs);
            rawData.setEndTimestampNs(endNs);
            // 计算时长（秒）
            long durationSec = java.time.Duration.between(minStartTime, maxEndTime).getSeconds();
            rawData.setDurationSec((int) durationSec);
            // 设置采集日期，格式yyyyMMdd
            rawData.setCollectDate(minStartTime.format(DateTimeFormatter.ofPattern("yyyyMMdd")));
        }
    }

}
