package com.deepway.adc.data.management.dal.dataobject.history;

import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * PingCode BOS映射 DO
 */
@TableName(value = "dwd_pingcode_bos_map_hi", autoResultMap = true)
@Data
public class DwdPingcodeBosMapHiDO {

    private LocalDateTime updatedAt;

    private String workItemId;

    private String pingcodeId;

    private String pingcodeTitle;

    private String vehicleIdStandard;

    private String wentifashengTs;

    private String fileName;

    private String filePath;

    private String strStartTime;

    private String strEndTime;

    private String vin;

}
