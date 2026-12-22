package com.deepway.adc.datamini.api.tag;

import com.deepway.adc.datamini.api.tag.dto.resp.TagTreeRespDTO;
import com.deepway.adc.datamini.enums.ApiConstants;
import com.deepway.adc.framework.common.pojo.CommonResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.annotation.security.PermitAll;
import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;

import java.util.List;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

/**
 * 标签树
 *
 */
@FeignClient(name = ApiConstants.NAME)
@Tag(name = "RPC 服务 - 标签树")
public interface TagTreeApi {

    String PREFIX = ApiConstants.PREFIX + "/tag-tree";

    @GetMapping(PREFIX + "/list-descendant-tag-codes")
    @Operation(summary = "按目录编码展开该目录及全部子孙目录下的标签编码")
    CommonResult<List<String>> listDescendantTagCodes(@RequestParam("categoryCode") String categoryCode);


    @GetMapping(PREFIX + "/published")
    @Operation(summary = "获取全量当前上线可用标签树")
    CommonResult<TagTreeRespDTO> getPublishedTagTree();


}
