package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import com.deepway.adc.data.collection.framework.driveraudio.vo.DriverAudioRecordVO;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;
import java.util.Map;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TriggerEventDetailRespVO {

    private String eventId;

    private String vehicleId;

    /**
     * 车端上报的业务车号（body.vehicle_id），如 E2521_2287
     */
    private String reportedVehicleId;

    /**
     * 事件上报时车辆车型快照
     */
    private String vehicleType;

    private String triggerId;

    private String triggerName;

    private String configId;

    private String configVersion;

    private Integer triggerVersion;

    private String configSummary;

    private Long triggerTime;

    private String priority;

    private String sceneDesc;

    /**
     * 事件上报时车辆软件版本快照，如 {"ADCU1":"3.0.4_test8"}
     */
    private Map<String, Object> softwareVersion;

    private String eventStatus;

    private Map<String, Object> vehicleState;

    private String pingcodeId;

    private String pingcodeNo;

    private String pingcodeUrl;

    private String pingcodeCreateReason;

    private Integer fileCount;

    private String fileSummary;

    private List<FileTypeSummary> fileTypes;

    /**
     * 匹配到的驾驶员语音记录，支持多条。
     */
    private List<DriverAudioRecordVO> audioRecords;

    private List<HistorySummary> histories;

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class FileTypeSummary {

        private String fileType;

        private Integer count;

        private Long totalSize;

        private String totalSizeText;

    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class HistorySummary {

        private String message;

        /**
         * 记录级别：info/success/warning/error，见 TriggerHistoryLevel
         */
        private String level;

        private Long occurredAt;

    }

}
