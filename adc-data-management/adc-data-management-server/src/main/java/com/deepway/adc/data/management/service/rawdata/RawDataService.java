package com.deepway.adc.data.management.service.rawdata;

import com.deepway.adc.data.management.controller.admin.rawdata.vo.RawDataPageReqVO;
import com.deepway.adc.data.management.controller.admin.rawdata.vo.RawDataRespVO;
import com.deepway.adc.data.management.dal.dataobject.rawdata.RawDataDO;
import com.deepway.adc.framework.common.pojo.PageResult;

/**
 * 原始数据 Service
 */
public interface RawDataService {

    RawDataDO createRawData(RawDataDO rawData);

    /**
     * 根据存储目录路径查询原始数据记录
     *
     * @param storagePath 存储路径
     * @return 原始数据记录，不存在返回 null
     */
    RawDataDO getByStoragePath(String storagePath);

    /**
     * 根据录制名称和设备类型查询原始数据记录
     *
     * @param recordingName 录制名称
     * @param device        设备类型 master/slave
     * @return 原始数据记录，不存在返回 null
     */
    RawDataDO getByRecordingNameAndDevice(String recordingName, String device);

    /**
     * 根据存储目录路径删除原始数据记录（逻辑删除）
     *
     * @param storagePath 录制目录的 BOS 路径
     * @return 是否删除了记录（true=删除成功，false=记录不存在）
     */
    boolean deleteRawDataByStoragePath(String storagePath);

    /**
     * 根据 storagePath 更新原始数据总大小（字节）
     *
     * @param storagePath 存储路径
     * @param totalSize   总大小
     * @return 更新行数
     */
    int updateTotalSizeByStoragePath(String storagePath, Long totalSize);

    /**
     * 分页查询原始数据
     *
     * @param reqVO 分页查询参数
     * @return 分页结果
     */
    PageResult<RawDataRespVO> getRawDataPage(RawDataPageReqVO reqVO);

}
