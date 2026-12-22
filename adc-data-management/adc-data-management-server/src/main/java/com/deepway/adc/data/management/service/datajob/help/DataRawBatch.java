package com.deepway.adc.data.management.service.datajob.help;

import com.deepway.adc.data.management.service.datajob.entity.DataRawIndexDO;
import lombok.Data;

import java.util.Date;
import java.util.List;

/**
 * 源数据分布批次
 */
@Data
public class DataRawBatch {

    /** 数据类型 (Cloud/EDGE) */
    private String locationType;
    /** agentId */
    private String locationAgent;
    /** 位置编码 */
    private String location;
    private Date rawStartTime;
    private Date rawEndTime;
    private List<DataRawIndexDO> dataRawIndexDOS;
}
