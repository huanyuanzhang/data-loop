package com.deepway.adc.data.collection.service.tagging;

import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagAccessCodePageReqVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagAccessCodeRespVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagAccessCodeSaveReqVO;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagAccessCodeDO;
import com.deepway.adc.data.collection.enums.tagging.TagAccessCodeStatusEnum;
import com.deepway.adc.data.collection.repository.query.tagging.TagAccessCodeQuery;
import com.deepway.adc.data.collection.repository.tagging.TagAccessCodeRepository;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.common.util.object.BeanUtils;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.validation.annotation.Validated;

import java.security.SecureRandom;

import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_ACCESS_CODE_INVALID;
import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_ACCESS_CODE_NOT_EXISTS;
import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;

/**
 * 人员访问码 Service 实现。
 */
@Service
@Validated
@Slf4j
public class TagAccessCodeServiceImpl implements TagAccessCodeService {

    /** 访问码字符集：去掉易混淆的 0/O/1/I，纯大写字母+数字。 */
    private static final char[] CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789".toCharArray();
    private static final int CODE_LENGTH = 8;
    /** 生成冲突时的最大重试次数，正常几乎不会触发。 */
    private static final int MAX_GENERATE_RETRY = 5;

    private static final SecureRandom RANDOM = new SecureRandom();

    @Resource
    private TagAccessCodeRepository tagAccessCodeRepository;

    @Override
    public Long createAccessCode(TagAccessCodeSaveReqVO reqVO) {
        TagAccessCodeDO accessCode = BeanUtils.toBean(reqVO, TagAccessCodeDO.class);
        accessCode.setId(null);
        // 未指定明文则系统生成，并保证全表唯一。
        if (accessCode.getAccessCode() == null || accessCode.getAccessCode().isBlank()) {
            accessCode.setAccessCode(generateUniqueCode());
        } else {
            accessCode.setAccessCode(accessCode.getAccessCode().trim().toUpperCase());
            if (tagAccessCodeRepository.selectByAccessCode(accessCode.getAccessCode()) != null) {
                log.warn("[createAccessCode] 指定访问码已存在，accessCode={}", accessCode.getAccessCode());
                throw exception(TAG_ACCESS_CODE_INVALID);
            }
        }
        accessCode.setCodeStatus(TagAccessCodeStatusEnum.EFFECTIVE.getCode());
        tagAccessCodeRepository.insert(accessCode);
        log.info("[createAccessCode] 访问码已创建，id={}, accessCode={}, tagger={}, expireTime={}", accessCode.getId(), accessCode.getAccessCode(), accessCode.getTagger(), accessCode.getExpireTime());
        return accessCode.getId();
    }

    @Override
    public void updateAccessCode(TagAccessCodeSaveReqVO reqVO) {
        if (reqVO.getId() == null) {
            throw exception(TAG_ACCESS_CODE_NOT_EXISTS);
        }
        TagAccessCodeDO existing = tagAccessCodeRepository.selectById(reqVO.getId());
        if (existing == null) {
            throw exception(TAG_ACCESS_CODE_NOT_EXISTS);
        }
        TagAccessCodeDO accessCode = new TagAccessCodeDO();
        accessCode.setId(reqVO.getId());
        accessCode.setTagger(reqVO.getTagger());
        accessCode.setExpireTime(reqVO.getExpireTime());
        accessCode.setRemark(reqVO.getRemark());
        // 访问码明文与状态不允许通过修改接口变更，避免凭证漂移；停用走独立接口。
        tagAccessCodeRepository.update(accessCode);
        log.info("[updateAccessCode] 访问码已更新，id={}, tagger={}, expireTime={}", reqVO.getId(), reqVO.getTagger(), reqVO.getExpireTime());
    }

    @Override
    public void disableAccessCode(Long id) {
        TagAccessCodeDO existing = tagAccessCodeRepository.selectById(id);
        if (existing == null) {
            throw exception(TAG_ACCESS_CODE_NOT_EXISTS);
        }
        TagAccessCodeDO accessCode = new TagAccessCodeDO();
        accessCode.setId(id);
        accessCode.setCodeStatus(TagAccessCodeStatusEnum.DISABLED.getCode());
        tagAccessCodeRepository.update(accessCode);
        log.info("[disableAccessCode] 访问码已停用，id={}, accessCode={}", id, existing.getAccessCode());
    }

    @Override
    public PageResult<TagAccessCodeRespVO> getAccessCodePage(TagAccessCodePageReqVO reqVO) {
        TagAccessCodeQuery query = BeanUtils.toBean(reqVO, TagAccessCodeQuery.class);
        PageResult<TagAccessCodeDO> pageResult = tagAccessCodeRepository.selectPage(query);
        return BeanUtils.toBean(pageResult, TagAccessCodeRespVO.class);
    }

    /** 生成一个全表唯一的 8 位访问码。 */
    private String generateUniqueCode() {
        for (int attempt = 0; attempt < MAX_GENERATE_RETRY; attempt++) {
            StringBuilder builder = new StringBuilder(CODE_LENGTH);
            for (int i = 0; i < CODE_LENGTH; i++) {
                builder.append(CODE_ALPHABET[RANDOM.nextInt(CODE_ALPHABET.length)]);
            }
            String code = builder.toString();
            if (tagAccessCodeRepository.selectByAccessCode(code) == null) {
                return code;
            }
            log.warn("[generateUniqueCode] 访问码碰撞重试，attempt={}, code={}", attempt, code);
        }
        // 连续碰撞极不可能发生，兜底抛错让运营重试，不静默返回可能重复的码。
        throw exception(TAG_ACCESS_CODE_INVALID);
    }
}
