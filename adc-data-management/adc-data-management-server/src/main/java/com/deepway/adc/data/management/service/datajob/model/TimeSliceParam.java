package com.deepway.adc.data.management.service.datajob.model;

import com.fasterxml.jackson.annotation.JsonFormat;
import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.*;

import java.util.Date;
import java.util.List;

/**
 * 时间切片参数
 */
@EqualsAndHashCode(callSuper = true)
@Data
public class TimeSliceParam extends JobParam {

    @JsonProperty("events")
    private List<TimeSliceEvent> events;

    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    @Data
    public static class TimeSliceEvent {

        @JsonProperty("eventId")
        private String eventId;

        @JsonProperty("eventNo")
        private String eventNo;

        @JsonProperty("eventTime")
        private String eventTime;

        @JsonProperty("eventStartTime")
        @JsonFormat(pattern = "yyyy-MM-dd HH:mm:ss", timezone = "GMT+8")
        private Date eventStartTime;

        @JsonProperty("eventEndTime")
        @JsonFormat(pattern = "yyyy-MM-dd HH:mm:ss", timezone = "GMT+8")
        private Date eventEndTime;

        @JsonProperty("bugLevel")
        private String bugLevel;
    }
}
