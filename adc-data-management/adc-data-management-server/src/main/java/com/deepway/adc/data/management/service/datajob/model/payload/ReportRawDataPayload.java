package com.deepway.adc.data.management.service.datajob.model.payload;

import com.fasterxml.jackson.annotation.JsonFormat;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDate;
import java.util.Date;
import java.util.List;

/**
 * 原始数据上报 payload（Agent → 云端）
 */
@NoArgsConstructor
@AllArgsConstructor
@Data
public class ReportRawDataPayload implements Payload {

    private Date startTime;

    private Date endTime;

    /**
     * 数据路径
     */
    private String dataPath;

    /**
     * 磁盘挂载路径
     */
    private String diskMountPath;

    /**
     * 磁盘状态 (online、offline)
     */
    private String diskStatus;

    /**
     * 上报类型 (full 全量、incr 增量)
     */
    private String reportType;

    /**
     * 数据天 20260801
     */
    @JsonFormat(pattern = "yyyyMMdd")
    private LocalDate dataDay;

    /**
     * 车标识 VIN
     */
    private String carId;

    /**
     * 车标识类型 (VIN、NAME)
     */
    private String carIdType;

    /**
     * 原始数据列表
     */
    private List<RawDataItem> rawDatas;

    @NoArgsConstructor
    @AllArgsConstructor
    @Data
    public static class RawDataItem {

        private Date startTime;

        private Date endTime;

        /**
         * 数据类型 (BAG、VIDEO、LOG)
         */
        private String dataType;

        private Long dataSize;

        private String dataSoftVersion;

        private String dataName;

        private String dataExt;

        private String dataMd5;
    }
}
