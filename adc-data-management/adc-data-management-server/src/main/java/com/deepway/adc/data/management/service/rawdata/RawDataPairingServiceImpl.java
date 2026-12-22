package com.deepway.adc.data.management.service.rawdata;

import cn.hutool.core.collection.CollUtil;
import cn.hutool.core.util.StrUtil;
import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONObject;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.deepway.adc.data.management.controller.admin.vo.ClipRetryResultRespVO;
import com.deepway.adc.data.management.dal.dataobject.rawdata.BagFileDO;
import com.deepway.adc.data.management.dal.dataobject.rawdata.RawDataDO;
import com.deepway.adc.data.management.dal.mysql.rawdata.BagFileMapper;
import com.deepway.adc.data.management.dal.mysql.rawdata.RawDataMapper;
import com.deepway.adc.data.management.dal.redis.RedisKeyConstants;
import com.deepway.adc.data.management.enums.clip.ClipCutSourceTypeEnum;
import com.deepway.adc.data.management.enums.clip.ClipSourceTypeEnum;
import com.deepway.adc.data.management.enums.rawdata.DeviceTypeEnum;
import com.deepway.adc.data.management.enums.rawdata.RawDataStatusEnum;
import com.deepway.adc.data.management.framework.biz.config.DataBizProperties;
import com.deepway.adc.data.management.framework.datalake.DataLakeTenantResolver;
import com.deepway.adc.data.management.framework.datalake.config.DataLakeProperties;
import com.deepway.adc.data.management.service.pipeline.PipelineService;
import com.deepway.adc.data.management.service.pipeline.clip.RawDataClipPipelineRequest;
import com.deepway.adc.data.management.util.BosUtil;
import com.deepway.adc.data.management.util.StoragePathUtil;
import com.deepway.pipelineplatform.client.pipeline.PipelineRunRemoteResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import javax.annotation.PreDestroy;
import java.time.Duration;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.Collectors;

