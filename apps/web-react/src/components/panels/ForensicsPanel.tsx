import { useRef, useState } from 'react';
import { FileSearch, Image as ImageIcon, ScanEye, ShieldAlert, UploadCloud } from 'lucide-react';
import { useStore } from '@/store/useStore';
import DataCard from './DataCard';

interface Evidence {
  name: string;
  size: number;
  type: string;
  lastModified: number;
  c2pa: boolean;
  synthId: boolean;
  elaMean: number;
  elaHigh: number;
}

export default function ForensicsPanel() {
  const video = useStore((s) => s.video);
  const pushToast = useStore((s) => s.pushToast);
  const inputRef = useRef<HTMLInputElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const elaRef = useRef<HTMLCanvasElement>(null);
  const [source, setSource] = useState<string | null>(null);
  const [evidence, setEvidence] = useState<Evidence | null>(null);

  const analyze = async (file: File | Blob, name: string, type: string, size: number, lastModified: number) => {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    const c2pa = new TextDecoder('latin1').decode(bytes.slice(0, Math.min(bytes.length, 400000))).toLowerCase().includes('c2pa');
    const synthId = new TextDecoder('latin1').decode(buf).toLowerCase().includes('synthid');
    const url = URL.createObjectURL(file);
    setSource(url);
    setEvidence({ name, size, type, lastModified, c2pa, synthId, elaMean: 0, elaHigh: 0 });

    const img = new window.Image();
    img.onload = () => {
      const c = canvasRef.current;
      const e = elaRef.current;
      if (!c || !e) return;
      const w = Math.min(640, img.naturalWidth || 640);
      const h = Math.round((img.naturalHeight || 360) * w / (img.naturalWidth || 640));
      c.width = w; c.height = h;
      e.width = w; e.height = h;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, w, h);
      // JPEG 재압축 후 원본과 차이(Error Level Analysis)
      const dataUrl = c.toDataURL('image/jpeg', 0.9);
      const re = new window.Image();
      re.onload = () => {
        const ectx = e.getContext('2d');
        if (!ectx) return;
        ectx.drawImage(re, 0, 0, w, h);
        const a = ctx.getImageData(0, 0, w, h).data;
        const b = ectx.getImageData(0, 0, w, h).data;
        let sum = 0;
        let high = 0;
        for (let i = 0; i < a.length; i += 4) {
          const d = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
          sum += d;
          if (d > 45) high++;
        }
        const px = a.length / 4;
        setEvidence((prev) => prev ? {
          ...prev,
          elaMean: Math.round(sum / px),
          elaHigh: Math.round(high / px * 1000) / 10,
        } : prev);
      };
      re.src = dataUrl;
    };
    img.src = url;
  };

  const onFile = (f: File | undefined) => {
    if (!f) return;
    void analyze(f, f.name, f.type, f.size, f.lastModified);
  };

  const captureFrame = async () => {
    if (!video?.url) {
      pushToast('업로드된 영상이 없습니다.', 'warning');
      return;
    }
    const v = document.createElement('video');
    v.src = video.url;
    v.muted = true;
    v.crossOrigin = 'anonymous';
    await new Promise<void>((resolve) => { v.onloadeddata = () => resolve(); v.onerror = () => resolve(); });
    v.currentTime = Math.min(1, (v.duration || 2) / 2);
    await new Promise<void>((resolve) => { v.onseeked = () => resolve(); });
    const c = document.createElement('canvas');
    c.width = v.videoWidth || 640;
    c.height = v.videoHeight || 360;
    c.getContext('2d')?.drawImage(v, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((resolve) => c.toBlob((b) => resolve(b), 'image/jpeg', 0.95));
    if (!blob) return;
    void analyze(blob, `frame_${video.name}.jpg`, 'image/jpeg', blob.size, Date.now());
  };

  return (
    <div className="stack">
      <DataCard
        dataKey="forensics-input"
        title="AI 생성·딥페이크 판별 (보조 도구)"
        description="이미지/영상 프레임의 메타데이터와 JPEG 재압축 오차(ELA)를 분석해 생성 흔적 단서를 제공합니다."
        icon={<ScanEye size={15} />}
        right={
          <>
            <input ref={inputRef} type="file" accept="image/*" style={{ display: 'none' }}
              onChange={(e) => onFile(e.target.files?.[0])} />
            <button className="ghost-btn" onClick={() => inputRef.current?.click()}><UploadCloud size={13} /> 이미지 선택</button>
            <button className="ghost-btn" onClick={() => void captureFrame()}><ImageIcon size={13} /> 영상 프레임 캡처</button>
          </>
        }
        bodyClassName="card-pad"
      >
        <div className="text-xs faint" style={{ lineHeight: 1.7 }}>
          이 도구는 실제 파일 바이트와 픽셀만 분석합니다. <b>AI 생성 확률 같은 임의의 수치는 출력하지 않으며</b>,
          C2PA·SynthID 문자열과 ELA 수치 같은 관측 가능한 근거만 표시합니다. 최종 판단은 사람이 해야 합니다.
        </div>
      </DataCard>

      <DataCard
        dataKey="forensics-result"
        title="판별 근거"
        description="파일 메타데이터와 압축 오차 분석 결과입니다."
        icon={<FileSearch size={15} />}
        bodyClassName="card-pad"
      >
        {!evidence ? (
          <div className="empty-state"><UploadCloud size={22} /><b>분석할 이미지 없음</b><div className="text-xs">이미지를 선택하거나 업로드 영상에서 프레임을 캡처하세요.</div></div>
        ) : (
          <div className="forensics-grid">
            <div>
              <div className="row-title text-sm">{evidence.name}</div>
              <div className="text-xs faint">{Math.round(evidence.size / 1024)} KB · {evidence.type || 'unknown'}</div>
              <table className="evidence-table">
                <tbody>
                  <tr><td>C2PA 자격증명 문자열</td><td>{evidence.c2pa ? '감지됨' : '없음'}</td></tr>
                  <tr><td>SynthID 식별자</td><td>{evidence.synthId ? '감지됨' : '없음'}</td></tr>
                  <tr><td>ELA 평균 차이</td><td>{evidence.elaMean}</td></tr>
                  <tr><td>고오차 픽셀 비율</td><td>{evidence.elaHigh}%</td></tr>
                  <tr><td>수정 시각</td><td>{new Date(evidence.lastModified).toLocaleString('ko-KR')}</td></tr>
                </tbody>
              </table>
              <div className="text-xs faint" style={{ marginTop: 8 }}>
                <ShieldAlert size={12} /> 문자열이 없다고 실제 영상이 아닌 것은 아닙니다. 압축·편집 이력에 따라 ELA 값이 달라집니다.
              </div>
            </div>
            <div className="forensics-images">
              <div><span>원본</span>{source && <img ref={imgRef} src={source} alt="원본" />}</div>
              <div><span>ELA (재압축 차이)</span><canvas ref={canvasRef} style={{ display: 'none' }} /><canvas ref={elaRef} /></div>
            </div>
          </div>
        )}
      </DataCard>
    </div>
  );
}
