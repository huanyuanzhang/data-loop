package com.deepway.adc.data.management.job.params;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;
import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;

@Data
@AllArgsConstructor
@NoArgsConstructor
public class ComTimeParam implements Serializable {

    public static final String TIME_RANGE_START = "start";
    public static final String TIME_RANGE_END = "end";

    public Integer offDay;
    public Integer offHour;
    public Integer offMin;

    public Map<String, LocalDateTime> getTimeRange() {
        LocalDateTime now = LocalDateTime.now();
        int year = now.getYear();
        int month = now.getMonthValue();
        int day = now.getDayOfMonth();

        Integer offDay = Optional.ofNullable(getOffDay()).orElse(7);
        LocalDateTime startTime = LocalDateTime.of(year, month, day, 0, 0, 0).plusDays(-offDay);
        LocalDateTime endTime = LocalDateTime.of(year, month, day, 23, 59, 59);

        return new HashMap<String, LocalDateTime>(){{
            put(TIME_RANGE_START, startTime);
            put(TIME_RANGE_END, endTime);
        }};
    }
}
