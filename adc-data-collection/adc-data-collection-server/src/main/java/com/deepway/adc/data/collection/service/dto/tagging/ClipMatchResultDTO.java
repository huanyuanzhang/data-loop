package com.deepway.adc.data.collection.service.dto.tagging;

import com.deepway.adc.datamini.api.tag.dto.TagResultSaveReqDTO;
import lombok.Data;

import java.io.Serializable;
import java.util.List;

/**
 * 匹配引擎单次计算结果，供 TagClipService 落台账状态并跨服务写结果。
 *
 * <p>引擎只算不写：把候选记录算成结果行 DTO 与台账状态字段，写库与 RPC 由 Service 收口，
 * 便于失败时统一回滚台账状态、记录 match_error。</p>
 */
@Data
public class ClipMatchResultDTO implements Serializable {

    /** 匹配状态码，见 TagClipMatchStatusEnum：2有结果 / 3无命中 / 4失败。 */
    private Integer matchStatus;
    /** 命中标签结果行数，无命中为 0。 */
    private Integer matchTagCount;
    /** 失败原因，成功 / 无命中时为空字符串。 */
    private String matchError;
    /** 待写入 mining 的结果行，无命中时为空列表。 */
    private List<TagResultSaveReqDTO> results;

    /** 构造一个无命中结果。 */
    public static ClipMatchResultDTO noHit() {
        ClipMatchResultDTO dto = new ClipMatchResultDTO();
        dto.setMatchStatus(com.deepway.adc.data.collection.enums.tagging.TagClipMatchStatusEnum.NO_HIT.getCode());
        dto.setMatchTagCount(0);
        dto.setMatchError("");
        dto.setResults(List.of());
        return dto;
    }

    /** 构造一个失败结果。 */
    public static ClipMatchResultDTO failed(String error) {
        ClipMatchResultDTO dto = new ClipMatchResultDTO();
        dto.setMatchStatus(com.deepway.adc.data.collection.enums.tagging.TagClipMatchStatusEnum.FAILED.getCode());
        dto.setMatchTagCount(0);
        dto.setMatchError(error == null ? "" : error);
        dto.setResults(List.of());
        return dto;
    }
}
