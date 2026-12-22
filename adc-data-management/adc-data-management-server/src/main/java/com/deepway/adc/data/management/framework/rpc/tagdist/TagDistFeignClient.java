package com.deepway.adc.data.management.framework.rpc.tagdist;

import com.deepway.adc.data.management.framework.rpc.tagdist.TagDistFeignConfig;
import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;

/**
 * 数据集标签分布 Feign 客户端（阿里云 API 网关，AppCode 鉴权）
 */
@FeignClient(
        name = "tagDistFeignClient",
        url = "${adc.data.biz.dataset-tag-dist-base-url:http://07d170efc3ed426aa8d3de4c514e9ea4-cn-hangzhou.alicloudapi.com}",
        configuration = TagDistFeignConfig.class
)
public interface TagDistFeignClient {

    /**
     * 按数据集版本分页查询标签总览（场景维度统计）
     *
     * @param datasetId 数据集 ID
     * @param versionId 数据集版本 ID
     * @param pageNum   页码（从 1 开始）
     * @param pageSize  每页条数
     */
    @GetMapping("/dataset/tag/overview")
    TagOverviewResultResp getTagOverview(@RequestParam("dataset_id") Long datasetId,
                                         @RequestParam("version_id") Long versionId,
                                         @RequestParam("pageNum") Integer pageNum,
                                         @RequestParam("pageSize") Integer pageSize);

    /**
     * 按二级场景分页查询标签 KEY 统计（tag_code 由调用方传入，通常为 ALL；l3_code 可选，过滤三级场景）
     */
    @GetMapping("/dataset/tag/keys")
    TagPageResultResp<TagPageData<TagKeyItemResp>> getTagKeys(@RequestParam("dataset_id") Long datasetId,
                                                              @RequestParam("version_id") Long versionId,
                                                              @RequestParam("tag_code") String tagCode,
                                                              @RequestParam("pageNum") Integer pageNum,
                                                              @RequestParam("pageSize") Integer pageSize,
                                                              @RequestParam(value = "l3_code", required = false) String l3Code,
                                                              @RequestParam("l2_code") String l2Code);

    /**
     * 按二级场景分页查询标签分布明细（NUMBER 类型分桶 / ENUM 类型枚举值；tag_code、only_hit 由调用方传入；l3_code 可选，过滤三级场景）
     */
    @GetMapping("/dataset/tag/detail")
    TagPageResultResp<TagPageData<TagDetailItemResp>> getTagDetail(@RequestParam("dataset_id") Long datasetId,
                                                                   @RequestParam("version_id") Long versionId,
                                                                   @RequestParam("tag_code") String tagCode,
                                                                   @RequestParam("only_hit") Integer onlyHit,
                                                                   @RequestParam("pageNum") Integer pageNum,
                                                                   @RequestParam("pageSize") Integer pageSize,
                                                                   @RequestParam(value = "l3_code",required = false) String l3Code,
                                                                   @RequestParam("l2_code") String l2Code);

}
