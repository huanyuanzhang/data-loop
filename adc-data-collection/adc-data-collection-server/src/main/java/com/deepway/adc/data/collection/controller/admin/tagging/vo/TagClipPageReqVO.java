package com.deepway.adc.data.collection.controller.admin.tagging.vo;

import com.deepway.adc.framework.common.pojo.PageParam;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.AssertTrue;
import lombok.Data;
import lombok.EqualsAndHashCode;
import org.springframework.format.annotation.DateTimeFormat;

import java.time.LocalDate;

/**
 * CLIP 台账分页 Request VO。
 *
 * <p>台账数据量大，强制「车编号」或「业务日期区间」至少一项，避免全表扫描。</p>
 */
@Schema(description = "管理后台 - CLIP 台账分页 Request VO")
@Data
@EqualsAndHashCode(callSuper = true)
public class TagClipPageReqVO extends PageParam {

    @Schema(description = "CLIP 唯一标识，模糊")
    private String clipId;

    @Schema(description = "车编号，精确")
    private String vehicleNo;

    @Schema(description = "业务日期起")
    @DateTimeFormat(pattern = "yyyy-MM-dd")
    private LocalDate bizDateFrom;

    @Schema(description = "业务日期止")
    @DateTimeFormat(pattern = "yyyy-MM-dd")
    private LocalDate bizDateTo;

    @Schema(description = "匹配状态：1待匹配，2有结果，3无命中，4失败")
    private Integer matchStatus;

    /** 车编号或日期区间至少一项，Service 层强制校验，防止无条件全表分页。 */
    @Schema(description = "是否满足强制过滤条件", hidden = true)
    @AssertTrue(message = "CLIP 台账查询必须指定车编号或日期区间")
    public boolean isFilterPresent() {
        boolean hasVehicle = vehicleNo != null && !vehicleNo.isBlank();
        boolean hasDateRange = bizDateFrom != null || bizDateTo != null;
        boolean hasClipId = clipId != null && !clipId.isBlank();
        return hasVehicle || hasDateRange || hasClipId;
    }
}
