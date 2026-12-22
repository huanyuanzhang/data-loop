package com.deepway.adc.data.collection.dal.dataobject.system;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

/**
 * 系统用户最小查询对象，仅用于审计字段展示名填充。
 */
@TableName("system_users")
@Data
public class SystemUserDO {

    @TableId
    private Long id;

    private String username;

    private Integer deleted;

}
