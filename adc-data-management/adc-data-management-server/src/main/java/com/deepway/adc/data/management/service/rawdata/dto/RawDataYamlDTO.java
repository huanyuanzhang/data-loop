package com.deepway.adc.data.management.service.rawdata.dto;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.Data;

import java.util.List;

/**
 * 原始数据 YAML 解析 DTO
 */
@Data
@JsonIgnoreProperties(ignoreUnknown = true)
public class RawDataYamlDTO {

    @JsonProperty("rosbag2_bagfile_information")
    private Rosbag2BagfileInformation rosbag2_bagfile_information;


    @Data
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class Rosbag2BagfileInformation {

        private Integer version;

        @JsonProperty("storage_identifier")
        private String storage_identifier;

        private Duration duration;

        @JsonProperty("starting_time")
        private StartingTime starting_time;

        @JsonProperty("message_count")
        private Long message_count;

        @JsonProperty("topics_with_message_count")
        private List<TopicWithMessageCount> topics_with_message_count;

        @JsonProperty("compression_format")
        private String compression_format;

        @JsonProperty("compression_mode")
        private String compression_mode;

        @JsonProperty("relative_file_paths")
        private List<String> relative_file_paths;

        private List<BagFile> files;

    }

    @Data
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class Duration {
        private Long nanoseconds;
    }

    @Data
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class StartingTime {
        @JsonProperty("nanoseconds_since_epoch")
        private Long nanoseconds_since_epoch;
    }

    @Data
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class TopicWithMessageCount {
        @JsonProperty("topic_metadata")
        private TopicMetadata topic_metadata;
        @JsonProperty("message_count")
        private Long message_count;
    }

    @Data
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class TopicMetadata {
        private String name;
        private String type;
        @JsonProperty("serialization_format")
        private String serialization_format;
        @JsonProperty("offered_qos_profiles")
        private String offered_qos_profiles;
    }

    @Data
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class BagFile {
        private String path;
        @JsonProperty("starting_time")
        private StartingTime starting_time;
        private Duration duration;
        @JsonProperty("message_count")
        private Long message_count;
    }

}
