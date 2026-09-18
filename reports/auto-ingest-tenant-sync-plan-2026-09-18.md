# Auto Ingest 테넌트 동기화 문제 해결 계획

작성일: 2026-09-18

## 결론

현재 Auto Ingest는 파일 변환과 ingest까지는 완료하지만, Manual Ingestion 서비스의
`POST /sync`가 고정된 RAGFlow API 키로 대상 데이터셋을 조회한다. 이 키가 발급된
테넌트가 아닌 데이터셋은 조회할 수 없어, sync 단계에서 422로 실패한다.

따라서 모든 사용자 테넌트에서 Auto Ingest를 지원하려면 Manual Ingestion 서비스가
요청 단위의 테넌트 범위 인증을 받아 RAGFlow에 전달하도록 변경해야 한다. 이는 기존의
“Manual Ingestion 서비스/API는 변경하지 않는다” 제약을 해제해야 가능한 작업이다.

## 관찰 근거

메인 RAGFlow 워커의 최근 실패 작업은 모두 다음 오류로 종료됐다.

```text
Manual Ingestion API POST /sync returned 422:
RAGFlow dataset not found: manual-rag-version3
```

같은 worker와 프런트엔드 경로에서, Manual 서비스가 신뢰하는 전용 E2E 테넌트의
작업은 `succeeded / completed` 및 RAGFlow document ID 생성까지 확인됐다. 즉,
파일 업로드·작업 영속화·Redis worker·convert·ingest는 동작하며, 테넌트 경계를 넘는
sync 인증이 실패 지점이다.

## 목표와 비목표

### 목표

- RAGFlow 로그인 사용자가 소유한 어떤 데이터셋에서도 Auto Ingest가 완료된다.
- 브라우저는 RAGFlow API만 호출하고 Manual 서비스 자격증명을 알지 못한다.
- Manual 서비스는 RAGFlow가 발급한 최소 권한·단기 인증으로만 sync를 수행한다.
- 기존 영속 작업의 상태 조회와 재시도 의미를 유지한다.

### 비목표

- 브라우저에서 Manual 서비스로 직접 호출하는 경로를 되살리지 않는다.
- 사용자 API 키를 DB에 평문 복제하거나 Auto Ingest 작업 레코드에 저장하지 않는다.
- 테넌트 간 데이터셋 이름 중복을 이름 기반 우회로 해결하지 않는다.

## 권장 설계

RAGFlow worker가 task마다 짧은 수명의 sync grant를 발급하고, Manual 서비스에는
그 grant와 불변 데이터셋 ID를 전달한다. Manual 서비스는 grant를 RAGFlow에 제시해
그 task의 dataset에만 문서를 생성한다.

```text
Browser
  -> RAGFlow POST /auto-ingest
  -> RAGFlow persistent task + worker
  -> Manual /convert, /ingest
  -> RAGFlow worker issues scoped sync grant
  -> Manual /sync(dataset_id, grant, pipeline_id, doc_id)
  -> RAGFlow verifies grant and creates document in that dataset
```

### Sync grant 요구사항

- claims: `task_id`, `tenant_id`, `dataset_id`, `pipeline_id`, `doc_id`, `exp`, `jti`
- TTL: 기본 10분, pipeline polling 최대 시간보다 짧지 않도록 설정 가능
- audience: Manual Ingestion 서비스 전용
- 단회 사용: RAGFlow가 `jti`를 Redis에 기록해 replay를 거부
- 서명 키: RAGFlow 서버 secret에서 파생한 별도 key 또는 비대칭 키 쌍
- grant는 로그·DB·프런트 응답에 절대 기록하지 않는다.

### Manual `/sync` 계약 변경안

기존 요청 본문은 유지하고 아래 필드를 추가한다.

```json
{
  "doc_id": "manual-document-id",
  "pipeline_id": "pipeline-id",
  "dataset_id": "ragflow-dataset-id",
  "sync_grant": "short-lived-signed-token"
}
```

`dataset_name`은 호환 기간에만 선택적으로 받는다. 새 경로는 `dataset_id`만 신뢰한다.
Manual 서비스는 `sync_grant` 없이 들어오는 요청을 새 배포 완료 후 거부한다.

### RAGFlow 내부 검증 API

Manual 서비스가 직접 DB를 보지 않도록 내부 전용 endpoint를 둔다.

```text
POST /api/v1/internal/auto-ingest/sync
Authorization: Bearer <sync_grant>
```

RAGFlow는 claim과 요청 본문의 일치, 데이터셋 소유권, task 상태, `jti` 미사용 여부를
검증한 뒤 문서를 생성한다. 응답은 document ID만 반환한다.

## 구현 단계

### 1. 계약과 보안 기반

