#!/usr/bin/env bash
set -euo pipefail

# -------------------------------------------------------------------
# Generate a FileDescriptorSet from proto files for use with protobuf.js
# or other reflection-based decoders.
#
# Usage:
#   ./scripts/generate-fds.sh                    # default: proto/ → proto-desc/
#   ./scripts/generate-fds.sh /path/to/proto     # custom proto dir
#   ./scripts/generate-fds.sh /path/to/proto /path/to/output.fds
#
# Output: proto-desc/index.json  (protobuf message definitions as JSON)
# -------------------------------------------------------------------

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

PROTO_DIR="${1:-$PROJECT_ROOT/proto}"
OUTPUT_DIR="${2:-$PROJECT_ROOT/proto-desc}"
FDS_BIN="$OUTPUT_DIR/file_descriptor_set.bin"

# ---------- 1. install protoc if missing ----------
if ! command -v protoc &>/dev/null; then
  echo "[1/4] Installing protoc ..."
  PROTOC_VERSION="27.3"
  PROTOC_ZIP="protoc-${PROTOC_VERSION}-linux-x86_64.zip"
  PROTOC_URL="https://github.com/protocolbuffers/protobuf/releases/download/v${PROTOC_VERSION}/${PROTOC_ZIP}"
  INSTALL_DIR="/tmp/protoc-install"

  mkdir -p "$INSTALL_DIR"
  curl -sSL "$PROTOC_URL" -o "$INSTALL_DIR/$PROTOC_ZIP"
  unzip -qo "$INSTALL_DIR/$PROTOC_ZIP" -d "$INSTALL_DIR"
  export PATH="$INSTALL_DIR/bin:$PATH"
  echo "  → protoc $(protoc --version) (installed to $INSTALL_DIR)"
else
  echo "[1/4] protoc found: $(protoc --version)"
fi

# ---------- 2. create stub proto files for missing external dependencies ----------
echo "[2/4] Creating stub proto files for missing dependencies ..."

# The proto files in proto/ import from these external ROS2 packages that
# are not present in the repo.  We create minimal message definitions so
# protoc can resolve all type references and produce a complete descriptor set.
# These stubs are deliberately minimal — they only need to compile, not
# carry real field semantics.

mkdir -p "$PROTO_DIR/std_msgs/proto"
cat > "$PROTO_DIR/std_msgs/proto/Header.proto" <<'PROTO'
syntax = "proto2";
package std_msgs.msg;
message Header {
  optional uint32 seq       = 1;
  optional double  stamp    = 2;
  optional string  frame_id = 3;
}
PROTO

cat > "$PROTO_DIR/std_msgs/proto/Bool.proto" <<'PROTO'
syntax = "proto2";
package std_msgs.msg;
message Bool {
  optional bool data = 1;
}
PROTO

cat > "$PROTO_DIR/std_msgs/proto/String.proto" <<'PROTO'
syntax = "proto2";
package std_msgs.msg;
message String {
  optional string data = 1;
}
PROTO

mkdir -p "$PROTO_DIR/geometry_msgs/proto"
cat > "$PROTO_DIR/geometry_msgs/proto/Vector3.proto" <<'PROTO'
syntax = "proto2";
package geometry_msgs.msg;
message Vector3 {
  optional double x = 1;
  optional double y = 2;
  optional double z = 3;
}
PROTO

cat > "$PROTO_DIR/geometry_msgs/proto/Quaternion.proto" <<'PROTO'
syntax = "proto2";
package geometry_msgs.msg;
message Quaternion {
  optional double x = 1;
  optional double y = 2;
  optional double z = 3;
  optional double w = 4;
}
PROTO

cat > "$PROTO_DIR/geometry_msgs/proto/Transform.proto" <<'PROTO'
syntax = "proto2";
package geometry_msgs.msg;
import "geometry_msgs/proto/Vector3.proto";
import "geometry_msgs/proto/Quaternion.proto";
message Transform {
  optional geometry_msgs.msg.Vector3    translation = 1;
  optional geometry_msgs.msg.Quaternion rotation    = 2;
}
PROTO

cat > "$PROTO_DIR/geometry_msgs/proto/TransformStamped.proto" <<'PROTO'
syntax = "proto2";
package geometry_msgs.msg;
import "std_msgs/proto/Header.proto";
import "geometry_msgs/proto/Transform.proto";
message TransformStamped {
  optional std_msgs.msg.Header         header           = 1;
  optional string                      child_frame_id   = 2;
  optional geometry_msgs.msg.Transform transform        = 3;
}
PROTO

