package com.deepway.adc.data.management.service.history;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.deepway.adc.data.management.dal.dataobject.history.DwdPingcodeBosMapHiDO;

import java.time.LocalDateTime;
import java.util.List;

/**
 * PingCode BOS映射 Service
 */
public interface DwdPingcodeBosMapHiService {

    IPage<DwdPingcodeBosMapHiDO> getFilePathNotNullPage(int pageNo, int pageSize);

    /**
     * 分页获取 filePath 不为空且 updatedAt 大于等于指定时间的记录
     *
     * @param pageNo 页码
     * @param pageSize 每页大小
     * @param updatedAtStart 起始更新时间（含）
     * @return 分页结果
     */
    IPage<DwdPingcodeBosMapHiDO> getFilePathNotNullAndUpdatedAtGePage(
            int pageNo, int pageSize, LocalDateTime updatedAtStart);

}
