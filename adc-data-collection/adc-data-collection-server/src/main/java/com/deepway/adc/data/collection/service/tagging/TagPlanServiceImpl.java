package com.deepway.adc.data.collection.service.tagging;

import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagPlanDetailRespVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagPlanItemVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagPlanPageReqVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagPlanRespVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagPlanSaveReqVO;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagPlanDO;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagPlanItemDO;
import com.deepway.adc.data.collection.enums.tagging.TagPlanStatusEnum;
import com.deepway.adc.data.collection.repository.query.tagging.TagPlanQuery;
import com.deepway.adc.data.collection.repository.tagging.TagPlanItemRepository;
import com.deepway.adc.data.collection.repository.tagging.TagPlanRepository;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.common.util.object.BeanUtils;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.validation.annotation.Validated;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;

import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_PLAN_DATE_INVALID;
import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_PLAN_NOT_EXISTS;
import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_PLAN_NO_TAG_SELECTED;
import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_PLAN_VEHICLE_EMPTY;
import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;

/**
 * 打标计划 Service 实现。
 */
@Service
@Validated
@Slf4j
public class TagPlanServiceImpl implements TagPlanService {

    /** 业务时区，与打标台 openTask 取当天保持一致。 */
    private static final ZoneId ZONE_SHANGHAI = ZoneId.of("Asia/Shanghai");

    @Resource
    private TagPlanRepository tagPlanRepository;
    @Resource
    private TagPlanItemRepository tagPlanItemRepository;

