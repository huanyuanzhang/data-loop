package com.deepway.adc.data.management.service.datajob;

import lombok.Data;

/**
 * 作业请求ID构建工厂
 */
public class DataJobCreateRequestFactory {

    /**
     * 构建路测问题事件的 reqJobId
     * 格式: rtEvent{eventId}_{carId}
     */
    public static String roadTestTaskEventReqId(Long eventId, String carId) {
        return "rtEvent" + eventId + "_" + carId;
    }

    /**
     * 从 reqJobId 解析出路测问题事件信息
     */
    public static RtEventReqId roadTestTaskEventReqIdGet(String jobReqId) {
        if (jobReqId == null || !jobReqId.startsWith("rtEvent")) {
            return null;
        }
        String remaining = jobReqId.substring(7);
        String[] parts = remaining.split("_", 2);
        if (parts.length < 2) {
            return null;
        }
        try {
            RtEventReqId rtEventReqId = new RtEventReqId();
            rtEventReqId.setEventId(Long.parseLong(parts[0]));
            rtEventReqId.setCarId(parts[1]);
            return rtEventReqId;
        } catch (NumberFormatException e) {
            return null;
        }
    }

    @Data
    public static class RtEventReqId {
        Long eventId;
        String carId;
    }
}
