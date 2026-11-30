import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, BellRing, Camera, Check, Download, FileText, MapPin, Play, Plus, Printer, Radio, Trash2 } from 'lucide-react';
import { backendBaseUrl } from '@/config';
import { useStore } from '@/store/useStore';
import DataCard from './DataCard';

interface Zone {
  id: string;
  name: string;
  type: string;
  camera: string;
  polygon: number[][];
  enabled: boolean;
}
interface VideoSource { id: number; name: string; url: string }

const SEVERITY_ORDER = ['info', 'caution', 'warning', 'critical'];

export default function ControlPanel() {
  const video = useStore((s) => s.video);
  const result = useStore((s) => s.result);
  const config = useStore((s) => s.config);
  const pushToast = useStore((s) => s.pushToast);

  const [sources, setSources] = useState<VideoSource[]>([
    { id: 1, name: '카메라 1 (업로드 영상)', url: video?.url ?? '' },
    { id: 2, name: '카메라 2', url: '' },
    { id: 3, name: '카메라 3', url: '' },
    { id: 4, name: '카메라 4', url: '' },
  ]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [draft, setDraft] = useState<number[][]>([]);
  const [zoneName, setZoneName] = useState('위험구역');
  const [selected, setSelected] = useState(1);
  const [alertSending, setAlertSending] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const loadZones = async () => {
    try {
      const r = await fetch(`${backendBaseUrl()}/api/zones`);
      const j = await r.json();
      setZones(j.zones ?? []);
    } catch {
      setZones([]);
    }
  };
  useEffect(() => { void loadZones(); }, []);
  useEffect(() => {
    setSources((prev) => prev.map((s, i) => i === 0 ? { ...s, url: video?.url ?? '' } : s));
  }, [video?.url]);

  /** 영상 프레임을 캔버스에 그리고 클릭 좌표를 폴리곤에 추가 */
  const drawFrame = () => {
    const c = canvasRef.current;
    const v = videoRef.current;
    if (!c || !v || !v.videoWidth) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(v, 0, 0, c.width, c.height);
    // 저장된 구역 표시
    zones.filter((z) => z.enabled && z.camera === `camera-${selected}`).forEach((z) => {
      ctx.beginPath();
      z.polygon.forEach((p, i) => {
        const x = p[0] / 100 * c.width;
        const y = p[1] / 100 * c.height;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,59,107,0.18)';
      ctx.fill();
      ctx.strokeStyle = '#ff3b6b';
      ctx.lineWidth = 2;
      ctx.stroke();
    });
    // 작성 중 폴리곤
    if (draft.length) {
      ctx.beginPath();
      draft.forEach((p, i) => {
        const x = p[0] / 100 * c.width;
        const y = p[1] / 100 * c.height;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 2;
      ctx.stroke();
      draft.forEach((p) => {
        ctx.beginPath();
        ctx.arc(p[0] / 100 * c.width, p[1] / 100 * c.height, 4, 0, Math.PI * 2);
        ctx.fillStyle = '#22d3ee';
        ctx.fill();
      });
    }
  };
  useEffect(() => { drawFrame(); /* eslint-disable-next-line */ }, [draft, zones, selected]);

  const addPoint = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current;
    if (!c) return;
    const r = c.getBoundingClientRect();
    setDraft((d) => [...d, [
      Math.round((e.clientX - r.left) / r.width * 1000) / 10,
      Math.round((e.clientY - r.top) / r.height * 1000) / 10,
    ]]);
  };

  const saveZone = async () => {
    if (draft.length < 3) {
      pushToast('최소 3곳을 클릭해 폴리곤을 만들어 주세요.', 'warning');
      return;
    }
    try {
      const r = await fetch(`${backendBaseUrl()}/api/zones`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: zoneName, type: 'danger', camera: `camera-${selected}`, polygon: draft, enabled: true }),
      });
      if (!r.ok) throw new Error(String(r.status));
      setDraft([]);
      await loadZones();
      pushToast('위험구역이 저장되었습니다.', 'success');
    } catch (e) {
      pushToast(`저장 실패: ${(e as Error).message}`, 'warning');
    }
  };

  const removeZone = async (id: string) => {
    await fetch(`${backendBaseUrl()}/api/zones/${id}`, { method: 'DELETE' });
    await loadZones();
  };

  const seekTo = (t: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = t;
    void v.play().catch(() => {});
  };

  const exportCsv = () => {
    if (!result) {
      pushToast('내보낼 분석 결과가 없습니다.', 'warning');
      return;
    }
    const rows = [
      ['항목', '값'],
      ['영상', result.videoName],
      ['분석 시각', result.generatedAt],
      ['위험점수', String(result.summary.riskScore)],
      ['준수점수', String(result.summary.complianceScore)],
      ['평균신뢰도', String(result.summary.avgConfidence)],
      ['감지인물', String(result.personsDetected)],
      ['사고건수', String(result.accidents.length)],
      ...result.accidents.map((a) => [`사고:${a.title}`, `${a.timestamp}s / ${a.confidence}`]),
      ...result.performanceEvaluation.map((p) => [`성능:${p.labelKo}`, `${p.latencyMs}ms`]),
    ];
    const csv = '\uFEFF' + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `visionflow_report_${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast('CSV 보고서를 다운로드했습니다.', 'success');
  };

  const printReport = () => {
    if (!result) {
      pushToast('출력할 분석 결과가 없습니다.', 'warning');
      return;
    }
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.write(`<html><head><meta charset="utf-8"><title>VisionFlow 분석 보고서</title></head><body>
      <h1>VisionFlow Studio 분석 보고서</h1>
      <p>영상: ${result.videoName} / 생성: ${result.generatedAt}</p>
      <h2>요약</h2><pre>${JSON.stringify(result.summary, null, 2)}</pre>
      <h2>사고 이벤트 (${result.accidents.length}건)</h2><pre>${JSON.stringify(result.accidents, null, 2)}</pre>
      <h2>영상 설명</h2><p>${result.videoDescription.summary}</p>
      <h2>성능 평가</h2><pre>${JSON.stringify(result.performanceEvaluation, null, 2)}</pre>
      </body></html>`);
    w.document.close();
    w.print();
  };

  const testAlert = async () => {
    const url = config.alerts?.webhookUrl?.value;
    if (!url) {
      pushToast('웹훅 URL을 먼저 설정하세요.', 'warning');
      return;
    }
    setAlertSending(true);
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'VisionFlow Studio',
          event: '위험 감지 테스트',
          video: result?.videoName ?? '-',
          riskScore: result?.summary.riskScore ?? 0,
          time: new Date().toISOString(),
        }),
      });
      pushToast(`웹훅 응답: ${r.status}`, r.ok ? 'success' : 'warning');
    } catch (e) {
      pushToast(`전송 실패(CORS/네트워크): ${(e as Error).message}`, 'warning');
    } finally {
      setAlertSending(false);
    }
  };

  const markers = [
    ...(result?.accidents ?? []).map((a) => ({ t: a.timestamp, label: a.title, color: 'var(--danger)' })),
    ...(result?.videoDescription?.captions ?? []).map((c) => ({ t: c.timestamp, label: c.text.slice(0, 24), color: 'var(--accent)' })),
  ];

  return (
    <div className="stack">
      <DataCard
        dataKey="control-multiview"
        title="실시간 멀티뷰 관제"
        description="최대 4개 영상 소스를 동시에 확인합니다. 소스 URL을 입력하면 실제 영상이 재생됩니다."
        icon={<Camera size={15} />}
        bodyClassName="card-pad"
      >
        <div className="multiview-grid">
          {sources.map((s) => (
            <div className={`view-tile ${selected === s.id ? 'active' : ''}`} key={s.id} onClick={() => setSelected(s.id)}>
              <div className="view-head"><Radio size={12} /> {s.name}</div>
              {s.url ? (
                <video src={s.url} muted playsInline controls style={{ width: '100%', aspectRatio: '16/9', background: '#050a14' }} />
              ) : (
                <div className="view-empty">소스 없음 · 아래에 URL 입력</div>
              )}
              <input
                className="view-url"
                placeholder="영상 URL (http/blob)"
                defaultValue={s.url}
                onBlur={(e) => {
                  const v = e.target.value;
                  setSources((prev) => prev.map((x) => x.id === s.id ? { ...x, url: v } : x));
                }}
              />
            </div>
          ))}
        </div>
      </DataCard>

      <DataCard
        dataKey="control-roi"
        title="위험구역(ROI) 편집기"
        description="선택한 카메라 영상 위를 클릭해 위험구역 폴리곤을 그리고 서버에 저장합니다."
        icon={<MapPin size={15} />}
        bodyClassName="card-pad"
      >
        <div className="roi-layout">
          <div>
            <video
              ref={videoRef}
              src={sources.find((s) => s.id === selected)?.url}
              muted
              playsInline
              crossOrigin="anonymous"
              style={{ display: 'none' }}
              onLoadedData={drawFrame}
            />
            <canvas
              ref={canvasRef}
              width={640}
              height={360}
              onClick={addPoint}
              style={{ width: '100%', maxWidth: 640, aspectRatio: '16/9', border: '1px solid var(--panel-border)', borderRadius: 8, cursor: 'crosshair', background: '#050a14' }}
            />
            <div className="text-xs faint" style={{ marginTop: 6 }}>캔버스를 3회 이상 클릭하면 다각형이 만들어집니다. 영상이 없으면 빈 화면에 구역을 그릴 수 있습니다.</div>
          </div>
          <div className="roi-side">
            <input className="field-input" value={zoneName} onChange={(e) => setZoneName(e.target.value)} placeholder="구역 이름" />
            <div className="flex gap-2" style={{ marginTop: 8 }}>
              <button className="primary-btn" onClick={() => void saveZone()}><Check size={14} /> 저장</button>
              <button className="ghost-btn" onClick={() => setDraft([])}><Trash2 size={14} /> 지우기</button>
            </div>
            <div className="roi-list">
              {zones.length === 0 && <div className="text-xs faint">저장된 구역 없음</div>}
              {zones.map((z) => (
                <div className="roi-row" key={z.id}>
                  <span><MapPin size={12} /> {z.name} <span className="faint">({z.camera}, {z.polygon.length}점)</span></span>
                  <button className="icon-btn" onClick={() => void removeZone(z.id)} title="삭제"><Trash2 size={12} /></button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </DataCard>

      <DataCard
        dataKey="control-timeline"
        title="이벤트 타임라인 · 퀵 리플레이"
        description="사고·캡션 마커를 누르면 선택한 영상이 해당 시점으로 이동합니다."
        icon={<Play size={15} />}
        bodyClassName="card-pad"
      >
        {markers.length ? (
          <div className="timeline-bar">
            {markers.map((m, i) => (
              <button
                key={i}
                className="timeline-marker"
                style={{ left: `${Math.min(99, m.t / Math.max(1, result?.durationSec ?? 1) * 100)}%`, background: m.color }}
                title={`${m.t.toFixed(1)}s · ${m.label}`}
                onClick={() => seekTo(m.t)}
              />
            ))}
          </div>
        ) : <div className="text-xs faint">표시할 이벤트가 없습니다. 영상을 분석하면 마커가 생성됩니다.</div>}
        <div className="text-xs faint" style={{ marginTop: 8 }}>마커 {markers.length}개 · 사고 {result?.accidents.length ?? 0}건 · 캡션 {result?.videoDescription?.captions.length ?? 0}개</div>
      </DataCard>

      <DataCard
        dataKey="control-report-alert"
        title="보고서 출력 · 외부 알림"
        description="실제 분석 결과를 CSV/PDF로 출력하고, 설정된 웹훅으로 테스트 알림을 전송합니다."
        icon={<FileText size={15} />}
        bodyClassName="card-pad"
      >
        <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
          <button className="ghost-btn" onClick={exportCsv}><Download size={14} /> CSV 다운로드</button>
          <button className="ghost-btn" onClick={printReport}><Printer size={14} /> PDF/인쇄</button>
          <button className="ghost-btn" onClick={() => void testAlert()} disabled={alertSending}>
            <BellRing size={14} /> {alertSending ? '전송 중...' : '웹훅 테스트'}
          </button>
        </div>
        <div className="text-xs faint" style={{ marginTop: 10 }}>
          웹훅: {config.alerts?.webhookUrl?.value || '미설정'} · 활성: {config.alerts?.enabled?.value ? 'ON' : 'OFF'} · 최소 심각도: {config.alerts?.minSeverity?.value ?? 'warning'}
          (옵션/설정 탭에서 변경)
        </div>
        <div className="text-xs faint" style={{ marginTop: 6 }}>
          <AlertTriangle size={12} /> 실제 전송은 설정된 URL로 HTTP 요청을 보냅니다. 게이트웨이 CORS를 막으면 브라우저에서 실패할 수 있습니다.
        </div>
        <div className="text-xs faint" style={{ marginTop: 6 }}>
          보호구 판독: {config.safety?.ppeClasses?.value?.join(', ')} — 해당 클래스 학습 완료 전에는 판정 대기 상태로 표시하지 않습니다.
        </div>
      </DataCard>
    </div>
  );
}
