package com.deepway.adc.datamini.service.impl;

import com.deepway.adc.datamini.controller.vo.tag.TagModifyConfirmBatchRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagModifyConfirmFailureVO;
import com.deepway.adc.datamini.controller.vo.tag.TagModifyPageReqVO;
import com.deepway.adc.datamini.controller.vo.tag.TagModifyRecordRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagModifySubmitItemVO;
import com.deepway.adc.datamini.controller.vo.tag.TagModifySubmitReqVO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagCategoryDO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagDefinitionDO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagModifyRecordDO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagResultDO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagTreeVersionDO;
import com.deepway.adc.datamini.dal.mapper.tag.dto.CreateTimeWindow;
import com.deepway.adc.datamini.enums.TagResultSourceEnum;
import com.deepway.adc.datamini.enums.tag.TagEnableStatusEnum;
import com.deepway.adc.datamini.enums.tag.TagModifyOperationTypeEnum;
import com.deepway.adc.datamini.enums.tag.TagModifyRecordStatusEnum;
import com.deepway.adc.datamini.enums.tag.TagResultStatusEnum;
import com.deepway.adc.datamini.enums.tag.TagValueTypeEnum;
import com.deepway.adc.datamini.repository.tag.TagCategoryRepository;
import com.deepway.adc.datamini.repository.tag.TagDefinitionRepository;
import com.deepway.adc.datamini.repository.tag.TagModifyRecordRepository;
import com.deepway.adc.datamini.repository.tag.TagResultRepository;
import com.deepway.adc.datamini.service.TagModifyRecordService;
import com.deepway.adc.datamini.service.support.TagCreateTimeWindowResolver;
import com.deepway.adc.datamini.service.support.TagDraftManager;
import com.deepway.adc.framework.common.exception.ServiceException;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.common.util.json.JsonUtils;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_MODIFY_ALREADY_EXISTS;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_MODIFY_CONFIRM_ALREADY_PROCESSED;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_MODIFY_CONFIRM_CONFLICT;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_MODIFY_CONFIRM_NOT_FOUND;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_MODIFY_LOGIN_REQUIRED;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_MODIFY_ORIGINAL_NOT_FOUND;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_MODIFY_QUERY_PARAM_INVALID;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_MODIFY_SUBMIT_ITEM_INVALID;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_MODIFY_SUBMIT_TOO_MANY;
import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;
import static com.deepway.adc.framework.security.core.util.SecurityFrameworkUtils.getLoginUserId;
import static com.deepway.adc.framework.security.core.util.SecurityFrameworkUtils.getLoginUserNickname;

/**
 * 标签修改记录 Service 实现（提交-确认两段式：提交落库 + 分页查询 + 确认写回）。
 *
 * <p>提交流程（单事务，任一失败整批回滚）：
 * <ol>
 *   <li>基础校验：必填项、操作/值类型、区间合法性（纳秒归一化、起 ≤ 止）；
 *       三种操作均须携带区间（DELETE 携带被删除目标的原区间，值留空）；</li>
 *   <li>标签定义校验：存在且启用（含目录链启用），按定义回填名称与类型，值格式校验；</li>
 *   <li>批内裁决：
 *       CREATE 按目标键 clip + 标签 + target 分组、按数组顺序处理——同值区间重叠合并为并集（链式），
 *       异值区间重叠后者覆盖前者（被覆盖项不落库），不相交区间保留多条；
 *       UPDATE/DELETE 按废弃键 clip + 标签 + target + 区间 + 旧值（全等）——同键只留数组最后一条，
 *       被覆盖项不落库，跨操作类型互废，不同旧值互不干扰；</li>
 *   <li>结果表查重：CREATE/UPDATE 新值同业务键区间完全相同（毫秒/纳秒归一后比较）→「数据已经存在」；
 *       UPDATE/DELETE 旧值原行不存在→「原标签记录不存在或已变更」；整批拒绝；</li>
 *   <li>在途「最新优先」裁决：目标键升序加事务级咨询锁串行化并发（三种操作共同持锁），
 *       CREATE 查同目标键在途 CREATE，区间重叠（含共端点）者整条置废弃（状态 4，覆盖者写入 updater/updaterName），
 *       不相交者并存；UPDATE/DELETE 查废弃键（含旧值）全等的在途 UPDATE/DELETE（跨操作类型互废）全部置废弃；
 *       先执行废弃更新、再批量插入新记录（顺序不可反，否则撞部分唯一索引）。</li>
 * </ol>
 *
 * <p>targetId 铁律：无目标（null/空串归一为无）只与无目标行比较；有目标精确等值；
 * 不同 targetId 是两类互不干扰的数据，永不合并、永不冲突。</p>
 *
 * <p>CREATE 与 UPDATE/DELETE 的在途裁决互不互通：CREATE 只废弃在途 CREATE，
 * UPDATE/DELETE 只废弃在途 UPDATE/DELETE，均只认提交先后。</p>
 *
 * <p>确认写回（{@link #confirmRecord}）：咨询锁 → 行锁重读复查状态 → 分区窗口定位原行
 * + 一致性校验 + 快照 → 物理删旧 → 纯插入新行（CREATE 不删、DELETE 不插）→ 置已生效；
 * 批量确认（{@link #confirmBatch}）逐条独立事务，一条失败不阻塞其余。撤销为后续阶段。</p>
 */
@Service
@Slf4j
public class TagModifyRecordServiceImpl implements TagModifyRecordService {

    /** 单批提交条数上限。 */
    private static final int MAX_BATCH_SIZE = 500;

    /** 纳秒纪元下限（≈2001-09-09）：低于该值的时间戳视为毫秒，×10^6 归一为纳秒。 */
    private static final long NANO_EPOCH_LOWER_BOUND = 1_000_000_000_000_000_000L;

    /** 响应展示时间格式。 */
    private static final DateTimeFormatter DISPLAY_TIME_FORMATTER =
            DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

    @Resource
    private TagModifyRecordRepository tagModifyRecordRepository;
    @Resource
    private TagResultRepository tagResultRepository;
    @Resource
    private TagDefinitionRepository tagDefinitionRepository;
    @Resource
    private TagCategoryRepository tagCategoryRepository;
    @Resource
    private TagCreateTimeWindowResolver tagCreateTimeWindowResolver;
    @Resource
    private TagDraftManager tagDraftManager;
    @Resource
    private PlatformTransactionManager transactionManager;

