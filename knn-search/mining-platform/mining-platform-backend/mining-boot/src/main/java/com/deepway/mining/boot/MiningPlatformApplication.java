package com.deepway.mining.boot;

import org.mybatis.spring.annotation.MapperScan;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication(scanBasePackages = "com.deepway.mining")
@MapperScan("com.deepway.mining.infrastructure.persistence")
public class MiningPlatformApplication {
    public static void main(String[] args) {
        SpringApplication.run(MiningPlatformApplication.class, args);
    }
}
