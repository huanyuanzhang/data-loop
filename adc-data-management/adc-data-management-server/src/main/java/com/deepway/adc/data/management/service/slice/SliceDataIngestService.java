package com.deepway.adc.data.management.service.slice;

import com.baidubce.services.bos.BosClient;
import com.baidubce.services.bos.model.BosObject;
import com.baidubce.services.bos.model.GetObjectRequest;
import com.deepway.adc.data.management.controller.admin.bos.vo.BosEventContentVO;
import com.deepway.adc.data.management.controller.admin.bos.vo.BosEventVO;
import com.deepway.adc.data.management.dal.dataobject.slice.SliceDataDO;
import com.deepway.adc.data.management.enums.ErrorCodeConstants;
import com.deepway.adc.data.management.framework.datalake.DataLakeTenantResolver;
import com.deepway.adc.data.management.service.slice.dto.SliceMetadataDTO;
import com.deepway.adc.data.management.util.BosUtil;
import com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil;
import com.deepway.adc.framework.tenant.core.context.TenantContextHolder;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.time.Duration;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Date;
import java.util.List;

/**
 * 切片数据入湖消费逻辑
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class SliceDataIngestService {

    private static final DateTimeFormatter DATE_TIME_FORMATTER = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

    private final BosUtil bosUtil;
    private final SliceMetadataParser sliceMetadataParser;
    private final SliceDataService sliceDataService;
    private final DataLakeTenantResolver dataLakeTenantResolver;

    public void ingest(BosEventVO event) {
        BosEventContentVO content = event.getContent();
        Long tenantId = dataLakeTenantResolver.resolveTenantId(content.getBucket(), content.getObject());
        TenantContextHolder.setTenantId(tenantId);
        try {
            // 1. 从 BOS 下载元数据文件
            byte[] fileBytes = downloadObject(content);

            // 2. 解析元数据并构建切片数据
            SliceMetadataDTO metadata = sliceMetadataParser.parse(fileBytes);
            List<SliceDataDO> sliceDataList = sliceMetadataParser.buildSliceDataList(
                    metadata, event, tenantId);

            // 3. 批量入库
            sliceDataService.createSliceDataBatch(sliceDataList);
            log.info("[ingest][eventId={}, jobId={}, fileCount={}] 入湖完成",
                    event.getEventId(), metadata.getSliceJobInfo().getJobId(), sliceDataList.size());
        } finally {
            TenantContextHolder.clear();
        }
    }

    private byte[] downloadObject(BosEventContentVO content) {
        BosClient client = bosUtil.getClient();
        try {
            BosObject bosObject = client.getObject(new GetObjectRequest(content.getBucket(), content.getObject()));
            Date lastModified = bosObject.getObjectMetadata() != null ? bosObject.getObjectMetadata().getLastModified() : null;
            LocalDateTime now = LocalDateTime.now();
            LocalDateTime fileTime = lastModified != null ? LocalDateTime.ofInstant(lastModified.toInstant(), ZoneId.systemDefault()) : null;
            Duration diff = fileTime != null ? Duration.between(fileTime, now) : null;
            if (diff != null && diff.toMinutes() > 10) {
                log.info("[SliceDataIngestService.downloadObject][bucket={}, object={}] 当前时间:{}, BOS文件时间:{}, 时间差:{}分钟",
                        content.getBucket(), content.getObject(),
                        now.format(DATE_TIME_FORMATTER),
                        fileTime.format(DATE_TIME_FORMATTER),
                        diff.toMinutes());
            }

            try (InputStream inputStream = bosObject.getObjectContent();
                 ByteArrayOutputStream outputStream = new ByteArrayOutputStream()) {
                inputStream.transferTo(outputStream);
                return outputStream.toByteArray();
            }
        } catch (Exception ex) {
            log.error("[downloadObject][bucket={}, object={}] 下载失败", content.getBucket(), content.getObject(), ex);
            throw ServiceExceptionUtil.exception(ErrorCodeConstants.BOS_FILE_DOWNLOAD_FAILED);
        }
    }

}
