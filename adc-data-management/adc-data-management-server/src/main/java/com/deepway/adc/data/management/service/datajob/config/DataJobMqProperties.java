package com.deepway.adc.data.management.service.datajob.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * 数据作业 MQ 配置属性
 * <p>
 * 参照 DataLakeProperties 模式，将 topic / consumer-group 统一管理，
 * 避免散落在 rocketmq.topic.* 和 rocketmq.consumer.group.name.* 下
 */
@Component
@ConfigurationProperties(prefix = "adc.datajob")
@Data
public class DataJobMqProperties {

    /**
     * 作业状态关注 Topic
     */
    private String mqTopicJobStatusFollow = "job-status-follow";

    /**
     * 作业状态关注消费者分组
     */
    private String mqConsumerGroupJobStatusFollow;

}
