# HANDOFF — 학식 코치

다음 작업자(사람 또는 AI 세션)를 위한 인수인계. 기준 시점 **2026-11-30**(메뉴 청문회 §5c는 2026-12-03), 이 문서가 들어간 커밋 기준.
**읽는 순서:** 이 파일 → `PLAN.md`("현재 상태", "Task 2 결과") → 필요한 부분만 `PRD.md` / `MODEL_SPEC.md` / `PRD_MENU_HEARING.md`.

## 1. 한 줄 요약
- 서비스: 학식 식판 사진에서 음식마다 영역을 그리면, 팀이 fine-tuning한 CNN(MobileNetV3-Large)이 브라우저(ONNX Runtime Web)에서 메뉴 top-3를 보여준다 → 사용자가 확정 → 영양을 기록 → 다음 끼니를 추천한다.
- 추가 기능: **메뉴 청문회**(§5c). 저장한 끼니의 메뉴들이 증인으로 나와 따지는 화면. 증인·숫자는 우리 코드가 정하고, 외부 LLM API(Groq)는 대사 문장만 쓴다. 팀이 학습한 모델이 아니다.
- 진행: Task 1 계획·시제품 완료 → **Task 2 학습·평가 완료(2026-11-30)** → Task 3 연동 **진행 중**(브라우저 CNN·Supabase 연결 완료, `predictions` 기록·식단표·추천 남음) → Task 4 배포·실사용 테스트.

## 2. Task 2 최종 결과 (자세한 표는 `PLAN.md` "Task 2 결과")
| 항목 | 값 |
|---|---|
| 최종 모델 | MobileNetV3-Large, AI Hub 1·2단계 → 학식 3단계, **71클래스** (기존 67 + 학식 전용 그린샐러드·돈까스·단무지·피클·파스타) |
| 학식 test (404칸, 53클래스) | **top-1 84.7%, top-3 90.6%**, macro-F1 0.624 (목표 70% / 90%) |
| AI Hub test (6,695장) | top-1 83.5%, top-3 93.6% |
| τ (기본 선택 임계값) | **0.85** (식단표 있으면 **0.95**). 2026-12-02 클래스 밖 박스까지 오답으로 넣어 다시 고름(`prior_eval.py --other`, PLAN "클래스 밖 박스를 넣은 τ"). 처음 값 0.45는 클래스 안 칸만 보고 고른 것 |
| ONNX | 16.4MB, 입력 `image` [N,3,224,224] → 출력 `logits` [N,71]. PyTorch 대비 최대 오차 8.1e-6, PC CPU 6칸 13ms |
| 비교 | ResNet-18 (학식 test 78.2% / 89.4%), 역빈도 샘플링 `--balance` (val에서 유의한 개선 없음) → 둘 다 미채택 |

**잠정인 부분:**
- 새 4클래스의 val·test 라벨은 AI가 붙였고 사람 검수 전이다. 이 칸을 빼면 학식 top-3가 87.5%로 목표에 못 미친다.
- test가 인스타 운영자 사진뿐이다.
- test 칸 수가 8칸 미만인 메뉴 43종은 top-1 약 59%다.

