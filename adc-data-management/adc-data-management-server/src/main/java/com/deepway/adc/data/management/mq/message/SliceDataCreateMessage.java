package com.deepway.adc.data.management.mq.message;

import com.deepway.adc.data.management.controller.admin.bos.vo.BosEventVO;
import lombok.Data;

/**
 * 切片数据创建 MQ 消息（单个 BOS 事件）
 */
@Data
public class SliceDataCreateMessage {

    private BosEventVO event;

    public static SliceDataCreateMessage of(BosEventVO event) {
        SliceDataCreateMessage message = new SliceDataCreateMessage();
        message.setEvent(event);
        return message;
    }

}
