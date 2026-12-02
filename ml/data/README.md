# 데이터 준비

| 파일 | 역할 |
|---|---|
| `menu_classes.csv` | **클래스 목록의 유일한 원본.** class_id, 메뉴명, AI Hub 폴더명, 영양 DB 이름 덮어쓰기, 1인분 g 덮어쓰기 |
| `fetch_nutrition.py` | 식약처 음식 영양성분 DB(공공데이터포털 15100070) → `raw/food_nutrition.csv` |
| `build_menu_seed.py` | 메뉴별 1인분 영양 → `menus_seed.csv` (Supabase `menus` 임포트용), `menus_seed_sources.csv` (근거) |
| `build_food_seed.py` | 식약처 음식 DB 전체를 1인분 값으로 → `foods_seed.csv` (Supabase `foods` 임포트용, 웹의 "기타 · 직접 입력" 검색). 출처: 식품의약품안전처, 공공데이터포털 15100070 |
| `prepare_dataset.py` | AI Hub ZIP에서 AI Hub 클래스(67개)만 풀기, AI Hub → `menu_cls/aihub/{train,val,test}`, 학식 사진 → `menu_cls/kentech/{train,val,test}`, Colab용 ZIP 묶기 |
| `label_tool.py` + `label_tool.html` | 학식 사진 라벨링 (로컬 웹페이지). 음식마다 네모 + 클래스 → `kentech_labels.csv` |
| `kentech_labels.csv` | 학식 사진 라벨 `file,group,x,y,w,h,menu` (좌표는 0~1 비율, group이 같은 사진은 같은 분할) |
| `kentech_other_boxes.csv` | 위 라벨에서 빠졌던 음식 박스(같은 열, val·test 전체, 531개). `menu`가 클래스면 라벨 누락, 아니면 클래스 밖 음식 이름(볶음·무침·쌀밥 등, 모르면 기타). τ 재보정(`prior_eval.py --other`)과 검출기·"기타" 클래스 학습용. 식판 사진이 아니라 검출기에서 뺄 사진: 0008 0011 0021 0022 0035 0047 0057 0082 0083 0098 0109 0110 0111 0220 0253 0306 0308 0335 0344 0394 0395 0396 0421 0424 |
| `test_prepare_dataset.py` | 가짜 이미지로 `prepare_dataset.py` 자체 점검 |

```bash
pip install -r ../requirements.txt
python fetch_nutrition.py          # 1분
python build_menu_seed.py
python test_prepare_dataset.py     # ok가 나와야 함
python prepare_dataset.py aihub-extract --zip ~/Downloads/한국\ 음식\ 이미지/kfood.zip   # 67개 클래스 67,086장 → raw/aihub (10분)
python prepare_dataset.py aihub --src raw/aihub                  # 80/10/10 분할 (심볼릭 링크, 권한 없는 Windows는 하드링크)

# 학식 사진 라벨링 → 영역 이미지
python label_tool.py --photos kentech_photos/instagram_screenshots/food_only_500   # http://127.0.0.1:8765
python prepare_dataset.py kentech --photos kentech_photos/instagram_screenshots/food_only_500 --labels kentech_labels.csv

python prepare_dataset.py pack                                   # Colab 업로드용 menu_cls_256.zip (학습은 ../menu_cnn/README.md)
```

## 학식 사진 라벨링 나눠 하기 (4명 × 125장)

1. 팀 드라이브에서 `kentech_photos_500.zip`을 받아 `ml/data/kentech_photos/instagram_screenshots/`에 푼다 (`food_only_500/photos/`가 생기면 됨). **사진은 팀 밖·Git에 올리지 않는다.**
2. 자기 번호(1~4)로 실행 → 브라우저에서 http://127.0.0.1:8765
   ```bash
   python label_tool.py --photos kentech_photos/instagram_screenshots/food_only_500 --part 2/4 --labels labels_2.csv
   ```
3. 사진마다: 음식 하나에 네모 하나 → 클래스 고르기(캡션에서 찾은 후보는 숫자키 1~9) → Enter로 저장·다음.
   - 네모는 그 음식만 꽉 차게. 식판 칸 테두리·옆 음식은 조금 들어가도 된다.
   - `menu_classes.csv`에 없는 음식(쌀밥, 음료 등)은 그리지 않는다. 쓸 음식이 없으면 네모 없이 Enter(검토 완료).
   - 캡션은 그날 전체 메뉴라 사진에 없는 메뉴도 있다. **사진에 보이는 것만** 고른다.
   - 저장할 때마다 CSV에 바로 쓰여서 중간에 꺼도 이어서 할 수 있다.
4. 끝나면 `labels_<번호>.csv`를 커밋한다 (좌표·메뉴명만 있어서 Git에 올려도 됨).
5. 모델 담당이 합쳐서 자른다 (같은 사진이 두 파일에 있으면 멈춘다):
   ```bash
   python prepare_dataset.py kentech --photos kentech_photos/instagram_screenshots/food_only_500 --labels labels_1.csv labels_2.csv labels_3.csv labels_4.csv
   ```

## AI 라벨 검수 (val·test만, 4명 × 약 50장)

`kentech_labels.csv`는 AI가 붙인 초안이다(사람 확인 0장). 평가에 쓰는 val·test 사진만 사람이 확인한다.

1. 사진과 라벨이 있는 한 명이 서버를 띄운다. 팀원은 사진·코드 없이 브라우저로만 접속한다.
   ```bash
   python label_tool.py --photos kentech_photos/instagram_screenshots/food_only_500 --split val,test --host 0.0.0.0
   ```
   출력된 `1번~4번` 주소를 각자에게 보낸다 (같은 와이파이, 주소에 접속 토큰이 있으니 팀 밖 공유 금지). 저장은 띄운 사람의 `kentech_labels.csv`에 바로 모인다.
   - 맥이 "들어오는 연결 허용?"을 물으면 허용. 잠자기 방지: 다른 터미널에서 `caffeinate -d`.
   - 학교 와이파이에서 접속이 안 되면(기기 간 연결 차단) 핫스팟 하나에 모두 연결한다.
2. 혼자 할 때는 `--host` 없이 `--part 2/4`를 붙여 실행 → http://127.0.0.1:8765
3. 사진마다 확인하고 Enter(저장·다음). 고칠 게 없어도 Enter.
   - 메뉴가 틀린 네모 → 고치기. 비슷한 음식으로 끼워 맞춘 것(유린기→양념치킨 등)이 확실하지 않으면 **지운다**.
   - 흰쌀밥에 붙은 `잡곡밥` → 지운다 (쌀밥은 모델 클래스가 아님). 잡곡이 보일 때만 남긴다.
   - 모델 클래스 음식인데 네모가 없으면 → 그린다.
   - 네모가 옆 음식을 많이 먹었거나 너무 작으면 → 크기 조절 또는 삭제.
   - 진행 위치는 화면 위 `N / 50`으로 본다 (모든 사진이 이미 라벨돼 있어 "다음 미완료"는 안 먹힌다).
4. 끝나면 서버를 띄운 사람이 `kentech_labels.csv`를 커밋·푸시 (각자 따로 했으면 각자 커밋 — 서로 다른 사진의 줄만 바뀌어 git이 합친다).
5. 모델 담당이 `prepare_dataset.py kentech --labels kentech_labels.csv`를 다시 돌린다 (예전 crop은 지우고 새로 만든다).

메뉴를 추가하려면 `menu_classes.csv`에 한 줄 넣고(class_id는 이어서) 위 스크립트를 다시 돌린다.
