package com.deepway.adc.datamini.service.support;

import com.deepway.adc.datamini.enums.MiningTaskStatusEnum;
import com.deepway.adc.datamini.enums.SocialTypeEnum;
import com.deepway.adc.datamini.dal.dataobject.MiningTaskDO;
import com.deepway.adc.datamini.dal.dataobject.MiningTaskRoundDO;
import com.deepway.adc.datamini.repository.MiningTaskRepository;
import com.deepway.adc.datamini.repository.MiningTaskRoundRepository;
import com.deepway.adc.datamini.repository.SystemSocialUserBindRepository;
import com.deepway.adc.datamini.repository.SystemSocialUserRepository;
import com.deepway.adc.datamini.config.MiningTaskProperties;
import com.deepway.adc.datamini.manager.dingtalk.DingTalkNotifyManager;
import com.deepway.adc.framework.common.enums.UserTypeEnum;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.util.List;

/**
 * 挖掘任务完成钉钉通知器（Q2）。
 * <p>
 * 触发时机：轮次成功收尾（任务状态 CAS 置 SUCCESS）且事务提交后（4.3），由执行器调用。
 * 收件人解析链路：creatorUserId → system_social_user_bind（社交用户 ID）→
 * system_social_user（openid，即钉钉 userId）；任一环节缺失均降级为日志告警不发送。
 * 发送动作由 {@link DingTalkNotifyManager} 承担；本类任何异常都不影响挖掘主链路。
 */
@Component
@Slf4j
public class MiningTaskDingTalkNotifier {

    /** 通知标题 */
    private static final String NOTICE_TITLE = "挖掘任务完成";

    @Resource
    private MiningTaskProperties miningTaskProperties;
    @Resource
    private MiningTaskRepository miningTaskRepository;
    @Resource
    private MiningTaskRoundRepository miningTaskRoundRepository;
    @Resource
    private SystemSocialUserBindRepository systemSocialUserBindRepository;
    @Resource
    private SystemSocialUserRepository systemSocialUserRepository;
    @Resource
    private DingTalkNotifyManager dingTalkNotifyManager;
    @Resource
    private ObjectMapper objectMapper;

    /**
     * 任务完成通知：任务状态已置 SUCCESS 后调用；收件人解析失败、发送失败均只记日志。
     */
    public void sendTaskFinishNotice(Long taskId, int roundNo) {
        MiningTaskProperties.DingTalk dingTalk = miningTaskProperties.getDingtalk();
        if (!dingTalk.isEnabled()) {
            log.info("[mining-task][钉钉通知] 通知开关关闭,跳过 taskId={} roundNo={}", taskId, roundNo);
            return;
        }
        // 收尾事务已提交，重读任务行拿汇总后的最新统计（含本轮增量）
        MiningTaskDO task = miningTaskRepository.selectById(taskId);
        if (task == null || !MiningTaskStatusEnum.SUCCESS.getValue().equals(task.getStatus())) {
            log.warn("[mining-task][钉钉通知] 任务非 SUCCESS,跳过 taskId={} roundNo={} status={}",
                    taskId, roundNo, task == null ? null : task.getStatus());
            return;
        }
        String openid = resolveDingTalkUserId(task, roundNo);
        if (!StringUtils.hasText(openid)) {
            return;
        }
        MiningTaskRoundDO round = miningTaskRoundRepository.selectByTaskAndRound(taskId, roundNo);
        String content = buildMarkdown(task, roundNo, round);
        dingTalkNotifyManager.sendWorkNotice(openid, NOTICE_TITLE, content);
    }

    /**
     * 收件人解析（creatorUserId → 社交绑定 → openid）：
     * creatorUserId 为空（C12 兜底值 system / 异常数据）、未绑定钉钉、openid 缺失
     * 均打印日志后跳过（不发送）。
     *
     * @return 钉钉 userId（openid）；不可达时返回 null
     */
    private String resolveDingTalkUserId(MiningTaskDO task, int roundNo) {
        String creatorUserId = task.getCreatorUserId();
        if (!StringUtils.hasText(creatorUserId)) {
            log.warn("[mining-task][钉钉通知] 创建人用户 ID 为空,跳过 taskId={} roundNo={}", task.getId(), roundNo);
            return null;
        }
        long userId;
        try {
            userId = Long.parseLong(creatorUserId.trim());
        } catch (NumberFormatException e) {
            // C12 兜底固定值 "system" 等非登录用户 ID 落此分支
            log.warn("[mining-task][钉钉通知] 创建人用户 ID 非数字,跳过 taskId={} roundNo={} creatorUserId={}",
                    task.getId(), roundNo, creatorUserId);
            return null;
        }
        Long socialUserId = systemSocialUserBindRepository.selectSocialUserIdByUserId(userId, UserTypeEnum.ADMIN.getValue(), SocialTypeEnum.DINGTALK.getValue());
        if (socialUserId == null) {
            log.warn("[mining-task][钉钉通知] 未查询到用户钉钉社交绑定,跳过 taskId={} roundNo={} userId={}",
                    task.getId(), roundNo, userId);
            return null;
        }
        String openid = systemSocialUserRepository.selectOpenidById(socialUserId);
        if (!StringUtils.hasText(openid)) {
            log.warn("[mining-task][钉钉通知] 未查询到社交用户 openid,跳过 taskId={} roundNo={} socialUserId={}",
                    task.getId(), roundNo, socialUserId);
            return null;
        }
        return openid;
    }

    /**
     * 组装 markdown 通知内容：任务概况 + 本轮新增预览（前 preview-size 条 clipNo）。
     */
    private String buildMarkdown(MiningTaskDO task, int roundNo, MiningTaskRoundDO round) {
        StringBuilder md = new StringBuilder();
        md.append("### 挖掘任务完成\n\n");
        md.append("- **任务编号**：").append(task.getTaskNo()).append('\n');
        md.append("- **任务名称**：").append(task.getTaskName() == null ? "-" : task.getTaskName()).append('\n');
        md.append("- **执行轮次**：第 ").append(roundNo).append(" 轮\n");
        md.append("- **本轮新增**：").append(task.getLatestIncrementCount() == null ? 0L : task.getLatestIncrementCount()).append(" 条\n");
        md.append("- **累计命中**：").append(task.getTotalHitCount() == null ? 0L : task.getTotalHitCount()).append(" 条\n");
        appendPreview(md, round);
        return md.toString();
    }

    /**
     * 追加本轮新增预览段（C8 increment_preview / Q2 preview-size）；解析失败不影响通知主体。
     */
    private void appendPreview(StringBuilder md, MiningTaskRoundDO round) {
        if (round == null || !StringUtils.hasText(round.getIncrementPreview())) {
            return;
        }
        try {
            List<String> clipNos = objectMapper.readValue(round.getIncrementPreview(), new TypeReference<>() {
            });
            int limit = miningTaskProperties.getDingtalk().getPreviewSize();
            List<String> preview = clipNos.size() > limit ? clipNos.subList(0, limit) : clipNos;
            if (preview.isEmpty()) {
                return;
            }
            md.append("\n**本轮新增预览**（前 ").append(preview.size()).append(" 条）：\n");
            preview.forEach(clipNo -> md.append("- ").append(clipNo).append('\n'));
        } catch (Exception e) {
            log.warn("[mining-task][钉钉通知] 新增预览解析失败,忽略预览段 taskId={} roundNo={}", round.getTaskId(), round.getRoundNo(), e);
        }
    }
}
