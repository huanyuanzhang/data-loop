package com.deepway.adc.data.management.service.datajob.constant;

import java.util.HashMap;
import java.util.Map;

/**
 * 作业业务常量
 */
public final class BizConstant {

    private BizConstant() {}

    public static final class DataJobReq {
        public static final int STATUS_INIT = 0;
        public static final int STATUS_WAIT = 1;
        public static final int STATUS_PROGRESS = 2;
        public static final int STATUS_FAIL = 3;
        public static final int STATUS_FINISH = 4;
        public static final int STATUS_PART_SUCCESS = 5;
        public static final int STATUS_CANCEL = 90;
        public static final int STATUS_UNKNOWN = 99;

        public static final int NOTICE_STATUS_UN = 0;
        public static final int NOTICE_STATUS_ED = 1;
    }

    public static final class DataJob {
        public static final int STATUS_WAIT = 0;
        public static final int STATUS_PROGRESS = 1;
        public static final int STATUS_SUCCESS = 2;
        public static final int STATUS_FAIL = 3;
        public static final int STATUS_CANCEL = 90;
        public static final int STATUS_UNKNOWN = 99;

        public static final int Scene_Status_INIT = 0;
        public static final int Scene_status_SLICE = 10;
        public static final int Scene_status_Uploading = 20;
        public static final int Scene_status_Part_Upload = 30;
        public static final int Scene_status_SUCCESS = 40;
        public static final int Scene_status_FAIL = 50;
        public static final int Scene_status_SLICEDD = 15;

        public static final String Location_Type_Cloud = "Cloud";
        public static final String Location_Type_EDGE = "Edge";
    }

    public static final Map<Integer, Integer> jobStatusMapReqStatus = new HashMap<Integer, Integer>() {{
        put(DataJob.STATUS_SUCCESS, DataJobReq.STATUS_FINISH);
        put(DataJob.STATUS_FAIL, DataJobReq.STATUS_FAIL);
    }};

    public static final class DataRawIndex {
        public static final int STATUS_ONLINE = 1;
        public static final int STATUS_OFFLINE = 0;
        public static final String Location_Type_Cloud = "Cloud";
        public static final String Location_Type_EDGE = "Edge";
    }

    public static final class EdgeAgent {
        public static final int STATUS_OFFLINE = 0;
        public static final int STATUS_ONLINE = 1;
    }

    public static final class DataSceneIndex {
        /** 已生成（切片/上传中） */
        public static final int Status_Exist = 0;
        /** 可下载（部分上传/成功） */
        public static final int Status_Download = 1;
    }
}
