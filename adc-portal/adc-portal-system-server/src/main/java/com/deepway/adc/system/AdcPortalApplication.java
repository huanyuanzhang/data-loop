package com.deepway.adc.system;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.cloud.openfeign.EnableFeignClients;

@SpringBootApplication(scanBasePackages = {
        "com.deepway.adc.server",
        "com.deepway.adc.system"
})
@EnableFeignClients(basePackages = {"com.deepway.adc.server.feign",
        "com.deepway.adc.system.feign"})
public class AdcPortalApplication {

    public static void main(String[] args) {

        SpringApplication.run(AdcPortalApplication.class, args);
    }

}
