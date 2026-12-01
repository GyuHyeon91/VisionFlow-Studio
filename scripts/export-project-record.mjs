/**
 * 프로젝트 기록을 다른 컴퓨터에서 불러올 수 있는 단일 JSON으로 내보낸다.
 * 실행: node scripts/export-project-record.mjs
 */
import { readFileSync, writeFileSync, copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');

const read = (p) => readFileSync(join(root, p), 'utf-8');
const textFiles = [
  'README.md',
  'package.json',
  'configs/app.config.json',
  'configs/app.config.schema.json',
  'docs/WORKLOG.md',
  'docs/WORKLOG_SUMMARY.md',
  'docs/PIPELINE_FLOW.md',
  'docs/DATA_CATALOG.md',
  'docs/WEB_STRUCTURE.md',
  'docs/ISOLATION.md',
];

function parseSteps(md) {
  const parts = md.split(/^## (\d+)단계 — (.+)$/m);
  const steps = [];
  for (let i = 1; i < parts.length; i += 3) {
    steps.push({
      step: Number(parts[i]),
      title: parts[i + 1].trim(),
      body: parts[i + 2].trim().slice(0, 4000),
    });
  }
  return steps;
}

const config = JSON.parse(read('configs/app.config.json'));
const packageJson = JSON.parse(read('package.json'));
const summary = read('docs/WORKLOG_SUMMARY.md');

const record = {
  format: 'visionflow-studio-project-record',
  version: 1,
  exportedAt: new Date().toISOString(),
  project: {
    name: packageJson.name,
    version: packageJson.version,
    description: packageJson.description,
    localPathNote: '경로는 모두 프로젝트 루트 기준 상대경로입니다. 다른 PC에서는 새 폴더에 그대로 복원하면 됩니다.',
  },
  git: {
    remote: 'https://github.com/GyuHyeon91/VisionFlow-Studio.git',
    branch: 'main',
    lastCommit: process.env.VF_COMMIT || 'b1c80c64f8270d9fd5df3dee5d78856307f0e411',
  },
  links: {
    github: 'https://github.com/GyuHyeon91/VisionFlow-Studio.git',
    notion: 'https://app.notion.com/p/41d10b5d185380a4bf4ec755b8d57ac4?source=copy_link',
  },
  ports: config.ports,
  reservedPortOwner: config.isolation?.reservedPortOwner,
  commands: {
    install: 'npm install',
    web: 'npm run dev',
    backend: 'npm run backend:fastapi',
    portCheck: 'npm run ports:check',
    docs: 'npm run docs:code',
    importRecord: 'node scripts/import-project-record.mjs project-record.json',
    applyRecord: 'node scripts/import-project-record.mjs project-record.json --apply',
  },
  configuration: config,
  featureTabs: [
    'dashboard', 'pipeline', 'analysis', 'behavior', 'actions', 'accidents',
    'description', 'measurement', 'training', 'labeling', 'stream', 'performance',
    'settings', 'catalog', 'control', 'forensics',
  ],
  pipeline: {
    nodes: config.pipeline.nodes,
    edges: config.pipeline.edges,
    liveCameraPath: ['live_camera', 'live_frames', 'live_detect', 'live_judge', 'live_push'],
  },
  worklog: {
    totalSteps: parseSteps(summary).length,
    steps: parseSteps(summary),
    dateHistory: {
      '2026-11-24': '53~65단계',
      '2026-11-25': '66~77단계',
      '2026-11-26': '78~98단계',
      '2026-11-27': '99~100단계',
      '2026-11-28': '101~104단계 (카탈로그·영상·3D·관제)',
      '2026-11-29': '105~110단계 (검증·오탐·웹캠·측정)',
      '2026-11-30': '111~116단계 (포즈 검증·웹 구조·전체 업그레이드)',
    },
  },
  files: Object.fromEntries(textFiles.map((p) => [p, read(p)])),
  restoreInstructions: [
    '1. 새 컴퓨터에 Node.js 18+ 설치',
    '2. 이 JSON과 import-project-record.mjs를 새 폴더에 복사',
    '3. node scripts/import-project-record.mjs project-record.json  (미리보기)',
    '4. node scripts/import-project-record.mjs project-record.json --apply  (복원)',
    '5. npm install 후 npm run dev / npm run backend:fastapi',
  ],
};

const outPath = join(root, 'project-record.json');
writeFileSync(outPath, JSON.stringify(record, null, 2), 'utf-8');
console.log('EXPORTED', outPath, (record.files['docs/WORKLOG.md'].length / 1024).toFixed(0) + 'KB worklog included');

// 제출자료 폴더가 있으면 사본도 저장
const external = resolve(root, '..', 'VisionFlow_제출자료');
if (existsSync(external)) {
  mkdirSync(external, { recursive: true });
  const copy = join(external, 'project-record.json');
  copyFileSync(outPath, copy);
  console.log('COPIED', copy);
}
