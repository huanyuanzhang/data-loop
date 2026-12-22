package com.deepway.adc.data.management.controller.admin.pingcode.vo;

import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.io.Serializable;
import java.util.List;

/**
 * 自动切片手动重试请求体
 */
@Data
public class AutoSliceRetryReqVO implements Serializable {

    private static final long serialVersionUID = 1L;

    /**
     * PingCode 编号列表（identifier，如 BUG-123）
     * <p>
     * 场景一：rt_task_events 中已存在该工作项 → 查询 PingCode 最新数据更新并重试下发
     * 场景二：rt_task_events 中不存在 → 从 PingCode 拉取数据创建事件并下发
     */
    @NotEmpty(message = "PingCode 编号列表不能为空")
    @Size(max = 50, message = "单次最多处理 50 个编号")
    private List<String> identifiers;
}
