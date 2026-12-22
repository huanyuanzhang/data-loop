package com.deepway.adc.data.collection.framework.driveraudio.core;

import com.deepway.adc.data.collection.framework.driveraudio.config.DriverAudioFeignConfig;
import com.deepway.adc.data.collection.framework.driveraudio.vo.DriverAudioPageData;
import com.deepway.adc.data.collection.framework.driveraudio.vo.DriverAudioResult;
import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;

/**
 * 驾驶员语音平台 Feign 客户端。
 */
@FeignClient(
        name = "driverAudioFeignClient",
        url = "${adc.driver-audio.base-url:}",
        configuration = DriverAudioFeignConfig.class
)
public interface DriverAudioFeignClient {

    @GetMapping("/inc/autodriver-data-platform/v1/driver-audio/record/page")
    DriverAudioResult<DriverAudioPageData> listAudioRecords(@RequestParam("startTimeFrom") String startTimeFrom,
                                                            @RequestParam("startTimeTo") String startTimeTo,
                                                            @RequestParam("pageNo") Integer pageNo,
                                                            @RequestParam("pageSize") Integer pageSize);

}
