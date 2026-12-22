package com.deepway.adc.datamini.controller;

import com.deepway.adc.datamini.controller.vo.clip.PageInfoRespVO;
import com.deepway.adc.datamini.controller.vo.clip.PageReqVO;
import com.deepway.adc.datamini.enums.DirectionEnum;
import com.deepway.adc.framework.web.config.AdcWebAutoConfiguration;
import com.deepway.adc.framework.web.config.WebProperties;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.Valid;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.config.BeanDefinition;
import org.springframework.beans.factory.config.YamlPropertiesFactoryBean;
import org.springframework.context.annotation.ClassPathScanningCandidateComponentProvider;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.type.filter.AnnotationTypeFilter;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.ValueConstants;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

import java.io.InputStream;
import java.lang.reflect.Method;
import java.lang.reflect.Parameter;
import java.lang.reflect.ParameterizedType;
import java.lang.reflect.Type;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Properties;
import java.util.TreeSet;
import java.util.function.Predicate;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;

/**
 * 管理后台接口契约基线（迁移方案步骤②）
 * <p>
 * 前提⑥冻结的是「前端已经在调的东西」：URL、HTTP 方法、参数绑定方式、成功响应的字段名与分页结构。
 * 这些都不需要起 Spring 容器、连库、连 Redis 就能验，所以本测试全部走反射 + golden 快照，
 * 任何一处契约漂移都会让它红掉，而不是等到切换当天前端 404。
 * <p>
 * URL 前缀刻意不写死在测试里：直接取框架 {@code AdcWebAutoConfiguration} 真实产出的
 * {@code pathPrefixes} 谓词来判定，前缀值从 {@code application.yml} 读，
 * 这样断言的是线上真正生效的那条链路，而不是我对它的转述。
 */
class AdminApiContractTest {

    private static final String GOLDEN_RESOURCE = "contract/admin-api-routes.txt";
    private static final String CONTROLLER_BASE_PACKAGE = "com.deepway.adc.datamini.controller.admin";
    private static final String ADMIN_API_PREFIX_KEY = "adc.web.admin-api.prefix";

    private final ObjectMapper objectMapper = new ObjectMapper();

    @Test
    void shouldPinEveryAdminApiRouteAgainstGoldenSnapshot() throws Exception {
        String actualRouteSnapshot = renderRouteSnapshot();
        String expectedRouteSnapshot = readGoldenSnapshot();
        assertEquals(expectedRouteSnapshot, actualRouteSnapshot, "接口契约发生变化。确认是有意改动后，用下面这份实际输出覆盖 src/test/resources/" + GOLDEN_RESOURCE + "：\n\n" + actualRouteSnapshot);
    }

    @Test
    void shouldPinFrozenPaginationJsonFieldNames() throws Exception {
        assertEquals(List.of("pageNum", "pageSize", "total", "totalPages", "hasMore", "firstClipId", "lastClipId", "hasPrev"), jsonFieldNames(objectMapper.writeValueAsString(new PageInfoRespVO(1, 20, 100L, 5, true, "10", "20", false))), "PageInfoRespVO 是前端冻结的分页响应结构，字段名与顺序都不能动");
        assertEquals(List.of("pageNum", "pageSize", "startClipId", "endClipId", "direction"), jsonFieldNames(objectMapper.writeValueAsString(new PageReqVO())), "PageReqVO 是前端冻结的分页请求结构，字段名与顺序都不能动");
    }

    @Test
    void shouldKeepPageRequestDefaultsWhenBodyOmitsPaging() throws Exception {
        PageReqVO pageRequest = objectMapper.readValue("{}", PageReqVO.class);
        assertEquals(1, pageRequest.getPageNum(), "不传分页时页码默认 1，前端依赖这个默认值");
        assertEquals(20, pageRequest.getPageSize(), "不传分页时每页默认 20 条，前端依赖这个默认值");
        assertEquals(DirectionEnum.NEXT, pageRequest.getDirection(), "不传方向时默认 NEXT（向后翻页）");
    }

    private String readGoldenSnapshot() throws Exception {
        try (InputStream inputStream = getClass().getClassLoader().getResourceAsStream(GOLDEN_RESOURCE)) {
            assertNotNull(inputStream, "缺少 golden 快照文件 src/test/resources/" + GOLDEN_RESOURCE);
            return new String(inputStream.readAllBytes(), StandardCharsets.UTF_8).replace("\r\n", "\n");
        }
    }

