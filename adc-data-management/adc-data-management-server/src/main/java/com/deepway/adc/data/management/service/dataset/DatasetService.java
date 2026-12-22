package com.deepway.adc.data.management.service.dataset;

import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetCreateReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetPreviewOverviewReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetPreviewOverviewRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetPreviewPageReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetPreviewPageRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetDetailStatisticsRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetGtInfoRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetGtItemBatchAddReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetGtItemBatchAddRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetItemClipCursorRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetJoinCandidateRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetPageReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetSimplePageReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetSimpleRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetStatisticsRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.MiningTaskCandidateRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.MiningTaskDatasetRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.TagKeyDetailRespVO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetDO;
import com.deepway.adc.data.management.enums.dataset.TagStatSortEnum;
import com.deepway.adc.data.management.framework.rpc.tagdist.TagOverviewResultResp;
import com.deepway.adc.framework.common.pojo.PageResult;

import java.util.List;

/**
 * 数据集 Service
 */
public interface DatasetService {

    /**
     * 创建数据集
     */
    DatasetDO createDataset(DatasetCreateReqVO reqVO);

    /**
     * 创建数据集（事务内执行，MINING 来源的并发互斥由 {@link #createDataset} 的分布式锁保证）
     */
    DatasetDO createDatasetInTransaction(DatasetCreateReqVO reqVO);

    /**
     * GT 数据集按任务类型批量添加条目（无需调用方传租户，租户取条目中首个可查到的 clip 所属租户）：
     * 在该租户下按 taskType 查找 GT 数据集（不存在时自动创建，CLIP/GT/DERIVED），
     * 复用已有 BUILDING 版本（无则新建并复制上一版本条目）后批量写入条目，
     * 条目 storage_uri 取条目 exportPath
     */
    DatasetGtItemBatchAddRespVO addGtItemsByTaskType(DatasetGtItemBatchAddReqVO reqVO);

    /**
     * 按任务类型查询 GT 数据集信息（含最新版本编号）：
     * taskType 的 GT 数据集全局唯一（跨租户查询）。不存在时兜底创建（含初始 BUILDING 版本）：
     * tenantId 非空在该租户下创建，为空则使用默认租户
     */
    DatasetGtInfoRespVO getGtDatasetByTaskType(String taskType, Long tenantId);

    /**
     * 新建数据集前预览 - 总览：全量校验，返回总数与校验通过/失败数（不含 clip 明细）。
     * MINING 拉取挖掘任务最新轮全部命中 clip，MANUAL 取传入 clipNoList。
     */
    DatasetPreviewOverviewRespVO previewOverview(DatasetPreviewOverviewReqVO reqVO);

    /**
     * 新建数据集前预览 - 分页：仅校验当前页 clip 并返回明细。
     * MINING 直接按轮次分页拉取挖掘平台，MANUAL 对 clipNoList 内存分页。
     */
    DatasetPreviewPageRespVO previewPage(DatasetPreviewPageReqVO reqVO);

    /**
     * 分页查询数据集
     */
    PageResult<DatasetRespVO> getDatasetPage(DatasetPageReqVO reqVO);

    /**
     * 获取数据集详情
     */
    DatasetRespVO getDataset(Long id);

    /**
     * 按用途分页查询数据集（usageType 为空查全部）：keyword 按数据集名称 / 编号模糊匹配，
     * 返回数据集名称、编码及其已发布（RELEASED）版本列表（含预热状态）
     */
    PageResult<DatasetSimpleRespVO> listByUsageType(DatasetSimplePageReqVO reqVO);

    /**
     * 查询可加入的候选数据集（ACTIVE 且非 MINING 来源），并标注 BUILDING 版本信息
     */
    List<DatasetJoinCandidateRespVO> listJoinCandidates(String datasetType);

    /**
     * 批量查询挖掘任务绑定的数据集及其最新版本轮次（未绑定的任务不出现在结果中）
     */
    List<MiningTaskDatasetRespVO> listBoundByMiningTaskIds(List<Long> miningTaskIds);

