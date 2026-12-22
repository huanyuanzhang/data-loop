package com.deepway.adc.datamini.service.support;

import com.deepway.adc.datamini.dal.dataobject.tag.TagResultDO;
import com.deepway.adc.datamini.repository.tag.TagResultRepository;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

/** 在独立事务中完成一个标签结果分组的删除和写入。 */
@Service
@Slf4j
public class TagResultPersistenceWorker {

    @Resource
    private TagResultRepository tagResultRepository;
    @Resource
    private TagUsageRegistryWorker tagUsageRegistryWorker;

    @Transactional(propagation = Propagation.REQUIRES_NEW, rollbackFor = Exception.class)
    public void persist(List<TagResultDO> tagResultList) {
        long startNanos = System.nanoTime();
        try {
            //删除和插入必须位于同一独立事务中，插入失败时回滚本组删除。
            int deletedCount = tagResultRepository.deleteByIdentityBatch(tagResultList);
            log.debug("标签结果物理删除完成：batchSize={}, deletedCount={}, thread={}",
                    tagResultList.size(), deletedCount, Thread.currentThread().getName());
            tagResultRepository.insertBatch(tagResultList);
            //登记挂在事务提交成功之后，本行本身不发 SQL、不查库；回滚的批次不会被登记。
            tagUsageRegistryWorker.submitAfterCommit(tagResultList);
            log.debug("标签结果批量插入完成：insertedCount={}, elapsedMs={}, thread={}",
                    tagResultList.size(), (System.nanoTime() - startNanos) / 1_000_000,
                    Thread.currentThread().getName());
        } catch (RuntimeException persistenceException) {
            log.error("标签结果数据库操作失败，事务将回滚：batchSize={}, elapsedMs={}, reason={}",
                    tagResultList.size(), (System.nanoTime() - startNanos) / 1_000_000,
                    persistenceException.getMessage(), persistenceException);
            throw persistenceException;
        }
    }
}
