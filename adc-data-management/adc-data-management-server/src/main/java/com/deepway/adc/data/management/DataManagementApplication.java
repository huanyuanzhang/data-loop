package com.deepway.adc.data.management;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.cloud.openfeign.EnableFeignClients;
import org.springframework.retry.annotation.EnableRetry;
import org.springframework.scheduling.annotation.EnableScheduling;


@SpringBootApplication
@EnableRetry
@EnableFeignClients(basePackages = {
        "com.deepway.adc.data.management.framework.pingcode",
        "com.deepway.adc.data.management.framework.rpc"
})
@EnableScheduling
public class DataManagementApplication {

    public static void main(String[] args) {
        SpringApplication.run(DataManagementApplication.class, args);
    }

}