/**
 * 主从原始数据配对 Service 实现
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class RawDataPairingServiceImpl implements RawDataPairingService {

    private static final String LOG_PREFIX = "[RawDataPairingServiceImpl#";

    private static final int PAIR_BATCH_SIZE = 100;

    private static final DateTimeFormatter DATE_TIME_FORMATTER = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

    /**
     * 分组锁等待时间（秒）：0 表示拿不到立即跳过，由下次触发或定时任务兜底。
     */
    private static final long GROUP_LOCK_WAIT_SECONDS = 0L;
    /**
     * 分组锁持有时长（秒）：300s 足够完成单组配对及流水线触发，防止流水线调用慢导致锁过期并发重复触发。
     */
    private static final long GROUP_LOCK_LEASE_SECONDS = 300L;
    /**
     * 待配对队列 TTL：7 天，防止永久积压
     */
    private static final long PENDING_PAIR_TTL_DAYS = 7L;

    private final RawDataMapper rawDataMapper;
    private final BagFileMapper bagFileMapper;
    private final BosUtil bosUtil;
    private final StringRedisTemplate stringRedisTemplate;
    private final PipelineService pipelineService;
    private final DataBizProperties dataBizProperties;
    private final DataLakeProperties dataLakeProperties;
    private final DataLakeTenantResolver dataLakeTenantResolver;
    private final RedissonClient redissonClient;

    /**
     * 配对检查专用线程池：master/slave 入库后异步触发配对，不阻塞入库主流程。
     */
    private final ExecutorService pairExecutor = new ThreadPoolExecutor(
            2, 4, 60L, TimeUnit.SECONDS,
            new LinkedBlockingQueue<>(1000),
            new ThreadFactory() {
                private final AtomicInteger counter = new AtomicInteger(0);

                @Override
                public Thread newThread(Runnable r) {
                    Thread t = new Thread(r, "rawdata-pair-" + counter.incrementAndGet());
                    t.setDaemon(true);
                    return t;
                }
            },
            new ThreadPoolExecutor.CallerRunsPolicy()
    );

    @PreDestroy
    public void shutdown() {
        pairExecutor.shutdown();
    }

    @Override
    public int pairUnpairedMasters() {
        long start = System.currentTimeMillis();
        LocalDateTime minCreateTime = LocalDateTime.now().minusDays(dataBizProperties.getRawDataPairFallbackScanDays());
        log.info("{}pairUnpairedMasters][开始兜底回填 minCreateTime={}]",
                LOG_PREFIX, minCreateTime.format(DATE_TIME_FORMATTER));
        int processed = 0;
        int added = 0;
        int skipped = 0;
        long lastId = 0L;
        while (true) {
            List<RawDataDO> masters = rawDataMapper.selectUnpairedMasters(lastId, PAIR_BATCH_SIZE, minCreateTime);
            if (CollUtil.isEmpty(masters)) {
                break;
            }
            for (RawDataDO master : masters) {
                lastId = master.getId();
                processed++;
                if (StrUtil.isBlank(master.getVehicleId()) || StrUtil.isBlank(master.getCollectDate())
                        || master.getStartTime() == null || master.getEndTime() == null
                        || StrUtil.isBlank(master.getStoragePath())) {
                    skipped++;
                    continue;
                }
                addMasterToPendingPair(master);
                added++;
            }
            if (masters.size() < PAIR_BATCH_SIZE) {
                break;
            }
        }
        log.info("{}pairUnpairedMasters][结束 processed={}, addedToRedis={}, skipped={}, cost={}ms]",
                LOG_PREFIX, processed, added, skipped, System.currentTimeMillis() - start);
        return added;
    }

    @Override
    public int pairMastersFromRedis(int maxGroups) {
        long start = System.currentTimeMillis();
        log.info("{}pairMastersFromRedis][开始 maxGroups={}]", LOG_PREFIX, maxGroups);
        // 使用 SRANDMEMBER 在 Redis 端随机抽取 maxGroups 个分组，
        // 避免拉全量 Set 到内存，同时保证排在前面的分组长期未匹配时后面的分组不会被饿死
        Set<String> groupList = stringRedisTemplate.opsForSet()
                .distinctRandomMembers(RedisKeyConstants.RAW_DATA_PENDING_PAIR_GROUPS, maxGroups);
        if (CollUtil.isEmpty(groupList)) {
            log.info("{}pairMastersFromRedis][Redis中无待配对分组]", LOG_PREFIX);
            return 0;
        }
        int paired = 0;
        int groupCount = groupList.size();
        for (String groupKey : groupList) {
            int splitIdx = groupKey.lastIndexOf(':');
            if (splitIdx <= 0 || splitIdx >= groupKey.length() - 1) {
                log.warn("{}pairMastersFromRedis][groupKey格式非法，移除 groupKey={}]", LOG_PREFIX, groupKey);
                removeGroup(groupKey);
                continue;
            }
            String vehicleId = groupKey.substring(0, splitIdx);
            String collectDate = groupKey.substring(splitIdx + 1);
            try {
                List<RawDataDO> masters = loadMastersFromGroup(groupKey, vehicleId, collectDate);
                if (masters == null) {
                    continue;
                }
                log.info("{}pairMastersFromRedis][处理分组 groupKey={}, masterCount={}]",
                        LOG_PREFIX, groupKey, masters.size());
                int fullyCovered = processGroup(groupKey, vehicleId, collectDate, masters);
                paired += fullyCovered;
            } catch (Exception e) {
                log.error("{}pairMastersFromRedis][处理分组失败 groupKey={}]", LOG_PREFIX, groupKey, e);
            }
        }
        log.info("{}pairMastersFromRedis][结束 groups={}, paired={}, cost={}ms]",
                LOG_PREFIX, groupCount, paired, System.currentTimeMillis() - start);
        return paired;
    }

    @Override
    public void addMasterToPendingPair(RawDataDO master) {
        String vehicleId = master.getVehicleId();
        String collectDate = master.getCollectDate();
        if (StrUtil.isBlank(vehicleId) || StrUtil.isBlank(collectDate)
                || master.getStartTime() == null || master.getEndTime() == null
                || StrUtil.isBlank(master.getStoragePath())) {
            log.warn("{}addMasterToPendingPair][master必要字段不完整，跳过 masterId={}, vehicleId={}, collectDate={}, startTime={}, endTime={}, storagePath={}]",
                    LOG_PREFIX, master.getId(), vehicleId, collectDate,
                    master.getStartTime(), master.getEndTime(), master.getStoragePath());
            return;
        }
        try {
            String groupKey = vehicleId + ":" + collectDate;
            String hashKey = RedisKeyConstants.RAW_DATA_PENDING_PAIR_PREFIX + groupKey;
            String field = String.valueOf(master.getId());
            JSONObject value = new JSONObject();
            value.put("startTime", master.getStartTime().format(DATE_TIME_FORMATTER));
            value.put("endTime", master.getEndTime().format(DATE_TIME_FORMATTER));
            value.put("storagePath", BosUtil.normalizePrefix(master.getStoragePath()));
            // 写入 Hash：field=masterId, value=JSON
            stringRedisTemplate.opsForHash().put(hashKey, field, value.toJSONString());
            // 加入索引 Set：定时任务通过 SRANDMEMBER/SPOP 小批量随机取出待配对分组，
            // 避免直接 KEYS/SCAN 扫描所有 Hash key（在共享 Redis 上可能阻塞或 OOM）
            stringRedisTemplate.opsForSet().add(RedisKeyConstants.RAW_DATA_PENDING_PAIR_GROUPS, groupKey);
            // 每次加入都刷新 TTL，保证新加入的 master 也有完整的等待配对时间
            stringRedisTemplate.expire(hashKey, PENDING_PAIR_TTL_DAYS, TimeUnit.DAYS);
            log.info("{}addMasterToPendingPair][写入Redis成功 groupKey={}, masterId={}, ttlDays={}]",
                    LOG_PREFIX, groupKey, master.getId(), PENDING_PAIR_TTL_DAYS);
            // master 入库后异步触发一次配对（覆盖 slave 先到的场景）
            submitPairGroupTask(vehicleId, collectDate, "masterArrived");
        } catch (Exception e) {
            log.warn("{}addMasterToPendingPair][写入Redis失败 vehicleId={}, collectDate={}, masterId={}]",
                    LOG_PREFIX, vehicleId, collectDate, master.getId(), e);
        }
    }

    @Override
    public void pairGroupOnSlaveArrived(String vehicleId, String collectDate) {
        if (StrUtil.isBlank(vehicleId) || StrUtil.isBlank(collectDate)) {
            return;
        }
        submitPairGroupTask(vehicleId, collectDate, "slaveArrived");
    }

    /**
     * 提交异步配对任务到专用线程池，不阻塞入库主流程。
     */
    private void submitPairGroupTask(String vehicleId, String collectDate, String trigger) {
        pairExecutor.submit(() -> {
            long start = System.currentTimeMillis();
            String groupKey = vehicleId + ":" + collectDate;
            try {
                int paired = doPairGroup(groupKey, vehicleId, collectDate);
                log.info("{}submitPairGroupTask][{}完成 groupKey={}, paired={}, cost={}ms]",
                        LOG_PREFIX, trigger, groupKey, paired, System.currentTimeMillis() - start);
            } catch (Exception e) {
                log.error("{}submitPairGroupTask][{}失败 groupKey={}, cost={}ms]",
                        LOG_PREFIX, trigger, groupKey, System.currentTimeMillis() - start, e);
            }
        });
    }

    /**
     * 对指定分组执行配对：从 Redis 读取 master 列表，查询 slave，匹配并触发 clip。
     *
     * @return 完全配对成功的 master 数量
     */
    private int doPairGroup(String groupKey, String vehicleId, String collectDate) {
        List<RawDataDO> masters = loadMastersFromGroup(groupKey, vehicleId, collectDate);
        if (masters == null) {
            return 0;
        }
        return processGroup(groupKey, vehicleId, collectDate, masters);
    }

    /**
     * 从 Redis Hash 读取并解析分组内的 master 列表。
     * Hash 不存在、为空或全部解析失败时会清理分组索引并返回 null。
     */
    private List<RawDataDO> loadMastersFromGroup(String groupKey, String vehicleId, String collectDate) {
        String hashKey = RedisKeyConstants.RAW_DATA_PENDING_PAIR_PREFIX + groupKey;
        Map<Object, Object> entries = stringRedisTemplate.opsForHash().entries(hashKey);
        if (CollUtil.isEmpty(entries)) {
            log.warn("{}loadMastersFromGroup][分组为空或TTL已过期，移除索引 groupKey={}]", LOG_PREFIX, groupKey);
            removeGroup(groupKey);
            return null;
        }
        List<RawDataDO> masters = new ArrayList<>(entries.size());
        for (Map.Entry<Object, Object> e : entries.entrySet()) {
            RawDataDO master = parseMasterFromRedis(e.getKey(), e.getValue(), vehicleId, collectDate);
            if (master != null) {
                masters.add(master);
            }
        }
        if (masters.isEmpty()) {
            log.warn("{}loadMastersFromGroup][分组内master全部解析失败，移除 groupKey={}]", LOG_PREFIX, groupKey);
            removeGroup(groupKey);
            return null;
        }
        return masters;
    }

    @Override
    public int triggerEbagClip() {
        long start = System.currentTimeMillis();
        LocalDateTime maxUpdateTime = LocalDateTime.now().minusMinutes(dataBizProperties.getEbagClipDelayMinutes());
        LocalDateTime minCreateTime = StrUtil.isNotBlank(dataBizProperties.getEbagClipStartTime())
                ? LocalDateTime.parse(dataBizProperties.getEbagClipStartTime(), DATE_TIME_FORMATTER)
                : null;
        log.info("{}triggerEbagClip][开始 maxUpdateTime={}, minCreateTime={}]",
                LOG_PREFIX, maxUpdateTime.format(DATE_TIME_FORMATTER),
                minCreateTime != null ? minCreateTime.format(DATE_TIME_FORMATTER) : "null");
        int processed = 0;
        int triggered = 0;
        long lastId = 0L;
        while (true) {
            List<RawDataDO> masters = rawDataMapper.selectEbagMastersForClip(lastId, maxUpdateTime, minCreateTime,
                    dataLakeProperties.getL2TenantId(), PAIR_BATCH_SIZE);
            if (CollUtil.isEmpty(masters)) {
                break;
            }
            for (RawDataDO master : masters) {
                lastId = master.getId();
                processed++;
                String lockKey = RedisKeyConstants.LOCK_RAW_DATA_EBAG_CLIP_PREFIX + master.getId();
                RLock lock = redissonClient.getLock(lockKey);
                boolean locked = false;
                try {
                    locked = lock.tryLock(GROUP_LOCK_WAIT_SECONDS, GROUP_LOCK_LEASE_SECONDS, TimeUnit.SECONDS);
                    if (!locked) {
                        log.info("{}triggerEbagClip][获取master锁失败，跳过 masterId={}]", LOG_PREFIX, master.getId());
                        continue;
                    }
                    // 锁内双重检查：可能其他节点已触发完成（按 status 判断，pair_complete 仅服务 DB3 配对）
                    RawDataDO dbMaster = rawDataMapper.selectMasterForClip(master.getId());
                    if (dbMaster == null || !RawDataStatusEnum.UPLOADED.getStatus().equals(dbMaster.getStatus())) {
                        log.info("{}triggerEbagClip][master已触发过或不存在，跳过 masterId={}, status={}]",
                                LOG_PREFIX, master.getId(), dbMaster == null ? null : dbMaster.getStatus());
                        continue;
                    }
                    if (StrUtil.isBlank(master.getStoragePath()) || StrUtil.isBlank(master.getVehicleId())
                            || StrUtil.isBlank(master.getCollectDate())) {
                        log.warn("{}triggerEbagClip][字段不完整，跳过 masterId={}, storagePath={}, vehicleId={}, collectDate={}]",
                                LOG_PREFIX, master.getId(), master.getStoragePath(), master.getVehicleId(), master.getCollectDate());
                        continue;
                    }
                    // ebag 无需配对 slave，input_path 仅包含 master 自身路径
                    List<String> inputPathList = new ArrayList<>();
                    inputPathList.add(dbMaster.getStoragePath());
                    triggerClipPipeline(dbMaster, inputPathList);
                    // 标记 clip 触发状态，防止重复触发；切分结果由 ClipSegmentConsumerStrategy 回调回写
                    rawDataMapper.updateStatusById(dbMaster.getId(), RawDataStatusEnum.CLIP_TRIGGERED.getStatus());
                    triggered++;
                    log.info("{}triggerEbagClip][触发成功 masterId={}, rawDataNo={}]",
                            LOG_PREFIX, dbMaster.getId(), dbMaster.getRawDataNo());
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    log.warn("{}triggerEbagClip][获取master锁被中断 masterId={}]", LOG_PREFIX, master.getId());
                } catch (Exception e) {
                    log.error("{}triggerEbagClip][触发失败 masterId={}]", LOG_PREFIX, master.getId(), e);
                } finally {
                    if (locked && lock.isHeldByCurrentThread()) {
                        lock.unlock();
                    }
                }
            }
            if (masters.size() < PAIR_BATCH_SIZE) {
                break;
            }
        }
        log.info("{}triggerEbagClip][结束 processed={}, triggered={}, cost={}ms]",
                LOG_PREFIX, processed, triggered, System.currentTimeMillis() - start);
        return triggered;
    }

    @Override
    public ClipRetryResultRespVO retryClipPipeline(List<String> rawDataNos) {
        ClipRetryResultRespVO result = new ClipRetryResultRespVO();
        List<ClipRetryResultRespVO.Item> items = new ArrayList<>(rawDataNos.size());
        int successCount = 0;
        for (String rawDataNo : rawDataNos) {
            ClipRetryResultRespVO.Item item = new ClipRetryResultRespVO.Item();
            item.setSourceNo(rawDataNo);
            RawDataDO master = null;
            boolean casDone = false;
            try {
                master = rawDataMapper.selectByRawDataNo(rawDataNo);
                if (master == null) {
                    item.setSuccess(false);
                    item.setMessage("记录不存在");
                } else if (!DeviceTypeEnum.MASTER.getDevice().equals(master.getDevice())) {
                    item.setSuccess(false);
                    item.setMessage("仅master支持重试切clip");
                } else if (!RawDataStatusEnum.CLIP_FAILED.getStatus().equals(master.getStatus())) {
                    item.setSuccess(false);
                    item.setMessage("当前状态为" + master.getStatus() + "，仅clip_failed允许重试");
                } else {
                    List<String> inputPathList = buildRetryInputPaths(master);
                    if (inputPathList == null) {
                        item.setSuccess(false);
                        item.setMessage("无配对slave信息或路径为空，无法重建输入路径");
                    } else if (rawDataMapper.casUpdateStatusById(master.getId(),
                            RawDataStatusEnum.CLIP_FAILED.getStatus(),
                            RawDataStatusEnum.CLIP_TRIGGERED.getStatus()) == 0) {
                        item.setSuccess(false);
                        item.setMessage("状态已变化，请刷新后重试");
                    } else {
                        casDone = true;
                        if (triggerClipPipeline(master, inputPathList)) {
                            successCount++;
                            item.setSuccess(true);
                            item.setMessage("触发成功");
                        } else {
                            rawDataMapper.casUpdateStatusById(master.getId(),
                                    RawDataStatusEnum.CLIP_TRIGGERED.getStatus(),
                                    RawDataStatusEnum.CLIP_FAILED.getStatus());
                            casDone = false;
                            item.setSuccess(false);
                            item.setMessage("触发失败，稍后可再次重试");
                        }
                    }
                }
            } catch (Exception e) {
                log.error("{}retryClipPipeline][重试异常 rawDataNo={}]", LOG_PREFIX, rawDataNo, e);
                if (casDone && master != null) {
                    rawDataMapper.casUpdateStatusById(master.getId(),
                            RawDataStatusEnum.CLIP_TRIGGERED.getStatus(),
                            RawDataStatusEnum.CLIP_FAILED.getStatus());
                }
                item.setSuccess(false);
                item.setMessage("触发异常：" + e.getMessage());
            }
            items.add(item);
        }
        result.setTotal(items.size());
        result.setSuccessCount(successCount);
        result.setItems(items);
        log.info("{}retryClipPipeline][人工重试完成 total={}, success={}]", LOG_PREFIX, items.size(), successCount);
        return result;
    }

    /**
     * 重建重试输入路径：ebag 仅 master；bag 按 paired_raw_data_ids 重建 master+slave。
     *
     * @return 输入路径列表；无法重建时返回 null
     */
    private List<String> buildRetryInputPaths(RawDataDO master) {
        if (StrUtil.isBlank(master.getStoragePath())) {
            return null;
        }
        List<String> inputPathList = new ArrayList<>();
        inputPathList.add(master.getStoragePath());
        if ("ebag".equalsIgnoreCase(master.getDataType())) {
            return inputPathList;
        }
        String pairedIds = master.getPairedRawDataIds();
        if (StrUtil.isBlank(pairedIds)) {
            return null;
        }
        List<Long> ids = Arrays.stream(pairedIds.split(","))
                .map(String::trim).filter(StrUtil::isNotBlank)
                .map(Long::parseLong).collect(Collectors.toList());
        if (CollUtil.isEmpty(ids)) {
            return null;
        }
        List<RawDataDO> slaves = rawDataMapper.selectByIds(ids);
        for (RawDataDO slave : slaves) {
            if (slave != null && StrUtil.isNotBlank(slave.getStoragePath())) {
                inputPathList.add(slave.getStoragePath());
            }
        }
        return inputPathList.size() > 1 ? inputPathList : null;
    }

    /**
     * 处理同一车辆同一采集日的一组 master，查询一次 slave 列表后批量匹配。
     * 使用 groupKey 粒度的分布式锁，保证多实例 / 定时任务与实时触发不会并发处理同一分组。
     *
     * @return 配对完成（fully covered）的 master 数量
     */
    private int processGroup(String groupKey, String vehicleId, String collectDate, List<RawDataDO> masters) {
        String lockKey = RedisKeyConstants.LOCK_RAW_DATA_PAIR_GROUP_PREFIX + groupKey;
        RLock lock = redissonClient.getLock(lockKey);
        boolean locked = false;
        try {
            locked = lock.tryLock(GROUP_LOCK_WAIT_SECONDS, GROUP_LOCK_LEASE_SECONDS, TimeUnit.SECONDS);
            if (!locked) {
                log.info("{}processGroup][获取分组锁失败，跳过（由下次触发或定时任务兜底）groupKey={}]",
                        LOG_PREFIX, groupKey);
                return 0;
            }
            return doProcessGroup(groupKey, vehicleId, collectDate, masters);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            log.warn("{}processGroup][获取分组锁被中断 groupKey={}]", LOG_PREFIX, groupKey);
            return 0;
        } finally {
            if (locked && lock.isHeldByCurrentThread()) {
                lock.unlock();
            }
        }
    }

    private int doProcessGroup(String groupKey, String vehicleId, String collectDate, List<RawDataDO> masters) {
        long start = System.currentTimeMillis();
        log.info("{}processGroup][开始处理 groupKey={}, vehicleId={}, collectDate={}, masterCount={}]",
                LOG_PREFIX, groupKey, vehicleId, collectDate, masters.size());
        List<RawDataDO> slaves = rawDataMapper.selectSlavesForMatching(vehicleId, collectDate);
        if (CollUtil.isEmpty(slaves)) {
            log.info("{}processGroup][无slave记录，跳过 groupKey={}]", LOG_PREFIX, groupKey);
            return 0;
        }
        // 预过滤：只保留时间完整的 slave
        List<RawDataDO> validSlaves = slaves.stream()
                .filter(s -> s.getStartTime() != null && s.getEndTime() != null)
                .toList();
        if (validSlaves.isEmpty()) {
            log.info("{}processGroup][slave时间均不完整，跳过 groupKey={}]", LOG_PREFIX, groupKey);
            return 0;
        }
        int fullyCoveredCount = 0;
        int partialCount = 0;
        int noOverlapCount = 0;
        int toleranceSec = dataBizProperties.getRawDataPairCoverToleranceSec();
        int ratioPercent = dataBizProperties.getRawDataPairCoverRatioPercent();
        int graceDays = dataBizProperties.getRawDataPairRatioGraceDays();
        for (RawDataDO master : masters) {
            if (master.getStartTime() == null || master.getEndTime() == null) {
                log.warn("{}processGroup][master时间不完整，跳过 masterId={}, groupKey={}]",
                        LOG_PREFIX, master.getId(), groupKey);
                continue;
            }
            try {
                // 与 master 有时间重叠的 slave
                List<RawDataDO> overlapSlaves = validSlaves.stream()
                        .filter(s -> isOverlap(master.getStartTime(), master.getEndTime(),
                                s.getStartTime(), s.getEndTime()))
                        .collect(Collectors.toList());
                if (overlapSlaves.isEmpty()) {
                    noOverlapCount++;
                    continue;
                }
                String pairedIds = overlapSlaves.stream()
                        .map(RawDataDO::getId)
                        .sorted()
                        .map(String::valueOf)
                        .collect(Collectors.joining(","));
                PairCoverageResult coverage = computeCoverage(master, overlapSlaves, toleranceSec, ratioPercent);
                if (coverage.getState() == PairCoverageState.NOT_QUALIFIED) {
                    int updated = rawDataMapper.updatePairResult(master.getId(), pairedIds, false);
                    if (updated > 0) {
                        partialCount++;
                        log.info("{}processGroup][配对部分 masterId={}, slaveIds={}, groupKey={}]",
                                LOG_PREFIX, master.getId(), pairedIds, groupKey);
                    }
                    continue;
                }
                // 先查 DB 判断是否已完成（Redis 残留场景），同时获取完整 master 属性用于触发流水线
                RawDataDO dbMaster = rawDataMapper.selectMasterForClip(master.getId());
                if (dbMaster == null || Boolean.TRUE.equals(dbMaster.getPairComplete())) {
                    removeMasterFromGroup(groupKey, master.getId());
                    log.warn("{}processGroup][master已完成或不存在，仅清理 masterId={}, groupKey={}]",
                            LOG_PREFIX, master.getId(), groupKey);
                    continue;
                }
                if (coverage.getState() == PairCoverageState.RATIO_QUALIFIED
                        && !isGraceExpired(dbMaster.getCreateTime(), overlapSlaves, graceDays)) {
                    // 比例达标但宽限期未到：续命 TTL 防止 Hash 在宽限期内过期，继续等待 slave 补齐
                    stringRedisTemplate.expire(RedisKeyConstants.RAW_DATA_PENDING_PAIR_PREFIX + groupKey,
                            Duration.ofDays(graceDays + 1L));
                    int updated = rawDataMapper.updatePairResult(master.getId(), pairedIds, false);
                    if (updated > 0) {
                        partialCount++;
                    }
                    log.info("{}processGroup][比例达标等待宽限期 masterId={}, slaveIds={}, uncoveredSec={}, groupKey={}]",
                            LOG_PREFIX, master.getId(), pairedIds, coverage.getUncovered().getSeconds(), groupKey);
                    continue;
                }
                // metadata.yaml 声明的分片必须已全部上传到 BOS 才能触发切分，
                // 否则 master 保留在 Redis 配对队列中，等待下次配对时重新检查
                if (!areAllYamlFilesUploaded(dbMaster, overlapSlaves)) {
                    log.info("{}processGroup][metadata.yaml分片未全部上传至BOS，保留配对队列 masterId={}, groupKey={}]",
                            LOG_PREFIX, master.getId(), groupKey);
                    continue;
                }
                // 先触发 clip 切分流水线，成功后再标记 pair_complete=true 并从 Redis 移除。
                // 触发失败时抛出异常，pair_complete 保持 false 且 master 仍在 Redis 中，下次可重试，保证至少触发一次。
                List<String> inputPathList = new ArrayList<>();
                inputPathList.add(dbMaster.getStoragePath());
                for (RawDataDO slave : overlapSlaves) {
                    if (StrUtil.isNotBlank(slave.getStoragePath())) {
                        inputPathList.add(slave.getStoragePath());
                    }
                }
                // 配对结果 + clip 触发状态合并为一条 SQL 更新；未真正触发（L2/未配置流水线）
                // 时仅标记配对完成使其退出配对队列，status 保持 uploaded 不进入 clip 状态机
                int updated;
                String triggerReason = coverage.getState() == PairCoverageState.FULL_COVERED
                        ? "fullCovered" : "graceExpired";
                if (triggerClipPipeline(dbMaster, inputPathList)) {
                    updated = rawDataMapper.updatePairResultAndClipStatus(
                            dbMaster.getId(), pairedIds, true, RawDataStatusEnum.CLIP_TRIGGERED.getStatus());
                } else {
                    updated = rawDataMapper.updatePairResult(dbMaster.getId(), pairedIds, true);
                }
                if (updated > 0) {
                    fullyCoveredCount++;
                }
                removeMasterFromGroup(groupKey, master.getId());
                log.info("{}processGroup][配对完成({}) masterId={}, slaveIds={}, uncoveredSec={}, groupKey={}]",
                        LOG_PREFIX, triggerReason, master.getId(), pairedIds,
                        coverage.getUncovered().getSeconds(), groupKey);
            } catch (Exception e) {
                log.error("{}processGroup][配对失败 masterId={}, groupKey={}]", LOG_PREFIX, master.getId(), groupKey, e);
            }
        }
        log.info("{}processGroup][结束 groupKey={}, fullyCovered={}, partial={}, noOverlap={}, cost={}ms]",
                LOG_PREFIX, groupKey, fullyCoveredCount, partialCount, noOverlapCount,
                System.currentTimeMillis() - start);
        return fullyCoveredCount;
    }

    /**
     * 校验 master 及其配对 slave（bag 数据）的 metadata.yaml 声明分片是否已全部上传到 BOS。
     * 任一分片不存在、无 bag_file 记录或检查异常均视为未全部上传（fail-safe，等待下轮重查）。
     */
    private boolean areAllYamlFilesUploaded(RawDataDO master, List<RawDataDO> slaves) {
        log.info("{}areAllYamlFilesUploaded][开始校验， masterId={}, slaveIds={}]",
                LOG_PREFIX, master.getId(), JSONObject.toJSONString(slaves));
        List<Long> rawDataIds = new ArrayList<>();
        rawDataIds.add(master.getId());
        for (RawDataDO slave : slaves) {
            if (slave.getId() != null) {
                rawDataIds.add(slave.getId());
            }
        }
        List<BagFileDO> bagFiles = bagFileMapper.selectList(
                new LambdaQueryWrapper<BagFileDO>().in(BagFileDO::getRawDataId, rawDataIds));
        if (CollUtil.isEmpty(bagFiles)) {
            log.warn("{}areAllYamlFilesUploaded][master/slave无bag_file记录，视为未全部上传 masterId={}, slaveIds={}]",
                    LOG_PREFIX, master.getId(), rawDataIds);
            return false;
        }
        for (BagFileDO bagFile : bagFiles) {
            try {
                boolean exists = bosUtil.getClient().doesObjectExist(
                        bosUtil.getBucketName(bagFile.getFileUri()), bosUtil.getPathNoBucket(bagFile.getFileUri()));
                if (!exists) {
                    log.info("{}areAllYamlFilesUploaded][分片未上传 rawDataId={}, fileName={}, fileUri={}]",
                            LOG_PREFIX, bagFile.getRawDataId(), bagFile.getFileName(), bagFile.getFileUri());
                    return false;
                }
            } catch (Exception e) {
                log.warn("{}areAllYamlFilesUploaded][检查BOS异常，视为未全部上传 rawDataId={}, fileName={}]",
                        LOG_PREFIX, bagFile.getRawDataId(), bagFile.getFileName(), e);
                return false;
            }
        }
        return true;
    }

    /**
     * 触发 clip 切分流水线。
     * 触发失败时抛出异常，由调用方决定是否保留待配对状态以支持重试（保证至少触发一次）。
     *
     * @param master        master 记录
     * @param inputPathList 输入路径列表（bag 配对含 master+slave，ebag 仅含 master）
     * @return 是否真正触发成功（L2 数据/流水线未配置时返回 false，调用方不应标记 clip_triggered）
     */
    private boolean triggerClipPipeline(RawDataDO master, List<String> inputPathList) {
        long start = System.currentTimeMillis();
        // L2数据暂不进行clip切分
        if (dataLakeTenantResolver.isL2(master.getTenantId())) {
            log.info("{}triggerClipPipeline][L2数据暂不切clip，跳过触发 masterId={}]", LOG_PREFIX, master.getId());
            return false;
        }
        if (StrUtil.isBlank(dataBizProperties.getRawDataClipSegmentPipelineId())) {
            log.warn("{}triggerClipPipeline][rawDataClip流水线ID未配置，跳过触发 masterId={}]", LOG_PREFIX, master.getId());
            return false;
        }
        RawDataClipPipelineRequest request = new RawDataClipPipelineRequest();
        request.setPipelineId(dataBizProperties.getRawDataClipSegmentPipelineId());
        request.setVehicleId(master.getVehicleId());
        request.setCollectDate(master.getCollectDate());
        request.setInputPathList(inputPathList);
        request.setSourceType(ClipSourceTypeEnum.COLLECTION.getType());
        request.setSourceRefId(master.getVehicleId() + "-" + master.getCollectDate());
        request.setCutSourceType(ClipCutSourceTypeEnum.RAW_DATA.getType());
        request.setCutSourceId(String.valueOf(master.getRawDataNo()));
        request.setDataType(master.getDataType());
        request.setMinTailDurationSec(dataBizProperties.getRawDataClipMinTailDurationSec());
        String clipPrefixPath = StoragePathUtil.normalizeDirectory(StoragePathUtil.buildUri("bos", dataBizProperties.getClipOutputBucket(), StoragePathUtil.join("clips", dataLakeTenantResolver.resolvePathSegment(master.getTenantId()), master.getCollectDate(), master.getVehicleId())));
        request.setClipPrefixPath(clipPrefixPath);
        request.setTenantId(master.getTenantId());
        log.info("{}triggerClipPipeline][开始触发 masterId={}, rawDataNo={}, dataType={}, vehicleId={}, collectDate={}, inputPathCount={}]",
                LOG_PREFIX, master.getId(), master.getRawDataNo(), master.getDataType(),
                master.getVehicleId(), master.getCollectDate(), inputPathList.size());
        PipelineRunRemoteResponse response = pipelineService.start(request);
        log.info("{}triggerClipPipeline][触发成功 masterId={}, instanceCode={}, cost={}ms]",
                LOG_PREFIX, master.getId(), response.instanceCode(), System.currentTimeMillis() - start);
        return true;
    }

    private RawDataDO parseMasterFromRedis(Object field, Object value, String vehicleId, String collectDate) {
        try {
            long masterId = Long.parseLong(String.valueOf(field));
            JSONObject json = JSON.parseObject(String.valueOf(value));
            String startStr = json.getString("startTime");
            String endStr = json.getString("endTime");
            String storagePath = json.getString("storagePath");
            if (StrUtil.isBlank(startStr) || StrUtil.isBlank(endStr) || StrUtil.isBlank(storagePath)) {
                log.warn("{}parseMasterFromRedis][Redis数据字段不完整 field={}, value={}]",
                        LOG_PREFIX, field, value);
                return null;
            }
            LocalDateTime start = LocalDateTime.parse(startStr, DATE_TIME_FORMATTER);
            LocalDateTime end = LocalDateTime.parse(endStr, DATE_TIME_FORMATTER);
            RawDataDO master = new RawDataDO();
            master.setId(masterId);
            master.setVehicleId(vehicleId);
            master.setCollectDate(collectDate);
            master.setStartTime(start);
            master.setEndTime(end);
            master.setStoragePath(storagePath);
            master.setDevice(DeviceTypeEnum.MASTER.getDevice());
            return master;
        } catch (Exception ex) {
            log.warn("{}parseMasterFromRedis][解析失败 field={}, value={}]", LOG_PREFIX, field, value, ex);
            return null;
        }
    }

    /**
     * 从分组 Hash 中移除已完全覆盖的 master；若 Hash 已空则整体删除分组。
     */
    private void removeMasterFromGroup(String groupKey, Long masterId) {
        String hashKey = RedisKeyConstants.RAW_DATA_PENDING_PAIR_PREFIX + groupKey;
        stringRedisTemplate.opsForHash().delete(hashKey, String.valueOf(masterId));
        Long size = stringRedisTemplate.opsForHash().size(hashKey);
        log.info("{}removeMasterFromGroup][移除master groupKey={}, masterId={}, remaining={}]",
                LOG_PREFIX, groupKey, masterId, size);
        if (size == 0L) {
            removeGroup(groupKey);
        }
    }

    /**
     * 同时移除索引 Set 和分组 Hash key。
     */
    private void removeGroup(String groupKey) {
        stringRedisTemplate.opsForSet().remove(RedisKeyConstants.RAW_DATA_PENDING_PAIR_GROUPS, groupKey);
        stringRedisTemplate.delete(RedisKeyConstants.RAW_DATA_PENDING_PAIR_PREFIX + groupKey);
        log.info("{}removeGroup][删除分组 groupKey={}]", LOG_PREFIX, groupKey);
    }

    /**
     * slave 对 master 的覆盖判定结果。
     */
    private enum PairCoverageState {
        /** 完全覆盖（未覆盖 ≤ 绝对容差），立即触发 */
        FULL_COVERED,
        /** 比例达标（未覆盖 ≤ master时长×阈值比例），进入宽限期等待，超时后触发 */
        RATIO_QUALIFIED,
        /** 未达标，继续等待 slave */
        NOT_QUALIFIED
    }

    private static class PairCoverageResult {
        private final PairCoverageState state;
        private final Duration uncovered;

        private PairCoverageResult(PairCoverageState state, Duration uncovered) {
            this.state = state;
            this.uncovered = uncovered;
        }

        private PairCoverageState getState() {
            return state;
        }

        private Duration getUncovered() {
            return uncovered;
        }
    }

    /**
     * 三态覆盖判定：
     * 1. 未覆盖时长 ≤ 绝对容差 → FULL_COVERED（与历史行为一致）
     * 2. 未覆盖时长 ≤ master时长×ratioPercent% → RATIO_QUALIFIED（长 bag 宽松放行，进入宽限期）
     * 3. 否则 → NOT_QUALIFIED
     * 头部、中间间隙、尾部所有未覆盖时长累加，全程使用 Duration 保持纳秒精度，不截断秒级小数。
     */
    private PairCoverageResult computeCoverage(RawDataDO master, List<RawDataDO> slaves,
                                               int toleranceSec, int ratioPercent) {
        List<RawDataDO> sorted = slaves.stream()
                .sorted(java.util.Comparator.comparing(RawDataDO::getStartTime))
                .toList();

        Duration totalUncovered = Duration.ZERO;

        // 头部未覆盖：master开始到第一个slave开始
        LocalDateTime firstStart = sorted.get(0).getStartTime();
        if (firstStart.isAfter(master.getStartTime())) {
            totalUncovered = totalUncovered.plus(Duration.between(master.getStartTime(), firstStart));
        }

        // 中间间隙：slave之间未衔接的部分
        LocalDateTime covered = firstStart;
        for (RawDataDO s : sorted) {
            if (s.getStartTime().isAfter(covered)) {
                totalUncovered = totalUncovered.plus(Duration.between(covered, s.getStartTime()));
            }
            if (s.getEndTime().isAfter(covered)) {
                covered = s.getEndTime();
            }
        }

        // 尾部未覆盖：slave覆盖结束到master结束
        if (covered.isBefore(master.getEndTime())) {
            totalUncovered = totalUncovered.plus(Duration.between(covered, master.getEndTime()));
        }

        if (totalUncovered.compareTo(Duration.ofSeconds(toleranceSec)) <= 0) {
            return new PairCoverageResult(PairCoverageState.FULL_COVERED, totalUncovered);
        }
        if (ratioPercent > 0) {
            Duration masterDuration = Duration.between(master.getStartTime(), master.getEndTime());
            if (!masterDuration.isNegative()) {
                Duration ratioThreshold = Duration.ofMillis(
                        (long) (masterDuration.toMillis() * ratioPercent / 100.0));
                if (totalUncovered.compareTo(ratioThreshold) <= 0) {
                    return new PairCoverageResult(PairCoverageState.RATIO_QUALIFIED, totalUncovered);
                }
            }
        }
        return new PairCoverageResult(PairCoverageState.NOT_QUALIFIED, totalUncovered);
    }

    /**
     * 宽限期是否已过：以 master 及已匹配 slave 中最晚的创建时间为锚点（最新数据到达后再等 graceDays）。
     * 锚点均为空时保守返回 false（不触发，等待下轮）。
     */
    private boolean isGraceExpired(LocalDateTime masterCreateTime, List<RawDataDO> overlapSlaves, int graceDays) {
        LocalDateTime anchor = masterCreateTime;
        for (RawDataDO slave : overlapSlaves) {
            if (slave.getCreateTime() != null
                    && (anchor == null || slave.getCreateTime().isAfter(anchor))) {
                anchor = slave.getCreateTime();
            }
        }
        if (anchor == null) {
            return false;
        }
        return !LocalDateTime.now().isBefore(anchor.plusDays(graceDays));
    }

    private static boolean isOverlap(LocalDateTime mStart, LocalDateTime mEnd,
                                     LocalDateTime sStart, LocalDateTime sEnd) {
        return !mStart.isAfter(sEnd) && !sStart.isAfter(mEnd);
    }

}
