package com.deepway.adc.data.management.service.history;

import com.deepway.adc.data.management.dal.dataobject.history.OdsBosSliceFullDiDO;

import java.util.List;

/**
 * BOS切片全量数据 Service
 */
public interface OdsBosSliceFullDiService {

    List<OdsBosSliceFullDiDO> getByFilePathAndFileFormats(String filePath, List<String> fileFormats);

}
