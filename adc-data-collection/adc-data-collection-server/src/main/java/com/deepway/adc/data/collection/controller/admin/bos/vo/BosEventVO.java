package com.deepway.adc.data.collection.controller.admin.bos.vo;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import lombok.Data;

/**
 * BOS 单个事件
 *
 * @see <a href="https://cloud.baidu.com/doc/BOS/s/mkkp8dyb8">推送事件消息</a>
 */
@Data
@JsonIgnoreProperties(ignoreUnknown = true)
public class BosEventVO {

    private String version;

    private String eventFrom;

    private String eventId;

    private String eventOrigin;

    private String eventType;

    private String eventTime;

    private String configurationId;

    private BosEventContentVO content;

}
