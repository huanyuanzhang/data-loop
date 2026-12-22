package com.deepway.adc.data.management.service.rawdata;

import cn.hutool.core.util.StrUtil;
import com.deepway.adc.data.management.controller.admin.rawdata.vo.RawDataPageReqVO;
import com.deepway.adc.data.management.controller.admin.rawdata.vo.RawDataRespVO;
import com.deepway.adc.data.management.convert.RawDataConvert;
import com.deepway.adc.data.management.dal.dataobject.rawdata.RawDataDO;
import com.deepway.adc.data.management.dal.mysql.rawdata.RawDataMapper;
import com.deepway.adc.data.management.dal.redis.RedisKeyConstants;
import com.deepway.adc.data.management.enums.dict.DictTypeEnum;
import com.deepway.adc.data.management.enums.rawdata.DeviceTypeEnum;
import com.deepway.adc.data.management.enums.slice.SliceDataTypeEnum;
import com.deepway.adc.data.management.mq.message.RawDataCreatedMessage;
import com.deepway.adc.data.management.mq.producer.DataLakeEventProducer;
import com.deepway.adc.data.management.util.BosUtil;
import com.deepway.adc.framework.common.biz.system.dict.DictDataCommonApi;
import com.deepway.adc.framework.common.biz.system.dict.dto.DictDataRespDTO;
import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.common.pojo.PageResult;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;

