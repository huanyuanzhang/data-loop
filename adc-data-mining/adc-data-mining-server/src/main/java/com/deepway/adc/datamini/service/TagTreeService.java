package com.deepway.adc.datamini.service;

import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeCurrentChangeRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeNodeListRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeNodeQueryReqVO;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeTagPageReqVO;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeTagRespVO;

import java.util.List;

/**
 * 标签树统一查询 Service。
 */
public interface TagTreeService {

    /** 获取当前上线版本中仅包含启用目录、启用标签和值配置的可用标签树。 */
    TagTreeRespVO getPublishedTagTree();

    /** 获取当前上线标签树并附加最新打标进度。 */
    TagTreeRespVO getPublishedTagTreeWithProgress();

    /** 获取当前草稿全量标签树；无变更版本时返回以上线树为基线的虚拟草稿。 */
    TagTreeCurrentChangeRespVO getCurrentChangeTagTree();

    /** 按父目录查询指定范围内的直接下级目录。 */
    TagTreeNodeListRespVO getTagTreeNodeList(TagTreeNodeQueryReqVO tagTreeNodeQueryReqVO);

    /** 分页查询指定范围内某个目录直接挂载的标签。 */
    PageResult<TagTreeTagRespVO> getTagTreeTagPage(TagTreeTagPageReqVO tagTreeTagPageReqVO);

    /**
     * 按目录编码展开该目录及其全部子孙目录下的标签编码，供跨服务按目录筛选打标记录。
     *
     * <p>目录编码为空或不存在时返回空集合，与标签结果分页的 categoryCode 兜底口径一致，不抛异常。</p>
     */
    List<String> listDescendantTagCodes(String categoryCode);

}