    private String renderRouteSnapshot() throws Exception {
        Map<String, Predicate<Class<?>>> pathPrefixes = resolveFrameworkPathPrefixes();
        TreeSet<String> routeLines = new TreeSet<>();
        for (Class<?> controllerType : scanControllerTypes()) {
            String urlPrefix = resolveUrlPrefix(pathPrefixes, controllerType);
            RequestMapping classRequestMapping = controllerType.getAnnotation(RequestMapping.class);
            for (String classPath : mappingPaths(classRequestMapping == null ? new String[0] : classRequestMapping.value(), classRequestMapping == null ? new String[0] : classRequestMapping.path())) {
                for (Method handlerMethod : sortedDeclaredMethods(controllerType)) {
                    for (String[] verbAndPath : resolveMethodMappings(handlerMethod)) {
                        routeLines.add(verbAndPath[0] + " " + joinPath(urlPrefix, classPath, verbAndPath[1]) + "  [" + renderParameters(handlerMethod) + "]  ->  " + renderType(handlerMethod.getGenericReturnType()));
                    }
                }
            }
        }
        StringBuilder snapshot = new StringBuilder();
        for (String routeLine : routeLines) {
            snapshot.append(routeLine).append('\n');
        }
        return snapshot.toString();
    }

    /**
     * 走框架自己的装配代码拿前缀谓词：{@code WebProperties} 用框架默认值（controller 匹配串
     * {@code **.controller.admin.**} 即来自这里），只把 prefix 换成本项目 yml 里配的值。
     */
    private Map<String, Predicate<Class<?>>> resolveFrameworkPathPrefixes() {
        WebProperties webProperties = new WebProperties();
        webProperties.getAdminApi().setPrefix(readConfiguredAdminApiPrefix());
        RequestMappingHandlerMapping requestMappingHandlerMapping = new AdcWebAutoConfiguration().webMvcRegistrations(webProperties).getRequestMappingHandlerMapping();
        return requestMappingHandlerMapping.getPathPrefixes();
    }

    private String readConfiguredAdminApiPrefix() {
        YamlPropertiesFactoryBean yamlPropertiesFactoryBean = new YamlPropertiesFactoryBean();
        yamlPropertiesFactoryBean.setResources(new ClassPathResource("application.yml"));
        Properties applicationProperties = yamlPropertiesFactoryBean.getObject();
        assertNotNull(applicationProperties, "application.yml 解析失败，无法确认接口 URL 前缀");
        String configuredPrefix = applicationProperties.getProperty(ADMIN_API_PREFIX_KEY);
        assertNotNull(configuredPrefix, "application.yml 缺少 " + ADMIN_API_PREFIX_KEY + "，全部接口 URL 会整体漂移");
        return configuredPrefix;
    }

    private List<Class<?>> scanControllerTypes() throws Exception {
        ClassPathScanningCandidateComponentProvider componentProvider = new ClassPathScanningCandidateComponentProvider(false);
        componentProvider.addIncludeFilter(new AnnotationTypeFilter(RestController.class));
        List<Class<?>> controllerTypes = new ArrayList<>();
        for (BeanDefinition beanDefinition : componentProvider.findCandidateComponents(CONTROLLER_BASE_PACKAGE)) {
            controllerTypes.add(Class.forName(beanDefinition.getBeanClassName()));
        }
        controllerTypes.sort(Comparator.comparing(Class::getName));
        return controllerTypes;
    }

    private String resolveUrlPrefix(Map<String, Predicate<Class<?>>> pathPrefixes, Class<?> controllerType) {
        for (Map.Entry<String, Predicate<Class<?>>> pathPrefixEntry : pathPrefixes.entrySet()) {
            if (pathPrefixEntry.getValue().test(controllerType)) {
                return pathPrefixEntry.getKey();
            }
        }
        return "";
    }

    private List<Method> sortedDeclaredMethods(Class<?> controllerType) {
        List<Method> handlerMethods = new ArrayList<>(Arrays.asList(controllerType.getDeclaredMethods()));
        handlerMethods.sort(Comparator.comparing(Method::getName));
        return handlerMethods;
    }

    /** 返回 {HTTP 方法, 方法级路径} 列表；一个方法可能挂多个路径或多动词，全部展开 */
    private List<String[]> resolveMethodMappings(Method handlerMethod) {
        List<String[]> verbAndPaths = new ArrayList<>();
        GetMapping getMapping = handlerMethod.getAnnotation(GetMapping.class);
        if (getMapping != null) {
            addMappings(verbAndPaths, "GET", getMapping.value(), getMapping.path());
        }
        PostMapping postMapping = handlerMethod.getAnnotation(PostMapping.class);
        if (postMapping != null) {
            addMappings(verbAndPaths, "POST", postMapping.value(), postMapping.path());
        }
        PutMapping putMapping = handlerMethod.getAnnotation(PutMapping.class);
        if (putMapping != null) {
            addMappings(verbAndPaths, "PUT", putMapping.value(), putMapping.path());
        }
        DeleteMapping deleteMapping = handlerMethod.getAnnotation(DeleteMapping.class);
        if (deleteMapping != null) {
            addMappings(verbAndPaths, "DELETE", deleteMapping.value(), deleteMapping.path());
        }
        RequestMapping requestMapping = handlerMethod.getAnnotation(RequestMapping.class);
        if (requestMapping != null) {
            addMappings(verbAndPaths, requestMapping.method().length == 0 ? "ANY" : Arrays.toString(requestMapping.method()), requestMapping.value(), requestMapping.path());
        }
        return verbAndPaths;
    }