/**
 * 原始数据 Service 实现
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class RawDataServiceImpl implements RawDataService {

    private static final String LOG_PREFIX = "[RawDataServiceImpl#";

    private static final long LOCK_WAIT_SECONDS = 0;
    private static final long LOCK_LEASE_SECONDS = 30;
    private static final long UPDATE_LOCK_LEASE_SECONDS = 10;

    private final RawDataMapper rawDataMapper;
    private final DataLakeEventProducer dataLakeEventProducer;
    private final RedissonClient redissonClient;
    private final BosUtil bosUtil;
    private final DictDataCommonApi dictDataApi;

    @Override
    public RawDataDO createRawData(RawDataDO rawData) {
        String storagePath = BosUtil.normalizePrefix(rawData.getStoragePath());
        rawData.setStoragePath(storagePath);
        RLock lock = redissonClient.getLock(RedisKeyConstants.LOCK_RAW_DATA_STORAGE_PATH_PREFIX + storagePath);
        boolean locked = false;
        try {
            locked = lock.tryLock(LOCK_WAIT_SECONDS, LOCK_LEASE_SECONDS, TimeUnit.SECONDS);
            if (!locked) {
                log.warn("{}createRawData][获取分布式锁超时 storagePath={}]", LOG_PREFIX, storagePath);
                return rawDataMapper.selectByStoragePath(storagePath);
            }
            RawDataDO exists = rawDataMapper.selectByStoragePath(storagePath);
            if (exists != null) {
                log.info("{}createRawData][记录已存在，跳过 storagePath={}, existsId={}]", LOG_PREFIX, storagePath, exists.getId());
                //存在时则进行更新
                if (SliceDataTypeEnum.EBAG.getDataType().equals(rawData.getDataType())) {
                    exists.setStartTime(rawData.getStartTime());
                    exists.setEndTime(rawData.getEndTime());
                    exists.setDurationSec(rawData.getDurationSec());
                    exists.setEndTimestampNs(rawData.getEndTimestampNs());
                    exists.setFileCount(rawData.getFileCount());
                    exists.setStartTimestampNs(rawData.getStartTimestampNs());
                    exists.setTotalSize(rawData.getTotalSize());
                    exists.setUpdateTime(LocalDateTime.now());
                    rawDataMapper.updateById(exists);
//                    dataLakeEventProducer.sendRawDataCreated(buildCreatedMessage(rawData));
                }
                return exists;
            }
            rawData.setCreateTime(LocalDateTime.now());
            rawDataMapper.insert(rawData);
//            dataLakeEventProducer.sendRawDataCreated(buildCreatedMessage(rawData));
            return rawData;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            log.error("{}createRawData][获取锁被中断 storagePath={}]", LOG_PREFIX, storagePath, e);
            return rawDataMapper.selectByStoragePath(storagePath);
        } finally {
            if (locked && lock.isHeldByCurrentThread()) {
                lock.unlock();
            }
        }
    }

    @Override
    public RawDataDO getByStoragePath(String storagePath) {
        if (StrUtil.isBlank(storagePath)) {
            return null;
        }
        return rawDataMapper.selectByStoragePath(storagePath);
    }

    @Override
    public RawDataDO getByRecordingNameAndDevice(String recordingName, String device) {
        if (StrUtil.isBlank(recordingName) || StrUtil.isBlank(device)) {
            return null;
        }
        return rawDataMapper.selectByRecordingNameAndDevice(recordingName, device);
    }

    @Override
    public int updateTotalSizeByStoragePath(String storagePath, Long totalSize) {
        storagePath = BosUtil.normalizePrefix(storagePath);
        RLock lock = redissonClient.getLock(RedisKeyConstants.LOCK_RAW_DATA_STORAGE_PATH_PREFIX + storagePath);
        boolean locked = false;
        try {
            locked = lock.tryLock(LOCK_WAIT_SECONDS, UPDATE_LOCK_LEASE_SECONDS, TimeUnit.SECONDS);
            if (!locked) {
                log.warn("{}updateTotalSizeByStoragePath][获取分布式锁超时 storagePath={}]", LOG_PREFIX, storagePath);
                return 0;
            }
            RawDataDO exists = rawDataMapper.selectByStoragePath(storagePath);
            if (exists == null) {
                log.warn("{}updateTotalSizeByStoragePath][记录不存在 storagePath={}]", LOG_PREFIX, storagePath);
                return 0;
            }
            RawDataDO rawDataDO = new RawDataDO();
            rawDataDO.setTotalSize(totalSize);
            rawDataDO.setId(exists.getId());
            int updated = rawDataMapper.updateById(rawDataDO);
            log.info("{}updateTotalSizeByStoragePath][更新大小成功 storagePath={}, rawDataId={}, totalSize={}]",
                    LOG_PREFIX, storagePath, exists.getId(), totalSize);
            return updated;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            log.error("{}updateTotalSizeByStoragePath][获取锁被中断 storagePath={}]", LOG_PREFIX, storagePath, e);
            return 0;
        } finally {
            if (locked && lock.isHeldByCurrentThread()) {
                lock.unlock();
            }
        }
    }

    @Override
    public boolean deleteRawDataByStoragePath(String storagePath) {
        if (StrUtil.isBlank(storagePath)) {
            return false;
        }
        storagePath = BosUtil.normalizePrefix(storagePath);
        RLock lock = redissonClient.getLock(RedisKeyConstants.LOCK_RAW_DATA_STORAGE_PATH_PREFIX + storagePath);
        boolean locked = false;
        try {
            locked = lock.tryLock(LOCK_WAIT_SECONDS, LOCK_LEASE_SECONDS, TimeUnit.SECONDS);
            if (!locked) {
                log.warn("[deleteRawDataByStoragePath][storagePath={} 获取分布式锁超时，跳过]", storagePath);
                return false;
            }
            RawDataDO exists = rawDataMapper.selectByStoragePath(storagePath);
            if (exists == null) {
                log.info("[deleteRawDataByStoragePath][storagePath={} 记录不存在，跳过]", storagePath);
                return false;
            }
            rawDataMapper.deleteById(exists.getId());
            log.info("[deleteRawDataByStoragePath][storagePath={}, id={}] 删除成功", storagePath, exists.getId());
            return true;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            log.error("[deleteRawDataByStoragePath][storagePath={} 获取锁被中断]", storagePath, e);
            return false;
        } finally {
            if (locked && lock.isHeldByCurrentThread()) {
                lock.unlock();
            }
        }
    }

    @Override
    public PageResult<RawDataRespVO> getRawDataPage(RawDataPageReqVO reqVO) {
        PageResult<RawDataDO> pageResult = rawDataMapper.selectPage(reqVO);
        List<RawDataRespVO> respVOList = RawDataConvert.INSTANCE.convertList(pageResult.getList());
        // 填充扩展字段（状态字典、下载地址）
        fillExtraFields(respVOList);
        return new PageResult<>(respVOList, pageResult.getTotal());
    }

    /**
     * 填充扩展字段：状态字典文本、下载地址
     */
    private void fillExtraFields(List<RawDataRespVO> respVOList) {
        // 获取数据状态字典
        Map<String, String> statusDictMap = Collections.emptyMap();
        CommonResult<List<DictDataRespDTO>> statusResult = dictDataApi.getDictDataList(DictTypeEnum.RAW_DATA_STATUS.getDictType());
        if (statusResult != null && statusResult.isSuccess() && statusResult.getData() != null) {
            statusDictMap = statusResult.getData().stream()
                    .collect(Collectors.toMap(DictDataRespDTO::getValue, DictDataRespDTO::getLabel, (v1, v2) -> v1));
        }

        // 获取上传状态字典
        Map<String, String> uploadStatusDictMap = Collections.emptyMap();
        CommonResult<List<DictDataRespDTO>> uploadStatusResult = dictDataApi.getDictDataList(DictTypeEnum.RAW_DATA_UPLOAD_STATUS.getDictType());
        if (uploadStatusResult != null && uploadStatusResult.isSuccess() && uploadStatusResult.getData() != null) {
            uploadStatusDictMap = uploadStatusResult.getData().stream()
                    .collect(Collectors.toMap(DictDataRespDTO::getValue, DictDataRespDTO::getLabel, (v1, v2) -> v1));
        }

        for (RawDataRespVO respVO : respVOList) {
            // 填充状态字典
            respVO.setStatusDict(statusDictMap.get(respVO.getStatus()));
            respVO.setUploadStatusDict(uploadStatusDictMap.get(respVO.getUploadStatus()));
            // 填充下载地址
            if (respVO.getStoragePath() != null && respVO.getStoragePath().startsWith("bos:/")) {
                // 原始数据storagePath是目录，列出目录下所有文件生成下载链接，排除yaml元数据文件，使用默认过期时间
                respVO.setDownloadUrlList(bosUtil.generatePresignedDownloadUrlsForDir(respVO.getStoragePath(), bosUtil.getDefaultExpireSeconds()));
            }
        }
    }

    private static RawDataCreatedMessage buildCreatedMessage(RawDataDO rawData) {
        RawDataCreatedMessage message = new RawDataCreatedMessage();
        message.setRawDataId(rawData.getId());
        message.setRawDataNo(rawData.getRawDataNo());
        message.setRecordingName(rawData.getRecordingName());
        message.setDevice(rawData.getDevice());
        message.setCollectRecordId(rawData.getCollectRecordId());
        message.setCollectDate(rawData.getCollectDate());
        message.setStoragePath(rawData.getStoragePath());
        message.setMetadataPath(rawData.getMetadataPath());
        message.setFileCount(rawData.getFileCount());
        message.setTotalSize(rawData.getTotalSize());
        message.setUploadStatus(rawData.getUploadStatus());
        message.setUploadStartTime(rawData.getUploadStartTime());
        message.setUploadEndTime(rawData.getUploadEndTime());
        message.setMetadataJson(rawData.getMetadataJson());
        message.setStartTimestampNs(rawData.getStartTimestampNs());
        message.setEndTimestampNs(rawData.getEndTimestampNs());
        message.setStartTime(toEpochMilli(rawData.getStartTime()));
        message.setEndTime(toEpochMilli(rawData.getEndTime()));
        message.setDurationSec(rawData.getDurationSec());
        message.setStatus(rawData.getStatus());
        message.setDataSource(rawData.getDataSource());
        message.setTenantId(rawData.getTenantId());
        message.setCreator(rawData.getCreator());
        message.setCreateTime(rawData.getCreateTime());
        message.setUpdater(rawData.getUpdater());
        message.setUpdateTime(rawData.getUpdateTime());
        return message;
    }

    private static Long toEpochMilli(LocalDateTime dateTime) {
        if (dateTime == null) {
            return null;
        }
        return dateTime.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli();
    }

}
