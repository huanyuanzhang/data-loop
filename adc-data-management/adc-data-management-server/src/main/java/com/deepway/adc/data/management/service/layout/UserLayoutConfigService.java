package com.deepway.adc.data.management.service.layout;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.deepway.adc.data.management.controller.admin.layout.vo.LayoutConfigVO;
import com.deepway.adc.data.management.controller.admin.layout.vo.LayoutQueryVO;
import com.deepway.adc.data.management.controller.admin.layout.vo.SaveLayoutConfigVO;
import com.deepway.adc.data.management.dal.dataobject.layout.UserLayoutConfigDO;
import com.deepway.adc.data.management.dal.mysql.layout.IUserLayoutConfigMapper;
import com.deepway.adc.data.management.enums.layout.LayoutConfigTypeEnum;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.BeanUtils;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Comparator;
import java.util.List;
import java.util.stream.Collectors;

@Slf4j
@Service
public class UserLayoutConfigService {

    @Resource
    private IUserLayoutConfigMapper userLayoutConfigRepository;

    private final ObjectMapper objectMapper = new ObjectMapper();

    @Transactional
    public Long saveConfig(SaveLayoutConfigVO dto) {
        validateConfigJson(dto.getConfigJson());
        LayoutConfigTypeEnum configType = LayoutConfigTypeEnum.fromType(dto.getConfigType());
        validateConfigRule(configType, dto);

        UserLayoutConfigDO configDO = new UserLayoutConfigDO();
        BeanUtils.copyProperties(dto, configDO);
        configDO.setCreator(dto.getUserId());
        configDO.setUpdater(dto.getUserId());

        if (configType != LayoutConfigTypeEnum.SYSTEM) {
            configDO.setCreator(dto.getUserId());
            configDO.setUpdater(dto.getUserId());
        }

        userLayoutConfigRepository.insert(configDO);
        log.info("保存配置成功, id: {}, name: {}, type: {}", configDO.getId(), configDO.getConfigName(), configDO.getConfigType());
        return configDO.getId();
    }

    @Transactional
    public void updateConfig(SaveLayoutConfigVO dto) {
        UserLayoutConfigDO existing = userLayoutConfigRepository.selectById(dto.getId());
        if (existing == null) {
            throw new RuntimeException("配置不存在, id: " + dto.getId());
        }
        validateConfigJson(dto.getConfigJson());

        String targetType = StringUtils.isNotEmpty(dto.getConfigType()) ? dto.getConfigType() : existing.getConfigType();
        if (LayoutConfigTypeEnum.PERSONAL.getType().equals(targetType)) {
            removeExistingByType(LayoutConfigTypeEnum.PERSONAL, dto.getUserId(), null, dto.getId());
        }

        if (StringUtils.isNotEmpty(dto.getConfigName())) {
            existing.setConfigName(dto.getConfigName());
        }
        if (StringUtils.isNotEmpty(dto.getConfigType())) {
            existing.setConfigType(dto.getConfigType());
        }
        if (StringUtils.isNotEmpty(dto.getConfigJson())) {
            existing.setConfigJson(dto.getConfigJson());
        }
        if (StringUtils.isNotEmpty(dto.getBagName())) {
            existing.setBagName(dto.getBagName());
        }
        existing.setUpdater(dto.getUserId());
        userLayoutConfigRepository.updateById(existing);

        log.info("更新配置成功, id: {}", dto.getId());
    }

    public IPage<LayoutConfigVO> listConfigs(LayoutQueryVO dto) {
        LambdaQueryWrapper<UserLayoutConfigDO> wrapper = new LambdaQueryWrapper<>();
        wrapper.eq(UserLayoutConfigDO::getDeleted, 0L);
        wrapper.and(w -> w
                // 系统默认
                .eq(UserLayoutConfigDO::getConfigType, LayoutConfigTypeEnum.SYSTEM.getType())
                .or()
                // 当前用户的个人配置（无bagName关联）
                .eq(UserLayoutConfigDO::getCreator, dto.getUserId())
                .isNull(UserLayoutConfigDO::getBagName)
                .or()
                // 对指定bag的配置
                .eq(UserLayoutConfigDO::getBagName, dto.getBagName())
        );

        Page<UserLayoutConfigDO> pageParam = new Page<>(dto.getPage(), dto.getSize());
        IPage<UserLayoutConfigDO> doPage = userLayoutConfigRepository.selectPage(pageParam, wrapper);

        List<LayoutConfigVO> sorted = doPage.getRecords().stream()
                .map(this::toVO)
                .sorted(Comparator.comparingInt(this::getConfigPriority))
                .collect(Collectors.toList());

        Page<LayoutConfigVO> result = new Page<>(doPage.getCurrent(), doPage.getSize(), doPage.getTotal());
        result.setRecords(sorted);
        return result;
    }

