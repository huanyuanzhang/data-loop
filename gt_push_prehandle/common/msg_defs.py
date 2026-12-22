"""精简消息定义 (gt_push_prehandle 公共模块)

仅保留 db3 解析所需:
  - localization_msgs/msg/* (15 个) - /localization/output (LocalizeOutput 及其依赖)
  - canbus_sensor_msgs/msg/SensorIns (1 个) - /data_interface/sensor/ins_data
  - common_msgs/msg/Header (1 个) - LocalizeOutput.common_header (11 字段扩展版)
  - common_msgs/msg/Vector3D (1 个) - LocalLocalizeResult/Transformd.position/translation
  - common_msgs/msg/Quaternion (1 个) - LocalLocalizeResult/Transformd.rotation
  - common_msgs/msg/StatusPb (1 个) - common_msgs/Header.status (传递依赖)
  - std_msgs/msg/Header (1 个, 自定义 6 字段扩展版, 与录制数据字节布局一致)

总计 20 个消息定义 (从 168 个精简到 20 个)。

加载策略 (参考 _setup_loc_typestore 实现):
  1. 从 MSG_DEFS 加载全部
  2. 如果 interface_v1.7.3 目录可用, 重写加载 (优先源, 保证最新定义)

来源: send_label_api_4_pingcode/common/msg_defs.py + interface_v1.7.3
"""

