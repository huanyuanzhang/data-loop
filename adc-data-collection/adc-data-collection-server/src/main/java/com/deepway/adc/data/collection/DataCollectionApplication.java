package com.deepway.adc.data.collection;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.cloud.openfeign.EnableFeignClients;
import org.mybatis.spring.annotation.MapperScan;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@MapperScan({"com.deepway.adc.data.collection.dal.postgresql", "com.deepway.adc.data.collection.dal.mapper"})
@EnableScheduling
@EnableFeignClients(basePackages = {
        "com.deepway.adc.data.collection",
        "com.deepway.adc.datamini.api"
})
public class DataCollectionApplication {

    public static void main(String[] args) {
        SpringApplication.run(DataCollectionApplication.class, args);
    }


}