## 3. 파일이 어디 있나
| 무엇 | 위치 | Git |
|---|---|---|
| 학습 코드 | `ml/menu_cnn/train.py` (`train` / `test` / `threshold` / `export`, `--resume`, `--balance`, `--workers`) | ✅ |
| 학습 절차 | `ml/menu_cnn/README.md` 0절(로컬 GPU), "3단계만 다시" 블록 | ✅ |
| 라벨링 도구·분담 절차 | `ml/data/label_tool.py`, `ml/data/README.md` "라벨링 나눠 하기" | ✅ |
| 최종 가중치·ONNX·리포트 | 학습 PC(Windows, RTX 4060 Ti)의 `ml/menu_cnn/runs/mnv3_k71/`: `best.pt`, `menu_cnn.onnx`, `menu_cnn.labels.json`(threshold 0.45), `test_report.json`, `threshold_table.json`, `kentech_test_per_class.csv`, `kentech_test_confusion.csv` | ❌ (`runs/` 제외) |
| 학습 데이터 | 학습 PC의 `ml/data/raw/menu_cls_256/menu_cls/` (`labels.json` 71개, 옛 67개는 `labels_67.json`, `aihub/`, `kentech/`) | ❌ |
| Supabase | 프로젝트 `AI_project` (heeseon28 개인 조직, Tokyo, 무료), `https://oqydjkdnkattwkfrwnsa.supabase.co`. 키는 Vercel 환경변수와 각자 `web/.env.local`에만 둔다 | ❌ |
| 메뉴 청문회 | `web/lib/hearing/`(규칙·검증·외부 호출·기본 대사), `web/app/api/hearings/`, 화면 `web/app/hearing/`(예시) · `web/app/log/[id]/hearing/`(본인 기록), DB `web/supabase/migrations/0003_hearing.sql` + `seed/menu_roles.sql` | ✅ |
| 1·2단계 가중치 | 학습 PC의 `runs/mnv3/stage2.pt`(67클래스), `runs/resnet18/stage2.pt` | ❌ |

**AI Hub·인스타 원본과 잘린 학식 이미지는 절대 Git·사이트·공개물에 올리지 않는다.** 학습·평가 전용이다.

## 4. 다시 돌리는 법 (라벨이 바뀌었을 때, 3단계만)
```bash
cd ml/menu_cnn
P=../.venv/Scripts/python; D=../data/raw/menu_cls_256/menu_cls
export PYTHONIOENCODING=utf-8
# 잘린 학식 영역 교체: README "3단계만" 블록 (prepare_dataset.py kentech → pack --domain kentech → 학습 PC에서 unzip)
$P train.py train --data $D --run runs/mnv3_k71 --resume runs/mnv3/stage2.pt --workers 8   # 1분 안쪽
$P train.py test --data $D --ckpt runs/mnv3_k71/best.pt --workers 8
$P train.py threshold --data $D --ckpt runs/mnv3_k71/best.pt                               # τ 표 → 규칙대로 τ 선택
$P train.py export --data $D --ckpt runs/mnv3_k71/best.pt --out runs/mnv3_k71/menu_cnn.onnx --threshold 0.85
```
- `--resume`은 체크포인트보다 클래스가 많으면 기존 행을 이어 쓰고 새 행만 새로 시작한다.
- 모델 선택은 **학식 val**로만 한다(test는 최종 보고용).
- 다시 내보낸 뒤에는 식단표 설정도 다시 잰다(맥, 사진 필요): `../.venv/bin/python prior_eval.py --photos ../data/kentech_photos/instagram_screenshots/food_only_500` → 고른 α·τ·TTA를 `web/public/models/menu_cnn.labels.json`의 `menu_prior`에 넣는다. 그다음 `--other`로 클래스 밖 박스를 넣어 두 τ(`threshold`, `menu_prior.threshold`)를 다시 고른다. `export`는 이 칸을 쓰지 않는다. 빠지면 웹은 식단표 없이 동작한다.

