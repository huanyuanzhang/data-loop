package com.deepway.adc.data.management.repository.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.deepway.adc.data.management.repository.RtTaskEventsRepository;
import com.deepway.adc.data.management.repository.entity.RtTaskEventsDO;
import com.deepway.adc.data.management.repository.entity.query.RtTaskEventsQuery;
import com.deepway.adc.data.management.repository.mapper.RtTaskEventsMapper;
import org.springframework.stereotype.Service;
import org.springframework.util.CollectionUtils;

import java.util.List;

/**
 * 任务事件表数据库操作实现。
 */
@Service
public class RtTaskEventsRepositoryImpl extends ServiceImpl<RtTaskEventsMapper, RtTaskEventsDO>
        implements RtTaskEventsRepository {

    private static final int NORMAL_STATUS = 0;

    @Override
    public Page<RtTaskEventsDO> selectPage(RtTaskEventsQuery query, Page<RtTaskEventsDO> page) {
        return page(page, buildQueryWrapper(query));
    }

    private LambdaQueryWrapper<RtTaskEventsDO> buildQueryWrapper(RtTaskEventsQuery query) {
        LambdaQueryWrapper<RtTaskEventsDO> wrapper = new LambdaQueryWrapper<RtTaskEventsDO>()
                .eq(RtTaskEventsDO::getStatus, NORMAL_STATUS)
                .orderByDesc(RtTaskEventsDO::getCreateTime);
        if (query == null) {
            return wrapper;
        }
        wrapper.eq(query.getDataStatus() != null, RtTaskEventsDO::getDataStatus, query.getDataStatus());
        wrapper.between(query.getStartTime() != null && query.getEndTime() != null,
                RtTaskEventsDO::getEventTime, query.getStartTime(), query.getEndTime());
        wrapper.in(!CollectionUtils.isEmpty(query.getIds()), RtTaskEventsDO::getId, query.getIds());
        wrapper.and(Boolean.TRUE.equals(query.getWithoutPingcodeBugId()),
                w -> w.isNull(RtTaskEventsDO::getPingcodeBugId).or().eq(RtTaskEventsDO::getPingcodeBugId, ""));
        wrapper.isNotNull(Boolean.TRUE.equals(query.getHasPingcodeBugId()), RtTaskEventsDO::getPingcodeBugId);
        wrapper.ne(Boolean.TRUE.equals(query.getHasPingcodeBugId()), RtTaskEventsDO::getPingcodeBugId, "");
        wrapper.and(Boolean.TRUE.equals(query.getWithoutDataAddress()),
                w -> w.isNull(RtTaskEventsDO::getDataAddress).or().eq(RtTaskEventsDO::getDataAddress, ""));
        wrapper.ge(query.getUpdateTimeAfter() != null, RtTaskEventsDO::getUpdateTime, query.getUpdateTimeAfter());
        return wrapper;
    }
}
