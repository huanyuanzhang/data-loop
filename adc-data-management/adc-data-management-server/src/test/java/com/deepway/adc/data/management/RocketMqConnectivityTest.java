package com.deepway.adc.data.management;

import lombok.extern.slf4j.Slf4j;
import org.apache.rocketmq.client.apis.ClientConfiguration;
import org.apache.rocketmq.client.apis.ClientServiceProvider;
import org.apache.rocketmq.client.apis.StaticSessionCredentialsProvider;
import org.apache.rocketmq.client.apis.consumer.ConsumeResult;
import org.apache.rocketmq.client.apis.consumer.FilterExpression;
import org.apache.rocketmq.client.apis.consumer.PushConsumer;
import org.apache.rocketmq.client.apis.message.Message;
import org.apache.rocketmq.client.apis.message.MessageView;
import org.apache.rocketmq.client.apis.producer.Producer;
import org.apache.rocketmq.client.apis.producer.SendReceipt;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * RocketMQ 连通性集成测试
 * <p>
 * 直接使用 RocketMQ 5.x 原生客户端 API，不启动 Spring 上下文，
 * 验证 Producer 发送 → PushConsumer 接收 的完整链路。
 * <p>
 * 运行前确保：
 * 1. RocketMQ 服务端已创建 topic: test-mq-connectivity
 * 2. RocketMQ 服务端已创建 consumer group: CID-TEST-MQ-CONNECTIVITY
 */
@Slf4j
class RocketMqConnectivityTest {

    private static final String ENDPOINTS = "rmq-cn-cta4tmus101-vpc.cn-hangzhou.rmq.aliyuncs.com:8080";
    private static final String ACCESS_KEY = "ZFOTucsZ0kE16P44";
    private static final String SECRET_KEY = "0XKW7cPhvZfBGqRq";

    private static final String TEST_TOPIC = "agent-message-send-test";
    private static final String TEST_CONSUMER_GROUP = "CID-ADC-DM-AGENT-MESSAGE-TEST";

    private ClientServiceProvider provider;
    private ClientConfiguration clientConfiguration;
    private Producer producer;
    private PushConsumer consumer;

    @BeforeEach
    void setUp() throws Exception {
        provider = ClientServiceProvider.loadService();
        clientConfiguration = ClientConfiguration.newBuilder()
                .setEndpoints(ENDPOINTS)
                .setCredentialProvider(new StaticSessionCredentialsProvider(ACCESS_KEY, SECRET_KEY))
                .build();

        // 创建 Producer
        producer = provider.newProducerBuilder()
                .setClientConfiguration(clientConfiguration)
                .setTopics(TEST_TOPIC)
                .build();
        log.info("Producer 创建成功, endpoints={}", ENDPOINTS);
    }

    @Test
    void testSendAndReceive() throws Exception {
        // 1. 创建 CountDownLatch 等待消息接收
        CountDownLatch latch = new CountDownLatch(1);
        String messageBody = "rocketmq-connectivity-test-" + System.currentTimeMillis();

        // 2. 创建 PushConsumer
        consumer = provider.newPushConsumerBuilder()
                .setClientConfiguration(clientConfiguration)
                .setConsumerGroup(TEST_CONSUMER_GROUP)
                .setSubscriptionExpressions(Collections.singletonMap(
                        TEST_TOPIC, new FilterExpression("*")))
                .setMessageListener(messageView -> {
                    String body = StandardCharsets.UTF_8.decode(messageView.getBody()).toString();
                    log.info("收到消息: messageId={}, body={}", messageView.getMessageId(), body);
                    if (messageBody.equals(body)) {
                        latch.countDown();
                    }
                    return ConsumeResult.SUCCESS;
                })
                .build();
        log.info("Consumer 创建成功, topic={}, group={}", TEST_TOPIC, TEST_CONSUMER_GROUP);

        // 等待 Consumer 就绪
        Thread.sleep(3000);

        // 3. 发送消息
        Message message = provider.newMessageBuilder()
                .setTopic(TEST_TOPIC)
                .setBody(messageBody.getBytes(StandardCharsets.UTF_8))
                .build();
        SendReceipt receipt = producer.send(message);
        log.info("消息发送成功: messageId={}, body={}", receipt.getMessageId(), messageBody);

        assertNotNull(receipt.getMessageId(), "消息ID不应为空");

        // 4. 等待 Consumer 接收（最多 30 秒）
        boolean received = latch.await(30, TimeUnit.SECONDS);
        assertTrue(received, "30秒内未收到消息，请检查 RocketMQ 连接和 topic/group 配置");
        log.info("测试通过：消息发送和接收链路正常");
    }

    @AfterEach
    void tearDown() {
        try {
            if (consumer != null) {
                consumer.close();
            }
        } catch (Exception e) {
            log.warn("关闭 Consumer 失败", e);
        }
        try {
            if (producer != null) {
                producer.close();
            }
        } catch (Exception e) {
            log.warn("关闭 Producer 失败", e);
        }
    }
}