- RAGFlow에 grant 발급·검증 모듈과 Redis single-use store를 추가한다.
- `AutoIngestTask`에 grant 원문이 아닌 `sync_grant_jti`, 발급/소비 시각만 저장한다.
- Manual 서비스 `/sync`에 `dataset_id`, `sync_grant`를 추가하고 내부 RAGFlow endpoint
  호출로 문서 생성을 위임한다.
- 두 서비스가 사용할 internal base URL, audience, signing key rotation 설정을 Docker
  환경변수로 추가한다.

완료 기준: 잘못된 audience, 만료 grant, 다른 dataset ID, 재사용 grant가 모두 거부된다.

### 2. RAGFlow worker 연동

- `rag/svr/auto_ingest_worker.py`가 `/sync` 직전에 task 범위 grant를 발급한다.
- `/sync` 요청은 `dataset_name` 대신 `dataset_id`와 grant를 보낸다.
- network retry는 동일 grant의 재전송을 허용하되, Manual 서비스가 sync 결과를
  idempotency key(`task_id`)로 반환하도록 한다.
- `sync`가 수신됐지만 RAGFlow 결과 기록 전 worker가 죽는 경우를 위해 task의
  `sync_request_id`를 저장한다.

완료 기준: worker 재시작 또는 HTTP timeout 뒤에도 중복 문서가 생성되지 않는다.

### 3. 테넌트 격리와 관측성

- 실패 로그에는 task ID와 stage만 남기고 grant·API key·문서 본문은 기록하지 않는다.
- 메트릭: `auto_ingest_sync_total{result}`, `grant_rejected_total{reason}`,
  `auto_ingest_stage_duration_seconds`.
- 감사 로그: grant 발급/소비 사실과 dataset ID만 보존한다.

완료 기준: 운영자가 tenant별 실패율과 401/403/422 원인을 구분할 수 있다.

### 4. 프런트엔드와 호환 정리

- 프런트엔드 계약은 유지한다. `POST/GET /api/v1/datasets/{dataset_id}/auto-ingest` 외
  Manual endpoint를 노출하지 않는다.
- `/auto-ingest-api/` nginx proxy와 관련 Vite proxy가 남아 있지 않은지 확인한다.
- Manual의 구 `dataset_name` sync 지원은 명시한 마이그레이션 기간 후 제거한다.

완료 기준: 브라우저 네트워크 로그에 Manual 서비스 호스트·grant·사용자 API 키가 없다.

## 테스트 계획

1. 단위 테스트
   - grant claim 검증, 만료, audience 불일치, replay 거부
   - worker의 PDF 및 Office convert/ingest/sync 호출 순서
   - sync idempotency와 task 재시작

2. 서비스 통합 테스트
   - 서로 다른 두 테넌트에 동일 이름 데이터셋을 생성하고 각각 sync 성공
   - A 테넌트 grant로 B 테넌트 dataset sync 시도 후 403
   - Manual 서비스가 고정 API 키만 사용할 때의 기존 422 재현 후 새 경로 성공

3. 실제 Docker E2E
   - 테넌트 A와 B에서 PDF·DOCX 각 1개를 업로드
   - `queued -> converting/ingesting/syncing -> completed` 상태 및 document ID 확인
   - 로그아웃·재로그인 후 task/document 상태 유지 확인
   - worker 재시작 중 1회, `/sync` 응답 timeout 1회 주입 후 중복 문서 없음 확인

## 배포와 롤백

1. RAGFlow grant 검증 endpoint와 Manual 새 `/sync`를 먼저 배포한다.
2. Manual 서비스가 새 grant sync를 처리하는 것을 스테이징에서 확인한다.
3. RAGFlow worker가 새 요청 형식으로 전환되도록 배포한다.
4. 두 테넌트 E2E 성공 뒤에만 구 `dataset_name` 경로를 제거한다.

롤백은 worker를 구 요청 형식으로만 되돌리는 방식이 아니라, 배포 전 기존의 고정 키
제약으로 되돌아가므로 다중 테넌트 Auto Ingest는 다시 실패한다. 따라서 새 endpoint를
병행 유지한 상태에서 롤백하고, 미완료 task는 queue에서 재시도하지 말고 실패 원인을
표시한다.

## 결정 필요 사항

1. Manual 서비스 변경과 새 내부 RAGFlow endpoint 추가를 승인한다.
2. grant 서명 방식: 대칭 파생 key 또는 비대칭 키 쌍을 선택한다.
3. 구 `/sync`의 `dataset_name` 호환 기간과 제거 시점을 정한다.
4. 이 기능을 외부 Manual 서비스가 아닌 RAGFlow 내부 ingestion으로 흡수할 장기 계획을
   별도로 수립할지 결정한다.
