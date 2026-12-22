package com.deepway.adc.data.management.mq.message;

import com.deepway.adc.data.management.controller.admin.bos.vo.BosEventVO;
import lombok.Data;

/**
 * 原始数据创建 MQ 消息（单个 BOS 事件）
 */
@Data
public class RawDataCreateMessage {

    private BosEventVO event;

    /**
     * 数据来源：collect/test
     */
    private String dataSource;

    public static RawDataCreateMessage of(BosEventVO event, String dataSource) {
        RawDataCreateMessage message = new RawDataCreateMessage();
        message.setEvent(event);
        message.setDataSource(dataSource);
        return message;
    }

}
