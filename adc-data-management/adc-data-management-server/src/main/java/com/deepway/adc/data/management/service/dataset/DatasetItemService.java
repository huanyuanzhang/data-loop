package com.deepway.adc.data.management.service.dataset;

import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetItemBatchAddClipsRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetItemPageReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetItemRemoveReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetItemRespVO;
import com.deepway.adc.framework.common.pojo.PageResult;

import java.util.List;
import java.util.Map;

/**
 * 数据集条目 Service
 */
public interface DatasetItemService {

    /**
     * 分页查询版本成员
     */
    PageResult<DatasetItemRespVO> getItemPage(DatasetItemPageReqVO reqVO);

    /**
     * 查询版本下全部条目
     */
    List<DatasetItemRespVO> listByVersionId(Long versionId);


    /**
     * 按 clipNo 列表批量移除条目（仅 BUILDING 版本允许；CLIP 条目的 itemNo 即 clipNo）。
     * 在版本分布式锁内执行事务，与版本发布互斥
     */
    int removeItems(DatasetItemRemoveReqVO reqVO);

    /**
     * 事务内执行条目移除（内部方法，由 {@link #removeItems} 持锁后通过代理调用，请勿直接调用）
     */
    int removeItemsInTx(DatasetItemRemoveReqVO reqVO);

    /**
     * 按 clipNo 列表批量添加 CLIP 条目（创建数据集 MANUAL 来源 / 用户手动加入时使用）。
     * 在版本条目锁（按 versionId）内执行，与版本发布互斥；锁等待 5s，拿不到快速失败
     *
     * @return 实际新增的条目数
     */
    int addItemsByClipNos(Long versionId, List<String> clipNos);

    /**
     * 按 clipNo 列表批量添加 CLIP 条目，可指定条目锁等待/租约时间。
     * 挖掘导入分页写入使用：后台任务允许长等待（避免抢锁失败误判任务 FAILED），
     * 锁覆盖到事务提交后释放
     *
     * @return 三类结果（实际新增 / 已存在跳过 / 校验失败）
     */
    DatasetItemAddResult addItemsByClipNos(Long versionId, List<String> clipNos, long lockWaitSeconds, long lockLeaseSeconds);

    /**
     * 按 clipNo 列表批量添加 CLIP 条目，并按 clipNo 将给定地址写入条目 storageUri
     * （GT 标注产物导出地址场景；map 中不存在的 clipNo 对应条目 storageUri 为空）。
     * 在版本条目锁（按 versionId）内执行，与版本发布互斥；锁等待 5s，拿不到快速失败
     *
     * @return 实际新增的条目数
     */
    int addItemsByClipNos(Long versionId, List<String> clipNos, Map<String, String> storageUriByClipNo);

    /**
     * GT 标注回传专用：按 clipNo 批量添加 CLIP 条目，同时写入 storageUri 与交付日期。
     * 交付日期合并到条目 payload.delivery_date：版本内已存在的同 clip 条目同步更新。
     *
     * @param storageUriByClipNo    clipNo -> GT 导出产物地址
     * @param deliveryDateByClipNo  clipNo -> 交付日期（值为空的条目不更新）
     * @return 三类结果（实际新增 / 已存在跳过 / 校验失败）
     */
    DatasetItemAddResult addGtItemsByClipNos(Long versionId, List<String> clipNos,
                                             Map<String, String> storageUriByClipNo,
                                             Map<String, String> deliveryDateByClipNo);

    /**
     * 事务内执行条目写入（内部方法，由 {@link #addItemsByClipNos} 持锁后通过代理调用，请勿直接调用）
     */
    DatasetItemAddResult addItemsByClipNosInTx(Long versionId, List<String> clipNos, Map<String, String> storageUriByClipNo);

    /**
     * 事务内执行 GT 条目写入（内部方法，由 {@link #addGtItemsByClipNos} 持锁后通过代理调用，请勿直接调用）
     */
    DatasetItemAddResult addGtItemsByClipNosInTx(Long versionId, List<String> clipNos,
                                                 Map<String, String> storageUriByClipNo,
                                                 Map<String, String> deliveryDateByClipNo);

    /**
     * 人工勾选 clipNos 添加到数据集：
     * 有 BUILDING 版本则加入该版本，否则创建新版本（复制旧条目）后加入
     *
     * @param publish        是否加入即发布：true 加入后发布该草稿版本，发布失败不回滚已加入条目
     * @param publishUseType 发布使用类型：SIMULATION | REPLAY（仅仿真数据集需要，其余数据集忽略）
     * @return 版本 ID + 三类添加结果（实际新增 / 已存在跳过 / 校验失败）+ 发布结果（published/publishFailedReason）
     */
    DatasetItemBatchAddClipsRespVO addClipsToDataset(Long datasetId, List<String> clipNos,
                                                     Boolean publish, String publishUseType);
}
