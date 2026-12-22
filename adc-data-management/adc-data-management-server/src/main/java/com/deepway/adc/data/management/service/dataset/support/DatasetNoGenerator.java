package com.deepway.adc.data.management.service.dataset.support;

import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetDO;
import org.springframework.stereotype.Component;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;

/**
 * 数据集编号生成器
 * 格式：DS-{dataset_type}-{usage_type}-[task_type-]{yyyyMMddHHmmss}
 */
@Component
public class DatasetNoGenerator {

    private static final DateTimeFormatter NO_TIME_FORMATTER = DateTimeFormatter.ofPattern("yyyyMMddHHmmss");

    public String generate(DatasetDO datasetDO) {
        StringBuilder sb = new StringBuilder("DS-")
                .append(datasetDO.getDatasetType())
                .append('-')
                .append(datasetDO.getUsageType());
        if (datasetDO.getTaskType() != null && !datasetDO.getTaskType().isEmpty()) {
            sb.append('-').append(datasetDO.getTaskType());
        }
        sb.append('-').append(LocalDateTime.now().format(NO_TIME_FORMATTER));
        return sb.toString();
    }

}
