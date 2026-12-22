import { PauseCircleOutlined, PlayCircleOutlined } from '@ant-design/icons';
import { Alert, Button, Empty, Modal, Slider, Spin, Typography } from 'antd';
import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchCompareArtifacts, fetchOnnxReplayCaseArtifacts, isBosArtifactUri } from '../../api/onnxReplay';
import type { ReplayCase } from '../../types/onnxReplay';
import {
  findFirstVideo,
  findVideoByNames,
  resolveArtifactPlayUrl,
} from '../../utils/compareVideos';

const { Text } = Typography;

interface CompareSyncedVideoModalProps {
  replayCase?: ReplayCase;
  open: boolean;
  onClose: () => void;
}

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '00:00';
  }
  const whole = Math.floor(seconds);
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
}

export default function CompareSyncedVideoModal({
  replayCase,
  open,
  onClose,
}: CompareSyncedVideoModalProps) {
  const onnxRef = useRef<HTMLVideoElement>(null);
  const hbmRef = useRef<HTMLVideoElement>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [onnxUrl, setOnnxUrl] = useState<string>();
  const [hbmUrl, setHbmUrl] = useState<string>();
  const [onnxName, setOnnxName] = useState('ONNX');
  const [hbmName, setHbmName] = useState('HBM');
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const seekingRef = useRef(false);

  const applyTime = useCallback((time: number) => {
    const onnx = onnxRef.current;
    const hbm = hbmRef.current;
    if (onnx) onnx.currentTime = time;
    if (hbm) hbm.currentTime = time;
    setCurrent(time);
  }, []);

  useEffect(() => {
    if (!open || !replayCase) {
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setOnnxUrl(undefined);
    setHbmUrl(undefined);
    setPlaying(false);
    setCurrent(0);
    setDuration(0);
    void (async () => {
      try {
        const [compareView, onnxCase] = await Promise.all([
          fetchCompareArtifacts(replayCase.id),
          fetchOnnxReplayCaseArtifacts(replayCase.id).catch(() => replayCase),
        ]);
        const onnxNode =
          replayCase.videoUri && isBosArtifactUri(replayCase.videoUri)
            ? { name: replayCase.videoUri.split('/').pop() || 'vis_onnx.mp4', uri: replayCase.videoUri }
            : findVideoByNames(onnxCase.artifacts, ['vis_onnx.mp4', 'onnx.mp4']) ||
              findFirstVideo(onnxCase.artifacts);
        const hbmNode =
          findVideoByNames(compareView.hbm, ['lod.mp4']) || findFirstVideo(compareView.hbm);
        if (!onnxNode?.uri || !hbmNode?.uri) {
          throw new Error(
            !onnxNode?.uri && !hbmNode?.uri
              ? 'ONNX 和 HBM 都还没有视频'
              : !onnxNode?.uri
                ? '没有 ONNX 视频（vis_onnx.mp4）'
                : '没有 HBM 视频（lod.mp4）。板卡回传可视化后会出现在 HBM 产物树里',
          );
        }
        const [onnxPlay, hbmPlay] = await Promise.all([
          resolveArtifactPlayUrl(onnxNode.uri),
          resolveArtifactPlayUrl(hbmNode.uri),
        ]);
        if (cancelled) return;
        setOnnxName(onnxNode.name);
        setHbmName(hbmNode.name);
        setOnnxUrl(onnxPlay);
        setHbmUrl(hbmPlay);
      } catch (requestError) {
        if (!cancelled) {
          setError(requestError instanceof Error ? requestError.message : '加载对比视频失败');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, replayCase]);

  const syncFromOnnx = useCallback(() => {
    const onnx = onnxRef.current;
    const hbm = hbmRef.current;
    if (!onnx || seekingRef.current) {
      return;
    }
    setCurrent(onnx.currentTime);
    if (hbm && Math.abs(hbm.currentTime - onnx.currentTime) > 0.12) {
      hbm.currentTime = onnx.currentTime;
    }
  }, []);

  const onLoaded = useCallback(() => {
    const onnx = onnxRef.current;
    const hbm = hbmRef.current;
    const next = Math.min(onnx?.duration || Number.POSITIVE_INFINITY, hbm?.duration || Number.POSITIVE_INFINITY);
    if (Number.isFinite(next) && next > 0) {
      setDuration(next);
    }
  }, []);

  const togglePlay = useCallback(async () => {
    const onnx = onnxRef.current;
    const hbm = hbmRef.current;
    if (!onnx || !hbm) {
      return;
    }
    if (playing) {
      onnx.pause();
      hbm.pause();
      setPlaying(false);
      return;
    }
    hbm.currentTime = onnx.currentTime;
    await Promise.all([onnx.play(), hbm.play()]);
    setPlaying(true);
  }, [playing]);

  return (
    <Modal
      title={`同步对比播放${replayCase ? ` · ${replayCase.issueId}` : ''}`}
      open={open}
      onCancel={() => {
        onnxRef.current?.pause();
        hbmRef.current?.pause();
        setPlaying(false);
        onClose();
      }}
      footer={null}
      width="min(1440px, 96vw)"
      centered
      destroyOnHidden
    >
      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: 48 }}>
          <Spin tip="正在准备 ONNX / HBM 视频…" />
        </div>
      ) : error ? (
        <Alert type="warning" showIcon message={error} />
      ) : !onnxUrl || !hbmUrl ? (
        <Empty description="暂无可对比的视频" />
      ) : (
        <div className="compare-sync-video">
          <div className="compare-sync-video__grid">
            <div className="compare-sync-video__pane">
              <Text strong>ONNX · {onnxName}</Text>
              <video
                ref={onnxRef}
                src={onnxUrl}
                controls={false}
                onTimeUpdate={syncFromOnnx}
                onLoadedMetadata={onLoaded}
                onEnded={() => {
                  hbmRef.current?.pause();
                  setPlaying(false);
                }}
              />
            </div>
            <div className="compare-sync-video__pane">
              <Text strong>HBM · {hbmName}</Text>
              <video
                ref={hbmRef}
                src={hbmUrl}
                controls={false}
                onLoadedMetadata={onLoaded}
              />
            </div>
          </div>
          <div className="compare-sync-video__controls">
            <Button
              type="primary"
              icon={playing ? <PauseCircleOutlined /> : <PlayCircleOutlined />}
              onClick={() => void togglePlay()}
            >
              {playing ? '同时暂停' : '同时播放'}
            </Button>
            <Text type="secondary" className="compare-sync-video__clock">
              {formatClock(current)} / {formatClock(duration)}
            </Text>
            <Slider
              className="compare-sync-video__seek"
              min={0}
              max={Math.max(duration, 0.1)}
              step={0.05}
              value={current}
              tooltip={{ formatter: (value) => formatClock(value ?? 0) }}
              onChange={(value) => {
                seekingRef.current = true;
                applyTime(value);
              }}
              onChangeComplete={() => {
                seekingRef.current = false;
              }}
            />
          </div>
          <Text type="secondary">
            两路按同一播放时间对齐。点「同时播放」从当前进度一起开播，拖进度条会一起跳转。
          </Text>
        </div>
      )}
    </Modal>
  );
}
