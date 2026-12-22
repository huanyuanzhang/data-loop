package com.deepway.adc.datamini.api.tag;

import com.deepway.adc.datamini.api.tag.dto.TagResultBatchSaveReqDTO;
import com.deepway.adc.datamini.api.tag.dto.TagResultDeleteByEntityReqDTO;
import com.deepway.adc.datamini.api.tag.dto.TagResultListByEntityReqDTO;
import com.deepway.adc.datamini.api.tag.dto.TagResultRespDTO;
import com.deepway.adc.datamini.enums.ApiConstants;
import com.deepway.adc.framework.common.pojo.CommonResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;

import java.util.List;

@FeignClient(name = ApiConstants.NAME)
@Tag(name = "RPC 服务 - 标签结果")
public interface TagResultApi {

    String PREFIX = ApiConstants.PREFIX + "/tag-result";

    @PostMapping(PREFIX + "/create")
    @Operation(summary = "批量写入标签结果")
    CommonResult<Boolean> createTagResult(@Valid @RequestBody TagResultBatchSaveReqDTO tagResultBatchSaveReqDTO);

    @PostMapping(PREFIX + "/delete-by-entity")
    @Operation(summary = "按实体身份删除指定来源的标签结果")
    CommonResult<Integer> deleteByEntity(@Valid @RequestBody TagResultDeleteByEntityReqDTO tagResultDeleteByEntityReqDTO);

    @PostMapping(PREFIX + "/list-by-entity")
    @Operation(summary = "按实体身份查询标签结果")
    CommonResult<List<TagResultRespDTO>> listByEntity(@Valid @RequestBody TagResultListByEntityReqDTO tagResultListByEntityReqDTO);

}
