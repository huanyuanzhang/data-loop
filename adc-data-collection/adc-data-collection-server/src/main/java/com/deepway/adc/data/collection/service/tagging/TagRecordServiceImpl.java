package com.deepway.adc.data.collection.service.tagging;

import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagRecordBatchActReqVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagRecordPageReqVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagRecordRespVO;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagRecordDO;
import com.deepway.adc.data.collection.enums.tagging.TagRecordActEnum;
import com.deepway.adc.data.collection.enums.tagging.TagRecordStatusEnum;
import com.deepway.adc.data.collection.repository.query.tagging.TagRecordQuery;
import com.deepway.adc.data.collection.repository.tagging.TagRecordRepository;
import com.deepway.adc.data.collection.service.tagging.support.TagTreeRpcManager;
import com.deepway.adc.data.collection.service.trigger.TriggerOperatorResolver;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.common.util.object.BeanUtils;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.validation.annotation.Validated;

import java.util.List;
import java.util.stream.Collectors;

import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_RECORD_ACT_INVALID;
import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_RECORD_BATCH_TOO_LARGE;
import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;

/**
 * 打标记录 Service 实现。
 */
@Service
@Validated
@Slf4j
public class TagRecordServiceImpl implements TagRecordService {

    /** 单次批量操作上限，超过拒绝，防止一条 SQL 锁太多行。 */
    private static final int MAX_BATCH_SIZE = 500;

    @Resource
    private TagRecordRepository tagRecordRepository;
    @Resource
    private TagTreeRpcManager tagTreeRpcManager;
    @Resource
    private TriggerOperatorResolver triggerOperatorResolver;

    @Override
    public PageResult<TagRecordRespVO> getRecordPage(TagRecordPageReqVO reqVO) {
        TagRecordQuery query = BeanUtils.toBean(reqVO, TagRecordQuery.class);
        // categoryCode 与 tagCode 二选一：传了目录就由 mining 标签树展开成含子级的 tagCodeList 再下推，
        // collection 侧不持有标签树。展开为空（目录不存在或目录下无标签）直接返回空页，
        // 否则空 IN 集合会被 inIfPresent 忽略，退化成不带标签条件的全表查询。
        if (reqVO.getCategoryCode() != null && !reqVO.getCategoryCode().isBlank()
                && (reqVO.getTagCode() == null || reqVO.getTagCode().isBlank())) {
            List<String> tagCodeList = tagTreeRpcManager.listDescendantTagCodes(reqVO.getCategoryCode());
            if (tagCodeList.isEmpty()) {
                log.warn("[getRecordPage] 目录展开为空，返回空记录页，categoryCode={}", reqVO.getCategoryCode());
                return PageResult.empty();
            }
            query.setTagCodeList(tagCodeList);
            log.info("[getRecordPage] 目录展开下推完成，categoryCode={}, tagCodeCount={}", reqVO.getCategoryCode(), tagCodeList.size());
        }
        PageResult<TagRecordDO> pageResult = tagRecordRepository.selectPage(query);
        return BeanUtils.toBean(pageResult, TagRecordRespVO.class);
    }

    @Override
    public int batchAct(TagRecordBatchActReqVO reqVO) {
        TagRecordActEnum act = TagRecordActEnum.of(reqVO.getAction());
        if (act == null) {
            log.warn("[batchAct] 非法操作类型，action={}", reqVO.getAction());
            throw exception(TAG_RECORD_ACT_INVALID, reqVO.getAction());
        }
        List<Long> ids = reqVO.getIds();
        if (ids.size() > MAX_BATCH_SIZE) {
            log.warn("[batchAct] 批量操作超限，size={}, max={}", ids.size(), MAX_BATCH_SIZE);
            throw exception(TAG_RECORD_BATCH_TOO_LARGE, MAX_BATCH_SIZE);
        }
        // 允许的源状态与目标状态全部来自枚举，业务代码不出现裸数字。
        List<Integer> allowedFromStatuses = act.getAllowedFromStatuses().stream().map(TagRecordStatusEnum::getCode).collect(Collectors.toList());
        Integer targetStatus = act.getTargetStatus().getCode();
        String updater = triggerOperatorResolver.currentOperatorName();
        int changed = tagRecordRepository.batchUpdateStatus(ids, targetStatus, allowedFromStatuses, updater);
        log.info("[batchAct] 记录批量操作完成，action={}, requestSize={}, changedCount={}, targetStatus={}, updater={}", act.getCode(), ids.size(), changed, targetStatus, updater);
        return changed;
    }
}
