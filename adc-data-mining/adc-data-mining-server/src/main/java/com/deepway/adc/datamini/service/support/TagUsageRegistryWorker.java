package com.deepway.adc.datamini.service.support;

import com.deepway.adc.datamini.dal.dataobject.tag.TagResultDO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagUsageDO;
import com.deepway.adc.datamini.enums.tag.TagValueTypeEnum;
import com.deepway.adc.datamini.repository.tag.TagUsageRepository;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.Executor;

import static com.deepway.adc.datamini.service.support.TagUsageRegistryConstants.TAG_USAGE_REGISTRY_EXECUTOR_BEAN_NAME;

/**
 * 标签使用登记 Worker。打标事务提交成功之后，在独立线程里把本批用到的标签和选项登记进小表。
 *
 * <p>登记是旁路：这里出的任何问题都只记日志，绝不向上抛，绝不影响打标结果。
 * 丢失口径已经拍板接受——丢掉的键在下次打标或下次对账时自愈。</p>
 */
@Service
@Slf4j
public class TagUsageRegistryWorker {

    @Resource
    private TagUsageRepository tagUsageRepository;
    @Resource
    private TagUsageMemoryIndex tagUsageMemoryIndex;
    @Resource(name = TAG_USAGE_REGISTRY_EXECUTOR_BEAN_NAME)
    private Executor tagUsageRegistryExecutor;

    /**
     * 在打标事务内调用，只做一次「提交成功后要干什么」的登记，本身不查库、不写库、不抛异常。
     *
     * <p>挂在 afterCommit 上而不是当场执行，是为了让回滚的批次根本不进名单：事务一旦回滚，
     * 同步器不会被触发，内存名单也就不会被污染。</p>
     *
     * <p>这里只把结果列表的引用交给异步任务，抽键和去重都在登记线程里做，打标线程上零额外计算。
     * 前提是 {@code tagResultList} 在 persist 返回后不再被修改——现在的实现满足，结果 DO 在准备阶段构造完成后只读。</p>
     */
    public void submitAfterCommit(List<TagResultDO> tagResultList) {
        if (tagResultList == null || tagResultList.isEmpty()) {
            return;
        }
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            // 理论上不会走到：persist() 一定在事务里。真走到了也照样异步登记，别把数据丢掉。
            log.warn("标签使用登记未处于事务中，改为立即异步登记：batchSize={}", tagResultList.size());
            tagUsageRegistryExecutor.execute(() -> register(tagResultList));
            return;
        }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                tagUsageRegistryExecutor.execute(() -> register(tagResultList));
            }
        });
    }

    /** 在登记线程里抽键、过名单、写库。异常全部吞掉并打 WARN。 */
    private void register(List<TagResultDO> tagResultList) {
        try {
            Set<TagUsageKey> usageKeySet = buildUsageKeys(tagResultList);
            Set<TagUsageKey> unregisteredKeySet = tagUsageMemoryIndex.filterUnregistered(usageKeySet);
            if (unregisteredKeySet.isEmpty()) {
                return;
            }
            tagUsageRepository.upsertBatch(toTagUsageList(unregisteredKeySet));
            tagUsageMemoryIndex.markRegistered(unregisteredKeySet);
            log.info("标签使用登记完成：batchSize={}, registeredKeyCount={}, registeredKeys={}", tagResultList.size(), unregisteredKeySet.size(), unregisteredKeySet);
        } catch (RuntimeException registryException) {
            // 登记表是旁路，失败不回传：这批键留在名单外，下次打标同一批值会自动重试。
            log.warn("标签使用登记失败，等待下次打标或对账补登记：batchSize={}, reason={}", tagResultList.size(), registryException.getMessage(), registryException);
        }
    }

    private Set<TagUsageKey> buildUsageKeys(List<TagResultDO> tagResultList) {
        Set<TagUsageKey> usageKeySet = new LinkedHashSet<>();
        for (TagResultDO tagResult : tagResultList) {
            if (tagResult.getTagCode() == null || tagResult.getTagCode().isBlank()) {
                continue;
            }
            // 哨兵行对任何值类型都写，它是标签级和目录级判断的依据。
            usageKeySet.add(TagUsageKey.ofTag(tagResult.getTagCode()));
            // 值行只对 ENUM 写：NUMBER 和 STRING 的值是连续量，登记了也没有「删选项」这回事。
            if (TagValueTypeEnum.ENUM.getCode().equals(tagResult.getValueType()) && tagResult.getTagValue() != null && !tagResult.getTagValue().isBlank()) {
                usageKeySet.add(TagUsageKey.ofValue(tagResult.getTagCode(), tagResult.getTagValue()));
            }
        }
        return usageKeySet;
    }

    private List<TagUsageDO> toTagUsageList(Set<TagUsageKey> usageKeySet) {
        List<TagUsageDO> tagUsageList = new ArrayList<>(usageKeySet.size());
        for (TagUsageKey usageKey : usageKeySet) {
            TagUsageDO tagUsage = new TagUsageDO();
            tagUsage.setTagCode(usageKey.tagCode());
            tagUsage.setTagValue(usageKey.tagValue());
            tagUsageList.add(tagUsage);
        }
        return tagUsageList;
    }
}
