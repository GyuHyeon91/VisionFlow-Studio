/**
 * project-record.json을 읽어 프로젝트 기록을 확인하거나 복원한다.
 *   node scripts/import-project-record.mjs [file]           # 미리보기(기본)
 *   node scripts/import-project-record.mjs [file] --apply   # 파일 복원
 *   node scripts/import-project-record.mjs [file] --apply --dir <path>  # 복원 대상 지정
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, resolve, join, isAbsolute } from 'node:path';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--')) || 'project-record.json';
const apply = args.includes('--apply');
const dirIdx = args.indexOf('--dir');
const targetDir = dirIdx >= 0 ? resolve(args[dirIdx + 1]) : resolve(dirname(file), '..');

const raw = readFileSync(file, 'utf-8');
const rec = JSON.parse(raw);

if (rec.format !== 'visionflow-studio-project-record') {
  throw new Error('잘못된 기록 파일 형식입니다.');
}

console.log('=== VisionFlow Studio 프로젝트 기록 ===');
console.log('버전:', rec.version, '| 내보낸 시각:', rec.exportedAt);
console.log('프로젝트:', rec.project.name, rec.project.version);
console.log('마지막 커밋:', rec.git.lastCommit);
console.log('포트:', JSON.stringify(rec.ports));
console.log('파이프라인 노드:', rec.pipeline.nodes.length, '· 엣지', rec.pipeline.edges.length);
console.log('작업 단계:', rec.worklog.totalSteps, '단계');
console.log('기록 파일:', Object.keys(rec.files).length, '개');
console.log('GitHub:', rec.links.github);
console.log('Notion:', rec.links.notion);

if (!apply) {
  console.log('\n복원하지 않습니다. 실제 복원은 --apply 를 붙이세요.');
  console.log('예) node scripts/import-project-record.mjs', file, '--apply');
  process.exit(0);
}

const allowed = new Set(Object.keys(rec.files));
let count = 0;
for (const [rel, content] of Object.entries(rec.files)) {
  if (!allowed.has(rel)) continue;
  const dest = resolve(targetDir, rel);
  // 경로 탈출 방지
  if (!dest.startsWith(resolve(targetDir))) continue;
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, content, 'utf-8');
  count += 1;
}
console.log(`\n복원 완료: ${count}개 파일 → ${targetDir}`);
console.log('다음: npm install && npm run dev && npm run backend:fastapi');
