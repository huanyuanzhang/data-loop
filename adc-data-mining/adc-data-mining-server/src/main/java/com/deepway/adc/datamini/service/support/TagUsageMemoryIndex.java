package com.deepway.adc.datamini.service.support;

import com.deepway.adc.datamini.dal.dataobject.tag.TagUsageDO;
import com.deepway.adc.datamini.repository.tag.TagUsageRepository;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 标签使用登记的内存名单，<b>只是写入侧的过滤器</b>，不是真相来源。
 *
 * <p>它只回答一个问题：「这条幂等 INSERT 还要不要发」。三级校验和发布前复查一律直接查库，
 * 从不读这里。把整个名单删掉，方案依然正确，只是打标侧每批多发一条 upsert。</p>
 */
@Component
@Slf4j
public class TagUsageMemoryIndex {

    private final Set<TagUsageKey> registeredKeySet = ConcurrentHashMap.newKeySet();

    @Resource
    private TagUsageRepository tagUsageRepository;

    /**
     * 启动时全量重建。表只有几千行，一次读完即可。
     *
     * <p>手工补登记之后必须重启实例才会重新加载，否则名单会继续掩盖库里新增的键。
     * 加载失败只记 ERROR 不阻断启动：名单为空最多退化成「每批都发一条 upsert」，打标链路不受影响。</p>
     */
    @PostConstruct
    public void reload() {
        try {
            Set<TagUsageKey> usageKeySet = new LinkedHashSet<>();
            for (TagUsageDO tagUsage : tagUsageRepository.selectAllUsage()) {
                usageKeySet.add(new TagUsageKey(tagUsage.getTagCode(), tagUsage.getTagValue()));
            }
            registeredKeySet.clear();
            registeredKeySet.addAll(usageKeySet);
            log.info("标签使用登记名单加载完成：keyCount={}", registeredKeySet.size());
        } catch (RuntimeException reloadException) {
            log.error("标签使用登记名单加载失败，退化为每批都发 upsert：reason={}", reloadException.getMessage(), reloadException);
        }
    }

    /** 只留下名单里没有的键，稳态下返回空集，一条 SQL 都不发。 */
    public Set<TagUsageKey> filterUnregistered(Collection<TagUsageKey> usageKeyCollection) {
        Set<TagUsageKey> unregisteredKeySet = new LinkedHashSet<>();
        for (TagUsageKey usageKey : usageKeyCollection) {
            if (!registeredKeySet.contains(usageKey)) {
                unregisteredKeySet.add(usageKey);
            }
        }
        return unregisteredKeySet;
    }

    /** 只有数据库写成功之后才加键；写失败的键留在名单外，下一批打标会自动重试。 */
    public void markRegistered(Collection<TagUsageKey> usageKeyCollection) {
        registeredKeySet.addAll(usageKeyCollection);
    }
}
