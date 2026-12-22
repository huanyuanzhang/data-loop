package com.deepway.adc.system.controller.open.vo.authorization;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;

@Schema(description = "管理后台 - 开放平台应用服务组授权 Response VO")
@Data
public class AppServiceGroupRespVO {

    @Schema(description = "应用主键")
    private Long appId;

    @Schema(description = "服务组主键")
    private Long groupId;

    @Schema(description = "服务组名称")
    private String groupName;

    @Schema(description = "过期时间，NULL表示永不过期")
    private LocalDateTime expireAt;

    @Schema(description = "创建人")
    private String creator;

    @Schema(description = "授权时间")
    private LocalDateTime createTime;

    @Schema(description = "更新人")
    private String updater;

    @Schema(description = "更新时间")
    private LocalDateTime updateTime;

}
