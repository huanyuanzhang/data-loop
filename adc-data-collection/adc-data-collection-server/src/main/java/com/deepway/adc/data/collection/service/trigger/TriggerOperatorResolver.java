package com.deepway.adc.data.collection.service.trigger;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.deepway.adc.data.collection.dal.dataobject.system.SystemUserDO;
import com.deepway.adc.data.collection.dal.postgresql.system.SystemUserMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import static com.deepway.adc.framework.security.core.util.SecurityFrameworkUtils.getLoginUserId;
import static com.deepway.adc.framework.security.core.util.SecurityFrameworkUtils.getLoginUserNickname;

/**
 * Trigger 模块操作人解析：优先取登录用户名，其次昵称，最后兜底 system/userId。
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class TriggerOperatorResolver {

    private final SystemUserMapper systemUserMapper;

    public String currentOperatorName() {
        Long userId = getLoginUserId();
        if (userId != null) {
            try {
                SystemUserDO user = systemUserMapper.selectOne(Wrappers.<SystemUserDO>lambdaQuery()
                        .select(SystemUserDO::getId, SystemUserDO::getUsername)
                        .eq(SystemUserDO::getId, userId)
                        .eq(SystemUserDO::getDeleted, 0)
                        .last("limit 1"));
                if (user != null && StringUtils.hasText(user.getUsername())) {
                    return user.getUsername();
                }
            } catch (Exception e) {
                log.warn("currentOperatorName,查询系统用户失败,userId={},Exception={}", userId, e.getMessage(), e);
            }
        }
        String nickname = getLoginUserNickname();
        if (StringUtils.hasText(nickname)) {
            return nickname;
        }
        return userId == null ? "system" : String.valueOf(userId);
    }
}
