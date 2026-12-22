package com.deepway.adc.data.management.service.slice.dto;

import com.alibaba.fastjson.JSONObject;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import lombok.Data;

import java.util.List;

/**
 * 切片元数据 JSON 根对象
 */
@Data
@JsonIgnoreProperties(ignoreUnknown = true)
public class SliceMetadataDTO {

    private SliceJobInfoDTO sliceJobInfo;

    private List<SliceFileDTO> files;

    @Data
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class SliceJobInfoDTO {

        private String jobId;

        private Long receiveTime;

        private Long startTime;

        private Long endTime;

        private Integer totalTime;

        private String vehicleId;

        private String collectDate;

        private String moduleName;

        private String agentName;

        private String pingcodeId;

        private String pingcodeNo;

        private String pingcodeTitle;

        private Long issueTime;

    }

    @Data
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class SliceFileDTO {

        private String fileType;

        private String fileName;

        private Long size;

        private String dataType;

        private String filePath;

        private JSONObject metadataJson;

    }

}
