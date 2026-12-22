package com.deepway.adc.data.collection.service.tagging.support;

import com.deepway.adc.data.collection.enums.tagging.TagResultWriteEnum;
import com.deepway.adc.datamini.api.tag.TagResultApi;
import com.deepway.adc.datamini.api.tag.dto.TagResultBatchSaveReqDTO;
import com.deepway.adc.datamini.api.tag.dto.TagResultDeleteByEntityReqDTO;
import com.deepway.adc.datamini.api.tag.dto.TagResultListByEntityReqDTO;
import com.deepway.adc.datamini.api.tag.dto.TagResultRespDTO;
import com.deepway.adc.datamini.api.tag.dto.TagResultSaveReqDTO;
import com.deepway.adc.datamini.enums.TagResultSourceEnum;
import com.deepway.adc.framework.common.pojo.CommonResult;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.util.List;
import java.time.LocalDateTime;

import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_RESULT_RPC_FAILED;
import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;

/**
 * 标签结果跨服务写入 Manager，封装对 mining {@link TagResultApi} 的 Feign 调用。
 *
 * <p>匹配引擎只产出 DTO，落库由本 Manager 统一收口：成功校验 CommonResult，
 * 失败转业务错误码 TAG_RESULT_RPC_FAILED，不让 Feign 原始异常穿透到消费者。</p>
 */
@Component
@Slf4j
public class TagResultRpcManager {

    /** 本链路会写入的结果来源；重匹配「先删后写」只删这些，不碰 AI / 挖掘等其他来源的行；详情查询也只返回这些来源的结果。 */
    private static final List<TagResultSourceEnum> OWNED_SOURCES = List.of(TagResultSourceEnum.DC_MANUAL, TagResultSourceEnum.DC_HISTORY_MANUAL);

    @Resource
    private TagResultApi tagResultApi;

    /**
     * 批量写入 CLIP 标签结果。空列表直接跳过，不发起无意义 RPC。
     */
    public void writeResults(List<TagResultSaveReqDTO> results) {
        if (results == null || results.isEmpty()) {
            log.info("[writeResults] 无结果需写入，跳过 RPC");
            return;
        }
        TagResultBatchSaveReqDTO reqDTO = new TagResultBatchSaveReqDTO();
        reqDTO.setResults(results);
        log.info("[writeResults] 开始写入标签结果，rowCount={}", results.size());
        CommonResult<Boolean> result;
        try {
            result = tagResultApi.createTagResult(reqDTO);
        } catch (RuntimeException e) {
            log.error("[writeResults] 调用 mining 写入标签结果异常，rowCount={}", results.size(), e);
            throw exception(TAG_RESULT_RPC_FAILED, e.getMessage());
        }
        if (result == null || !result.isSuccess()) {
            String msg = result == null ? "空响应" : result.getMsg();
            log.error("[writeResults] mining 写入标签结果失败，rowCount={}, msg={}", results.size(), msg);
            throw exception(TAG_RESULT_RPC_FAILED, msg);
        }
        log.info("[writeResults] 标签结果写入成功，rowCount={}", results.size());
    }

    /**
     * 删除某 CLIP 的旧结果，重匹配「先删后写」用。本链路写入的两个来源都删，避免重跑堆重复行。
     *
     * @param clipId CLIP 全名，即 entity_id
     * @return 删除行数
     */
    public int deleteByClip(String clipId) {
        int deletedCount = 0;
        for (TagResultSourceEnum source : OWNED_SOURCES) {
            deletedCount += deleteByClipSource(clipId, source.getCode());
        }
        log.info("[deleteByClip] CLIP 旧结果删除完成，clipId={}, sources={}, deletedCount={}", clipId, OWNED_SOURCES, deletedCount);
        return deletedCount;
    }

    /** 按单个来源删除；mining 侧以 entity_type + entity_id + source 限定责任边界，source 必填。 */
    private int deleteByClipSource(String clipId, String source) {
        TagResultDeleteByEntityReqDTO reqDTO = new TagResultDeleteByEntityReqDTO();
        reqDTO.setEntityType(TagResultWriteEnum.ENTITY_TYPE_CLIP.getCode());
        reqDTO.setEntityId(clipId);
        reqDTO.setSource(source);
        log.info("[deleteByClip] 开始删除 CLIP 旧结果，clipId={}, source={}", clipId, source);
        CommonResult<Integer> result;
        try {
            result = tagResultApi.deleteByEntity(reqDTO);
        } catch (RuntimeException e) {
            log.error("[deleteByClip] 调用 mining 删除标签结果异常，clipId={}, source={}", clipId, source, e);
            throw exception(TAG_RESULT_RPC_FAILED, e.getMessage());
        }
        if (result == null || !result.isSuccess()) {
            String msg = result == null ? "空响应" : result.getMsg();
            log.error("[deleteByClip] mining 删除标签结果失败，clipId={}, source={}, msg={}", clipId, source, msg);
            throw exception(TAG_RESULT_RPC_FAILED, msg);
        }
        return result.getData() == null ? 0 : result.getData();
    }

    /**
     * 查询一个 CLIP 在指定创建时间分区范围内、结果来源为数采两个来源的标签结果。
     * 其他来源（人工 / AI / 挖掘等）写给同一 CLIP 的行不属于本链路匹配结果，不返回。
     */
    public List<TagResultRespDTO> listByClip(String clipId, LocalDateTime createTimeStart,
                                             LocalDateTime createTimeEnd) {
        TagResultListByEntityReqDTO reqDTO = new TagResultListByEntityReqDTO();
        reqDTO.setEntityType(TagResultWriteEnum.ENTITY_TYPE_CLIP.getCode());
        reqDTO.setEntityId(clipId);
        reqDTO.setResultSources(OWNED_SOURCES.stream().map(TagResultSourceEnum::getCode).toList());
        reqDTO.setCreateTimeStart(createTimeStart);
        reqDTO.setCreateTimeEnd(createTimeEnd);
        CommonResult<List<TagResultRespDTO>> result;
        try {
            result = tagResultApi.listByEntity(reqDTO);
        } catch (RuntimeException e) {
            log.error("[listByClip] 调用 mining 查询标签结果异常，clipId={}, createTimeStart={}, createTimeEnd={}",
                    clipId, createTimeStart, createTimeEnd, e);
            throw exception(TAG_RESULT_RPC_FAILED, e.getMessage());
        }
        if (result == null || !result.isSuccess()) {
            String msg = result == null ? "空响应" : result.getMsg();
            log.error("[listByClip] mining 查询标签结果失败，clipId={}, msg={}", clipId, msg);
            throw exception(TAG_RESULT_RPC_FAILED, msg);
        }
        return result.getData() == null ? List.of() : result.getData();
    }
}