    @Transactional
    public void deleteConfig(Long id, String userId) {
        UserLayoutConfigDO existing = userLayoutConfigRepository.selectById(id);
        if (existing == null) {
            throw new RuntimeException("配置不存在, id: " + id);
        }
        if (LayoutConfigTypeEnum.SYSTEM.getType().equals(existing.getConfigType())) {
            throw new RuntimeException("系统配置不允许删除");
        }
        userLayoutConfigRepository.deleteById(id);
        log.info("删除配置成功, id: {}", id);
    }

    private void validateConfigRule(LayoutConfigTypeEnum configType, SaveLayoutConfigVO dto) {
        switch (configType) {
            case SYSTEM:
                if (countByType(configType, null, null) > 0) {
                    throw new RuntimeException("系统默认配置已存在，请使用更新操作");
                }
                break;
            case PERSONAL:
                if (countByType(configType, dto.getUserId(), null) > 0) {
                    throw new RuntimeException("个人默认配置已存在，请使用更新操作");
                }
                break;
            case PRESET:
                if (isPresetNameExist(dto.getUserId(), dto.getConfigName())) {
                    throw new RuntimeException("预设名称已存在: " + dto.getConfigName());
                }
                break;
            case BAG:
                if (StringUtils.isEmpty(dto.getBagName())) {
                    throw new RuntimeException("BAG级配置必须指定bagName");
                }
                if (countByType(configType, dto.getUserId(), dto.getBagName()) > 0) {
                    throw new RuntimeException("该Bag的配置已存在，请使用更新操作");
                }
                break;
            default:
                throw new RuntimeException("不支持的配置类型: " + configType.getType());
        }
    }

    private long countByType(LayoutConfigTypeEnum configType, String userId, String bagName) {
        LambdaQueryWrapper<UserLayoutConfigDO> wrapper = new LambdaQueryWrapper<>();
        wrapper.eq(UserLayoutConfigDO::getConfigType, configType.getType());
        wrapper.eq(UserLayoutConfigDO::getDeleted, 0L);
        if (userId != null) {
            wrapper.eq(UserLayoutConfigDO::getCreator, userId);
        } else {
            wrapper.isNull(UserLayoutConfigDO::getCreator);
        }
        if (bagName != null) {
            wrapper.eq(UserLayoutConfigDO::getBagName, bagName);
        } else {
            wrapper.isNull(UserLayoutConfigDO::getBagName);
        }
        return userLayoutConfigRepository.selectCount(wrapper);
    }

    private void removeExistingByType(LayoutConfigTypeEnum configType, String userId, String bagName, Long excludeId) {
        LambdaQueryWrapper<UserLayoutConfigDO> wrapper = new LambdaQueryWrapper<>();
        wrapper.eq(UserLayoutConfigDO::getConfigType, configType.getType());
        wrapper.eq(UserLayoutConfigDO::getDeleted, 0L);
        if (excludeId != null) {
            wrapper.ne(UserLayoutConfigDO::getId, excludeId);
        }
        if (userId != null) {
            wrapper.eq(UserLayoutConfigDO::getCreator, userId);
        } else {
            wrapper.isNull(UserLayoutConfigDO::getCreator);
        }
        if (bagName != null) {
            wrapper.eq(UserLayoutConfigDO::getBagName, bagName);
        } else {
            wrapper.isNull(UserLayoutConfigDO::getBagName);
        }
        userLayoutConfigRepository.delete(wrapper);
    }

    private boolean isPresetNameExist(String userId, String configName) {
        LambdaQueryWrapper<UserLayoutConfigDO> wrapper = new LambdaQueryWrapper<>();
        wrapper.eq(UserLayoutConfigDO::getConfigType, LayoutConfigTypeEnum.PRESET.getType());
        wrapper.eq(UserLayoutConfigDO::getCreator, userId);
        wrapper.eq(UserLayoutConfigDO::getConfigName, configName);
        wrapper.eq(UserLayoutConfigDO::getDeleted, 0L);
        return userLayoutConfigRepository.selectCount(wrapper) > 0;
    }

    private int getConfigPriority(LayoutConfigVO vo) {
        return LayoutConfigTypeEnum.fromType(vo.getConfigType()).getPriority();
    }

    private LayoutConfigVO toVO(UserLayoutConfigDO configDO) {
        LayoutConfigVO vo = new LayoutConfigVO();
        BeanUtils.copyProperties(configDO, vo);
        return vo;
    }

    private void validateConfigJson(String configJson) {
        try {
            objectMapper.readTree(configJson);
        } catch (JsonProcessingException e) {
            throw new RuntimeException("配置JSON格式无效");
        }
    }
}
