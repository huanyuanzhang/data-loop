package com.deepway.adc.data.management.service.datajob.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;
import java.util.Date;

/**
 * 边缘 Agent 管理表 (edge_agent)
 */
@TableName(value = "edge_agent")
@AllArgsConstructor
@NoArgsConstructor
@Data
@Builder
public class EdgeAgentDO implements Serializable {

    @TableId(type = IdType.AUTO)
    private Long id;

    /**
     * 租户编号
     */
    private Long tenantId;

    /**
     * 客户端上报ID (mac)
     */
    private String agentId;

    /**
     * 客户端名称
     */
    private String agentName;

    /**
     * 状态 (0:离线 1:在线)
     */
    private Integer status;

    /**
     * 最后活跃时间
     */
    private Date lastActiveTime;

    /**
     * 连接节点 IP
     */
    private String connNode;

    /**
     * WebSocket 会话ID
     */
    private String sessionId;

    /**
     * 创建时间
     */
    private Date createTime;

    /**
     * 更新时间
     */
    private Date updateTime;
}
