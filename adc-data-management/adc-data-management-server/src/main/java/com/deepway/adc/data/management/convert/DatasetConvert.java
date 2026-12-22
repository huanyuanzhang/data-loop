package com.deepway.adc.data.management.convert;

import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetCreateReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetItemRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetLineageRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetVersionRespVO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetDO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetItemDO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetLineageDO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetVersionDO;
import org.mapstruct.Mapper;
import org.mapstruct.factory.Mappers;

import java.util.List;

/**
 * 数据集 Convert
 */
@Mapper
public interface DatasetConvert {

    DatasetConvert INSTANCE = Mappers.getMapper(DatasetConvert.class);

    DatasetRespVO convert(DatasetDO bean);

    List<DatasetRespVO> convertList(List<DatasetDO> list);

    DatasetDO convert(DatasetCreateReqVO reqVO);

    DatasetVersionRespVO convertVersion(DatasetVersionDO bean);

    List<DatasetVersionRespVO> convertVersionList(List<DatasetVersionDO> list);

    DatasetItemRespVO convertItem(DatasetItemDO bean);

    List<DatasetItemRespVO> convertItemList(List<DatasetItemDO> list);

    DatasetLineageRespVO convertLineage(DatasetLineageDO bean);

    List<DatasetLineageRespVO> convertLineageList(List<DatasetLineageDO> list);
}