    @Override
    @Transactional(rollbackFor = Exception.class)
    public Long createPlan(TagPlanSaveReqVO reqVO) {
        validatePlanReq(reqVO);
        TagPlanDO plan = BeanUtils.toBean(reqVO, TagPlanDO.class);
        plan.setId(null);
        plan.setPlanNo(generatePlanNo());
        plan.setPlanStatus(TagPlanStatusEnum.RUNNING.getCode());
        plan.setItemCount(reqVO.getItems().size());
        tagPlanRepository.insert(plan);
        log.info("[createPlan] 计划已创建，planId={}, planNo={}, planName={}, itemCount={}", plan.getId(), plan.getPlanNo(), plan.getPlanName(), plan.getItemCount());

        // 明细逐条插入，sortOrder 缺省时按提交顺序补号。
        int sort = 0;
        for (TagPlanItemVO itemVO : reqVO.getItems()) {
            TagPlanItemDO item = BeanUtils.toBean(itemVO, TagPlanItemDO.class);
            item.setId(null);
            item.setPlanId(plan.getId());
            item.setSortOrder(itemVO.getSortOrder() != null ? itemVO.getSortOrder() : sort);
            tagPlanItemRepository.insert(item);
            sort++;
        }
        log.info("[createPlan] 计划明细已写入，planId={}, itemCount={}", plan.getId(), sort);
        return plan.getId();
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void updatePlan(TagPlanSaveReqVO reqVO) {
        if (reqVO.getId() == null) {
            throw exception(TAG_PLAN_NOT_EXISTS);
        }
        validatePlanReq(reqVO);
        TagPlanDO existing = tagPlanRepository.selectById(reqVO.getId());
        if (existing == null) {
            throw exception(TAG_PLAN_NOT_EXISTS);
        }
        TagPlanDO plan = BeanUtils.toBean(reqVO, TagPlanDO.class);
        // planNo / planStatus 不随修改变更，保持链接与状态稳定。
        plan.setPlanNo(existing.getPlanNo());
        plan.setPlanStatus(existing.getPlanStatus());
        plan.setItemCount(reqVO.getItems().size());
        tagPlanRepository.update(plan);
        log.info("[updatePlan] 计划主表已更新，planId={}, itemCount={}", plan.getId(), plan.getItemCount());

        // 复活式覆盖明细：先软删全部，再对每个新明细复活同键旧行或插入新行，保证 plan_item_id 稳定。
        int deleted = tagPlanItemRepository.deleteByPlanId(reqVO.getId());
        log.info("[updatePlan] 已软删原明细，planId={}, deletedCount={}", reqVO.getId(), deleted);
        int sort = 0;
        int revived = 0;
        int inserted = 0;
        for (TagPlanItemVO itemVO : reqVO.getItems()) {
            int sortOrder = itemVO.getSortOrder() != null ? itemVO.getSortOrder() : sort;
            TagPlanItemDO found = tagPlanItemRepository.selectByUniqueKeyIncludeDeleted(reqVO.getId(), itemVO.getTagCode(), itemVO.getTagValue());
            if (found != null) {
                // 命中同键旧行（多为刚软删的），复活并刷新快照，沿用原 id。
                found.setTagName(itemVO.getTagName());
                found.setCategoryCode(itemVO.getCategoryCode());
                found.setValueType(itemVO.getValueType());
                found.setSortOrder(sortOrder);
                tagPlanItemRepository.reviveById(found);
                revived++;
            } else {
                TagPlanItemDO item = BeanUtils.toBean(itemVO, TagPlanItemDO.class);
                item.setId(null);
                item.setPlanId(reqVO.getId());
                item.setSortOrder(sortOrder);
                tagPlanItemRepository.insert(item);
                inserted++;
            }
            sort++;
        }
        log.info("[updatePlan] 计划明细复活式覆盖完成，planId={}, revived={}, inserted={}", reqVO.getId(), revived, inserted);
    }

    @Override
    public void closePlan(Long id) {
        TagPlanDO existing = tagPlanRepository.selectById(id);
        if (existing == null) {
            throw exception(TAG_PLAN_NOT_EXISTS);
        }
        TagPlanDO plan = new TagPlanDO();
        plan.setId(id);
        plan.setPlanStatus(TagPlanStatusEnum.CLOSED.getCode());
        tagPlanRepository.update(plan);
        log.info("[closePlan] 计划已关闭，planId={}, planNo={}", id, existing.getPlanNo());
    }

    @Override
    public int closeExpiredPlans() {
        LocalDate today = LocalDate.now(ZONE_SHANGHAI);
        int closed = tagPlanRepository.closeExpiredPlans(today);
        log.info("[closeExpiredPlans] 到期计划自动关闭完成，today={}, closedCount={}", today, closed);
        return closed;
    }

    @Override
    public String resetPlanLink(Long id) {
        TagPlanDO existing = tagPlanRepository.selectById(id);
        if (existing == null) {
            throw exception(TAG_PLAN_NOT_EXISTS);
        }
        String newPlanNo = generatePlanNo();
        TagPlanDO plan = new TagPlanDO();
        plan.setId(id);
        plan.setPlanNo(newPlanNo);
        tagPlanRepository.update(plan);
        log.info("[resetPlanLink] 计划链接已重置，planId={}, oldPlanNo={}, newPlanNo={}", id, existing.getPlanNo(), newPlanNo);
        return newPlanNo;
    }

    @Override
    public PageResult<TagPlanRespVO> getPlanPage(TagPlanPageReqVO reqVO) {
        TagPlanQuery query = BeanUtils.toBean(reqVO, TagPlanQuery.class);
        PageResult<TagPlanDO> pageResult = tagPlanRepository.selectPage(query);
        return BeanUtils.toBean(pageResult, TagPlanRespVO.class);
    }

    @Override
    public TagPlanDetailRespVO getPlanDetail(Long id) {
        TagPlanDO plan = tagPlanRepository.selectById(id);
        if (plan == null) {
            throw exception(TAG_PLAN_NOT_EXISTS);
        }
        TagPlanDetailRespVO detail = BeanUtils.toBean(plan, TagPlanDetailRespVO.class);
        List<TagPlanItemDO> items = tagPlanItemRepository.selectListByPlanId(id);
        detail.setItems(BeanUtils.toBean(items, TagPlanDetailRespVO.TagPlanItemRespVO.class));
        return detail;
    }

    /** 计划保存前的入参校验：明细非空、车辆白名单非空、日期区间合法。 */
    private void validatePlanReq(TagPlanSaveReqVO reqVO) {
        if (reqVO.getItems() == null || reqVO.getItems().isEmpty()) {
            throw exception(TAG_PLAN_NO_TAG_SELECTED);
        }
        if (reqVO.getVehicleScope() == null || reqVO.getVehicleScope().isEmpty()) {
            throw exception(TAG_PLAN_VEHICLE_EMPTY);
        }
        if (reqVO.getDateFrom() != null && reqVO.getDateTo() != null && reqVO.getDateTo().isBefore(reqVO.getDateFrom())) {
            throw exception(TAG_PLAN_DATE_INVALID);
        }
    }

    /** 生成 32 位 URL-safe 计划号，兼作共享链接令牌。 */
    private String generatePlanNo() {
        return UUID.randomUUID().toString().replace("-", "");
    }
}