## 5. 다음 할 일 (우선순위)
1. **새 4클래스 val·test 라벨 사람 검수** → 바뀌면 §4로 재학습하고 `PLAN.md` 숫자를 갱신한다.
2. **클래스 목록은 71개로 동기화돼 있다** (`f92dea8`): `menu_classes.csv` 71행, `menus_seed.csv` 72개(71 + 쌀밥), PRD·MODEL_SPEC(+EN) 71클래스, MODEL_SPEC §5에 τ 0.45. 클래스를 또 바꾸면 이 파일들을 같이 고친다.
3. **Task 3 웹 연동** — ✅ 완료(아래 확인 결과). Supabase도 연결돼 후보 칩으로 메뉴를 고를 수 있다. 남은 것은 `predictions` 기록:
   - `runs/mnv3_k71/menu_cnn.onnx` + `menu_cnn.labels.json`을 `web/public/models/`에 둔다.
   - `web/lib/cnn.ts`를 만든다: `lib/tray.ts` cropRegion → MODEL_SPEC §6.1 정규화 → `session.run` → softmax top-3.
   - top-1 확률 ≥ `threshold`면 기본 선택, 미만이면 "확인 필요"를 띄운다. "AI 모델 연결 전" 라벨을 제거하고, 로딩이 실패하면 수동 선택을 유지한다.
   - 같은 사진에서 Python과 같은 top-1이 나오는지 확인한다.
   - 확인 결과(맥, Chrome): JS 정규화와 Python 전처리 최대 오차 4.8e-7. 학식 val 430칸을 JS 경로로 돌려 top-1 83.5%·top-3 91.6%, τ 0.45에서 Coverage 80%·Precision 95.6%. 같은 사진·같은 영역에서 브라우저와 Python 모두 top-1 고등어구이 58%로 일치.
   - 클래스 → 메뉴 연결은 `menus.model_class_id`다. Supabase 환경변수가 없으면 메뉴 목록이 비어 후보는 표시만 된다.
   - 배포 전에 `menu_classes.csv`·`labels.json`·DB의 인덱스와 클래스가 같은지 전수 대조한다(MODEL_SPEC §6.3).
4. **Task 3 DB·로직**:
   - ✅ Supabase 생성(2026-11-30), `0001_init.sql` 실행, 메뉴 72개 입력, Vercel 환경변수 설정. 배포 사이트에서 메뉴 72개 로드 확인.
   - 로그인은 이메일+비밀번호로 바꿈(2026-12-02). 매직링크는 Supabase 기본 메일 서버가 팀원에게만, 시간당 2통만 보내 친구가 `email rate limit exceeded`로 막혔음. Authentication → Sign In / Providers → Email의 **Confirm email을 꺼야** 가입 즉시 로그인됨.
   - 저장한 기록은 홈 목록의 "수정"(`/log/[id]`)에서 끼니·메뉴·양을 고치거나 지울 수 있음.
   - ✅ "기타 · 직접 입력"(2026-12-02): `0002_foods.sql` 실행, `foods`에 `ml/data/foods_seed.csv` 19,738행 임포트, `supabase/seed/frequent_menus.sql`로 자주 나오는 클래스 밖 음식 22개를 menus에 등록(총 94개). 0002는 다시 돌리지 않음.
   - 확인 전: 배포 사이트에서 가입·로그인, 기록 저장·수정.
   - 관리자 지정: 로그인 후 SQL Editor에서 `update profiles set role = 'admin' where id = (select id from auth.users where email = '<이메일>');`
   - 아직 안 함: PRD 7절과의 차이(`model_classes`, `model_class_menu_map`, predictions 필드). 지금은 `menus.model_class_id` 1:1이다.
   - `lib/nutrition.ts`·`recommend.ts`를 PRD §3.1(KDRI 기본값, 나트륨 제외 점수)로 교체한다.
