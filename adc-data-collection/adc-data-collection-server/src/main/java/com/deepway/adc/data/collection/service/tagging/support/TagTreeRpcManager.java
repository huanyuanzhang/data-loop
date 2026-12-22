package com.deepway.adc.data.collection.service.tagging.support;

import com.deepway.adc.datamini.api.tag.TagTreeApi;
import com.deepway.adc.framework.common.pojo.CommonResult;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.util.List;

import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_TREE_RPC_FAILED;
import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;

/**
 * 标签树跨服务查询 Manager，封装对 mining {@link TagTreeApi} 的 Feign 调用。
 *
 * <p>collection 侧不持有标签树，记录页按目录筛选时需要把 categoryCode 展开成含子级的 tagCode 集合。
 * 成功校验 CommonResult，失败转业务错误码 TAG_TREE_RPC_FAILED，不让 Feign 原始异常穿透到调用方。</p>
 */
@Component
@Slf4j
public class TagTreeRpcManager {

    @Resource
    private TagTreeApi tagTreeApi;

    /**
     * 按目录编码展开该目录及全部子孙目录下的标签编码。目录为空直接返回空集合，不发起 RPC。
     *
     * @param categoryCode 标签目录编码
     * @return 目录子树下的全部标签编码；目录不存在时为空集合
     */
    public List<String> listDescendantTagCodes(String categoryCode) {
        if (categoryCode == null || categoryCode.isBlank()) {
            return List.of();
        }
        log.info("[listDescendantTagCodes] 开始展开标签目录，categoryCode={}", categoryCode);
        CommonResult<List<String>> result;
        try {
            result = tagTreeApi.listDescendantTagCodes(categoryCode);
        } catch (RuntimeException e) {
            log.error("[listDescendantTagCodes] 调用 mining 展开标签目录异常，categoryCode={}", categoryCode, e);
            throw exception(TAG_TREE_RPC_FAILED, e.getMessage());
        }
        if (result == null || !result.isSuccess()) {
            String msg = result == null ? "空响应" : result.getMsg();
            log.error("[listDescendantTagCodes] mining 展开标签目录失败，categoryCode={}, msg={}", categoryCode, msg);
            throw exception(TAG_TREE_RPC_FAILED, msg);
        }
        List<String> tagCodeList = result.getData() == null ? List.of() : result.getData();
        log.info("[listDescendantTagCodes] 标签目录展开完成，categoryCode={}, tagCodeCount={}", categoryCode, tagCodeList.size());
        return tagCodeList;
    }
}
