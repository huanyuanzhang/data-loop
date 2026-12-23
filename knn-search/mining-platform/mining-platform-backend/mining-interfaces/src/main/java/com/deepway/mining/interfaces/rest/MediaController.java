package com.deepway.mining.interfaces.rest;

import com.deepway.mining.application.FrameMediaService;
import com.deepway.mining.application.Ports.MediaContent;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.concurrent.TimeUnit;

/**
 * 帧图预览代理端点：支持 BOS(含 data.tar + index.parquet Range 读) / OSS / HTTP。
 */
@RestController
@RequestMapping("/api/media")
public class MediaController {
    private final FrameMediaService mediaService;
    private final long cacheSeconds;

    public MediaController(
            FrameMediaService mediaService,
            @Value("${mining.media.default-cache-seconds:3600}") long cacheSeconds
    ) {
        this.mediaService = mediaService;
        this.cacheSeconds = cacheSeconds;
    }

    @GetMapping("/frame")
    public ResponseEntity<byte[]> readFrame(
            @RequestParam("uri") String uri,
            @RequestParam(value = "storageCode", required = false) String storageCode,
            @RequestParam(value = "indexCode", required = false) String indexCode,
            @RequestParam(value = "width", required = false) Integer width
    ) {
        MediaContent content = mediaService.readFrame(storageCode, indexCode, uri, width);
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(content.contentType()))
                .cacheControl(CacheControl.maxAge(cacheSeconds, TimeUnit.SECONDS).cachePublic())
                .body(content.bytes());
    }
}