MSG_DEFS = {
    'canbus_sensor_msgs/msg/SensorIns': """
std_msgs/Header header
uint32 week         #周数
float64 utctime     #周内秒
float64 lon         #经度-84坐标系(单位 deg)
float64 lat         #纬度 (单位 deg)
float64 height      #高度 (单位 m)
float64 pitch       #俯仰角
float64 roll        #横滚角
float64 heading     #航向角

# 20250922 ins supplement 388
float64 lat_std     #lat位置标准差, m
float64 lon_std     #lon位置标准差, m
float64 alt_std     #alt位置标准差, m
float64 ins_heading #航迹角 (单位 deg)
float64 speed       #地面速度 (单位 m/s)
uint8 status_pos    #定位状态
uint8 status_ins    #组合状态
uint8 sensor_used   #传感器使用标志
# 389
float64 velocity_e  #东向速度 (单位 m/s)
float64 velocity_n  #北向速度 (单位 m/s)
float64 velocity_u  #天向速度 (单位 m/s)
float64 vel_e_std   #东向速度标准差 (单位 m/s)
float64 vel_n_std   #北向速度标准差 (单位 m/s)
float64 vel_u_std   #天向速度标准差 (单位 m/s)
float64 pitch_std   #俯仰角标准差 (单位 deg)
float64 roll_std    #横滚角标准差 (单位 deg)
float64 yaw_std     #航向角标准差 (单位 deg)

# 20250923 381 supplement
uint8 odo_use_flag  #轮速使用标志
uint8 gnss_use_flag #gnss使用标志
uint8 imu_use_flag  #imu使用标志
uint8 cal_state     #标定状态
uint8 cal_rate      #标定进度
""",

    'common_msgs/msg/Header': """
int8 platoon_pos_order -1
uint8[20] vehicle_id
# Message publishing time in seconds
float64 timestamp_sec

# Module name
string module_name

# Sequence number for each message. Each module maintains its own counter for
# sequence_num, always starting from 1 on boot.
uint64 sequence_num

# Lidar Sensor timestamp for nano-second.
uint64 lidar_timestamp

# Camera Sensor timestamp for nano-second.
uint64 camera_timestamp

# Radar Sensor timestamp for nano-second.
uint64 radar_timestamp

# data version
string version

StatusPb status

string common_frame_id
""",

    'common_msgs/msg/Quaternion': """
float64 qx
float64 qy
float64 qz
float64 qw
""",

    'common_msgs/msg/StatusPb': """
uint64 error_code 0
string msg
""",

    'common_msgs/msg/Vector3D': """
float64 x 
float64 y 
float64 z
""",

    'localization_msgs/msg/DebugEskf': """
uint8 NONE           = 0
uint8 IMU                 = 1
uint8 GPS_HEADING                     = 2
uint8 GPS_POSITION           = 3
uint8 GPS_VELOCITY                     = 4
uint8 VEHICLE_VELOCITY                = 5
uint8 LIDAR_POSITION                 = 6
uint8 LIDAR_HEADING       = 7
uint8 MATCH_POSITION     = 8
uint8 AHRS_FUSE_MATCH_HEADING_CONVERGED = 9
uint8 MATCH_HEADING                = 10

float64 longitude 0         # 经度，rad
float64 latitude 0          # 纬度，rad
float64 altitude 0          # 海波高度，m
float64 roll 0              # 自车横滚角，rad，ENU
float64 pitch 0             # 自车俯仰角
float64 yaw   0             # 自车偏航角
uint8 sensor  0
float64 timestamp_sec
""",

    'localization_msgs/msg/DebugEskfs': """
DebugEskf[] debugeskfs
std_msgs/Header header
""",

    'localization_msgs/msg/DebugMapmatch': """
std_msgs/Header header

float64 hd_lat_left_0
float64 hd_lat_right_0
float64 hd_yaw_left_0
float64 hd_yaw_right_0

float64 hd_lat_left_30
float64 hd_lat_right_30
float64 hd_yaw_left_30
float64 hd_yaw_right_30

float64 hd_lat_left_40
float64 hd_lat_right_40
float64 hd_yaw_left_40
float64 hd_yaw_right_40

float64 hd_lat_left_50
float64 hd_lat_right_50
float64 hd_yaw_left_50
float64 hd_yaw_right_50

float64 hd_lat_left_60
float64 hd_lat_right_60
float64 hd_yaw_left_60
float64 hd_yaw_right_60

float64 p_lat_left_0
float64 p_lat_right_0
float64 p_yaw_left_0
float64 p_yaw_right_0

float64 p_lat_left_30
float64 p_lat_right_30
float64 p_yaw_left_30
float64 p_yaw_right_30

float64 p_lat_left_40
float64 p_lat_right_40
float64 p_yaw_left_40
float64 p_yaw_right_40

float64 p_lat_left_50
float64 p_lat_right_50
float64 p_yaw_left_50
float64 p_yaw_right_50

float64 p_lat_left_60
float64 p_lat_right_60
float64 p_yaw_left_60
float64 p_yaw_right_60
""",

    'localization_msgs/msg/GlobalLocInfo': """
float64 longitude 0         # 经度，rad
float64 latitude 0          # 纬度，rad
float64 altitude 0          # 海波高度，m
float64 roll 0              # 自车横滚角，rad，ENU
float64 pitch 0             # 自车俯仰角
float64 yaw   0             # 自车偏航角
float64 vel_x 0             # ENU坐标系的速度分量
float64 vel_y 0
float64 vel_z 0
float64 mercator_x 0        # utm m
float64 mercator_y 0        # utm m
float64 mercator_z 0        # utm m
""",

    'localization_msgs/msg/GlobalLocalizeResult': """
uint64 sequence                           # 序列号
int64 sys_time_us                         # 系统时间 (单位 us)
float64 utc_time_sec                      # UTC时间 (单位 sec)
GlobalLocInfo global_level                # 全局定位结果
RoadLocInfo road_level                    # 道路定位结果
LaneLevelLocInfo lane_level               # 车道定位结果
LaneInLocInfo lane_in_level               # 车道内定位结果
""",

    'localization_msgs/msg/LaneInLocInfo': """
float64 left_intercept  0  # 车辆原点到左边车道线截距,方向为+
float64 left_angle      0  # 左边车道线在车辆坐标系下的夹角，rad,方向为-
float64 right_intercept 0  # 车辆原点到右边车道线截距,方向为-
float64 right_angle     0  # 右边车道线在车辆坐标系下的夹角，rad，方向为+
bool valid_left  false
bool valid_right false
""",

    'localization_msgs/msg/LaneLevelLocInfo': """
# LaneType 
uint8 LAT_NORMAL = 0
uint8 LAT_ENTRY = 1
uint8 LAT_EXIT = 2
uint8 LAT_EMERGENCY = 3
uint8 LAT_ON_RAMP = 4
uint8 LAT_OFF_RAMP = 5
uint8 LAT_CONNECT_RAMP = 6
uint8 LAT_ACCELERATE = 7
uint8 LAT_DECELERATE = 8
uint8 LAT_DIVERSION = 9 # diversion zone



int32 left_sequence 0               # 车道定位序号
int32 right_sequence 0              # 车道定位序号
int64 lane_id 0                     # 车道定位id，高精地图一致
uint8 lane_type 0                   # 车道类型，高精地图一致
int32 lane_change_status 0          # 是否在变道过程中
int32 quality 0                     # 车道级定位状态
bool is_virtual_line false
""",

    'localization_msgs/msg/LidarGlocOutput': """
std_msgs/Header header
bool update                 #是否更新
float64 longitude           #经度-84坐标系  （单位 deg）
float64 lattitude           #纬度  （单位 deg）
float64 height              #高度  （单位 m）
float64 roll                #横滚角  （单位 deg）
float64 pitch               #府仰角  （单位 deg）
float64 yaw                 #航向角  （单位 deg）
float64 xg                  #UTM坐标下xg  （单位 m）
float64 yg                  #UTM坐标下yg  （单位 m）
float64 zg                  #UTM坐标下zg  （单位 m）
float64 xg_std              #xg_标准差
float64 yg_std              #yg_标准差
float64 zg_std              #zg_标准差
float64 roll_std            #roll_标准差
float64 pitch_std           #pitch_标准差
float64 yaw_std             #yaw_标准差
float64 result              #lidar匹配定位分值
""",

    'localization_msgs/msg/LocalLocalizeResult': """
uint64 sequence                                        #  序列号
uint64 sys_time_us                                     #  时间戳
string[] localize_error_info                           #  定位故障描述
common_msgs/Quaternion rotation                        #  四元数
common_msgs/Vector3D euler_ypr                         #  欧拉角, yaw，pitch，roll（弧度）
common_msgs/Vector3D position                          #  位置结果, x, y, z(m)
common_msgs/Vector3D velocity                          #  局部坐标系下的速度分量（m/s）
common_msgs/Vector3D velocity_in_vehicle               #  车身坐标系下的速度分量（m/s）
common_msgs/Vector3D angular_velocity_in_vehicle       #  车辆的角速度（rad/s）
common_msgs/Vector3D linear_acceleration_in_vehicle    #  车辆的加速度（m/s2） 
uint64 veh_fuse_vel_scale
""",

    'localization_msgs/msg/LocalizeOutput': """
# GlobalLocalizeState 
uint8 AHRS_NOT_READY_FOR_INIT           = 0
uint8 AHRS_INITIALIZING                 = 1
uint8 AHRS_WAIT_IMU                     = 2
uint8 AHRS_WAIT_VEHICLE_SPEED           = 3
uint8 AHRS_WAIT_GPS                     = 4
uint8 AHRS_WAIT_GPS_FIX                 = 5
uint8 AHRS_SENSOR_READY                 = 6
uint8 AHRS_FUSE_GPS_POS_CONVERGED       = 7
uint8 AHRS_FUSE_MATCH_POS_CONVERGED     = 8
uint8 AHRS_FUSE_MATCH_HEADING_CONVERGED = 9
uint8 AHRS_FUSE_ALL_GOOD                = 10

# LocalLocalizeState
uint8 UNKNOWN_L                 = 0  # 默认
uint8 WAIT_L                    = 1  # 等待
uint8 INITIALIZING_L            = 2  # 初始化
uint8 TRACKING_L                = 6  # 定位正常输出
uint8 ERROR_L                   = 4  # 故障
std_msgs/Header header
common_msgs/Header common_header

uint64 sequence       # 序列号
uint64 sys_time_us    #  系统时间 (单位 us)
float64 utc_time_sec  # UTC时间 (单位 sec)

# 全局定位信息
uint8 global_localize_state     #  全局定位状态, in vehicle
GlobalLocalizeResult global_localize_result   #  全局定位结果, in vehicle

# 局部定位信息
uint8 local_localize_state       #  局部定位状态, in vehicle
LocalLocalizeResult local_localize_result     #  局部定位结果, in vehicle
    
# 局部到全局转换信息
Transformd global_to_local                    #  Global to Local transform
""",

    'localization_msgs/msg/RoadLocInfo': """
# LinkType 
uint8 LT_NO_SPECIAL = 0     # normal link
uint8 LT_RAMP = 1           # ramp connect highway


int64 link_id 0             # 道路定位id，高精地图一致
uint8 link_type 0           # 道路类型，高精地图一致
""",

    'localization_msgs/msg/RoadLocOutput': """
uint8 ROADLOC_FAIL              = 0
uint8 MAP_EMPTY                 = 1
uint8 FUSE_LOCALIZATION_ERROR   = 2
uint8 TIME_CLOSE                = 3
uint8 VEL_X_ZERO                = 4
uint8 POSE_ZERO                 = 5
uint8 MAP_ENGINE_RESULT         = 6
uint8 ROADLOC_ERROR             = 7
uint8 ROADLOC_INIT              = 8
uint8 ROADLOC_SUCC              = 9  #位置方向可用
std_msgs/Header header
uint64 sequence                           # 序列号
uint8 status
float64 utc_time_sec
float64 longitude           #经度-84坐标系  （单位 deg）
float64 latitude           #纬度  （单位 deg）
float64 altitude              #高度  （单位 m）
float64 roll                #横滚角  （单位 deg）
float64 pitch               #府仰角  （单位 deg）
float64 yaw               #府仰角  （单位 deg）
uint32 link_id
""",

    'localization_msgs/msg/SmoothLilne': """
# c0 coefficient which is Lane_Position. Positive to the left. 
float32 a  

# c1 coefficient which Heading Angle can be calculated from 
float32 b 

# c2 coefficient which Lane Curvature can be calculated from. Positive if curved to left. 
float32 c 

# c3 coefficient which Lane Curvature Derivative can be calculated from. Sign is According to Curvature. 
float32 d  

# 纵向起始点, 靠近host vehicle 
float64 start  

# 纵向终止点, 远离host vehicle 
float64 end  

uint8 use_line_num
""",

    'localization_msgs/msg/SemanticGlocOutput': """
std_msgs/Header header
uint8 MAPMATCH_FAIL             = 0
uint8 MAP_EMPTY                 = 1
uint8 PERCEPTION_ERROR          = 2
uint8 FUSE_LOCALIZATION_ERROR   = 3
uint8 FUSE_ROADLOC_ERROR        = 4
uint8 LINK_TYPE_CANCLE          = 5
uint8 MATCH_INIT                = 6
uint8 MATCH_LANE_IN_POS_ATT     = 7  #位置方向可用

float64 camera_timestamp_s
int64 frame_id
uint8 mapmatch_status
string errorcode
int64 link_id
float64 longitude           #经度-84坐标系  （单位 deg）
float64 latitude           #纬度  （单位 deg）
float64 altitude
float64 roll
float64 pitch
float64 yaw 
float64 delta_x       
float64 delta_y  
float64 delta_yaw              
float64 fuse_longitude           #经度-84坐标系  （单位 deg）
float64 fuse_latitude           #纬度  （单位 deg）
float64 fuse_yaw                 #航向角  （单位 deg）
SmoothLilne[] smoothlines
""",

    'localization_msgs/msg/Transformd': """
common_msgs/Quaternion rotation     # 旋转
common_msgs/Vector3D translation     # 平移
""",

    'std_msgs/msg/Header': """
builtin_interfaces/Time stamp
string frame_id
string source_type
uint64 timestamp_p
uint64 timestamp_s
uint64 seq
""",

}