    private void addMappings(List<String[]> verbAndPaths, String httpVerb, String[] valueAttribute, String[] pathAttribute) {
        for (String mappingPath : mappingPaths(valueAttribute, pathAttribute)) {
            verbAndPaths.add(new String[]{httpVerb, mappingPath});
        }
    }

    private List<String> mappingPaths(String[] valueAttribute, String[] pathAttribute) {
        String[] declaredPaths = valueAttribute.length > 0 ? valueAttribute : pathAttribute;
        return declaredPaths.length > 0 ? Arrays.asList(declaredPaths) : List.of("");
    }

    private String renderParameters(Method handlerMethod) {
        List<String> parameterSpecs = new ArrayList<>();
        for (Parameter handlerParameter : handlerMethod.getParameters()) {
            RequestBody requestBody = handlerParameter.getAnnotation(RequestBody.class);
            if (requestBody != null) {
                parameterSpecs.add("body=" + handlerParameter.getType().getSimpleName() + (handlerParameter.isAnnotationPresent(Valid.class) ? "@Valid" : ""));
                continue;
            }
            RequestParam requestParam = handlerParameter.getAnnotation(RequestParam.class);
            if (requestParam != null) {
                parameterSpecs.add("query=" + annotationName(requestParam.value(), requestParam.name(), handlerParameter) + renderOptionality(requestParam.required(), requestParam.defaultValue()));
                continue;
            }
            PathVariable pathVariable = handlerParameter.getAnnotation(PathVariable.class);
            if (pathVariable != null) {
                parameterSpecs.add("path=" + annotationName(pathVariable.value(), pathVariable.name(), handlerParameter));
            }
        }
        parameterSpecs.sort(Comparator.naturalOrder());
        return String.join(" ", parameterSpecs);
    }

    private String renderOptionality(boolean requiredAttribute, String defaultValueAttribute) {
        if (!ValueConstants.DEFAULT_NONE.equals(defaultValueAttribute)) {
            return "(default " + defaultValueAttribute + ")";
        }
        return requiredAttribute ? "" : "(optional)";
    }

    private String annotationName(String valueAttribute, String nameAttribute, Parameter handlerParameter) {
        if (!valueAttribute.isEmpty()) {
            return valueAttribute;
        }
        return nameAttribute.isEmpty() ? handlerParameter.getName() : nameAttribute;
    }

    private String renderType(Type type) {
        if (type instanceof ParameterizedType parameterizedType) {
            StringBuilder rendered = new StringBuilder(renderType(parameterizedType.getRawType())).append('<');
            Type[] typeArguments = parameterizedType.getActualTypeArguments();
            for (int i = 0; i < typeArguments.length; i++) {
                if (i > 0) {
                    rendered.append(", ");
                }
                rendered.append(renderType(typeArguments[i]));
            }
            return rendered.append('>').toString();
        }
        if (type instanceof Class<?> rawClass) {
            return rawClass.getSimpleName();
        }
        return type.getTypeName();
    }

    private String joinPath(String... pathSegments) {
        List<String> normalizedSegments = new ArrayList<>();
        for (String pathSegment : pathSegments) {
            if (pathSegment == null || pathSegment.isEmpty()) {
                continue;
            }
            String trimmedSegment = pathSegment.startsWith("/") ? pathSegment.substring(1) : pathSegment;
            if (trimmedSegment.endsWith("/")) {
                trimmedSegment = trimmedSegment.substring(0, trimmedSegment.length() - 1);
            }
            if (!trimmedSegment.isEmpty()) {
                normalizedSegments.add(trimmedSegment);
            }
        }
        return "/" + String.join("/", normalizedSegments);
    }

    private List<String> jsonFieldNames(String json) throws Exception {
        JsonNode jsonNode = objectMapper.readTree(json);
        List<String> fieldNames = new ArrayList<>();
        jsonNode.fieldNames().forEachRemaining(fieldNames::add);
        return fieldNames;
    }
}
