"""RTSP 스트림 수신 + 서버 측 분석 워커 (무료 OpenCV 기반)."""
from __future__ import annotations

import threading
import time
from collections import deque
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from . import events, event_store, prediction, yolo_detector, accident_analyzer, safety

CLIP_DIR = Path(__file__).resolve().parents[2] / ".data" / "clips"
CLIP_DIR.mkdir(parents=True, exist_ok=True)

_state: dict[str, Any] = {"running": False, "url": "", "frames": 0, "lastError": None}
_capture = None
_last_jpeg: bytes | None = None
_thread = None
_stop = threading.Event()


def _open_capture(url: str):
    """RTSP 주소 또는 webcam:0 / 0 형태의 웹캠 인덱스를 지원."""
    s = str(url).strip()
    if s.lower().startswith("webcam:"):
        return cv2.VideoCapture(int(s.split(":", 1)[1] or 0))
    if s.isdigit():
        return cv2.VideoCapture(int(s))
    return cv2.VideoCapture(s)


def mjpeg_generator():
    """마지막 분석 프레임을 MJPEG로 브라우저에 푸시한다. 스트림이 없으면 종료."""
    global _last_jpeg
    while _state["running"]:
        frame = _last_jpeg
        if frame is not None:
            yield (b"--frame\r\nContent-Type: image/jpeg\r\n\r\n" + frame + b"\r\n")
        time.sleep(0.1)


def _worker(url: str, config: dict[str, Any]) -> None:
    global _capture, _state, _last_jpeg
    accident_analyzer.reset()
    cap = _open_capture(url)
    _capture = cap
    if not cap.isOpened():
        _state.update({"running": False, "lastError": "cannot open stream"})
        return
    fps = cap.get(cv2.CAP_PROP_FPS) or 15.0
    sample_fps = min(8.0, float(config.get("performance", {}).get("fps", {}).get("value", 8)))
    step = max(1, int(fps / sample_fps))
    roi = config.get("prediction", {}).get("roiPolygons", {}).get("value", [])
    horizon = float(config.get("prediction", {}).get("horizonSec", {}).get("value", 2))
    frames = deque(maxlen=150)
    idx = 0
    while not _stop.is_set():
        ok, frame = cap.read()
        if not ok:
            _state["lastError"] = "stream read failed"
            time.sleep(0.5)
            continue
        frames.append(frame.copy())
        if idx % step != 0:
            idx += 1
            continue
        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        try:
            dets = yolo_detector.detect_image(rgb, 0.6, imgsz=320)
        except Exception as exc:
            _state["lastError"] = str(exc)
            idx += 1
            continue
        ok_jpg, jpg = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), 80])
        if ok_jpg:
            _last_jpeg = jpg.tobytes()
        preds = prediction.update_and_predict(dets, roi, horizon) if config.get("prediction", {}).get("enabled", {}).get("value", True) else []
        safety_events, context = safety.analyze(dets)
        accident_events = accident_analyzer.analyze(dets, preds)
        event = {
            "type": "stream_frame",
            "source": url,
            "detections": dets,
            "predictions": preds,
            "safetyEvents": safety_events,
            "accidentEvents": accident_events,
            "contextDescription": context,
            "danger": any(p.get("danger") for p in preds)
                      or any(e.get("severity") == "critical" for e in accident_events),
            "timestamp": time.time(),
        }
        events.publish_sync(event)
        if config.get("storage", {}).get("eventLog", {}).get("value", True):
            event_store.append(event)
        if event["danger"] and len(frames) >= 10:
            path = CLIP_DIR / f"clip_{int(time.time())}.avi"
            writer = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"MJPG"), 10, (frame.shape[1], frame.shape[0]))
            for f in list(frames)[-30:]:
                writer.write(f)
            writer.release()
        _state["frames"] += 1
        idx += 1
    cap.release()


def start(url: str, config: dict[str, Any]) -> dict[str, Any]:
    global _thread, _stop
    if _state["running"]:
        return status()
    _stop.clear()
    _state.update({"running": True, "url": url, "frames": 0, "lastError": None})
    _thread = threading.Thread(target=_worker, args=(url, config), daemon=True)
    _thread.start()
    return status()


def stop() -> dict[str, Any]:
    _stop.set()
    _state["running"] = False
    return status()


def status() -> dict[str, Any]:
    return dict(_state)
