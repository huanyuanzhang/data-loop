package com.deepway.adc.data.collection.service.tagging;

import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagTaskPageReqVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagTaskRespVO;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagTaskDO;
import com.deepway.adc.data.collection.enums.tagging.TagTaskStatusEnum;
import com.deepway.adc.data.collection.repository.query.tagging.TagTaskQuery;
import com.deepway.adc.data.collection.repository.tagging.TagTaskRepository;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.common.util.object.BeanUtils;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.validation.annotation.Validated;

import java.time.LocalDate;
import java.util.Objects;

import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_TASK_NOT_EXISTS;
import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_TASK_OCCUPIED;
import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;

/**
 * 打标作业 Service 实现。
 */
@Service
@Validated
@Slf4j
public class TagTaskServiceImpl implements TagTaskService {

    @Resource
    private TagTaskRepository tagTaskRepository;

    @Override
    public Long openTask(Long planId, String vehicleNo, String tagger, Long accessCodeId, LocalDate bizDate) {
        // 同计划 + 同车 + 同业务日期只保留一个进行中作业，先查是否已存在。
        TagTaskDO running = tagTaskRepository.selectRunningByPlanVehicleDate(planId, vehicleNo, bizDate);
        if (running != null) {
            if (Objects.equals(running.getAccessCodeId(), accessCodeId)) {
                // 同访问码：复用进行中作业，支持断线重连续打。
                log.info("[openTask] 复用进行中作业，taskId={}, planId={}, vehicleNo={}, bizDate={}, accessCodeId={}", running.getId(), planId, vehicleNo, bizDate, accessCodeId);
                return running.getId();
            }
            // 异访问码：互斥，作业已被他人占用，拒绝进入。
            log.warn("[openTask] 作业被他人占用，planId={}, vehicleNo={}, bizDate={}, occupant={}, requestAccessCodeId={}", planId, vehicleNo, bizDate, running.getTagger(), accessCodeId);
            throw exception(TAG_TASK_OCCUPIED, running.getTagger());
        }
        TagTaskDO task = new TagTaskDO();
        task.setPlanId(planId);
        task.setVehicleNo(vehicleNo);
        task.setBizDate(bizDate);
        task.setTagger(tagger);
        task.setAccessCodeId(accessCodeId);
        task.setTaskStatus(TagTaskStatusEnum.RUNNING.getCode());
        task.setRecordCount(0);
        task.setTaskName(vehicleNo + " " + bizDate + " " + tagger);
        // 打标人来自打标台会话，不依赖平台登录用户。
        task.setCreator(tagger);
        task.setUpdater(tagger);
        tagTaskRepository.insert(task);
        log.info("[openTask] 新建进行中作业，taskId={}, planId={}, vehicleNo={}, bizDate={}, tagger={}, accessCodeId={}", task.getId(), planId, vehicleNo, bizDate, tagger, accessCodeId);
        return task.getId();
    }

    @Override
    public PageResult<TagTaskRespVO> getTaskPage(TagTaskPageReqVO reqVO) {
        TagTaskQuery query = BeanUtils.toBean(reqVO, TagTaskQuery.class);
        PageResult<TagTaskDO> pageResult = tagTaskRepository.selectPage(query);
        return BeanUtils.toBean(pageResult, TagTaskRespVO.class);
    }

    @Override
    public void invalidateTask(Long id) {
        TagTaskDO existing = tagTaskRepository.selectById(id);
        if (existing == null) {
            throw exception(TAG_TASK_NOT_EXISTS);
        }
        TagTaskDO task = new TagTaskDO();
        task.setId(id);
        task.setTaskStatus(TagTaskStatusEnum.INVALID.getCode());
        tagTaskRepository.update(task);
        log.info("[invalidateTask] 作业已作废，taskId={}, vehicleNo={}, bizDate={}", id, existing.getVehicleNo(), existing.getBizDate());
    }
}
