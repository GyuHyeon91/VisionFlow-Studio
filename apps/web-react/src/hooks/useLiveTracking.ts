import { useEffect, useState, type RefObject } from 'react';
import { backendBaseUrl } from '@/config';
import { LiveTracker, type LiveBox } from '@/analysis/liveTracker';
import { RemoteDetector } from '@/analysis/remoteDetector';
import { useStore } from '@/store/useStore';

/** 재생 중인 영상에 실시간 형상 추적을 연결하는 훅 (YOLO 원격 감지 → 로컬 폴백) */
export function useLiveTracking(
  videoRef: RefObject<HTMLVideoElement | null>,
  enabled: boolean,
  sensitivity = 0.7,
  threshold = 0.45,
): LiveBox[] {
  const [boxes, setBoxes] = useState<LiveBox[]>([]);
  const [remoteFailed, setRemoteFailed] = useState(false);

  const config = useStore((s) => s.config);
  const useRemote = config.options.analysisEngine.value !== 'mock'
    && config.options.backend.value !== 'none';

  useEffect(() => {
    if (!enabled || !videoRef.current) {
      setBoxes([]);
      return;
    }

    const liveConfig = useStore.getState().config;
    if (useRemote && !remoteFailed) {
      // 설정창에서 변경한 값을 실시간 추적에 즉시 반영한다.
      const fps = liveConfig.performance.fps.value;
      const intervalMs = Math.max(100, Math.min(350, Math.round(1000 / Math.min(fps, 10))));
      const detector = new RemoteDetector(
        videoRef.current,
        backendBaseUrl(),
        setBoxes,
        (items) => useStore.getState().setMeasurements(items),
        () => setRemoteFailed(true),
        threshold,
        intervalMs,
        (ms) => useStore.getState().setDetectionLatency(ms),
        liveConfig.detection.classFilter.value,
        liveConfig.preprocessing.nmsIoU.value,
      );
      // 사용자가 오탐 신고한 영역을 불러와 즉시 차단
      const loadZones = async () => {
        const toBox = (poly: number[][]) => {
          const xs = poly.map((p) => p[0]);
          const ys = poly.map((p) => p[1]);
          const x = Math.min(...xs);
          const y = Math.min(...ys);
          return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
        };
        try {
          const [fb, roi] = await Promise.all([
            fetch(`${backendBaseUrl()}/api/feedback/zones`).then((r) => r.json()),
            fetch(`${backendBaseUrl()}/api/zones`).then((r) => r.json()),
          ]);
          const fromFeedback = (fb.zones ?? []).map((z: { bbox: { x: number; y: number; w: number; h: number } }) => z.bbox);
          const fromRoi = (roi.zones ?? [])
            .filter((z: { enabled: boolean; polygon: number[][] }) => z.enabled && (z.polygon?.length ?? 0) >= 3)
            .map((z: { polygon: number[][] }) => toBox(z.polygon));
          detector.setBlockedZones([...fromFeedback, ...fromRoi]);
        } catch { /* 오프라인이면 차단 구역 없이 계속 추적 */ }
      };
      void loadZones();
      detector.start();
      // 감지 주기(약 100~350ms)와 무관하게 RAF(약 60fps)로 위치를 예측 갱신해
      // 빠르게 움직이는 객체도 박스가 뒤처지지 않게 한다.
      let raf = 0;
      const tick = () => {
        const video = videoRef.current;
        if (video) setBoxes(detector.getPredictedBoxes(video.currentTime));
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
      return () => {
        cancelAnimationFrame(raf);
        detector.stop();
      };
    }

    // 원격 서버가 없거나 실패하면 프레임 차분 기반 로컬 추적기 사용
    const tracker = new LiveTracker(videoRef.current, setBoxes, sensitivity);
    tracker.start();
    return () => tracker.stop();
  }, [videoRef, enabled, sensitivity, threshold, useRemote, remoteFailed]);

  return boxes;
}
