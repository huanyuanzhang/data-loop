package com.deepway.adc.data.collection.dal.postgresql.trigger;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.deepway.adc.data.collection.dal.dataobject.trigger.UploadRuleQuotaUsageDO;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

import java.time.LocalDateTime;
import java.util.Map;

@Mapper
public interface UploadRuleQuotaUsageMapper extends BaseMapper<UploadRuleQuotaUsageDO> {

    /**
     * 用量行不存在时建一行零值，已存在则什么都不做。
     * <p>
     * 用 ON CONFLICT DO NOTHING 而非「先查再插」：并发上报同一周期时只有一个能建成功，
     * 另一个直接走已存在的行累加，不会因唯一索引冲突整笔事务失败。
     * 手写 SQL 不走 MyBatis-Plus 字段自动填充，故 create_time/update_time 由数据库当前时间直接给出。
     *
     * @return 1 表示本次确实新建了行（调用方需回灌历史用量），0 表示已存在
     */
    @Insert("INSERT INTO trigger_upload_rule_quota_usage "
            + "(engine_id, trigger_id, period, period_key, used_count, used_size, tenant_id, creator, updater, create_time, update_time) "
            + "VALUES (#{engineId}, #{triggerId}, #{period}, #{periodKey}, 0, 0, #{tenantId}, #{operator}, #{operator}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) "
            + "ON CONFLICT (engine_id, trigger_id, period, period_key) DO NOTHING")
    int insertIfAbsent(@Param("engineId") Long engineId,
                       @Param("triggerId") String triggerId,
                       @Param("period") String period,
                       @Param("periodKey") String periodKey,
                       @Param("tenantId") Long tenantId,
                       @Param("operator") String operator);

    /**
     * 按行累加已用额度。
     * <p>
     * 写成 {@code used_count = used_count + ?} 而非先读后写，是为了并发上报时不丢更新；
     * 但不把上限守卫写进 WHERE——限制项的多条件支持 and/or 组合，「and 时任一维度还有余量就算未超限」
     * 这类判定无法用单个 WHERE 表达式等价表达，故判定留在 Java 侧，
     * 只接受并发下偶发多过一笔的微小窗口（配额是流量护栏，不是交易额度）。
     */
    @Update("UPDATE trigger_upload_rule_quota_usage "
            + "SET used_count = used_count + #{count}, used_size = used_size + #{size}, "
            + "    updater = #{operator}, update_time = CURRENT_TIMESTAMP "
            + "WHERE id = #{id}")
    int increase(@Param("id") Long id,
                 @Param("count") long count,
                 @Param("size") long size,
                 @Param("operator") String operator);

    /**
     * 从历史事件回灌某个自然周期的已用额度：用量表首次遇到该周期时聚合一次，之后只做累加。
     * <p>
     * 次数按事件去重（一个事件多个文件只算一次），数据量排除云端策略跳过的文件——
     * 这些文件本就没占用回传额度。时间口径用 trigger_time，与配额周期取同一业务时间。
     */
    @Select("SELECT count(DISTINCT f.event_id) AS used_count, COALESCE(sum(f.file_size), 0) AS used_size "
            + "FROM trigger_upload_file f "
            + "JOIN trigger_event e ON e.event_id = f.event_id "
            + "WHERE e.trigger_id = #{triggerId} "
            + "  AND e.deleted = FALSE AND e.trigger_time >= #{beginTime} AND e.trigger_time < #{endTime} "
            + "  AND f.upload_status <> #{skippedStatus}")
    Map<String, Object> selectPeriodUsage(@Param("triggerId") String triggerId,
                                          @Param("beginTime") LocalDateTime beginTime,
                                          @Param("endTime") LocalDateTime endTime,
                                          @Param("skippedStatus") String skippedStatus);

    /**
     * 单条 SQL 完成「插入首行 + 回灌历史 + 累加本次」三件事：
     * <ul>
     *     <li>首次插入（xmax = 0）：从历史事件聚合本周期已用量，作为初始值；</li>
     *     <li>已存在（xmax ≠ 0）：在现有用量上直接累加本次值。</li>
     * </ul>
     * 回灌用绝对值赋值而非增量累加，并发首插时不会双灌。
     */
    @Insert("INSERT INTO trigger_upload_rule_quota_usage "
            + "(engine_id, trigger_id, period, period_key, used_count, used_size, tenant_id, creator, updater, create_time, update_time) "
            + "SELECT "
            + "  #{engineId}, #{triggerId}, #{period}, #{periodKey}, "
            + "  COALESCE(COUNT(DISTINCT f.event_id), 0), COALESCE(SUM(f.file_size), 0), "
            + "  #{tenantId}, #{operator}, #{operator}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP "
            + "FROM trigger_upload_file f "
            + "JOIN trigger_event e ON e.event_id = f.event_id "
            + "WHERE e.trigger_id = #{triggerId} "
            + "  AND e.deleted = FALSE "
            + "  AND e.trigger_time >= #{beginTime} AND e.trigger_time < #{endTime} "
            + "  AND f.upload_status <> 'SKIPPED' "
            + "ON CONFLICT (engine_id, trigger_id, period, period_key) DO UPDATE SET "
            + "  used_count = CASE WHEN trigger_upload_rule_quota_usage.xmax = 0 THEN excluded.used_count "
            + "       ELSE trigger_upload_rule_quota_usage.used_count + 1 END, "
            + "  used_size  = CASE WHEN trigger_upload_rule_quota_usage.xmax = 0 THEN excluded.used_size "
            + "       ELSE trigger_upload_rule_quota_usage.used_size + #{uploadedSize} END, "
            + "  updater = #{operator}, update_time = CURRENT_TIMESTAMP")
    int upsertUsage(@Param("engineId") Long engineId,
                    @Param("triggerId") String triggerId,
                    @Param("period") String period,
                    @Param("periodKey") String periodKey,
                    @Param("beginTime") LocalDateTime beginTime,
                    @Param("endTime") LocalDateTime endTime,
                    @Param("tenantId") Long tenantId,
                    @Param("operator") String operator,
                    @Param("uploadedSize") long uploadedSize);

    /**
     * 对账修正：直接用实际聚合值覆盖 used_count / used_size。
     */
    @Update("UPDATE trigger_upload_rule_quota_usage "
            + "SET used_count = #{actualCount}, used_size = #{actualSize}, "
            + "    updater = #{operator}, update_time = CURRENT_TIMESTAMP "
            + "WHERE id = #{id}")
    int updateActualUsage(@Param("id") Long id,
                         @Param("actualCount") int actualCount,
                         @Param("actualSize") long actualSize,
                         @Param("operator") String operator);
}