    @Override
    @Transactional(rollbackFor = Exception.class)
    public List<TagModifyRecordRespVO> submitBatch(TagModifySubmitReqVO tagModifySubmitReqVO) {
        List<TagModifySubmitItemVO> itemList = tagModifySubmitReqVO.getRecords();
        if (itemList.size() > MAX_BATCH_SIZE) {
            throw exception(TAG_MODIFY_SUBMIT_TOO_MANY, MAX_BATCH_SIZE);
        }
        Long operatorId = getLoginUserId();
        if (operatorId == null) {
            throw exception(TAG_MODIFY_LOGIN_REQUIRED);
        }
        String operatorName = getLoginUserNickname();

        // 标签定义与目录一次批量加载，逐条校验复用。
        Map<String, TagDefinitionDO> tagDefinitionByCodeMap = loadTagDefinitions(itemList);
        Map<String, TagCategoryDO> tagCategoryByCodeMap = tagCategoryRepository.selectAll().stream()
                .collect(Collectors.toMap(TagCategoryDO::getCategoryCode, Function.identity(), (a, b) -> a));

        // 第一步：逐条校验并归一化（操作人服务端解析，前端不可伪造）。
        List<TagModifyRecordDO> validatedRecordList = new ArrayList<>(itemList.size());
        for (int itemIndex = 0; itemIndex < itemList.size(); itemIndex++) {
            TagModifySubmitItemVO item = itemList.get(itemIndex);
            TagModifyRecordDO validatedRecord = validateAndNormalize(itemIndex, item,
                    tagDefinitionByCodeMap, tagCategoryByCodeMap);
            validatedRecord.setOperatorId(operatorId);
            validatedRecord.setOperatorName(operatorName);
            // 更新人姓名与 updater（ID）配对：插入时初始化为提交人，被覆盖废弃时改写为覆盖者。
            validatedRecord.setUpdaterName(operatorName);
            validatedRecordList.add(validatedRecord);
        }

        // 第二步：批内裁决。
        // CREATE：目标键分组、数组顺序——同值并集合并、异值后者覆盖、不相交保留；
        // UPDATE/DELETE：废弃键（clip + 标签 + target + 区间 + 旧值）全等同键只留数组最后一条，被覆盖项不落库。
        List<TagModifyRecordDO> survivedRecordList =
                resolveModifyDeletesInBatch(resolveCreatesInBatch(validatedRecordList));

        // 第三步：结果表查重（全部记录，按操作类型分流：新值查重 + 旧值原行存在性）。
        for (TagModifyRecordDO survivedRecord : survivedRecordList) {
            checkExistingTagResult(survivedRecord);
        }

        // 第四步：咨询锁串行化 + 在途「最新优先」裁决 → 组装落库动作。
        // 三种操作共同持锁：同批涉及多个目标键时按键升序依次加锁，保证跨事务加锁顺序一致，防死锁。
        List<String> targetKeyList = survivedRecordList.stream()
                .map(this::buildTargetKey)
                .distinct()
                .sorted()
                .toList();
        for (String targetKey : targetKeyList) {
            tagModifyRecordRepository.lockTargetKey(targetKey);
        }
        List<TagModifyRecordDO> toInsertList = new ArrayList<>();
        List<TagModifyRecordDO> toSupersedeList = new ArrayList<>();
        for (TagModifyRecordDO survivedRecord : survivedRecordList) {
            if (TagModifyOperationTypeEnum.CREATE.getCode().equals(survivedRecord.getOperationType())) {
                dispatchCreateRecord(survivedRecord, operatorId, operatorName, toInsertList, toSupersedeList);
            } else {
                dispatchModifyDeleteRecord(survivedRecord, operatorId, operatorName, toInsertList, toSupersedeList);
            }
        }

        // 第五步：批内身份指纹兜底查重（防同批重复记录撞唯一索引）。
        checkIdentityHashDuplicate(toInsertList);

        // 第六步：先废弃、再插入，顺序不可反——唯一索引违例在 INSERT 语句执行时刻检查，
        // 必须先把冲突在途记录置为状态 4（移出索引谓词）再插入，否则撞唯一约束。
        // 废弃列表按记录 id 去重：同批多个不相交存活记录可能命中同一条在途记录，
        // 收集阶段彼此不可见，不去重会重复 update。
        Set<Long> supersededIdSet = new HashSet<>();
        for (TagModifyRecordDO supersededRecord : toSupersedeList) {
            if (supersededIdSet.add(supersededRecord.getId())) {
                tagModifyRecordRepository.updateById(supersededRecord);
            }
        }
        tagModifyRecordRepository.insertBatch(toInsertList);
        log.info("标签修改批量提交成功：提交 {} 条，批内归并后 {} 条，新增 {} 条，废弃在途 {} 条，操作人 {}",
                itemList.size(), survivedRecordList.size(), toInsertList.size(), supersededIdSet.size(), operatorName);

        // 响应仅返回本次新落库的记录；被废弃的旧记录不在响应中（可通过 /page recordStatus=4 查询）。
        List<TagModifyRecordRespVO> respList = new ArrayList<>(toInsertList.size());
        for (TagModifyRecordDO insertedRecord : toInsertList) {
            respList.add(toRespVO(insertedRecord));
        }
        return respList;
    }

