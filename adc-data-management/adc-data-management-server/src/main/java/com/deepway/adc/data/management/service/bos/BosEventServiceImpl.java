package com.deepway.adc.data.management.service.bos;

import com.alibaba.fastjson.JSONObject;
import com.deepway.adc.data.management.controller.admin.bos.vo.BosEventNotificationReqVO;
import com.deepway.adc.data.management.controller.admin.bos.vo.BosEventVO;
import com.deepway.adc.data.management.mq.message.RawDataCreateMessage;
import com.deepway.adc.data.management.mq.producer.DataLakeEventProducer;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

/**
 * BOS 事件通知 Service 实现
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class BosEventServiceImpl implements BosEventService {

    private final DataLakeEventProducer dataLakeEventProducer;

    @Override
    public void handleSliceNotification(BosEventNotificationReqVO reqVO) {
        log.info("BosEventServiceImpl.handleSliceNotification,接收到切片数据BOS事件通知请求,reqVO:{}", JSONObject.toJSONString(reqVO));
        for (BosEventVO event : reqVO.getEvents()) {
            try {
                dataLakeEventProducer.sendSliceDataCreate(event);
                log.info("BosEventServiceImpl.handleSliceNotification,[eventId={}, eventType={}, object={}] 已发送切片数据创建 MQ",
                        event.getEventId(), event.getEventType(),
                        event.getContent() != null ? event.getContent().getObject() : null);
            } catch (Exception e) {
                log.error("BosEventServiceImpl.handleSliceNotification,event:{},发送 MQ 失败,Exception:{}", JSONObject.toJSONString(event), e.getMessage(), e);
            }
        }
    }

    @Override
    public void handleRawNotification(BosEventNotificationReqVO reqVO) {
        handleRawNotification(reqVO, "collect");
    }

    @Override
    public void handleRawCollectNotification(BosEventNotificationReqVO reqVO) {
        handleRawNotification(reqVO, "collect");
    }

    @Override
    public void handleRawTestNotification(BosEventNotificationReqVO reqVO) {
        handleRawNotification(reqVO, "test");
    }

    private void handleRawNotification(BosEventNotificationReqVO reqVO, String dataSource) {
        log.info("BosEventServiceImpl.handleRawNotification,接收到原始数据BOS事件通知请求,dataSource:{},reqVO:{}", dataSource, JSONObject.toJSONString(reqVO));
        for (BosEventVO event : reqVO.getEvents()) {
            try {
                RawDataCreateMessage message = RawDataCreateMessage.of(event, dataSource);
                dataLakeEventProducer.sendRawDataCreate(message);
                log.info("BosEventServiceImpl.handleRawNotification,[eventId={}, eventType={}, object={}, dataSource={}] 已发送原始数据创建 MQ",
                        event.getEventId(), event.getEventType(),
                        event.getContent() != null ? event.getContent().getObject() : null, dataSource);
            } catch (Exception e) {
                log.error("BosEventServiceImpl.handleRawNotification,event:{},dataSource:{},发送 MQ 失败,Exception:{}", JSONObject.toJSONString(event), dataSource, e.getMessage(), e);
            }
        }
    }

}