mkdir -p "$PROTO_DIR/sensor_msgs/proto"
cat > "$PROTO_DIR/sensor_msgs/proto/Image.proto" <<'PROTO'
syntax = "proto2";
package sensor_msgs.msg;
import "std_msgs/proto/Header.proto";
message Image {
  optional std_msgs.msg.Header header       = 1;
  optional uint32              height       = 2;
  optional uint32              width        = 3;
  optional string              encoding     = 4;
  optional uint32              step         = 5;
  optional bytes               data         = 6;
}
PROTO

cat > "$PROTO_DIR/sensor_msgs/proto/PointCloud2.proto" <<'PROTO'
syntax = "proto2";
package sensor_msgs.msg;
import "std_msgs/proto/Header.proto";
message PointCloud2 {
  optional std_msgs.msg.Header header   = 1;
  optional uint32              height   = 2;
  optional uint32              width    = 3;
  repeated bytes               fields   = 4;
  optional bool                is_dense = 5;
  optional bytes               data     = 6;
}
PROTO

mkdir -p "$PROTO_DIR/rviz_overlay_msgs/proto"
cat > "$PROTO_DIR/rviz_overlay_msgs/proto/OverlayText.proto" <<'PROTO'
syntax = "proto2";
package rviz_overlay_msgs.msg;
import "std_msgs/proto/Header.proto";
message OverlayText {
  optional std_msgs.msg.Header header = 1;
  optional string              text   = 2;
  optional double              width  = 3;
  optional double              height = 4;
}
PROTO

mkdir -p "$PROTO_DIR/visualization_msgs/proto"
cat > "$PROTO_DIR/visualization_msgs/proto/Marker.proto" <<'PROTO'
syntax = "proto2";
package visualization_msgs.msg;
import "std_msgs/proto/Header.proto";
import "geometry_msgs/proto/Vector3.proto";
import "geometry_msgs/proto/Quaternion.proto";
message Marker {
  optional std_msgs.msg.Header          header       = 1;
  optional string                       ns           = 2;
  optional int32                        id           = 3;
  optional int32                        type         = 4;
  optional int32                        action       = 5;
  optional geometry_msgs.msg.Vector3    scale        = 6;
  optional geometry_msgs.msg.Quaternion orientation  = 7;
  optional bytes                        points       = 8;
  optional bytes                        colors       = 9;
}
PROTO

cat > "$PROTO_DIR/visualization_msgs/proto/MarkerArray.proto" <<'PROTO'
syntax = "proto2";
package visualization_msgs.msg;
import "visualization_msgs/proto/Marker.proto";
message MarkerArray {
  repeated visualization_msgs.msg.Marker markers = 1;
}
PROTO

echo "  → stubs created: std_msgs, geometry_msgs, sensor_msgs, rviz_overlay_msgs, visualization_msgs"

# ---------- 3. run protoc → FDS binary ----------
echo "[3/5] Compiling proto → FileDescriptorSet ..."

cd "$PROTO_DIR"
PROTO_FILES=$(find . -name "*.proto" | sort | sed 's|^\./||')
PROTO_COUNT=$(echo "$PROTO_FILES" | wc -l)
echo "  → found $PROTO_COUNT proto files"

mkdir -p "$OUTPUT_DIR"
echo "$PROTO_FILES" | xargs protoc \
  -I . \
  --include_imports \
  --descriptor_set_out="$FDS_BIN"

echo "  → $FDS_BIN"

# ---------- 4. convert FDS → JSON ----------
echo "[4/5] Converting FDS → JSON ..."

FDS_JSON="$OUTPUT_DIR/index.json"
node "$SCRIPT_DIR/fds-to-json.js" "$PROJECT_ROOT" "$FDS_BIN" "$FDS_JSON"
echo "  → $FDS_JSON"

# ---------- 5. done ----------
MSG_COUNT=$(node -e "const d=require('$FDS_JSON');console.log(Object.keys(d.messages).length)")
echo "[5/5] Done: $MSG_COUNT messages written to $FDS_JSON"

echo ""
echo "用法:"
echo "  const schema = require('./proto-desc/index.json');"
echo "  schema.messages['chassis_msgs.msg.ChassisInfo'].fields"