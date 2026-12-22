package com.deepway.adc.data.management.dal.mysql.history;

import com.baomidou.dynamic.datasource.annotation.DS;
import com.deepway.adc.data.management.dal.dataobject.history.OdsBosSliceFullDiDO;
import com.deepway.adc.framework.mybatis.core.mapper.BaseMapperX;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import org.apache.ibatis.annotations.Mapper;

import java.util.List;

/**
 * BOS切片全量数据 Mapper
 */
@Mapper
@DS("biz_history_slice_ods")
public interface OdsBosSliceFullDiMapper extends BaseMapperX<OdsBosSliceFullDiDO> {

    default List<OdsBosSliceFullDiDO> selectByFilePathAndFileFormat(String filePath, List<String> fileFormats) {
        return selectList(new LambdaQueryWrapperX<OdsBosSliceFullDiDO>()
                .eq(OdsBosSliceFullDiDO::getFilePath, filePath)
                .in(OdsBosSliceFullDiDO::getFileFormat, fileFormats));
    }

}
