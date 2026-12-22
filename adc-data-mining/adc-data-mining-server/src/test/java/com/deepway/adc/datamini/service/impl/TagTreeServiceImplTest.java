package com.deepway.adc.datamini.service.impl;

import com.deepway.adc.datamini.controller.vo.tag.TagTreeNodeRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeTagRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeTagValueProgressRespVO;
import com.deepway.adc.datamini.convert.tag.TagTreeAssembler;
import com.deepway.adc.datamini.dal.dataobject.tag.TagTreeVersionDO;
import com.deepway.adc.datamini.dal.mapper.selectdb.TagProgressMapper;
import com.deepway.adc.datamini.dal.mapper.selectdb.dto.TagProgressRow;
import com.deepway.adc.datamini.enums.tag.TagEnableStatusEnum;
import com.deepway.adc.datamini.repository.tag.TagCategoryRepository;
import com.deepway.adc.datamini.repository.tag.TagDefinitionRepository;
import com.deepway.adc.datamini.repository.tag.TagTreeVersionRepository;
import com.deepway.adc.datamini.service.dto.tag.TagCategoryDTO;
import com.deepway.adc.datamini.service.dto.tag.TagDefinitionDTO;
import com.deepway.adc.datamini.service.dto.tag.TagTreeDTO;
import com.deepway.adc.datamini.service.support.TagDraftManager;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 标签树上线视图查询单元测试：打标进度必须挂在自己的独立树上，不得改写 /published 的共享缓存对象。
 *
 * <p>钉住的行为：</p>
 * <ul>
 *   <li>先调 progress 再调 published，published 返回的树不带 valueProgress（缓存不被污染）；</li>
 *   <li>published 的版本缓存照常命中，重复调用不再重新组装；</li>
 *   <li>progress 按 tagCode + tagValue 映射进度行，非 ENUM/BOOL 标签落到「无固定值」；</li>
 *   <li>无上线版本元数据时 progress 走 getActiveTree 基线，与 published 的分支口径一致。</li>
 * </ul>
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class TagTreeServiceImplTest {

    private static final String STATIC_OBJECT_TAG_CODE = "tag_participant_type_static_object";

    private static final String TEXT_TAG_CODE = "tag_road_description";

    @Mock
    private TagDraftManager tagDraftManager;
    @Mock
    private TagTreeVersionRepository tagTreeVersionRepository;
    @Mock
    private TagCategoryRepository tagCategoryRepository;
    @Mock
    private TagDefinitionRepository tagDefinitionRepository;
    @Mock
    private TagProgressMapper tagProgressMapper;

    @InjectMocks
    private TagTreeServiceImpl tagTreeService;

    @Test
    void shouldNotLeakProgressIntoPublishedCache() {
        when(tagDraftManager.getActiveVersionMetadata()).thenReturn(activeVersion());
        when(tagDraftManager.getPublishedTree()).thenAnswer(invocation -> publishedTree());
        when(tagProgressMapper.selectLatestTagProgress()).thenReturn(List.of(
                progressRow(STATIC_OBJECT_TAG_CODE, "锥桶", "是", 29971L, 1810L, 152L),
                progressRow(STATIC_OBJECT_TAG_CODE, "施工围挡", "否", 0L, 0L, 0L)));

        TagTreeRespVO progressTagTree = tagTreeService.getPublishedTagTreeWithProgress();
        TagTreeRespVO publishedTagTree = tagTreeService.getPublishedTagTree();
        TagTreeRespVO publishedTagTreeAgain = tagTreeService.getPublishedTagTree();

        List<TagTreeTagValueProgressRespVO> valueProgressList = firstTag(progressTagTree).getValueProgress();
        assertNotNull(valueProgressList, "progress 接口必须挂上打标进度");
        assertEquals(2, valueProgressList.size());
        TagTreeTagValueProgressRespVO coneProgress = valueProgressList.get(0);
        assertEquals("锥桶", coneProgress.getTagValue());
        assertTrue(coneProgress.getIsTagged());
        assertEquals(29971L, coneProgress.getTaggedClipCnt());
        assertEquals(1810L, coneProgress.getTaggedValuedClipCnt());
        assertEquals(152L, coneProgress.getTaggedFrameCnt());
        assertFalse(valueProgressList.get(1).getIsTagged(), "is_tagged 非「是」一律按未打标");

        assertNull(firstTag(publishedTagTree).getValueProgress(), "published 不得带上 progress 写入的字段");
        assertNull(firstTag(publishedTagTreeAgain).getValueProgress());
        assertSame(publishedTagTree, publishedTagTreeAgain, "published 的版本缓存应继续命中");
        verify(tagDraftManager, times(2)).getPublishedTree();
    }

    @Test
    void shouldFallBackToNoFixedValueForNonEnumTag() {
        when(tagDraftManager.getActiveVersionMetadata()).thenReturn(activeVersion());
        TagTreeDTO tagTree = publishedTree();
        tagTree.getTree().get(0).getTags().add(textTag());
        when(tagDraftManager.getPublishedTree()).thenReturn(tagTree);
        when(tagProgressMapper.selectLatestTagProgress()).thenReturn(List.of(progressRow(TEXT_TAG_CODE, "无固定值", "是", 7L, 3L, 1L)));

        List<TagTreeTagRespVO> tagList = firstNode(tagTreeService.getPublishedTagTreeWithProgress()).getTags();

        assertEquals(2, tagList.get(0).getValueProgress().size());
        List<TagTreeTagValueProgressRespVO> textProgressList = tagList.get(1).getValueProgress();
        assertEquals(1, textProgressList.size());
        assertEquals("无固定值", textProgressList.get(0).getTagValue());
        assertEquals(7L, textProgressList.get(0).getTaggedClipCnt());
    }

    @Test
    void shouldBuildProgressFromActiveTreeWhenNoActiveVersion() {
        when(tagDraftManager.getActiveVersionMetadata()).thenReturn(null);
        when(tagDraftManager.getActiveTree()).thenAnswer(invocation -> publishedTree());
        when(tagProgressMapper.selectLatestTagProgress()).thenReturn(List.of());

        TagTreeRespVO progressTagTree = tagTreeService.getPublishedTagTreeWithProgress();

        List<TagTreeTagValueProgressRespVO> valueProgressList = firstTag(progressTagTree).getValueProgress();
        assertEquals(2, valueProgressList.size());
        assertFalse(valueProgressList.get(0).getIsTagged(), "数仓无进度行时按未打标、计数归零");
        assertEquals(0L, valueProgressList.get(0).getTaggedClipCnt());
        verify(tagDraftManager).getActiveTree();
        verify(tagDraftManager, never()).getPublishedTree();
    }

    private static TagTreeVersionDO activeVersion() {
        TagTreeVersionDO tagTreeVersionDO = new TagTreeVersionDO();
        tagTreeVersionDO.setId(1L);
        tagTreeVersionDO.setVersionCode("v2.0.1");
        tagTreeVersionDO.setUpdateTime(LocalDateTime.of(2026, 11, 17, 10, 0));
        return tagTreeVersionDO;
    }

    /** 每次返回全新 DTO，与 TagDraftManager 的 deepCopy 口径一致 */
    private static TagTreeDTO publishedTree() {
        TagDefinitionDTO tagDefinitionDTO = new TagDefinitionDTO();
        tagDefinitionDTO.setTagCode(STATIC_OBJECT_TAG_CODE);
        tagDefinitionDTO.setTagName("静态物体");
        tagDefinitionDTO.setCategoryCode("cate_participant");
        tagDefinitionDTO.setValueType("ENUM");
        tagDefinitionDTO.setValueConfig(List.of("锥桶", "施工围挡"));
        tagDefinitionDTO.setStatus(TagEnableStatusEnum.ENABLED.getCode());

        TagCategoryDTO tagCategoryDTO = new TagCategoryDTO();
        tagCategoryDTO.setParentCategoryCode("");
        tagCategoryDTO.setCategoryCode("cate_participant");
        tagCategoryDTO.setCategoryName("参与者");
        tagCategoryDTO.setLevel(1);
        tagCategoryDTO.setCategoryPath("cate_participant");
        tagCategoryDTO.setSortOrder(1);
        tagCategoryDTO.setStatus(TagEnableStatusEnum.ENABLED.getCode());
        tagCategoryDTO.setChildren(new ArrayList<>());
        tagCategoryDTO.setTags(new ArrayList<>(List.of(tagDefinitionDTO)));

        TagTreeDTO tagTreeDTO = TagTreeAssembler.empty();
        tagTreeDTO.setVersionCode("v2.0.1");
        tagTreeDTO.getTree().add(tagCategoryDTO);
        return tagTreeDTO;
    }

    private static TagDefinitionDTO textTag() {
        TagDefinitionDTO tagDefinitionDTO = new TagDefinitionDTO();
        tagDefinitionDTO.setTagCode(TEXT_TAG_CODE);
        tagDefinitionDTO.setTagName("道路描述");
        tagDefinitionDTO.setCategoryCode("cate_participant");
        tagDefinitionDTO.setValueType("TEXT");
        tagDefinitionDTO.setStatus(TagEnableStatusEnum.ENABLED.getCode());
        return tagDefinitionDTO;
    }

    private static TagProgressRow progressRow(String tagCode, String tagValue, String isTagged, Long taggedClipCnt,
                                              Long taggedValuedClipCnt, Long taggedFrameCnt) {
        TagProgressRow tagProgressRow = new TagProgressRow();
        tagProgressRow.setTagCode(tagCode);
        tagProgressRow.setTagValue(tagValue);
        tagProgressRow.setIsTagged(isTagged);
        tagProgressRow.setTaggedClipCnt(taggedClipCnt);
        tagProgressRow.setTaggedValuedClipCnt(taggedValuedClipCnt);
        tagProgressRow.setTaggedFrameCnt(taggedFrameCnt);
        return tagProgressRow;
    }

    private static TagTreeNodeRespVO firstNode(TagTreeRespVO tagTreeRespVO) {
        return tagTreeRespVO.getTree().get(0);
    }

    private static TagTreeTagRespVO firstTag(TagTreeRespVO tagTreeRespVO) {
        return firstNode(tagTreeRespVO).getTags().get(0);
    }
}
