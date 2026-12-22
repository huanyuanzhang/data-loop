package com.deepway.adc.data.management.service.dto;

import lombok.Builder;
import lombok.Data;
import org.springframework.util.StringUtils;

/**
 * 单类场景数据地址。
 */
@Data
@Builder
public class SceneDataAddress {

    private String dataAddress;
    private String bosAddress;
    private String fileName;

    public boolean hasDownloadAddress() {
        return StringUtils.hasText(dataAddress) && StringUtils.hasText(fileName);
    }
}
