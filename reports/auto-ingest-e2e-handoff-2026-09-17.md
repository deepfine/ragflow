# Auto Ingest 2차 검증 인계 보고서

검증일: 2026-09-17
판정: **조건부 Go**

## 결론

실제 Manual RAG Ingestion API와 인증된 로컬 RAGFlow 계정을 연결한 정상 경로 E2E는 통과했다. 두 PDF가 독립 pipeline으로 처리되어 실제 RAGFlow 문서와 청크로 생성됐고, 새로고침 후에도 Files 화면에 유지됐다.

정식 연동 전체 승인에는 transient 500 복구, 401/403 중단, 혼합 성공/실패, unmount, 폴링 주기 자동화 등 장애 시나리오가 남아 있으므로 최종 판정은 조건부 Go다.

## 실제 API 계약

| 목적 | 실제 엔드포인트 | 메서드 | 응답 |
| --- | --- | --- | --- |
| PDF 직접 ingest | `POST /ingest` | multipart (`file`, `dataset_name`) | `202`, `job_id`, `pipeline_id`, 이후 `doc_id` |
| Office/image 변환 | `POST /convert` | multipart (`file`) | `202`, `job_id`, `pipeline_id` |
| 변환 결과 ingest | `POST /ingest` | multipart (`source_id`, `pipeline_id`, `dataset_name`) | `202` |
| RAGFlow 동기화 | `POST /sync` | JSON (`doc_id`, `dataset_name`, `pipeline_id`, `replace_existing?`) | `202` |
| pipeline 상태 | `GET /pipelines/{pipeline_id}` | - | convert/ingest/sync 합성 상태 |
| 단일 job 상태 | `GET /status/{job_id}` | - | job 상태 |

상태 enum:

- `status`: `queued`, `running`, `succeeded`, `failed`
- `stage`: `queued`, `converting`, `extracting`, `embedding`, `syncing_ragflow`, `ordering_chunks`, `completed`

`GET /pipelines/{pipeline_id}`의 `sync.ragflow.ragflow_document_id`가 실제 RAGFlow 문서 ID다. `pipeline.status=succeeded`는 sync까지 완료됐다는 의미다.

## 인증 및 배포 경로

- 브라우저 프런트엔드는 `/auto-ingest-api/`만 호출한다.
- RAGFlow Docker Nginx는 이 경로를 `http://host.docker.internal:8010/`으로 프록시한다.
- 프록시는 브라우저의 `Authorization` 및 `Cookie`를 제거한다. 브라우저에 서비스 비밀키는 없다.
- Manual RAG Ingestion 서비스는 서버 측 `MVP_RAGFLOW_API_KEY`로 RAGFlow REST API를 호출한다.
- 이 키는 sync 대상 Dataset을 보유한 RAGFlow tenant의 키여야 한다.
- Vite와 Python/Go/Hybrid Docker Nginx 설정에는 `/auto-ingest-api/` 경로가 존재한다.

실패 원인과 해결:

1. 최초 실행은 `/ingest`가 성공했지만 `/sync`가 `422 RAGFlow dataset not found: auto-ingest-e2e-20260917`로 실패했다.
2. 원인은 ingest 서비스의 기존 서버 측 API 키가 테스트 계정 tenant의 Dataset을 볼 수 없었기 때문이다.
3. 테스트 계정 전용 API 키를 생성하여 실행 중인 `manual-rag-ingest-ingest-1` 컨테이너에 `MVP_RAGFLOW_API_KEY`로 주입하고 해당 컨테이너만 재생성했다.
4. 재시도 E2E는 sync까지 성공했다.

키 값, 테스트 계정 비밀번호는 이 문서에 포함하지 않는다. 현재 컨테이너 재시작에는 키가 유지되지만, `docker compose up --force-recreate`로 컨테이너를 다시 만들 때는 `MVP_RAGFLOW_API_KEY`를 다시 주입해야 한다.

## 로컬 모델 설정

- Ollama 호스트: `http://host.docker.internal:11434` (RAGFlow 컨테이너 기준)
- 기본 LLM: `qwen3.5:9b` (Ollama)
- 기본 Embedding: `bge-m3:latest` (Ollama)
- `bge-m3:latest` 첫 검증은 모델 warm-up 때문에 RAGFlow의 10초 검증 제한을 넘겼다. 컨테이너에서 1회 임베딩 요청으로 warm-up 후 검증에 성공했다.

## 인증된 브라우저 E2E

테스트 Dataset: `auto-ingest-e2e-20260917`
Dataset ID: `45d80ccab25b11f1aba04b2a15e7a2f2`