    @Override
    public PageResult<TagModifyRecordRespVO> getModifyRecordPage(TagModifyPageReqVO tagModifyPageReqVO) {
        if (tagModifyPageReqVO.getRecordStatus() != null
                && !TagModifyRecordStatusEnum.isValid(tagModifyPageReqVO.getRecordStatus())) {
            throw exception(TAG_MODIFY_QUERY_PARAM_INVALID, "recordStatus 仅支持 1/2/3/4");
        }
        if (tagModifyPageReqVO.getOperationType() != null
                && !TagModifyOperationTypeEnum.isValid(tagModifyPageReqVO.getOperationType())) {
            throw exception(TAG_MODIFY_QUERY_PARAM_INVALID, "operationType 仅支持 1/2/3");
        }
        PageResult<TagModifyRecordDO> pageResult = tagModifyRecordRepository.selectPage(
                tagModifyPageReqVO.getClipNo(), tagModifyPageReqVO.getRecordStatus(),
                tagModifyPageReqVO.getOperationType(), tagModifyPageReqVO);
        List<TagModifyRecordRespVO> respList = pageResult.getList().stream()
                .map(this::toRespVO)
                .toList();
        return new PageResult<>(respList, pageResult.getTotal());
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public TagModifyRecordRespVO confirmRecord(Long id) {
        // 第一步：解析确认人（登录态服务端解析，前端不可伪造）。
        Long operatorId = getLoginUserId();
        if (operatorId == null) {
            throw exception(TAG_MODIFY_LOGIN_REQUIRED);
        }
        String operatorName = getLoginUserNickname();

        // 第二步：预读记录取目标键与状态（不存在/非待确认直接拒绝，避免无谓加锁）。
        TagModifyRecordDO record = tagModifyRecordRepository.selectById(id);
        if (record == null) {
            throw exception(TAG_MODIFY_CONFIRM_NOT_FOUND, id);
        }
        if (!TagModifyRecordStatusEnum.SUBMITTED.getCode().equals(record.getRecordStatus())) {
            throw exception(TAG_MODIFY_CONFIRM_ALREADY_PROCESSED);
        }

        // 第三步：咨询锁先于记录行锁（与 submit 加锁顺序一致，防死锁）。
        tagModifyRecordRepository.lockTargetKey(buildTargetKey(record));

        // 第四步：行锁重读复查状态——并发重复确认时后者在此阻塞，
        // 待前者提交后读到 status=2 → 幂等拒绝（30143）。
        TagModifyRecordDO lockedRecord = tagModifyRecordRepository.selectByIdForUpdate(id);
        if (lockedRecord == null) {
            throw exception(TAG_MODIFY_CONFIRM_NOT_FOUND, id);
        }
        if (!TagModifyRecordStatusEnum.SUBMITTED.getCode().equals(lockedRecord.getRecordStatus())) {
            throw exception(TAG_MODIFY_CONFIRM_ALREADY_PROCESSED);
        }

        // 第五步：分区窗口 → 定位原行 + 一致性校验 + 快照。
        // CREATE 重查新值同键同区间是否已存在（存在说明引擎已写入 → 冲突）；
        // UPDATE/DELETE 按旧值定位（valueless 旧值空白不带值条件），0 行 → 冲突。
        List<CreateTimeWindow> timeWindows = tagCreateTimeWindowResolver.resolve(lockedRecord.getClipNo());
        boolean isCreate = TagModifyOperationTypeEnum.CREATE.getCode().equals(lockedRecord.getOperationType());
        boolean isDelete = TagModifyOperationTypeEnum.DELETE.getCode().equals(lockedRecord.getOperationType());
        List<TagResultDO> originalRows = locateOriginalRows(lockedRecord,
                isCreate ? lockedRecord.getTagValue() : lockedRecord.getTagValueOld(), timeWindows);
        if (isCreate ? !originalRows.isEmpty() : originalRows.isEmpty()) {
            throw exception(TAG_MODIFY_CONFIRM_CONFLICT, describeBusinessKey(lockedRecord));
        }
        // 快照 = 原行数组 JSON（审计 + 删旧定位）；CREATE 无原行，快照 NULL。
        String sourceSnapshot = isCreate ? null : JsonUtils.toJsonString(originalRows);

        // 第六步：物理删旧（按快照行主键精确删，带分区键）→ 纯插入新行（B 方案，不走 createResults）。
        if (!isCreate) {
            tagResultRepository.deleteByPrimaryKeys(originalRows);
        }
        if (!isDelete) {
            TagResultDO newRow = buildConfirmResultRow(lockedRecord, isCreate ? null : originalRows.get(0));
            tagResultRepository.insertBatch(List.of(newRow));
        }

        // 第七步：置态。框架自动填充不覆盖非空字段，updater/updaterName/updateTime 必须显式设置；
        // sourceSnapshot 为 ALWAYS 策略，CREATE 显式写 NULL。
        LocalDateTime confirmTime = LocalDateTime.now();
        lockedRecord.setRecordStatus(TagModifyRecordStatusEnum.CONFIRMED.getCode());
        lockedRecord.setConfirmTime(confirmTime);
        lockedRecord.setUpdater(String.valueOf(operatorId));
        lockedRecord.setUpdaterName(operatorName);
        lockedRecord.setUpdateTime(confirmTime);
        lockedRecord.setSourceSnapshot(sourceSnapshot);
        tagModifyRecordRepository.updateById(lockedRecord);
        log.info("标签修改确认写回成功：记录 {}，操作类型 {}，clip={}，标签={}，删旧 {} 行，确认人 {}",
                id, lockedRecord.getOperationType(), lockedRecord.getClipNo(), lockedRecord.getTagCode(),
                isCreate ? 0 : originalRows.size(), operatorName);
        return toRespVO(lockedRecord);
    }

    @Override
    public TagModifyConfirmBatchRespVO confirmBatch(List<Long> ids) {
        // 去重 + 升序：与 submit 一致的加锁顺序防死锁；逐条独立事务，一条失败不阻塞其余。
        List<Long> sortedIdList = ids.stream().distinct().sorted().toList();
        TransactionTemplate transactionTemplate = new TransactionTemplate(transactionManager);
        List<TagModifyRecordRespVO> successList = new ArrayList<>();
        List<TagModifyConfirmFailureVO> failureList = new ArrayList<>();
        for (Long id : sortedIdList) {
            try {
                // 自调用绕过 @Transactional 代理无妨：TransactionTemplate 已为每条提供独立事务。
                successList.add(transactionTemplate.execute(status -> confirmRecord(id)));
            } catch (ServiceException serviceException) {
                // 失败明细回填标签信息（记录可能已不存在），原因取格式化后的错误文案。
                TagModifyRecordDO failedRecord = tagModifyRecordRepository.selectById(id);
                TagModifyConfirmFailureVO failure = new TagModifyConfirmFailureVO();
                failure.setId(id);
                failure.setTagCode(failedRecord == null ? null : failedRecord.getTagCode());
                failure.setTagValue(failedRecord == null ? null : failedRecord.getTagValue());
                failure.setReason(serviceException.getMessage());
                failureList.add(failure);
            }
        }
        log.info("标签修改批量确认完成：请求 {} 条，成功 {} 条，失败 {} 条",
                sortedIdList.size(), successList.size(), failureList.size());
        TagModifyConfirmBatchRespVO respVO = new TagModifyConfirmBatchRespVO();
        respVO.setSuccessList(successList);
        respVO.setFailureList(failureList);
        return respVO;
    }

    /* ==================== 第一步：逐条校验与归一化 ==================== */

    /**
     * 校验单条提交项并归一化为待入库记录：参数/枚举、区间（纳秒归一、起 ≤ 止）、
     * 标签定义存在且启用（含目录链）、值格式、旧值（修改/删除必填并归一）；
     * 回填标签名称，值类型以标签定义为准。
     */
    private TagModifyRecordDO validateAndNormalize(int itemIndex, TagModifySubmitItemVO item,
                                                   Map<String, TagDefinitionDO> tagDefinitionByCodeMap,
                                                   Map<String, TagCategoryDO> tagCategoryByCodeMap) {
        if (!TagModifyOperationTypeEnum.isValid(item.getOperationType())) {
            throwItemInvalid(itemIndex, item, "操作类型不合法，仅支持 1新增/2修改/3删除");
        }
        boolean isDelete = TagModifyOperationTypeEnum.DELETE.getCode().equals(item.getOperationType());

        // 标签定义必须存在且启用，目录链全部启用才可用于打标。
        TagDefinitionDO tagDefinition = tagDefinitionByCodeMap.get(item.getTagCode());
        if (tagDefinition == null
                || !TagEnableStatusEnum.ENABLED.getCode().equals(tagDefinition.getStatus())) {
            throwItemInvalid(itemIndex, item, "标签不存在或未启用");
        }
        validateTagCategoryEnabled(itemIndex, item, tagDefinition, tagCategoryByCodeMap);

        // 值类型以标签定义为准，与前端传入不一致直接拒绝。
        if (!tagDefinition.getValueType().equals(item.getValueType())) {
            throwItemInvalid(itemIndex, item, "值类型与标签定义不一致（定义为 "
                    + tagDefinition.getValueType() + "）");
        }

        TagModifyRecordDO record = new TagModifyRecordDO();
        record.setClipNo(item.getClipNo());
        record.setTagCode(tagDefinition.getTagCode());
        record.setTagName(tagDefinition.getTagName());
        record.setValueType(tagDefinition.getValueType());
        record.setOperationType(item.getOperationType());
        record.setRecordStatus(TagModifyRecordStatusEnum.SUBMITTED.getCode());
        record.setTargetId(normalizeTargetId(item.getTargetId()));
        record.setRemark(item.getRemark());

        if (isDelete) {
            // DELETE 无新值。
            record.setTagValue(null);
            record.setTagValueNum(null);
        } else {
            if (item.getTagValue() == null || item.getTagValue().isBlank()) {
                throwItemInvalid(itemIndex, item, "新增/修改必须填写标签值");
            }
            // 值格式按类型校验；NUMBER 同时产出数值列。
            Double tagValueNum = validateTagValue(itemIndex, item, tagDefinition);
            record.setTagValue(item.getTagValue());
            record.setTagValueNum(item.getTagValueNum() != null ? item.getTagValueNum() : tagValueNum);
        }

        // 旧值处理：CREATE 无旧值（忽略入参）；UPDATE/DELETE 必传（原始行定位键，与键共同构成反馈身份）。
        // 旧值来自结果表历史数据，不校验是否在标签定义当前可选项内。
        if (TagModifyOperationTypeEnum.CREATE.getCode().equals(item.getOperationType())) {
            record.setTagValueOld(null);
            record.setTagValueNumOld(null);
        } else {
            String tagValueOld = item.getTagValueOld();
            if (tagValueOld == null) {
                throwItemInvalid(itemIndex, item, "修改/删除必须携带旧值 tagValueOld");
            }
            String valueType = tagDefinition.getValueType();
            boolean valuelessType = TagValueTypeEnum.NUMBER.getCode().equals(valueType)
                    || TagValueTypeEnum.BOOL.getCode().equals(valueType)
                    || TagValueTypeEnum.JSON.getCode().equals(valueType);
            if (tagValueOld.isBlank()) {
                if (!valuelessType) {
                    throwItemInvalid(itemIndex, item, "修改/删除的旧值不能为空白");
                }
                // valueless 类型（NUMBER/BOOL/JSON）摘要折叠值，反馈仅可删除，
                // 旧值归一为空串落库（满足 CHECK NOT NULL），存在性检查跳过。
                tagValueOld = "";
            }
            record.setTagValueOld(tagValueOld);
            if (TagValueTypeEnum.NUMBER.getCode().equals(valueType) && !tagValueOld.isBlank()) {
                try {
                    record.setTagValueNumOld(Double.parseDouble(tagValueOld));
                } catch (NumberFormatException numberFormatException) {
                    throwItemInvalid(itemIndex, item, "NUMBER 标签的旧值必须是数值");
                }
            }
        }

        // 三种操作均须携带区间：CREATE/UPDATE 是新区间；DELETE 是被删除目标的原区间
        // （定位在途废弃与确认写回用，指纹含区间）。
        Long startTime = parseNormalizedTime(itemIndex, item, item.getStartTime(), "起始时间");
        Long endTime = parseNormalizedTime(itemIndex, item, item.getEndTime(), "结束时间");
        if (startTime > endTime) {
            throwItemInvalid(itemIndex, item, "区间起始时间不能晚于结束时间");
        }
        record.setStartTime(startTime);
        record.setEndTime(endTime);
        record.setIdentityHash(buildIdentityHash(record));
        return record;
    }

    /** 标签所在目录及全部祖先目录均启用时，标签才允许用于打标（口径与标签结果写入一致）。 */
    private void validateTagCategoryEnabled(int itemIndex, TagModifySubmitItemVO item,
                                            TagDefinitionDO tagDefinition,
                                            Map<String, TagCategoryDO> tagCategoryByCodeMap) {
        TagCategoryDO tagCategory = tagCategoryByCodeMap.get(tagDefinition.getCategoryCode());
        while (tagCategory != null) {
            if (!TagEnableStatusEnum.ENABLED.getCode().equals(tagCategory.getStatus())) {
                throwItemInvalid(itemIndex, item, "标签所在目录未启用");
            }
            if (TagCategoryDO.ROOT_PARENT_CATEGORY_CODE.equals(tagCategory.getParentCategoryCode())) {
                return;
            }
            tagCategory = tagCategoryByCodeMap.get(tagCategory.getParentCategoryCode());
        }
        throwItemInvalid(itemIndex, item, "标签目录链路不完整");
    }

    /** 按标签值类型校验值格式，口径与标签结果写入一致；NUMBER 返回解析出的数值。 */
    @SuppressWarnings("unchecked")
    private Double validateTagValue(int itemIndex, TagModifySubmitItemVO item,
                                    TagDefinitionDO tagDefinition) {
        String tagValue = item.getTagValue();
        if (TagValueTypeEnum.NUMBER.getCode().equals(tagDefinition.getValueType())) {
            double tagNumericValue;
            try {
                tagNumericValue = Double.parseDouble(tagValue);
            } catch (NumberFormatException numberFormatException) {
                throwItemInvalid(itemIndex, item, "NUMBER 标签的值必须是数值");
                return null;
            }
            Object tagValueConfig = parseTagValueConfig(tagDefinition.getValueConfig());
            if (tagValueConfig instanceof Map<?, ?> tagValueConfigMap) {
                Object minimumTagValue = tagValueConfigMap.get("min");
                Object maximumTagValue = tagValueConfigMap.get("max");
                if (minimumTagValue instanceof Number && tagNumericValue < ((Number) minimumTagValue).doubleValue()
                        || maximumTagValue instanceof Number && tagNumericValue > ((Number) maximumTagValue).doubleValue()) {
                    throwItemInvalid(itemIndex, item, "标签值超出定义允许的范围");
                }
            }
            return tagNumericValue;
        }
        if (TagValueTypeEnum.BOOL.getCode().equals(tagDefinition.getValueType())) {
            if (!"true".equalsIgnoreCase(tagValue) && !"false".equalsIgnoreCase(tagValue)) {
                throwItemInvalid(itemIndex, item, "BOOL 标签的值必须是 true 或 false");
            }
        } else if (TagValueTypeEnum.ENUM.getCode().equals(tagDefinition.getValueType())) {
            Object tagValueConfig = parseTagValueConfig(tagDefinition.getValueConfig());
            if (!(tagValueConfig instanceof Collection<?> tagEnumValueCollection)
                    || !tagEnumValueCollection.contains(tagValue)) {
                throwItemInvalid(itemIndex, item, "标签值不在定义的可选项中");
            }
        } else {
            throwItemInvalid(itemIndex, item, "标签定义的值类型不支持人工打标（仅支持 ENUM/NUMBER/BOOL）");
        }
        return null;
    }

    /**
     * 解析并归一化时间戳：纳秒原样使用；低于纳秒纪元下限视为毫秒 ×10^6。
     * 以字符串传输防 JS 精度丢失，这里按 Long 解析。
     */
    private Long parseNormalizedTime(int itemIndex, TagModifySubmitItemVO item,
                                     String rawTime, String timeName) {
        if (rawTime == null || rawTime.isBlank()) {
            throwItemInvalid(itemIndex, item, timeName + "必填");
        }
        long timeValue;
        try {
            timeValue = Long.parseLong(rawTime.trim());
        } catch (NumberFormatException numberFormatException) {
            throwItemInvalid(itemIndex, item, timeName + "格式非法，必须是纳秒时间戳");
            return null;
        }
        if (timeValue <= 0) {
            throwItemInvalid(itemIndex, item, timeName + "必须是正数");
        }
        if (timeValue < NANO_EPOCH_LOWER_BOUND) {
            try {
                timeValue = Math.multiplyExact(timeValue, 1_000_000L);
            } catch (ArithmeticException arithmeticException) {
                throwItemInvalid(itemIndex, item, timeName + "数值超出范围");
            }
        }
        return timeValue;
    }

    /** 批量加载本批涉及的全部标签定义（去重分批）。 */
    private Map<String, TagDefinitionDO> loadTagDefinitions(List<TagModifySubmitItemVO> itemList) {
        Set<String> tagCodeSet = itemList.stream()
                .map(TagModifySubmitItemVO::getTagCode)
                .collect(Collectors.toSet());
        return tagDefinitionRepository.selectByTagDefinitionCodes(tagCodeSet).stream()
                .collect(Collectors.toMap(TagDefinitionDO::getTagCode, Function.identity(), (a, b) -> a));
    }

    /* ==================== 第二步：批内裁决 ==================== */

    /**
     * 批内裁决：同目标键（clip + 标签 + target，不含 tag_value——异值也算冲突）的 CREATE 记录
     * 按数组顺序处理，维护「存活列表」：同值区间重叠合并为并集（链式复查），
     * 异值区间重叠后者覆盖前者（被覆盖项移出存活列表、不落库、无审计——草稿语义同一用户原子提交），
     * 不相交区间保留多条；存活列表恒两两区间不相交。
     * 非 CREATE 记录（修改/删除）不参与裁决，原样保留。
     */
    private List<TagModifyRecordDO> resolveCreatesInBatch(List<TagModifyRecordDO> validatedRecordList) {
        List<TagModifyRecordDO> survivedRecordList = new ArrayList<>();
        // LinkedHashMap 保持首次出现顺序，同目标键的记录归入同一分组。
        Map<String, List<TagModifyRecordDO>> createRecordByTargetKeyMap = new LinkedHashMap<>();
        for (TagModifyRecordDO record : validatedRecordList) {
            if (!TagModifyOperationTypeEnum.CREATE.getCode().equals(record.getOperationType())) {
                survivedRecordList.add(record);
                continue;
            }
            createRecordByTargetKeyMap
                    .computeIfAbsent(buildTargetKey(record), key -> new ArrayList<>())
                    .add(record);
        }
        for (List<TagModifyRecordDO> groupRecordList : createRecordByTargetKeyMap.values()) {
            survivedRecordList.addAll(resolveCreateGroup(groupRecordList));
        }
        return survivedRecordList;
    }

    /**
     * 同一目标键分组内按数组顺序逐条裁决（最新优先）：
     * <ul>
     *   <li>当前记录与存活者同值且区间重叠（含共端点）→ 并集合并到该存活者
     *       （取最小起、最大止，重算指纹）；合并使区间扩大，须链式复查其余存活者；</li>
     *   <li>当前记录与存活者异值且区间重叠 → 当前记录更晚，该存活者被覆盖（移出列表）；</li>
     *   <li>无重叠 → 当前记录加入存活列表。</li>
     * </ul>
     */
    private List<TagModifyRecordDO> resolveCreateGroup(List<TagModifyRecordDO> groupRecordList) {
        List<TagModifyRecordDO> survivorList = new ArrayList<>();
        for (TagModifyRecordDO currentRecord : groupRecordList) {
            // activeRecord：当前记录自身，或其并入的存活者（并入后以存活者身份继续复查）。
            TagModifyRecordDO activeRecord = currentRecord;
            boolean settled = false;
            while (!settled) {
                boolean conflictFound = false;
                for (int survivorIndex = 0; survivorIndex < survivorList.size(); survivorIndex++) {
                    TagModifyRecordDO survivorRecord = survivorList.get(survivorIndex);
                    if (!isIntervalOverlapped(survivorRecord, activeRecord)) {
                        continue;
                    }
                    conflictFound = true;
                    if (survivorRecord.getTagValue().equals(activeRecord.getTagValue())) {
                        // 同值重叠：合并为并集，activeRecord 指向合并后的存活者，链式复查。
                        survivorRecord.setStartTime(Math.min(survivorRecord.getStartTime(), activeRecord.getStartTime()));
                        survivorRecord.setEndTime(Math.max(survivorRecord.getEndTime(), activeRecord.getEndTime()));
                        survivorRecord.setIdentityHash(buildIdentityHash(survivorRecord));
                        activeRecord = survivorRecord;
                    } else {
                        // 异值重叠：当前记录（含更晚提交）覆盖，被覆盖者移出存活列表。
                        survivorList.remove(survivorIndex);
                    }
                    // 存活列表或区间已变化，重新扫描。
                    break;
                }
                if (!conflictFound) {
                    // 无重叠：仅当 activeRecord 仍是当前记录本身（未并入任何存活者）时才入列。
                    if (activeRecord == currentRecord) {
                        survivorList.add(currentRecord);
                    }
                    settled = true;
                }
            }
        }
        return survivorList;
    }

    /** 目标键：clip + 标签 + target（target 已归一；不含 tag_value——异值也算冲突），同时用作咨询锁键。 */
    private String buildTargetKey(TagModifyRecordDO record) {
        return record.getClipNo() + "\u0001" + record.getTagCode() + "\u0001"
                + (record.getTargetId() == null ? "" : record.getTargetId());
    }

    /**
     * 批内裁决（UPDATE/DELETE）：同废弃键（clip + 标签 + target + 区间 + 旧值，全等）
     * 只保留数组最后一条，被覆盖项不落库；跨操作类型互废（UPDATE⇄DELETE），只认数组先后；
     * 不同旧值（多选的不同值）废弃键不同，互不干扰、可并存。
     * CREATE 记录已在 {@link #resolveCreatesInBatch} 裁决，此处原样保留。
     */
    private List<TagModifyRecordDO> resolveModifyDeletesInBatch(List<TagModifyRecordDO> recordList) {
        // 从后往前扫描，同键仅保留首次遇到（即数组最后一条），再反转恢复数组顺序。
        Set<String> seenSupersedeKeySet = new HashSet<>();
        List<TagModifyRecordDO> survivedRecordList = new ArrayList<>(recordList.size());
        for (int recordIndex = recordList.size() - 1; recordIndex >= 0; recordIndex--) {
            TagModifyRecordDO record = recordList.get(recordIndex);
            if (TagModifyOperationTypeEnum.CREATE.getCode().equals(record.getOperationType())
                    || seenSupersedeKeySet.add(buildSupersedeKey(record))) {
                survivedRecordList.add(record);
            }
        }
        Collections.reverse(survivedRecordList);
        return survivedRecordList;
    }

    /** 废弃键：目标键 + 区间 + 旧值（全等），UPDATE/DELETE 批内裁决与在途废弃共用。 */
    private String buildSupersedeKey(TagModifyRecordDO record) {
        return buildTargetKey(record) + "\u0001" + record.getStartTime() + "\u0001" + record.getEndTime()
                + "\u0001" + (record.getTagValueOld() == null ? "" : record.getTagValueOld());
    }

    /* ==================== 第三、四步：结果表查重与在途裁决 ==================== */

    /**
     * 单条存活 CREATE 记录的落库分发（咨询锁已持有，同键并发已串行化）：
     * 查同目标键在途 CREATE → 区间重叠（含共端点）者整条置废弃（状态 4，
     * 覆盖者写入被废弃记录的 updater/updaterName），不相交者并存；新记录入待插入列表。
     *
     * <p>废弃收集而非立即更新：同批多个不相交存活记录可能命中同一条在途记录，
     * 统一在插入前去重执行（见 submitBatch 第六步）。</p>
     */
    private void dispatchCreateRecord(TagModifyRecordDO survivedRecord, Long operatorId, String operatorName,
                                      List<TagModifyRecordDO> toInsertList,
                                      List<TagModifyRecordDO> toSupersedeList) {
        List<TagModifyRecordDO> inflightRecordList = tagModifyRecordRepository.selectInflightByTargetKey(
                survivedRecord.getClipNo(), survivedRecord.getTagCode(), survivedRecord.getTargetId());
        LocalDateTime supersedeTime = LocalDateTime.now();
        for (TagModifyRecordDO inflightRecord : inflightRecordList) {
            if (!isIntervalOverlapped(inflightRecord, survivedRecord)) {
                continue;
            }
            // 最新优先：旧的在途记录整条废弃。框架自动填充不覆盖非空字段，
            // updater / updaterName / updateTime 必须显式设置，否则覆盖者信息写不进去。
            inflightRecord.setRecordStatus(TagModifyRecordStatusEnum.SUPERSEDED.getCode());
            inflightRecord.setUpdater(String.valueOf(operatorId));
            inflightRecord.setUpdaterName(operatorName);
            inflightRecord.setUpdateTime(supersedeTime);
            toSupersedeList.add(inflightRecord);
        }
        toInsertList.add(survivedRecord);
    }

    /**
     * 单条存活 UPDATE/DELETE 记录的落库分发（咨询锁已持有，同键并发已串行化）：
     * 查废弃键全等（clip + 标签 + target + 区间 + 旧值）的在途 UPDATE/DELETE → 全部整条置废弃
     * （状态 4，覆盖者写入 updater/updaterName），跨操作类型互废，只认提交先后；新记录入待插入列表。
     *
     * <p>与 CREATE 裁决互不互通：不查也不废弃在途 CREATE。</p>
     */
    private void dispatchModifyDeleteRecord(TagModifyRecordDO survivedRecord, Long operatorId, String operatorName,
                                            List<TagModifyRecordDO> toInsertList,
                                            List<TagModifyRecordDO> toSupersedeList) {
        List<TagModifyRecordDO> inflightRecordList =
                tagModifyRecordRepository.selectInflightModifyDeleteBySupersedeKey(
                        survivedRecord.getClipNo(), survivedRecord.getTagCode(), survivedRecord.getTargetId(),
                        survivedRecord.getStartTime(), survivedRecord.getEndTime(), survivedRecord.getTagValueOld());
        LocalDateTime supersedeTime = LocalDateTime.now();
        for (TagModifyRecordDO inflightRecord : inflightRecordList) {
            // 最新优先：同键旧的在途记录整条废弃。框架自动填充不覆盖非空字段，
            // updater / updaterName / updateTime 必须显式设置，否则覆盖者信息写不进去。
            inflightRecord.setRecordStatus(TagModifyRecordStatusEnum.SUPERSEDED.getCode());
            inflightRecord.setUpdater(String.valueOf(operatorId));
            inflightRecord.setUpdaterName(operatorName);
            inflightRecord.setUpdateTime(supersedeTime);
            toSupersedeList.add(inflightRecord);
        }
        toInsertList.add(survivedRecord);
    }

    /**
     * 结果表查重（按操作类型分流，区间毫秒/纳秒归一后比较）：
     * <ul>
     *   <li>CREATE/UPDATE：按新值查，同业务键区间完全相同 →「数据已经存在」
     *       （UPDATE 改值目标不得与同区间既有行重复）；</li>
     *   <li>UPDATE/DELETE：旧值非空白时按旧值查，区间全等必须存在，
     *       否则「原标签记录不存在或已变更」（原始行定位键校验）；</li>
     *   <li>旧值空白（valueless 类型删除）跳过存在性检查——摘要无值，无法定位。</li>
     * </ul>
     * 整行原貌的快照抓拍仍属 confirm 阶段。
     */
    private void checkExistingTagResult(TagModifyRecordDO mergedRecord) {
        boolean isDelete = TagModifyOperationTypeEnum.DELETE.getCode().equals(mergedRecord.getOperationType());
        // CREATE/UPDATE：新值同区间已存在 → 拒绝。
        if (!isDelete) {
            List<TagResultDO> existingTagResultList = tagResultRepository.selectByBusinessKeyForModifyCheck(
                    mergedRecord.getClipNo(), mergedRecord.getTagCode(),
                    mergedRecord.getTagValue(), mergedRecord.getTargetId());
            for (TagResultDO existingTagResult : existingTagResultList) {
                if (isIntervalExactlyMatched(existingTagResult, mergedRecord)) {
                    throw exception(TAG_MODIFY_ALREADY_EXISTS, describeBusinessKey(mergedRecord));
                }
            }
        }
        // UPDATE/DELETE：旧值原行必须存在；旧值空白（valueless 删除）跳过。
        boolean isCreate = TagModifyOperationTypeEnum.CREATE.getCode().equals(mergedRecord.getOperationType());
        if (!isCreate && mergedRecord.getTagValueOld() != null && !mergedRecord.getTagValueOld().isBlank()) {
            List<TagResultDO> originalTagResultList = tagResultRepository.selectByBusinessKeyForModifyCheck(
                    mergedRecord.getClipNo(), mergedRecord.getTagCode(),
                    mergedRecord.getTagValueOld(), mergedRecord.getTargetId());
            boolean originalFound = false;
            for (TagResultDO originalTagResult : originalTagResultList) {
                if (isIntervalExactlyMatched(originalTagResult, mergedRecord)) {
                    originalFound = true;
                    break;
                }
            }
            if (!originalFound) {
                throw exception(TAG_MODIFY_ORIGINAL_NOT_FOUND, describeBusinessKey(mergedRecord));
            }
        }
    }

    /** 结果表行区间与记录区间是否全等（毫秒/纳秒归一后比较）。 */
    private boolean isIntervalExactlyMatched(TagResultDO tagResult, TagModifyRecordDO record) {
        Long normalizedStartTime = normalizeToNanos(tagResult.getStartTime());
        Long normalizedEndTime = normalizeToNanos(tagResult.getEndTime());
        return normalizedStartTime != null && normalizedStartTime.equals(record.getStartTime())
                && normalizedEndTime != null && normalizedEndTime.equals(record.getEndTime());
    }

    /** 区间是否重叠（含共端点）：A.start ≤ B.end 且 B.start ≤ A.end。 */
    private boolean isIntervalOverlapped(TagModifyRecordDO firstRecord, TagModifyRecordDO secondRecord) {
        if (firstRecord.getStartTime() == null || firstRecord.getEndTime() == null
                || secondRecord.getStartTime() == null || secondRecord.getEndTime() == null) {
            return false;
        }
        return firstRecord.getStartTime() <= secondRecord.getEndTime()
                && secondRecord.getStartTime() <= firstRecord.getEndTime();
    }

    /* ==================== 确认写回：定位原行 / 组装新行 ==================== */

    /**
     * 分区窗口内按业务键定位原行，Java 侧纳秒归一后筛区间全等行。
     * tagValue 空白（valueless 删除）时 SQL 不带值条件，仅键 + target + 区间定位。
     */
    private List<TagResultDO> locateOriginalRows(TagModifyRecordDO record, String tagValue,
                                                 List<CreateTimeWindow> timeWindows) {
        List<TagResultDO> candidateRows = tagResultRepository.selectOriginalRowsForConfirm(
                record.getClipNo(), record.getTagCode(), tagValue, record.getTargetId(), timeWindows);
        List<TagResultDO> matchedRows = new ArrayList<>();
        for (TagResultDO candidateRow : candidateRows) {
            if (isIntervalExactlyMatched(candidateRow, record)) {
                matchedRows.add(candidateRow);
            }
        }
        return matchedRows;
    }

    /**
     * 组装确认写回的新结果行（B 方案：纯插入，不走 createResults，字段约定参考
     * {@code TagResultServiceImpl.convertToDataObject}，映射集中此处维护）：
     * <ul>
     *   <li>身份列：UPDATE 继承原行首行（记录无 entity_type 列，FRAME-无-target 无法由 targetId 推导）；
     *       CREATE 按 targetId 推导 entity_type（有→FRAME，无→CLIP）；</li>
     *   <li>entity_vin：统一由 clipNo 解析（不查库、不依赖快照），解析失败 UPDATE 回退继承原行、CREATE 回退空串；</li>
     *   <li>标签内容取记录新值（tagValueNum 已在 submit 归一，NUMBER 双写直接落库）；</li>
     *   <li>来源复用 MANUAL（人工打标）：source = result_source = tagger_key，source_id = 记录id 溯源；</li>
     *   <li>creator/updater 显式空串，阻止自动填充把登录用户 ID 写入名称字段；
     *       createTime 不设置，插入自动填充为当月，恒在分区窗口内。</li>
     * </ul>
     */
    private TagResultDO buildConfirmResultRow(TagModifyRecordDO record, TagResultDO originalRow) {
        TagResultDO row = new TagResultDO();
        boolean isUpdate = originalRow != null;
        if (isUpdate) {
            row.setEntityType(originalRow.getEntityType());
            row.setEntityId(originalRow.getEntityId());
            row.setTargetId(originalRow.getTargetId());
        } else {
            row.setEntityType(record.getTargetId() != null ? "FRAME" : "CLIP");
            row.setEntityId(record.getClipNo());
            row.setTargetId(record.getTargetId());
        }
        String entityVin = parseVin(record.getClipNo());
        if (entityVin == null) {
            entityVin = isUpdate && originalRow.getEntityVin() != null ? originalRow.getEntityVin() : "";
        }
        row.setEntityVin(entityVin);
        row.setTagCode(record.getTagCode());
        row.setTagName(record.getTagName());
        row.setValueType(record.getValueType());
        row.setTagValue(record.getTagValue());
        row.setTagValueNum(record.getTagValueNum());
        row.setStartTime(record.getStartTime());
        row.setEndTime(record.getEndTime());
        row.setConfidence(1D);
        row.setStatus(TagResultStatusEnum.VALID.getCode());
        String manualSource = TagResultSourceEnum.MANUAL.getCode();
        row.setSource(manualSource);
        row.setResultSource(manualSource);
        row.setTaggerKey(manualSource);
        row.setSourceId(String.valueOf(record.getId()));
        row.setSourceExt("");
        TagTreeVersionDO activeVersion = tagDraftManager.getActiveVersionMetadata();
        row.setTagTreeVersion(activeVersion == null ? "" : activeVersion.getVersionCode());
        row.setCreator("");
        row.setUpdater("");
        return row;
    }

    /**
     * 从 clipNo 解析 entity_vin：命名规则 {@code clip_{entity_vin}_{yyyyMMdd}_{start17位}_{end17位}}，
     * entity_vin 自身可含下划线。去前缀 clip_、去末尾 3 段纯数字段（date/start/end），剩余即 entity_vin。
     * 例：clip_E2521_3318_20261116_20261116163744000_20261116163814000 → E2521_3318。
     * 不合规则（段数不足/末 3 段非纯数字/剩余为空）返回 null，由调用方兜底。
     */
    private String parseVin(String clipNo) {
        if (clipNo == null || !clipNo.startsWith("clip_")) {
            return null;
        }
        String[] segments = clipNo.split("_");
        if (segments.length < 5) {
            return null;
        }
        for (int segmentIndex = segments.length - 3; segmentIndex < segments.length; segmentIndex++) {
            String segment = segments[segmentIndex];
            if (segment.isEmpty()) {
                return null;
            }
            for (int charIndex = 0; charIndex < segment.length(); charIndex++) {
                if (!Character.isDigit(segment.charAt(charIndex))) {
                    return null;
                }
            }
        }
        String entityVin = String.join("_", Arrays.copyOfRange(segments, 1, segments.length - 3));
        return entityVin.isEmpty() ? null : entityVin;
    }

    /* ==================== 公共工具 ==================== */

    /** 批内身份指纹查重：同批两条记录指纹相同直接拒绝，避免撞唯一索引报数据库错误。 */
    private void checkIdentityHashDuplicate(List<TagModifyRecordDO> toInsertList) {
        Set<String> identityHashSet = new HashSet<>();
        for (TagModifyRecordDO record : toInsertList) {
            if (!identityHashSet.add(record.getIdentityHash())) {
                throw exception(TAG_MODIFY_SUBMIT_ITEM_INVALID, "-",
                        describeBusinessKey(record), "批内存在重复记录");
            }
        }
    }

    /**
     * 业务键指纹：operation_type + clip + 标签 + target + 段区间 + 旧值 + 新值 的 SHA-256，在途幂等。
     * 与唯一索引 {@code uk_modify_inflight_hash} 配合，同一反馈身份同时仅一条待确认记录。
     */
    private String buildIdentityHash(TagModifyRecordDO record) {
        String rawIdentity = String.join("\u0001",
                String.valueOf(record.getOperationType()),
                record.getClipNo(),
                record.getTagCode(),
                record.getTargetId() == null ? "" : record.getTargetId(),
                record.getStartTime() == null ? "" : String.valueOf(record.getStartTime()),
                record.getEndTime() == null ? "" : String.valueOf(record.getEndTime()),
                record.getTagValueOld() == null ? "" : record.getTagValueOld(),
                record.getTagValue() == null ? "" : record.getTagValue());
        try {
            MessageDigest messageDigest = MessageDigest.getInstance("SHA-256");
            byte[] digestBytes = messageDigest.digest(rawIdentity.getBytes(StandardCharsets.UTF_8));
            StringBuilder hexStringBuilder = new StringBuilder(digestBytes.length * 2);
            for (byte digestByte : digestBytes) {
                hexStringBuilder.append(String.format("%02x", digestByte));
            }
            return hexStringBuilder.toString();
        } catch (NoSuchAlgorithmException noSuchAlgorithmException) {
            // SHA-256 是 JDK 必备算法，理论不可达。
            throw new IllegalStateException("SHA-256 algorithm not available", noSuchAlgorithmException);
        }
    }

    /** targetId 归一：null/空白一律视为「无目标」，保证判重与合并口径一致。 */
    private String normalizeTargetId(String targetId) {
        return targetId == null || targetId.isBlank() ? null : targetId;
    }

    /** 结果表时间戳归一为纳秒（现状毫秒/纳秒混存）；空值原样返回。 */
    private Long normalizeToNanos(Long timeValue) {
        if (timeValue == null) {
            return null;
        }
        if (timeValue < NANO_EPOCH_LOWER_BOUND) {
            try {
                return Math.multiplyExact(timeValue, 1_000_000L);
            } catch (ArithmeticException arithmeticException) {
                return null;
            }
        }
        return timeValue;
    }

    private Object parseTagValueConfig(String tagValueConfig) {
        return tagValueConfig == null || tagValueConfig.isBlank()
                ? null : JsonUtils.parseObject(tagValueConfig, Object.class);
    }

    /** 业务键描述，用于错误提示定位（修改/删除追加旧值；CREATE 旧值为 null 自然省略）。 */
    private String describeBusinessKey(TagModifyRecordDO record) {
        return "clip=" + record.getClipNo()
                + ", 标签=" + record.getTagCode()
                + ", 值=" + record.getTagValue()
                + (record.getTagValueOld() == null ? "" : ", 旧值=" + record.getTagValueOld())
                + (record.getTargetId() == null ? "" : ", target=" + record.getTargetId())
                + (record.getStartTime() == null ? "" : ", 区间=[" + record.getStartTime() + "," + record.getEndTime() + "]");
    }

    /** 抛单条校验失败异常：数组下标（1-based）+ 业务键 + 失败原因，整批回滚。 */
    private void throwItemInvalid(int itemIndex, TagModifySubmitItemVO item, String reason) {
        String businessKey = "clip=" + item.getClipNo() + ", 标签=" + item.getTagCode()
                + (item.getTagValue() == null ? "" : ", 值=" + item.getTagValue());
        throw exception(TAG_MODIFY_SUBMIT_ITEM_INVALID, itemIndex + 1, businessKey, reason);
    }

    private TagModifyRecordRespVO toRespVO(TagModifyRecordDO record) {
        TagModifyRecordRespVO respVO = new TagModifyRecordRespVO();
        respVO.setId(record.getId());
        respVO.setClipNo(record.getClipNo());
        respVO.setTagCode(record.getTagCode());
        respVO.setTagName(record.getTagName());
        respVO.setTagValue(record.getTagValue());
        respVO.setTagValueOld(record.getTagValueOld());
        respVO.setValueType(record.getValueType());
        respVO.setStartTime(record.getStartTime() == null ? null : String.valueOf(record.getStartTime()));
        respVO.setEndTime(record.getEndTime() == null ? null : String.valueOf(record.getEndTime()));
        respVO.setTargetId(record.getTargetId());
        respVO.setOperationType(record.getOperationType());
        respVO.setRecordStatus(record.getRecordStatus());
        respVO.setOperatorName(record.getOperatorName());
        respVO.setUpdaterName(record.getUpdaterName());
        respVO.setRemark(record.getRemark());
        LocalDateTime createTime = record.getCreateTime();
        respVO.setCreateTime(createTime == null ? null : createTime.format(DISPLAY_TIME_FORMATTER));
        return respVO;
    }
}
