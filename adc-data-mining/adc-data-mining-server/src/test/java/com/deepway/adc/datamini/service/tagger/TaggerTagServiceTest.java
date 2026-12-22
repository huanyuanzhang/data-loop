package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.controller.vo.tag.TagTreeNodeRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeTagRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerErrorCodes;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerTagItemReqVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerTagRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerTagSaveRespVO;
import com.deepway.adc.datamini.dal.dataobject.TaggerTagCountDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerTagDO;
import com.deepway.adc.datamini.repository.TaggerTagRepository;
import com.deepway.adc.datamini.service.TagTreeService;
import com.deepway.adc.framework.common.exception.ServiceException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Tagger 标签关联服务单元测试：清单读取、批量保存（发布树校验 + 幂等）、单条删除、按标签删除与两个聚合查询。
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class TaggerTagServiceTest {

    private static final String TAGGER_CODE = "LaneTagger";
    private static final String ENUM_TAG_CODE = "tag_road_facility";
    private static final String ENUM_TAG_VALUE = "标识牌";
    private static final String NUMBER_TAG_CODE = "tag_participant_attr_distance";

    @Mock
    private TaggerTagRepository taggerTagRepository;
    @Mock
    private TagTreeService tagTreeService;

    @InjectMocks
    private TaggerTagService taggerTagService;

    /** 发布树：一级目录 → 二级目录 → 标签，用于覆盖递归拍平 */
    @BeforeEach
    void stubPublishedTree() {
        TagTreeNodeRespVO leafCategory = new TagTreeNodeRespVO();
        leafCategory.setCategoryCode("c_road");
        leafCategory.setTags(List.of(enumTag(List.of(ENUM_TAG_VALUE, "锥桶")), numberTag()));
        TagTreeNodeRespVO rootCategory = new TagTreeNodeRespVO();
        rootCategory.setCategoryCode("c_root");
        rootCategory.setChildren(List.of(leafCategory));
        TagTreeRespVO tree = new TagTreeRespVO();
        tree.setTree(List.of(rootCategory));
        when(tagTreeService.getPublishedTagTree()).thenReturn(tree);
    }

    // ---------------- ② 清单查询 ----------------

    @Test
    void listMapsValueGrainRowsToRespVO() {
        when(taggerTagRepository.selectByTaggerCode(TAGGER_CODE)).thenReturn(List.of(enumRow(11L), numberRow(12L)));

        List<TaggerTagRespVO> rows = taggerTagService.list(TAGGER_CODE);

        assertEquals(2, rows.size());
        assertEquals(11L, rows.get(0).getId());
        assertEquals(TAGGER_CODE, rows.get(0).getTaggerCode());
        assertEquals(ENUM_TAG_CODE, rows.get(0).getTagCode());
        assertEquals(ENUM_TAG_VALUE, rows.get(0).getTagValue());
        assertEquals("ENUM", rows.get(0).getTagValueType());
        assertEquals("", rows.get(1).getTagValue());
        assertEquals("NUMBER", rows.get(1).getTagValueType());
        assertEquals("最小纵向间距 min_gap（m），round 2 位", rows.get(1).getRemark());
    }

    /** 不校验登记状态：未登记打标器的清单同样可读，且不查 tagger 表 */
    @Test
    void listReadsUnregisteredTagger() {
        TaggerTagDO coneRow = enumRow(211L);
        coneRow.setTaggerCode("ConeChannelTagger");
        when(taggerTagRepository.selectByTaggerCode("ConeChannelTagger")).thenReturn(List.of(coneRow));

        List<TaggerTagRespVO> rows = taggerTagService.list("  ConeChannelTagger  ");

        assertEquals(1, rows.size());
        assertEquals("ConeChannelTagger", rows.get(0).getTaggerCode());
    }

    @Test
    void listRejectsBlankTaggerCode() {
        ServiceException e = assertThrows(ServiceException.class, () -> taggerTagService.list("   "));

        assertEquals(TaggerErrorCodes.PARAM_INVALID, e.getCode());
        verifyNoInteractions(taggerTagRepository);
    }

    // ---------------- ③ 批量保存 ----------------

    @Test
    void batchSaveDerivesValueTypeFromPublishedTree() {
        when(taggerTagRepository.insert(any())).thenReturn(1);

        TaggerTagSaveRespVO resp = taggerTagService.batchSave(TAGGER_CODE,
                List.of(item(ENUM_TAG_CODE, ENUM_TAG_VALUE, "误检来源：立牌"), item(NUMBER_TAG_CODE, null, "min_gap 口径")));

        assertEquals(2, resp.getAdded());
        assertEquals(0, resp.getSkipped());
        ArgumentCaptor<TaggerTagDO> captor = ArgumentCaptor.forClass(TaggerTagDO.class);
        verify(taggerTagRepository, times(2)).insert(captor.capture());
        TaggerTagDO enumSaved = captor.getAllValues().get(0);
        assertEquals("ENUM", enumSaved.getTagValueType());
        assertEquals(ENUM_TAG_VALUE, enumSaved.getTagValue());
        TaggerTagDO numberSaved = captor.getAllValues().get(1);
        assertEquals("NUMBER", numberSaved.getTagValueType());
        assertEquals("", numberSaved.getTagValue());
    }

    @Test
    void batchSaveRejectsTagCodeAbsentFromPublishedTree() {
        ServiceException e = assertThrows(ServiceException.class, () -> taggerTagService.batchSave(TAGGER_CODE,
                List.of(item("tag_not_published", ENUM_TAG_VALUE, null))));

        assertEquals(TaggerErrorCodes.TAG_CODE_INVALID, e.getCode());
        verify(taggerTagRepository, never()).insert(any());
    }

    @Test
    void batchSaveRejectsEnumValueOutOfDomain() {
        ServiceException e = assertThrows(ServiceException.class, () -> taggerTagService.batchSave(TAGGER_CODE,
                List.of(item(ENUM_TAG_CODE, "不存在的取值", null))));

        assertEquals(TaggerErrorCodes.TAG_VALUE_INVALID, e.getCode());
        verify(taggerTagRepository, never()).insert(any());
    }

    @Test
    void batchSaveRejectsEnumTagWithoutValue() {
        ServiceException e = assertThrows(ServiceException.class,
                () -> taggerTagService.batchSave(TAGGER_CODE, List.of(item(ENUM_TAG_CODE, "  ", null))));

        assertEquals(TaggerErrorCodes.TAG_VALUE_INVALID, e.getCode());
    }

    /** 非枚举类标签不逐值登记，填了值即整批拒绝 */
    @Test
    void batchSaveRejectsValueOnNonEnumTag() {
        ServiceException e = assertThrows(ServiceException.class, () -> taggerTagService.batchSave(TAGGER_CODE,
                List.of(item(NUMBER_TAG_CODE, "12.5", null))));

        assertEquals(TaggerErrorCodes.TAG_VALUE_INVALID, e.getCode());
        verify(taggerTagRepository, never()).insert(any());
    }

    @Test
    void batchSaveRejectsEmptyItems() {
        ServiceException e = assertThrows(ServiceException.class, () -> taggerTagService.batchSave(TAGGER_CODE, List.of()));

        assertEquals(TaggerErrorCodes.PARAM_INVALID, e.getCode());
        verifyNoInteractions(taggerTagRepository);
    }

    @Test
    void batchSaveSkipsExistingActiveRow() {
        when(taggerTagRepository.selectByUk(TAGGER_CODE, ENUM_TAG_CODE, ENUM_TAG_VALUE)).thenReturn(enumRow(31L));

        TaggerTagSaveRespVO resp = taggerTagService.batchSave(TAGGER_CODE, List.of(item(ENUM_TAG_CODE, ENUM_TAG_VALUE, null)));

        assertEquals(0, resp.getAdded());
        assertEquals(1, resp.getSkipped());
        verify(taggerTagRepository, never()).insert(any());
        verify(taggerTagRepository, never()).reviveById(any(), any(), any());
    }

    @Test
    void batchSaveRevivesLogicallyDeletedRow() {
        TaggerTagDO deletedRow = enumRow(41L);
        deletedRow.setDeleted(1);
        when(taggerTagRepository.selectByUk(TAGGER_CODE, ENUM_TAG_CODE, ENUM_TAG_VALUE)).thenReturn(deletedRow);
        when(taggerTagRepository.reviveById(eq(41L), anyString(), eq("ENUM"))).thenReturn(1);

        TaggerTagSaveRespVO resp = taggerTagService.batchSave(TAGGER_CODE,
                List.of(item(ENUM_TAG_CODE, ENUM_TAG_VALUE, "复活并覆盖口径")));

        assertEquals(1, resp.getAdded());
        assertEquals(0, resp.getSkipped());
        verify(taggerTagRepository).reviveById(41L, "复活并覆盖口径", "ENUM");
        verify(taggerTagRepository, never()).insert(any());
    }

    /** 复活返回 0 = 被并发事务抢先复活，按跳过计，不重复插入 */
    @Test
    void batchSaveCountsReviveRaceAsSkipped() {
        TaggerTagDO deletedRow = enumRow(42L);
        deletedRow.setDeleted(1);
        when(taggerTagRepository.selectByUk(TAGGER_CODE, ENUM_TAG_CODE, ENUM_TAG_VALUE)).thenReturn(deletedRow);
        when(taggerTagRepository.reviveById(any(), any(), any())).thenReturn(0);

        TaggerTagSaveRespVO resp = taggerTagService.batchSave(TAGGER_CODE, List.of(item(ENUM_TAG_CODE, ENUM_TAG_VALUE, null)));

        assertEquals(0, resp.getAdded());
        assertEquals(1, resp.getSkipped());
    }

    /** ON CONFLICT DO NOTHING 返回 0 = 并发抢插，按跳过计 */
    @Test
    void batchSaveCountsInsertRaceAsSkipped() {
        when(taggerTagRepository.insert(any())).thenReturn(0);

        TaggerTagSaveRespVO resp = taggerTagService.batchSave(TAGGER_CODE, List.of(item(ENUM_TAG_CODE, ENUM_TAG_VALUE, null)));

        assertEquals(0, resp.getAdded());
        assertEquals(1, resp.getSkipped());
    }

    @Test
    void batchSaveDeduplicatesIdenticalItemsInOneBatch() {
        when(taggerTagRepository.insert(any())).thenReturn(1);

        TaggerTagSaveRespVO resp = taggerTagService.batchSave(TAGGER_CODE,
                List.of(item(ENUM_TAG_CODE, ENUM_TAG_VALUE, null), item(ENUM_TAG_CODE, " " + ENUM_TAG_VALUE + " ", null)));

        assertEquals(1, resp.getAdded());
        assertEquals(0, resp.getSkipped());
        verify(taggerTagRepository, times(1)).insert(any());
    }

    // ---------------- ④ 单条删除 ----------------

    @Test
    void deleteLogicalDeletesActiveRow() {
        when(taggerTagRepository.selectById(51L)).thenReturn(enumRow(51L));
        when(taggerTagRepository.logicalDeleteById(51L)).thenReturn(1);

        assertTrue(taggerTagService.delete(51L));

        verify(taggerTagRepository).logicalDeleteById(51L);
    }

    @Test
    void deleteRejectsUnknownRow() {
        when(taggerTagRepository.selectById(52L)).thenReturn(null);

        ServiceException e = assertThrows(ServiceException.class, () -> taggerTagService.delete(52L));

        assertEquals(TaggerErrorCodes.BINDING_NOT_FOUND, e.getCode());
        verify(taggerTagRepository, never()).logicalDeleteById(any());
    }

    @Test
    void deleteRejectsAlreadyDeletedRow() {
        TaggerTagDO deletedRow = enumRow(53L);
        deletedRow.setDeleted(1);
        when(taggerTagRepository.selectById(53L)).thenReturn(deletedRow);

        ServiceException e = assertThrows(ServiceException.class, () -> taggerTagService.delete(53L));

        assertEquals(TaggerErrorCodes.BINDING_NOT_FOUND, e.getCode());
        verify(taggerTagRepository, never()).logicalDeleteById(any());
    }

    @Test
    void deleteRejectsNullId() {
        ServiceException e = assertThrows(ServiceException.class, () -> taggerTagService.delete(null));

        assertEquals(TaggerErrorCodes.PARAM_INVALID, e.getCode());
        verifyNoInteractions(taggerTagRepository);
    }

    // ---------------- ⑤ 按标签删除 ----------------

    @Test
    void deleteByTagReturnsDeletedRowCount() {
        when(taggerTagRepository.logicalDeleteByTag(TAGGER_CODE, ENUM_TAG_CODE)).thenReturn(2);

        assertEquals(2, taggerTagService.deleteByTag(TAGGER_CODE, ENUM_TAG_CODE));
    }

    /** 命中 0 行也是正常结果，不报错 */
    @Test
    void deleteByTagReturnsZeroWhenNothingMatched() {
        when(taggerTagRepository.logicalDeleteByTag(TAGGER_CODE, ENUM_TAG_CODE)).thenReturn(0);

        assertEquals(0, taggerTagService.deleteByTag(TAGGER_CODE, ENUM_TAG_CODE));
    }

    @Test
    void deleteByTagRejectsBlankParams() {
        assertEquals(TaggerErrorCodes.PARAM_INVALID, assertThrows(ServiceException.class,
                () -> taggerTagService.deleteByTag("  ", ENUM_TAG_CODE)).getCode());
        assertEquals(TaggerErrorCodes.PARAM_INVALID, assertThrows(ServiceException.class,
                () -> taggerTagService.deleteByTag(TAGGER_CODE, null)).getCode());
        verifyNoInteractions(taggerTagRepository);
    }

    // ---------------- 列表页聚合 ----------------

    @Test
    void listTaggerCodesByTagTrimsValueAndReturnsCodes() {
        when(taggerTagRepository.selectTaggerCodeCountsByTag(ENUM_TAG_CODE, ENUM_TAG_VALUE))
                .thenReturn(List.of(count("SignMisdetTagger", 1)));

        List<String> codes = taggerTagService.listTaggerCodesByTag(" " + ENUM_TAG_CODE + " ", "  " + ENUM_TAG_VALUE + " ");

        assertEquals(List.of("SignMisdetTagger"), codes);
    }

    /** 标签值为空即不限定取值，以 null 下推给 SQL */
    @Test
    void listTaggerCodesByTagPassesNullWhenValueBlank() {
        when(taggerTagRepository.selectTaggerCodeCountsByTag(ENUM_TAG_CODE, null))
                .thenReturn(List.of(count("SignMisdetTagger", 1), count(TAGGER_CODE, 2)));

        assertEquals(2, taggerTagService.listTaggerCodesByTag(ENUM_TAG_CODE, "  ").size());
        verify(taggerTagRepository).selectTaggerCodeCountsByTag(ENUM_TAG_CODE, null);
    }

    @Test
    void countTagCntByTaggerCodesMapsRepositoryRows() {
        when(taggerTagRepository.countGroupByTaggerCodes(List.of(TAGGER_CODE, "SignMisdetTagger")))
                .thenReturn(List.of(count(TAGGER_CODE, 4)));

        assertEquals(4, taggerTagService.countTagCntByTaggerCodes(List.of(TAGGER_CODE, "SignMisdetTagger")).get(TAGGER_CODE));
    }

    @Test
    void countTagCntByTaggerCodesSkipsQueryForEmptyInput() {
        assertTrue(taggerTagService.countTagCntByTaggerCodes(List.of()).isEmpty());

        verifyNoInteractions(taggerTagRepository);
    }

    // ---------------- 辅助 ----------------

    private TaggerTagItemReqVO item(String tagCode, String tagValue, String remark) {
        TaggerTagItemReqVO item = new TaggerTagItemReqVO();
        item.setTagCode(tagCode);
        item.setTagValue(tagValue);
        item.setRemark(remark);
        return item;
    }

    private TagTreeTagRespVO enumTag(List<String> enumValues) {
        TagTreeTagRespVO tag = new TagTreeTagRespVO();
        tag.setTagCode(ENUM_TAG_CODE);
        tag.setValueType("ENUM");
        tag.setValueConfig(enumValues);
        return tag;
    }

    private TagTreeTagRespVO numberTag() {
        TagTreeTagRespVO tag = new TagTreeTagRespVO();
        tag.setTagCode(NUMBER_TAG_CODE);
        tag.setValueType("NUMBER");
        tag.setValueConfig("{\"min\":0,\"max\":200}");
        return tag;
    }

    private TaggerTagCountDO count(String taggerCode, int tagCnt) {
        TaggerTagCountDO count = new TaggerTagCountDO();
        count.setTaggerCode(taggerCode);
        count.setTagCnt(tagCnt);
        return count;
    }

    /** ENUM 行：一个标签值一行，tag_value 为真实值 */
    private TaggerTagDO enumRow(Long id) {
        TaggerTagDO row = new TaggerTagDO();
        row.setId(id);
        row.setTaggerCode(TAGGER_CODE);
        row.setTagCode(ENUM_TAG_CODE);
        row.setTagValue(ENUM_TAG_VALUE);
        row.setTagValueType("ENUM");
        row.setDeleted(0);
        return row;
    }

    /** NUMBER 行：不枚举值，tag_value 落空串哨兵，口径写在 remark */
    private TaggerTagDO numberRow(Long id) {
        TaggerTagDO row = new TaggerTagDO();
        row.setId(id);
        row.setTaggerCode(TAGGER_CODE);
        row.setTagCode(NUMBER_TAG_CODE);
        row.setTagValue("");
        row.setTagValueType("NUMBER");
        row.setRemark("最小纵向间距 min_gap（m），round 2 位");
        row.setDeleted(0);
        return row;
    }
}
