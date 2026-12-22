package com.deepway.adc.datamini.tag;

import com.deepway.adc.datamini.api.tag.TagResultApi;
import com.deepway.adc.datamini.api.tag.TagResultApiImpl;
import com.deepway.adc.datamini.api.tag.dto.TagResultBatchSaveReqDTO;
import com.deepway.adc.datamini.api.tag.dto.TagResultListByEntityReqDTO;
import com.deepway.adc.datamini.api.tag.dto.TagResultSaveReqDTO;
import com.deepway.adc.datamini.controller.vo.tag.TagResultSaveReqVO;
import com.deepway.adc.framework.common.util.object.BeanUtils;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.config.YamlPropertiesFactoryBean;
import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;

import java.lang.reflect.Field;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Properties;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class TagResultApiContractTest {

    private static final String RPC_CREATE_URL = "/rpc-api/mining/tag-result/create";
    private static final String RPC_LIST_BY_ENTITY_URL = "/rpc-api/mining/tag-result/list-by-entity";
    private static final String RPC_URL_PATTERN = "/rpc-api/mining/**";
    private static final String LEGACY_RPC_URL_PATTERN = "/rpc-api/data/**";

    @Test
    void shouldDeclareCompleteRpcPathOnMethod() throws NoSuchMethodException {
        FeignClient feignClient = TagResultApi.class.getAnnotation(FeignClient.class);
        RequestMapping serverMapping = TagResultApiImpl.class.getAnnotation(RequestMapping.class);
        PostMapping methodMapping = TagResultApi.class
                .getMethod("createTagResult", TagResultBatchSaveReqDTO.class)
                .getAnnotation(PostMapping.class);
        PostMapping listMapping = TagResultApi.class
                .getMethod("listByEntity", TagResultListByEntityReqDTO.class)
                .getAnnotation(PostMapping.class);

        assertNotNull(feignClient);
        assertNotNull(methodMapping);
        assertNotNull(listMapping);
        assertEquals("", feignClient.path());
        assertEquals(RPC_CREATE_URL, methodMapping.value()[0]);
        assertEquals(RPC_LIST_BY_ENTITY_URL, listMapping.value()[0]);
        assertNull(serverMapping, "服务端实现不应重复声明 RPC 路径前缀");
    }

    @Test
    void shouldExposeComposedRpcRoute() throws Exception {
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(new TagResultApiImpl()).build();

        mockMvc.perform(post(RPC_CREATE_URL).contentType(MediaType.APPLICATION_JSON).content("{\"results\":[]}"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void shouldAllowRpcWithoutLoginOrTenant() {
        Properties properties = loadApplicationProperties();

        assertTrue(containsListEntry(properties, "adc.security.permit-all-urls", RPC_URL_PATTERN),
                "Feign RPC 路径必须配置为免登录");
        assertTrue(containsListEntry(properties, "adc.tenant.ignore-urls", RPC_URL_PATTERN),
                "Feign RPC 路径必须配置为免租户校验");
        assertTrue(containsListEntry(properties, "adc.tenant.ignore-urls", LEGACY_RPC_URL_PATTERN),
                "历史 Feign RPC 路径必须配置为免租户校验");
    }


    @Test
    void shouldKeepDtoAndVoFieldsAligned() {
        assertEquals(declaredFields(TagResultSaveReqVO.class), declaredFields(TagResultSaveReqDTO.class),
                "DTO 与 VO 字段漂移，BeanUtils.toBean 会静默丢字段");
    }

    @Test
    void shouldCopyEveryFieldFromDtoToVo() {
        TagResultSaveReqDTO dto = new TagResultSaveReqDTO();
        dto.setId(7L);
        dto.setEntityType("CLIP");
        dto.setEntityId("clip-1");
        dto.setEntityVin("VIN0000000000001");
        dto.setTargetId("target-1");
        dto.setTagCode("TAG_001");
        dto.setTagValue("RAINY");
        dto.setConfidence(0.87D);
        dto.setStartTime(1700000000000L);
        dto.setEndTime(1700003600000L);
        dto.setSource("MINING");
        dto.setSourceId("src-1");
        dto.setSourceExt("{\"k\":\"v\"}");
        dto.setTaggerKey("EgoFrameTagger");
        dto.setCreator("likk");
        dto.setUpdater("likk");

        TagResultSaveReqVO vo = BeanUtils.toBean(List.of(dto), TagResultSaveReqVO.class).get(0);
        List<String> mismatched = new ArrayList<>();
        for (Field dtoField : TagResultSaveReqDTO.class.getDeclaredFields()) {
            dtoField.setAccessible(true);
            Object dtoValue = read(dtoField, dto);
            Object voValue = read(dtoField, vo);
            if (!java.util.Objects.equals(dtoValue, voValue)) {
                mismatched.add(dtoField.getName() + ": dto=" + dtoValue + " vo=" + voValue);
            }
        }
        assertEquals(List.of(), mismatched, "DTO→VO 转换丢字段");
    }

    private Properties loadApplicationProperties() {
        YamlPropertiesFactoryBean yamlPropertiesFactoryBean = new YamlPropertiesFactoryBean();
        yamlPropertiesFactoryBean.setResources(new ClassPathResource("application.yml"));
        Properties properties = yamlPropertiesFactoryBean.getObject();
        assertNotNull(properties, "application.yml 解析失败");
        return properties;
    }

    private boolean containsListEntry(Properties properties, String keyPrefix, String expectedValue) {
        return properties.stringPropertyNames().stream()
                .filter(key -> key.startsWith(keyPrefix + "["))
                .map(properties::getProperty)
                .anyMatch(expectedValue::equals);
    }

    private List<String> declaredFields(Class<?> type) {
        List<Field> fields = new ArrayList<>(Arrays.asList(type.getDeclaredFields()));
        fields.sort(Comparator.comparing(Field::getName));
        return fields.stream().map(field -> field.getName() + ":" + field.getType().getSimpleName()).toList();
    }

    private Object read(Field field, Object target) {
        try {
            Field actual = target.getClass().getDeclaredField(field.getName());
            actual.setAccessible(true);
            return actual.get(target);
        } catch (ReflectiveOperationException exception) {
            throw new IllegalStateException("字段读取失败：" + field.getName(), exception);
        }
    }
}
