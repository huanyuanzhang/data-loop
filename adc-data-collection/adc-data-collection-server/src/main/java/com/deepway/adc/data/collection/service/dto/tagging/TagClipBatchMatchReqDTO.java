package com.deepway.adc.data.collection.service.dto.tagging;

import com.fasterxml.jackson.annotation.JsonIgnore;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.time.LocalDate;

/** CLIP 批量重匹配条件；所有非 null 条件按 AND 精确匹配，空串也是精确值。 */
@Data
@Schema(description = "CLIP 批量重匹配请求，至少指定一个条件")
public class TagClipBatchMatchReqDTO {

    @Size(max = 512)
    private String clipId;
    @Size(max = 128)
    private String vehicleNo;
    private LocalDate bizDate;
    @Size(max = 128)
    private String clipSource;
    @Schema(description = "RocketMQ 消息 ID，与 dc_tag_clip.msg_id 精确匹配")
    @Size(max = 256)
    private String msgId;
    @Min(1)
    @Max(4)
    private Integer matchStatus;
    @Size(max = 128)
    private String creator;
    @Size(max = 128)
    private String updater;

    @JsonIgnore
    @AssertTrue(message = "必须指定至少一个 CLIP 查询条件")
    public boolean isConditionPresent() {
        return clipId != null || vehicleNo != null || bizDate != null || clipSource != null || msgId != null || matchStatus != null || creator != null || updater != null;
    }
}
