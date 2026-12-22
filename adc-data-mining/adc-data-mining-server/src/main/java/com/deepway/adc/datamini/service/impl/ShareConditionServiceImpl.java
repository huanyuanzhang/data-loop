package com.deepway.adc.datamini.service.impl;

import com.deepway.adc.datamini.controller.vo.share.ShareConditionReqVO;
import com.deepway.adc.datamini.service.ShareConditionService;
import com.mzt.logapi.starter.annotation.LogRecord;
import org.springframework.stereotype.Service;
import org.springframework.validation.annotation.Validated;

import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import static com.deepway.adc.datamini.enums.ErrorCodeConstants.SHARE_CONDITION_NOT_FOUND;
import static com.deepway.adc.datamini.enums.LogRecordConstants.SHARE_CONDITION_CREATE_SUB_TYPE;
import static com.deepway.adc.datamini.enums.LogRecordConstants.SHARE_CONDITION_CREATE_SUCCESS;
import static com.deepway.adc.datamini.enums.LogRecordConstants.SHARE_CONDITION_TYPE;
import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;

/**
 * 短链条件分享服务实现（内存占位）
 */
@Service
@Validated
public class ShareConditionServiceImpl implements ShareConditionService {

    /** 短链 ID 长度：UUID 去横线后取前 8 位，沿用改造前口径 */
    private static final int SHARE_ID_LENGTH = 8;

    private final Map<String, ShareConditionReqVO> store = new ConcurrentHashMap<>();

    @Override
    @LogRecord(type = SHARE_CONDITION_TYPE, subType = SHARE_CONDITION_CREATE_SUB_TYPE, bizNo = "{{#_ret['shareId']}}", success = SHARE_CONDITION_CREATE_SUCCESS)
    public Map<String, String> createShare(ShareConditionReqVO request) {
        String shareId = UUID.randomUUID().toString().replace("-", "").substring(0, SHARE_ID_LENGTH);
        store.put(shareId, request);
        return Map.of("shareId", shareId);
    }

    @Override
    public ShareConditionReqVO getShare(String shareId) {
        ShareConditionReqVO saved = store.get(shareId);
        if (saved == null) {
            throw exception(SHARE_CONDITION_NOT_FOUND);
        }
        return saved;
    }

}
