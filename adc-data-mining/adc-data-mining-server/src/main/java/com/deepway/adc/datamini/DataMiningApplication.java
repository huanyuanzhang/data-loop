package com.deepway.adc.datamini;

import com.deepway.pipelineplatform.client.config.EnablePipelinePlatformClients;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.cloud.openfeign.EnableFeignClients;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
@EnablePipelinePlatformClients
//@EnableFeignClients(basePackages = {
//        "com.deepway.pipelineplatform.client.pipeline"
//})
public class DataMiningApplication {

    public static void main(String[] args) {
        SpringApplication.run(DataMiningApplication.class, args);
    }
}
