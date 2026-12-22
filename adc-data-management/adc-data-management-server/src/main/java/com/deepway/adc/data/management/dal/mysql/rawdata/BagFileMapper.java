package com.deepway.adc.data.management.dal.mysql.rawdata;

import com.deepway.adc.data.management.dal.dataobject.rawdata.BagFileDO;
import com.deepway.adc.data.management.util.StoragePathUtil;
import com.deepway.adc.framework.mybatis.core.mapper.BaseMapperX;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import org.apache.ibatis.annotations.Mapper;

import java.util.Collection;
import java.util.List;
import java.util.stream.Collectors;

/**
 * Bag 文件分片 Mapper
 */
@Mapper
public interface BagFileMapper extends BaseMapperX<BagFileDO> {

    default List<BagFileDO> selectByFileUris(Collection<String> fileUris) {
        // file_uri 入库被 StoragePathInterceptor 规范化，比对前需按同一口径转换
        List<String> normalized = fileUris.stream()
                .map(StoragePathUtil::normalize)
                .collect(Collectors.toList());
        return selectList(new LambdaQueryWrapperX<BagFileDO>()
                .in(BagFileDO::getFileUri, normalized));
    }

    default List<BagFileDO> selectByFileNames(Collection<String> fileNames) {
        return selectList(new LambdaQueryWrapperX<BagFileDO>()
                .in(BagFileDO::getFileName, fileNames));
    }

}