5. **추가 데이터**: 팀원 폰으로 찍은 학식 사진(최종 test용), 표본이 적은 반찬 사진.
5a. **자동 칸 제안** (`feature/segmentation`, 2026-12-02): 사진을 올리면 `web/lib/propose.ts`가 칸을 먼저 그린다.
   - 학습 없는 규칙 기반 (긴 변 384로 받아 질감은 그 해상도, 나머지는 192에서):
     1. 식판 윗면 찾기: 넓고 매끈한 색 후보 중 사진 가장자리에 닿았거나 칸 사이를 그물처럼 지나 사진의 40% 이상에 걸친 덩어리에서 시작해, 매끈하고 색이 서서히 변하는 곳으로 번져 나간다. 칸 안에 갇힌 같은 색(흰 밥)은 식판이 아니다.
     2. 식판 윗면이 아닌 곳 = 음식 후보. 닫기 뒤에도 식판 윗면은 경계로 남겨 칸끼리 붙지 않게 한다. 작은 구멍은 메운다.
     3. 음식 후보를 색 묶음(k-평균)으로 나눠 같은 색끼리만 덩어리로 잇는다 → 맞닿은 다른 색 반찬이 나뉜다.
     4. 덩어리 거르기: 엉성한 것(채움률 < 0.2, 테두리를 따라 이어진 줄기) 버림. 식판과 같은 색조이면 밥 후보: 식판보다 훨씬 어두우면(빈 칸·그늘) 버리고, 밝은 쪽 가장 큰 조각이 꽉 차 있고 길쭉하지 않을 때만 남긴다(테두리 그물·수저 칸 제외).
     5. 많이 겹치는 박스는 합친다. 못 찾으면 `TEMPLATE`(학식 라벨에서 자주 나온 6칸 배치).
   - 확인한 실사진은 아직 1장(흰 배경 위 스테인리스 식판, 반찬 4·밥·국): 줄이는 방식 4가지·뒤집기·회전에서 6칸 모두 맞음. 틀리는 사진은 `findFoodBoxes(px, opts, debug)`의 `debug`로 단계별 영상(std·bg·mask·colors)을 뽑아 원인을 본다.
   - **기준값은 학식 val로 골랐다 (2026-12-02).** val 93장 675칸에서 좌표 하강으로 `DEFAULT_PROPOSE`를 정했다. 합성 테스트(흰 밥, 그림자)를 깨는 값은 뺐다. IoU≥0.5 기준이다.

     | 사진 | 재현율 (전 → 후) | 정밀도 (전 → 후) | 비교: 고정 6칸 재현율 |
     |---|---|---|---|
     | 학식 val | 44.7% → 69.5% | 68.5% → 71.9% | 46.4% |
     | 학식 test (1회) | 39.8% → 58.7% | 61.9% → 60.3% | 41.3% |
     | 학교 급식 57장 | 30.6% → 53.6% | 51.1% → 57.6% | 22.0% |

     - 학교 급식 사진은 일부 반찬 라벨이 빠져 있어 정밀도가 낮게 나온다.
     - Mac에서 사진 1장당 약 35ms 걸린다.
     - 다시 잴 때는 `/dev/propose`(개발 서버)를 쓰거나, 사진을 긴 변 384로 줄여 `proposeBoxes`를 node에서 직접 돌린다.
5b. **음식 검출 모델** (2026-12-03): 이제 기본은 학습한 검출기고, 규칙 기반(5a)은 검출기가 안 될 때만 쓴다.
   - 구조: `ml/detector/train_det.py`. SSDLite320-MobileNetV3을 COCO 사전학습에서 "음식" 한 클래스로 미세조정했다.
     - 메뉴 이름은 기존 71클래스 CNN이 그대로 맡는다.
     - 모델 파일: `web/public/models/food_det.onnx`(8.8MB), `food_det.json`(앵커, 점수 기준 0.5, NMS 0.55).
   - 웹: `web/lib/detect.ts`의 `findFoodRegions`가 처리한다.
     - 모델은 앵커별 보정값과 확률만 낸다. 상자 복원과 NMS는 JS에서 한다.
     - torchvision 결과와 테스트 사진 5장에서 좌표가 같았다.
     - 모델이 실패하거나 아무것도 못 찾으면 `proposeBoxes`를 쓴다.
     - `/log/new`에 들어오면 모델을 미리 받는다.
   - 학습 사진: 박스가 빠짐없는 val 93장만 썼다.
     - train은 메뉴 클래스 음식만 박스가 있어서(사진당 3.8칸, val은 7.3칸) 아직 안 썼다.
     - 설정은 val 날짜 묶음 4분할 교차검증으로 골랐다(재현율 87.7%, 정밀도 87.7%).
   - 학식 test 결과 (1회, IoU≥0.5):

     | | 재현율 | 정밀도 | 밝기 −15%일 때 박스 수 바뀐 사진 | JPEG 75일 때 |
     |---|---|---|---|---|
     | 검출기 | **87.2%** | **85.8%** | 14/94 | 28/94 |
     | 규칙 기반 | 58.7% | 60.3% | val에서 45/93 | val에서 45/93 |

     - 검출기는 밝기·JPEG 조건에서도 재현율 86.8~86.9%를 유지했다.
     - Mac(MPS)에서 사진 1장당 25ms 걸렸다.
   - 남은 일:
     - train 빠진 박스 채우기: `label_tool.py --split train`으로 검수한 뒤 train+val로 다시 학습한다. 학습 설정은 바꾸지 않고 test로 1회 확인한다.
     - 폰 실기기 추론 시간 재기.
     - 우유팩 같은 포장재를 잡는 경우가 아직 있다.
