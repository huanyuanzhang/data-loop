package com.deepway.adc.data.management.service.history;

import com.deepway.adc.data.management.dal.dataobject.history.OdsBosSliceFullDiDO;
import com.deepway.adc.data.management.dal.mysql.history.OdsBosSliceFullDiMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.util.List;

/**
 * BOS切片全量数据 Service 实现
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class OdsBosSliceFullDiServiceImpl implements OdsBosSliceFullDiService {

    private final OdsBosSliceFullDiMapper odsBosSliceFullDiMapper;

    @Override
    public List<OdsBosSliceFullDiDO> getByFilePathAndFileFormats(String filePath, List<String> fileFormats) {
        return odsBosSliceFullDiMapper.selectByFilePathAndFileFormat(filePath, fileFormats);
    }

}
