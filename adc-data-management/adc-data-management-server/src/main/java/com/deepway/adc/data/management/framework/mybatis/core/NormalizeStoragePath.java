package com.deepway.adc.data.management.framework.mybatis.core;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * 标记在 DO 的 String 字段上，MyBatis 拦截器在 insert/update 前规范化字段值：
 * 1) 统一 scheme 前缀：bos 系列一律 bos:/，oss 系列一律 oss://，s3 系列一律 s3://；
 * 2) 目录路径强制以单个 "/" 结尾（是否目录由 {@link Kind} 决定，默认按值自动判断）。
 */
@Target(ElementType.FIELD)
@Retention(RetentionPolicy.RUNTIME)
public @interface NormalizeStoragePath {

    /**
     * 目录判定方式，默认 {@link Kind#AUTO}。
     */
    Kind kind() default Kind.AUTO;

    enum Kind {
        /**
         * 自动判断：路径最后一个目录段含 "." 视为文件，否则视为目录。
         * 约定「文件一定有后缀、目录一定无后缀」。
         */
        AUTO,
        /**
         * 强制目录：去掉尾部所有 "/" 后补一个 "/"。
         */
        DIRECTORY
    }
}
