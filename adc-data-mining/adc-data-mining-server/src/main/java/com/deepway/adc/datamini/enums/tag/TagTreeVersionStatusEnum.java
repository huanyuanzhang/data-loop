package com.deepway.adc.datamini.enums.tag;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 标签树版本状态机。
 *
 * <p>主流程：草稿 -> 待审核 -> 已发布；驳回和废弃版本均作为不可变历史保留，
 * 如需继续使用其快照，必须创建新的回滚草稿。</p>
 */
@Getter
@AllArgsConstructor
public enum TagTreeVersionStatusEnum {

    /** 可编辑草稿。 */
    DRAFT(0, "草稿"),
    /** 已提交审核，禁止修改目录和标签。 */
    PENDING_REVIEW(1, "待审核"),
    /** 当前或历史发布版本。 */
    PUBLISHED(2, "已发布"),
    /** 审核驳回，不允许继续编辑。 */
    REJECTED(3, "已驳回"),
    /** 草稿被主动废弃，或已发布版本被新版本替代。 */
    DEPRECATED(4, "已废弃");

    private final Integer code;
    private final String name;

    /**
     * 判断历史版本是否允许作为回滚草稿的数据来源。
     */
    public static boolean isRollbackSource(Integer tagTreeVersionStatus) {
        return REJECTED.code.equals(tagTreeVersionStatus)
                || DEPRECATED.code.equals(tagTreeVersionStatus);
    }
}
