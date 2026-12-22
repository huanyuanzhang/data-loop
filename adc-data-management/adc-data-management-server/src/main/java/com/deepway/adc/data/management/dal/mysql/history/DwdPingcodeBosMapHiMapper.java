package com.deepway.adc.data.management.dal.mysql.history;

import cn.hutool.core.util.ObjectUtil;
import com.baomidou.dynamic.datasource.annotation.DS;
import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.deepway.adc.data.management.dal.dataobject.history.DwdPingcodeBosMapHiDO;
import com.deepway.adc.framework.mybatis.core.mapper.BaseMapperX;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import org.apache.ibatis.annotations.Mapper;

import java.util.List;
import java.time.LocalDateTime;

/**
 * PingCode BOS映射 Mapper
 */
@Mapper
@DS("biz_history_slice_dwd")
public interface DwdPingcodeBosMapHiMapper extends BaseMapperX<DwdPingcodeBosMapHiDO> {

    default List<DwdPingcodeBosMapHiDO> selectByFilePathIsNotNull() {
        return selectList(new LambdaQueryWrapperX<DwdPingcodeBosMapHiDO>()
                .isNotNull(DwdPingcodeBosMapHiDO::getFilePath)
                .ne(DwdPingcodeBosMapHiDO::getFilePath, ""));
    }

    default IPage<DwdPingcodeBosMapHiDO> selectByFilePathIsNotNullPage(int pageNo, int pageSize) {
        return selectPage(new Page<>(pageNo, pageSize),
                new LambdaQueryWrapperX<DwdPingcodeBosMapHiDO>()
                        .isNotNull(DwdPingcodeBosMapHiDO::getFilePath)
                        .ne(DwdPingcodeBosMapHiDO::getFilePath, "")
                        .like(DwdPingcodeBosMapHiDO::getFilePath, "%db3")
                        .orderByAsc(DwdPingcodeBosMapHiDO::getUpdatedAt)
                        .orderByAsc(DwdPingcodeBosMapHiDO::getWorkItemId));
    }

    default IPage<DwdPingcodeBosMapHiDO> selectByFilePathNotNullAndUpdatedAtGePage(
            int pageNo, int pageSize, LocalDateTime updatedAtStart) {
        return selectPage(new Page<>(pageNo, pageSize),
                new LambdaQueryWrapperX<DwdPingcodeBosMapHiDO>()
                        .isNotNull(DwdPingcodeBosMapHiDO::getFilePath)
                        .ne(DwdPingcodeBosMapHiDO::getFilePath, "")
                        .like(DwdPingcodeBosMapHiDO::getFilePath, "%db3")
                        .ge(ObjectUtil.isNotNull(updatedAtStart), DwdPingcodeBosMapHiDO::getUpdatedAt, updatedAtStart)
                        .orderByAsc(DwdPingcodeBosMapHiDO::getUpdatedAt)
                        .orderByAsc(DwdPingcodeBosMapHiDO::getWorkItemId));
    }

}