1. 로컬 테스트 계정 로그인.
2. Ollama 모델 provider 및 기본 LLM/Embedding 설정.
3. Dataset 생성 후 Files 화면으로 이동.
4. Add file → Auto Ingest → `Doc1.pdf`, `Doc2.pdf` 선택.
5. Save 후 모달이 닫히고 두 임시 행이 `Processing`으로 표시됨.
6. 처리 중 새로고침 후 두 `Processing` 행 복구 확인.
7. 인증 문제 수정 후 동일 UI 흐름으로 재시도.
8. 실제 RAGFlow 문서로 치환되어 Files 화면에 2개 문서, 각 2개 chunks, Completed 상태 표시.
9. 새로고침 후 두 실제 문서가 유지됨.
10. terminal 전이 뒤 10초간 ingestion service 로그에서 `/pipelines/*` 추가 요청 없음.

성공 pipeline 증거:

| PDF | pipeline ID | service doc ID | RAGFlow document ID | chunks |
| --- | --- | --- | --- | --- |
| Doc1.pdf | `ac2dbefb798446589eee511fb9486b59` | `doc-doc1-v1-14bc112bb2` | `6c675e2cb26f11f1aba04b2a15e7a2f2` | 2 |
| Doc2.pdf | `2ff99224045f47bda4eea99f6dfc2622` | `doc-doc2-v1-04ae4cd005` | `6eb2ea3eb26f11f1aba04b2a15e7a2f2` | 2 |

서비스 trace:

- `POST /ingest` 2회 → `202 Accepted`
- `POST /sync` 2회 → `202 Accepted`
- 처리 중 `GET /pipelines/{pipeline_id}` 반복 → `200 OK`
- 완료 후 관찰 구간 10초에서 새 `/pipelines/*` 요청 0회

## 자동화 검증 결과

통과:

- Jest 3 suites, 24 tests
- `npm run build`
- touched ESLint 검사
- `git diff --check`
- `bash -n docker/entrypoint.sh`

이미 구현·검증된 단위 범위:

- 상태 합성: terminal/failed/processing
- 시작 요청, 상태 service, dialog 흐름
- fileId 기반 독립 상태 모델
- Save 중복 방지와 실패 시 dialog 유지

## 남은 검증 및 차단 조건

아래가 통과되기 전에는 최종 Go로 바꾸지 않는다.

- 상태 API 500/네트워크 오류 후 재시도·복구
- 401/403에서 재시도 중단 및 오류 표시
- unmount 뒤 폴링 없음
- dataset ID 변경 시 상태 격리
- 혼합 결과(완료/진행/실패 동시) 실제 E2E
- 동명 파일의 fileId 기준 병합 실제 E2E
- 진행 중 검색·필터·페이지 조작 실제 E2E
- 기존 Upload file/Create empty file 회귀 E2E
- document ID가 실제 API의 어느 응답/시점에서 최초 전달되는지 장기 작업으로 재확인
- 서비스 API 키의 안전한 영속 배포 방식(비밀 관리 또는 Compose 환경 주입) 확정

## 변경 파일

실제 제품 경로:

- `web/src/pages/dataset/dataset/auto-ingest.ts`
- `web/src/pages/dataset/dataset/use-auto-ingest.ts`
- `web/src/pages/dataset/dataset/auto-ingest-dialog.tsx`
- `web/src/pages/dataset/dataset/auto-ingest-status-cell.tsx`
- `web/src/pages/dataset/dataset/auto-ingest.test.ts`
- `web/src/services/auto-ingest-service.ts`
- `web/src/services/auto-ingest-service.test.ts`
- Dataset table/column 및 locale 연결 파일
- `docker/entrypoint.sh`
- `docker/nginx/ragflow.conf.python`
- `docker/nginx/ragflow.conf.golang`
- `docker/nginx/ragflow.conf.hybrid`
- `web/vite.config.ts`
- `web/README.md`

제거됨:

- `auto-ingest-experiment*` 제품 외 실험 코드
- Vite mock proxy
- `test.py`의 Auto Ingest mock 코드

## 실행 명령 요약

```bash
# 실제 ingestion service 계약 확인
curl http://localhost:8010/openapi.json
curl http://localhost:8010/health

# 컨테이너에서 Ollama 접근 확인
docker exec docker-ragflow-1 \
  curl http://host.docker.internal:11434/api/tags

# 완료 pipeline 증거 확인
curl http://localhost:8010/pipelines/ac2dbefb798446589eee511fb9486b59
curl http://localhost:8010/pipelines/2ff99224045f47bda4eea99f6dfc2622

# terminal 후 polling 중단 확인
docker logs --since 30s manual-rag-ingest-ingest-1 | rg 'GET /pipelines/'
```
