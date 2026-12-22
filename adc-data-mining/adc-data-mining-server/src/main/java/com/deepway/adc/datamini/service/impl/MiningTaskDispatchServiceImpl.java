package com.deepway.adc.datamini.service.impl;

import com.deepway.adc.datamini.repository.MiningTaskRepository;
import com.deepway.adc.datamini.repository.MiningTaskRoundRepository;
import com.deepway.adc.datamini.service.MiningTaskDispatchService;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.validation.annotation.Validated;

/**
 * 挖掘任务派发实现（4.1.1 步骤 2~3，事务边界 D6）。
 */
@Service
@Validated
public class MiningTaskDispatchServiceImpl implements MiningTaskDispatchService {

    @Resource
    private MiningTaskRepository miningTaskRepository;
    @Resource
    private MiningTaskRoundRepository miningTaskRoundRepository;

    @Override
    @Transactional(rollbackFor = Exception.class)
    public boolean dispatch(Long taskId, Integer totalRounds) {
        if (miningTaskRepository.updateToRunning(taskId) == 0) {
            return false;
        }
        miningTaskRoundRepository.insertIgnore(taskId, totalRounds);
        return true;
    }
}