    /**
     * 查询未绑定数据集的已完成挖掘任务（按关键字过滤，过滤掉已绑定，最多返回 1000 条）
     */
    List<MiningTaskCandidateRespVO> listUnboundMiningTasks(String keyword);

    /**
     * 数据集列表页顶部统计
     */
    DatasetStatisticsRespVO getStatistics();

    /**
     * 数据集详情统计：最新版本 clip 数、总帧数（发布快照优先，回退 aligned.index/annotation_10hz 产物 frame_count 聚合）、
     * 总时长（clip 数 * 30s）；frameCount 走 Redis 缓存，条目加入/移除、发布时失效
     */
    DatasetDetailStatisticsRespVO getDetailStatistics(Long datasetId);

    /**
     * 冻结数据集（ACTIVE -> LOCKED）。冻结后只读：禁止新建版本、同步挖掘、加入/移除条目；
     * 存在进行中的挖掘导入任务时不允许冻结。
     */
    void freezeDataset(Long id);

    /**
     * 归档数据集（LOCKED -> ARCHIVED）。仅冻结状态可归档；归档后只读。
     */
    void archiveDataset(Long id);

    /**
     * 删除数据集（逻辑删除）：仅送标（ANNOTATION）数据集支持删除。
     * 已发布版本的 BOS manifest.json 状态置为 DEPRECATED 后，逻辑删除数据集、全部版本与全部条目
     *
     * @param datasetId 数据集 ID
     */
    void deleteDataset(Long datasetId);

    /**
     * 删除数据集的事务内落库：逻辑删除数据集、全部版本与全部条目（仅供 deleteDataset 经代理调用保证事务生效）
     *
     * @param datasetId 数据集 ID
     */
    void deleteDatasetInTransaction(Long datasetId);

    /**
     * 数据集详情 - 标签总览：场景维度统计，透传外部标签总览接口结果（分页参数服务端写死，一次拉全量）；
     * versionId 不传时取数据集最新版本，数据集尚无版本时返回 null；
     * sort 指定排序：DEFAULT 目录排序（外部接口顺序）/ CLIP_CNT 命中次数降序 / MISSING_CNT 缺口值降序
     */
    TagOverviewResultResp.TagOverviewData getTagOverview(Long datasetId, Long versionId, TagStatSortEnum sort);

    /**
     * 数据集详情 - 标签 KEY 及分布明细：按二级场景（l2Code）拉取标签 KEY 列表，再拉取明细按
     * 标签 KEY 编码组装（details）；versionId 不传时取数据集最新版本，尚无版本或无 KEY 时返回空列表；
     * sort 指定 KEY 排序：DEFAULT 目录排序 / CLIP_CNT 命中次数降序 / MISSING_CNT 缺口值降序
     */
    List<TagKeyDetailRespVO> getTagKeyDetails(Long datasetId, Long versionId, String l2Code, String l3Code, TagStatSortEnum sort);

    /**
     * 根据数据集编号和版本号（版本游标）游标分页获取 clip 条目精简列表（仅 itemId / itemNo），
     * 按条目 id 升序，cursor 传上一批最后一条的 itemId，首页不传；大数据量场景分批拉取；
     * clipIdList 非空时仅在指定条目（dataset_item.id）范围内查询
     */
    DatasetItemClipCursorRespVO getDatasetClips(String datasetNo, String versionNo, Long cursor, Integer limit,
                                                List<Long> clipIdList);

    /**
     * 同上，addedOnly=true 时仅返回当前版本中条目创建时间晚于上一版本发布时间（release_time）的 clip 条目；
     * 上一版本取版本号更小的最近非 BUILDING 版本，无上一版本或无发布时间时返回当前版本全量条目；
     * addedOnly=false/null 与 {@link #getDatasetClips(String, String, Long, Integer, List)} 行为一致
     */
    DatasetItemClipCursorRespVO getDatasetClips(String datasetNo, String versionNo, Long cursor, Integer limit,
                                                List<Long> clipIdList, Boolean addedOnly);
}
