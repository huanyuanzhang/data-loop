package com.deepway.adc.data.management.service.history;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.deepway.adc.data.management.dal.dataobject.history.DwdPingcodeBosMapHiDO;
import com.deepway.adc.data.management.dal.mysql.history.DwdPingcodeBosMapHiMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.util.List;

/**
 * PingCode BOS映射 Service 实现
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class DwdPingcodeBosMapHiServiceImpl implements DwdPingcodeBosMapHiService {

    private final DwdPingcodeBosMapHiMapper dwdPingcodeBosMapHiMapper;

    @Override
    public IPage<DwdPingcodeBosMapHiDO> getFilePathNotNullPage(int pageNo, int pageSize) {
        return dwdPingcodeBosMapHiMapper.selectByFilePathIsNotNullPage(pageNo, pageSize);
    }

    @Override
    public IPage<DwdPingcodeBosMapHiDO> getFilePathNotNullAndUpdatedAtGePage(
            int pageNo, int pageSize, LocalDateTime updatedAtStart) {
        return dwdPingcodeBosMapHiMapper.selectByFilePathNotNullAndUpdatedAtGePage(pageNo, pageSize, updatedAtStart);
    }

}