5c. **메뉴 청문회** (2026-12-03, 기획 `PRD_MENU_HEARING.md`):
   - 흐름: `/log/[id]` → "청문회" → `/log/[id]/hearing`. 로그인 없이는 `/hearing`에서 예시 식사로 본다(저장 안 함).
   - 역할 분담: 증인(먹은 메뉴·같은 끼니 안 먹은 메뉴·보완 후보), 열량·영양 사실, 판결 선택지는 `lib/hearing/rules.ts`가 계산한다. LLM은 `text / fact / menu` 조각으로 말풍선만 쓰고, `schema.ts`가 숫자·단위·메뉴명이 text에 들어갔거나 허용 안 된 fact를 인용하면 거절한다 → `fallback.ts` 기본 대사. 화면에 `AI 생성 / 기본 대사`를 구분해 표시한다.
   - 업체에 보내는 것: 날짜·끼니, 증인 역할과 메뉴 참조, 계산된 사실(`facts`), 메뉴 이름, 변론 사유와 "기타" 자유 입력(80자). 사진·계정·이메일·이력은 보내지 않는다. "먹기 어려움"(알레르기 등)은 내용 대신 "이 메뉴는 선택하기 어려웠음"만 보낸다(`provider.ts` `verdictMessages`). 자유 입력 원문은 DB에 저장하지 않는다.
   - 라우트: `POST /api/hearings`(회차 + 증언), `POST /api/hearings/[id]/defense`(재반박 + 판결), `GET /api/hearings/[id]`, `POST /api/hearings/demo`(예시).
   - 한도: 사용자당 하루 5회차, 회차당 외부 호출 최대 4회(DB check, 정상 경로는 증언 1 + 판결 1, "바로 판결"은 0), 호출 12초 제한·자동 재시도 없음. 예시 라우트는 IP당 하루 10회인데 서버 메모리에만 세서 인스턴스가 바뀌면 초기화된다(shortcut).
   - 환경변수 (Vercel Production, 바꾸면 Redeploy):

     | 이름 | 값 |
     |---|---|
     | `HEARING_AI_PROVIDER` | `openai-compatible` (지금 유일한 어댑터) |
     | `HEARING_AI_BASE_URL` | `https://api.groq.com/openai/v1` |
     | `HEARING_AI_MODEL` | `openai/gpt-oss-120b` |
     | `HEARING_AI_API_KEY` | Groq 키 (비밀값, Vercel에만. Git·`.env.example`에 넣지 않음) |
     | `HEARING_AI_REASONING_EFFORT` | `low` (추론 모델일 때만. 안 받는 모델이면 빼기) |

     넷 중 하나라도 비면 외부 호출 없이 기본 대사로만 동작한다.
   - Supabase: SQL Editor에서 `web/supabase/migrations/0003_hearing.sql` → `web/supabase/seed/menu_roles.sql` 순서로 한 번씩 실행한다. 메뉴 역할(`hearing_role`/`hearing_relation`)은 **Claude가 단 초안**이라 관리자가 `/admin/menu`의 "청문회 역할"에서 검수한다. `unknown` 메뉴는 열량 비교에서 빠진다.
   - 확인 결과(배포 사이트): AI 대사 8/8개 검증 통과, 호출당 1.2~2.6초. Groq 무료 요금제는 빠르게 연달아 부르면 `rate_limited`(429)를 돌려줘 기본 대사로 넘어간다. 넘어간 이유는 Vercel 로그 `hearing fallback <코드>`와 `menu_hearings.error_code`에 남는다.
   - 남은 일: 30일 지난 회차 자동 삭제(`expires_at`만 있고 지우는 작업 없음), PRD 10.2 고정 20사례 평가, 팀 외 사용자 설문.
