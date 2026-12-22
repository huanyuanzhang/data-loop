package com.deepway.adc.data.management.service.datajob.model.payload;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.Date;
import java.util.List;

/**
 * 作业场景结果上报 payload
 */
@NoArgsConstructor
@AllArgsConstructor
@Data
public class ReportSceneResultPayload implements Payload {

    /** Agent 响应状态 ("success" / "error")，error 时无 sceneStatus */
    private String status;

    /** Agent 错误码 */
    private String code;

    /** Agent 错误信息 */
    private String message;

    private String errorMessage;

    private String reqJobId;

    private Long jobId;

    private Integer sceneStatus;

    private List<SceneData> sceneDatas;

    @NoArgsConstructor
    @AllArgsConstructor
    @Data
    public static class SceneData {
        String sceneReqId;
        String sceneName;
        Date dataStartTime;
        Date dataEndTime;
        String dataName;
        String dataExt;
        String dataMd5;
        Long dataSize;
        String dataType;
        String dataOssKey;
        String dataOssUrl;
    }
}
