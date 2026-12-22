package com.deepway.adc.data.management.service.viz;

import com.baidubce.BceClientConfiguration;
import com.baidubce.auth.DefaultBceCredentials;
import com.baidubce.services.sts.StsClient;
import com.baidubce.services.sts.model.GetSessionTokenRequest;
import com.baidubce.services.sts.model.GetSessionTokenResponse;
import com.deepway.adc.data.management.controller.admin.viz.vo.VizStsTokenRespVO;
import com.deepway.adc.data.management.framework.storage.config.ObjectStorageProperties;
import com.deepway.adc.data.management.framework.viz.bos.VizBosIo;
import com.deepway.adc.data.management.util.BosObjectStorageUtil;
import com.deepway.adc.data.management.util.StoragePathUtil;
import com.deepway.adc.framework.common.exception.ServiceException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

/**
 * clip 目录上传凭证服务（使用 bce-java-sdk StsClient）
 *
 * <p>与 adc-label 的 BosStsService 差异：bucket 由 clipRoot 动态解析（可视化 clip
 * 分布在 adc-data-process-* 等多个 bucket，不在配置里固定）；ACL resource 按官方
 * 前缀通配收紧到该 clip 目录（bucket/clipKey/*），遵循最小权限原则。</p>
 */
@Service
@Slf4j
@RequiredArgsConstructor
public class VizStsService {

    /** 默认凭证有效期：1 小时（秒） */
    private static final int DEFAULT_DURATION_SECONDS = 3600;

    /** STS Endpoint */
    private static final String STS_ENDPOINT = "https://sts.bj.baidubce.com";

    private final ObjectStorageProperties objectStorageProperties;

    /**
     * 为指定 clip 目录签发上传用 STS 临时凭证
     *
     * @param clipRoot        clip 根路径（bos:/bucket/clips/.../clip_xxx）
     * @param durationSeconds 凭证有效期（秒），null/非正数时取默认 3600
     * @return STS 临时凭证（含 bucket / endpoint / allowedPrefix，前端直传可用）
     */
    public VizStsTokenRespVO getStsToken(String clipRoot, Integer durationSeconds) {
        String[] bk;
        try {
            bk = VizBosIo.parseBosUri(clipRoot);
        } catch (IllegalArgumentException e) {
            throw new ServiceException(400, "clipRoot 需为 bos:/bucket/key 形式的 BOS 路径");
        }
        String bucket = bk[0];
        String clipKey = bk[1].replaceAll("/+$", "");
        if (clipKey.isEmpty()) {
            throw new ServiceException(400, "clipRoot 缺少 clip 目录（bucket 之后为空）");
        }
        String allowedPrefix = clipKey + "/";
        int duration = durationSeconds == null || durationSeconds <= 0
                ? DEFAULT_DURATION_SECONDS : durationSeconds;

        ObjectStorageProperties.ClientConfig bosConfig = bosClientConfig();
        try {
            StsClient stsClient = new StsClient(new BceClientConfiguration()
                    .withEndpoint(STS_ENDPOINT)
                    .withCredentials(new DefaultBceCredentials(
                            bosConfig.getAccessKey(), bosConfig.getSecretKey())));

            // ACL：仅放开该 clip 目录下对象的读写（bucket/clipKey/*，官方支持的前缀通配）
            String acl = """
                    {
                        "accessControlList": [{
                            "effect": "Allow",
                            "service": "bce:bos",
                            "resource": ["%s/*"],
                            "region": "*",
                            "permission": ["READ", "WRITE"]
                        }]
                    }
                    """.formatted(StoragePathUtil.join(bucket, clipKey));

            GetSessionTokenResponse response = stsClient.getSessionToken(
                    new GetSessionTokenRequest().withDurationSeconds(duration).withAcl(acl));

            VizStsTokenRespVO respVO = new VizStsTokenRespVO();
            respVO.setAccessKeyId(response.getAccessKeyId());
            respVO.setSecretAccessKey(response.getSecretAccessKey());
            respVO.setSessionToken(response.getSessionToken());
            respVO.setExpiration(response.getExpiration().toString());
            respVO.setBucket(bucket);
            respVO.setEndpoint(bosConfig.getEndpoint());
            respVO.setAllowedPrefix(allowedPrefix);

            log.info("[getStsToken][clip 上传凭证签发成功 bucket={} prefix={} duration={}s]",
                    bucket, allowedPrefix, duration);
            return respVO;
        } catch (Exception e) {
            log.error("[getStsToken][STS 临时凭证签发失败 clipRoot={}]", clipRoot, e);
            throw new ServiceException(500, "获取上传临时凭证失败: " + e.getMessage());
        }
    }

    /**
     * BOS 连接配置：统一取自 adc.object-storage.clients.bos
     */
    private ObjectStorageProperties.ClientConfig bosClientConfig() {
        ObjectStorageProperties.ClientConfig config = objectStorageProperties.getClients() == null
                ? null : objectStorageProperties.getClients().get(BosObjectStorageUtil.SCHEME);
        if (config == null || !StringUtils.hasText(config.getEndpoint())) {
            throw new ServiceException(500, "BOS 未配置，请检查 adc.object-storage.clients.bos");
        }
        return config;
    }
}
