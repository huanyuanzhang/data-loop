package com.deepway.adc.data.management.repository.entity.query;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.io.Serializable;
import java.time.LocalDateTime;
import java.util.List;

/**
 * 任务事件查询条件。
 */
@Getter
@Setter
@AllArgsConstructor
@NoArgsConstructor
@Builder
public class RtTaskEventsQuery implements Serializable {

    private static final long serialVersionUID = 1L;

    private LocalDateTime startTime;
    private LocalDateTime endTime;
    private List<Long> ids;
    private Integer dataStatus;
    private Boolean withoutPingcodeBugId;
    private Boolean hasPingcodeBugId;
    private Boolean withoutDataAddress;
    private LocalDateTime updateTimeAfter;
}
