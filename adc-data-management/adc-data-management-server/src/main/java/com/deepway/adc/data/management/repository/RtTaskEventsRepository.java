package com.deepway.adc.data.management.repository;

import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.extension.service.IService;
import com.deepway.adc.data.management.repository.entity.RtTaskEventsDO;
import com.deepway.adc.data.management.repository.entity.query.RtTaskEventsQuery;

import java.util.List;

/**
 * 任务事件表数据库操作。
 */
public interface RtTaskEventsRepository extends IService<RtTaskEventsDO> {

    Page<RtTaskEventsDO> selectPage(RtTaskEventsQuery query, Page<RtTaskEventsDO> page);

}
