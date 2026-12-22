package com.deepway.adc.data.management.service.bos;

import com.deepway.adc.data.management.controller.admin.bos.vo.BosEventNotificationReqVO;

/**
 * BOS 事件通知 Service
 */
public interface BosEventService {

    void handleSliceNotification(BosEventNotificationReqVO reqVO);

    void handleRawNotification(BosEventNotificationReqVO reqVO);

    void handleRawCollectNotification(BosEventNotificationReqVO reqVO);

    void handleRawTestNotification(BosEventNotificationReqVO reqVO);

}
