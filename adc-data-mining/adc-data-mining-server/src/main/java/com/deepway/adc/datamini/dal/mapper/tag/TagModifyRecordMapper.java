package com.deepway.adc.datamini.dal.mapper.tag;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.deepway.adc.datamini.dal.dataobject.tag.TagModifyRecordDO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * 标签修改记录 Mapper。
 */
@Mapper
public interface TagModifyRecordMapper extends BaseMapper<TagModifyRecordDO> {

    /**
     * 事务级咨询锁：同目标键的并发提交串行化，事务结束（COMMIT/ROLLBACK）自动释放。
     *
     * <p>锁的是键而非行，在途为空时也能阻塞同键的并发插入；
     * {@code hashtextextended} 不同键的哈希碰撞只造成假串行，不影响正确性。</p>
     *
     * <p>返回类型必须是 String 而非 void：{@code pg_advisory_xact_lock} 返回 PG 的 void 类型，
     * pgjdbc 读出来是空串；若声明 void，MyBatis 会把 void 当 resultType 去实例化，抛
     * {@code ExecutorException: No constructor found in void matching [java.lang.String]}，
     * 导致整批提交以 500 系统异常失败。返回值无业务含义，调用方忽略即可。</p>
     */
    @Select("SELECT pg_advisory_xact_lock(hashtextextended(#{key}, 0))")
    String lockTargetKey(@Param("key") String key);
}
