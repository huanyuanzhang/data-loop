package com.deepway.adc.datamini.service.impl;

import com.deepway.adc.datamini.controller.vo.clip.TimeRangeReqVO;
import com.deepway.adc.datamini.controller.vo.mining.MiningTaskConditionSnapshotReqVO;
import com.deepway.adc.datamini.controller.vo.quickcondition.QuickConditionRespVO;
import com.deepway.adc.datamini.controller.vo.quickcondition.QuickConditionSaveReqVO;
import com.deepway.adc.datamini.dal.dataobject.QuickConditionDO;
import com.deepway.adc.datamini.repository.QuickConditionRepository;
import com.deepway.adc.datamini.service.QuickConditionService;
import com.deepway.adc.framework.common.exception.enums.GlobalErrorCodeConstants;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.validation.annotation.Validated;

import java.util.List;

import static com.deepway.adc.datamini.enums.ErrorCodeConstants.INVALID_COLLECT_TIME;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.QUICK_CONDITION_DELETE_FORBIDDEN;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.QUICK_CONDITION_NOT_FOUND;
import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;
import static com.deepway.adc.framework.security.core.util.SecurityFrameworkUtils.getLoginUserId;

@Service
@Validated
public class QuickConditionServiceImpl implements QuickConditionService {

    @Resource
    private QuickConditionRepository quickConditionRepository;
    @Resource
    private ObjectMapper objectMapper;

    @Override
    public List<QuickConditionRespVO> listQuickConditions() {
        Long userId = requireLoginUserId();
        return quickConditionRepository.selectVisible(userId).stream().map(row -> {
            QuickConditionRespVO respVO = new QuickConditionRespVO();
            respVO.setId(row.getId());
            respVO.setName(row.getName());
            respVO.setConditionSnapshot(readSnapshot(row.getConditionSnapshot()));
            respVO.setVisibility(row.getVisibility());
            respVO.setUserId(row.getUserId());
            respVO.setUpdaterUserId(row.getUpdaterUserId());
            respVO.setCreateTime(row.getCreateTime());
            respVO.setUpdateTime(row.getUpdateTime());
            return respVO;
        }).toList();
    }

    @Override
    public Long createQuickCondition(QuickConditionSaveReqVO reqVO) {
        Long userId = requireLoginUserId();
        MiningTaskConditionSnapshotReqVO snapshot = reqVO.getConditionSnapshot();
        // 采集时间两种形态（固定范围 start/end、相对时间 days）互斥，口径同挖掘任务创建预检
        TimeRangeReqVO collectTime = snapshot.getCollectTime();
        boolean relativeMode = collectTime != null && collectTime.getDays() != null;
        boolean fixedMode = collectTime != null && (StringUtils.hasText(collectTime.getStart())
                || StringUtils.hasText(collectTime.getEnd()));
        if (relativeMode && fixedMode) {
            throw exception(INVALID_COLLECT_TIME, "固定范围（start/end）与相对时间（days）互斥，只能选择一种");
        }

        QuickConditionDO condition = new QuickConditionDO();
        condition.setName(reqVO.getName());
        condition.setConditionSnapshot(writeSnapshot(snapshot));
        condition.setVisibility(reqVO.getVisibility().getValue());
        condition.setUserId(userId);
        condition.setUpdaterUserId(userId);
        condition.setDeleted(0);
        quickConditionRepository.insert(condition);
        return condition.getId();
    }

    @Override
    public void deleteQuickCondition(Long id) {
        Long userId = requireLoginUserId();
        // 先查后删：把 user_id 塞进 UPDATE WHERE 后影响行数 0 无法区分「不存在」与「无权限」
        QuickConditionDO row = quickConditionRepository.selectById(id);
        if (row == null) {
            throw exception(QUICK_CONDITION_NOT_FOUND);
        }
        if (!row.getUserId().equals(userId)) {
            throw exception(QUICK_CONDITION_DELETE_FORBIDDEN);
        }
        // 归属权不可变，查-删窗口唯一竞态是并发重复删，由影响行数兜底
        if (quickConditionRepository.logicalDeleteById(id, userId) == 0) {
            throw exception(QUICK_CONDITION_NOT_FOUND);
        }
    }

    /** 快捷条件是用户私有数据，不做配置兜底（兜底成 system 会把不同用户的私有条件混到同一身份下） */
    private Long requireLoginUserId() {
        Long userId = getLoginUserId();
        if (userId == null) {
            throw exception(GlobalErrorCodeConstants.UNAUTHORIZED);
        }
        return userId;
    }

    private String writeSnapshot(MiningTaskConditionSnapshotReqVO condition) {
        try {
            return objectMapper.writeValueAsString(condition);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("条件快照序列化失败", e);
        }
    }

    private JsonNode readSnapshot(String snapshotJson) {
        if (snapshotJson == null || snapshotJson.isBlank()) {
            return objectMapper.createObjectNode();
        }
        try {
            return objectMapper.readTree(snapshotJson);
        } catch (JsonProcessingException e) {
            // 快照入库时已序列化成功，读到异常说明数据被外部篡改，按解析失败处理
            throw new IllegalStateException("条件快照解析失败: " + e.getMessage(), e);
        }
    }
}