6. **Task 4**: 팀 외 5명 실사용, 폰 2종 추론 시간, 사용자 수정률, 최종 보고서.
   - 수정률은 `predictions`로 잰다. 저장할 때 칸마다 CNN top-1(메뉴, 확률, `model_version`)이 같이 들어간다. 기록을 나중에 고쳐도 같은 행을 비교하므로 고친 것까지 센다. SQL Editor에서 실행한다:
     ```sql
     select p.model_version,
            count(*) as 칸,
            avg((i.menu_id is distinct from p.predicted_menu_id)::int) as 수정률,
            avg((i.menu_id is distinct from p.predicted_menu_id)::int) filter (where p.confidence >= 0.85) as 자동선택_수정률
     from predictions p join meal_items i on i.id = p.meal_item_id
     group by 1 order by 1;
     ```
     - `predicted_menu_id`가 null이면 모델 클래스에 연결된 메뉴가 없는 경우다. 무엇을 골라도 수정으로 센다.
     - 0.85는 식단표가 없을 때의 τ다. 식단표가 있으면 τ가 0.95라서 대략적인 값이다.

## 6. 함정
- **Windows**:
  - 경로에 공백·한글이 있으니 셸 변수는 따옴표로 감싼다.
  - 파일 I/O는 `encoding="utf-8"`을 쓰고, 콘솔은 `PYTHONIOENCODING=utf-8`로 띄운다(`python -I`는 이 변수를 무시한다 → `-X utf8`).
  - 심볼릭 링크 대신 하드링크를 쓴다(자동 처리됨).
- 71개 `labels.json` 상태에서 옛 67클래스 체크포인트로 `test`·`export`를 하면 크기 불일치 에러가 난다 → 결과 폴더를 분리한다(`runs/mnv3_k71`).
- label smoothing 0.1이라 softmax 최댓값이 0.9 근처에 몰린다. τ를 0.9 이상으로 두면 거의 다 "확인 필요"가 된다.
- ONNX export는 legacy exporter(`dynamo=False`)라 DeprecationWarning이 뜬다(동작은 정상). torch를 올리면 다시 확인한다.
- Next 16:
  - `cacheComponents`가 켜져 있다 → 시간 의존 렌더는 `await connection()` + Suspense로 감싼다.
  - 미들웨어 파일은 `proxy.ts`다.
  - ORT wasm은 jsdelivr `onnxruntime-web@1.31.1`에서 받는다.
  - 사이트는 Supabase 환경변수 없이도 동작해야 한다.
- Vercel 함수 지역은 `web/vercel.json`의 `hnd1`(도쿄)이다. Supabase(Tokyo) 옆에 둬서 DB 왕복을 줄였다. 바꾸지 않는다.
- 메뉴 청문회 `http_404`가 나면 모델 ID부터 본다. Groq가 2026-08 `llama-3.3-70b`를 내려서 404가 났고, 지금은 `openai/gpt-oss-120b`다. 바꿀 때는 Groq 콘솔의 모델 목록에서 확인한다.
- `main`에 push하면 Vercel이 자동 배포된다. 환경변수를 바꾼 뒤에는 Deployments → ⋯ → Redeploy를 해야 반영된다.
- Supabase:
  - `0001_init.sql`·`0002_foods.sql`은 이미 실행됐다. 다시 돌리면 "already exists"로 실패한다. 스키마 변경은 새 번호 파일로 한다(다음은 `0004_…sql`). `0003_hearing.sql`도 한 번만 실행한다.
  - 같은 조직의 `heeseon28's Project`는 다른 앱(숫자 인식으로 보임)의 DB다. `predictions`·`is_admin()`이 겹치니 쓰지 않는다.
