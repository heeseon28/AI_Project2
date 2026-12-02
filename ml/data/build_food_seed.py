"""식약처 음식 영양성분 DB 전체(약 2만 개)를 1인분 값으로 바꿔 Supabase `foods` 시드를 만든다.

웹의 "기타 · 직접 입력"이 이 표에서 음식을 찾는다. 모델 클래스가 없는 음식도 칼로리를 기록할 수 있게 하기 위해서다.
1인분 환산은 build_menu_seed.py와 같다: 기준량(100g 또는 100ml)당 값 × 식품중량 / 기준량.

입력: raw/food_nutrition.csv (fetch_nutrition.py로 받음)
출력: foods_seed.csv → Supabase Table Editor에서 `foods` 테이블로 CSV 임포트 (0002_foods.sql 실행 후)
"""
import csv
import re

from build_menu_seed import HERE, NUT, num, origin_rank


def unit(s: str) -> str:
    m = re.search(r"(g|ml)\s*$", s or "")
    return m.group(1) if m else "g"


def main():
    rows = list(csv.DictReader(open(HERE / "raw" / "food_nutrition.csv", encoding="utf-8")))
    out = []
    for r in rows:
        base = num(r["영양성분함량기준량"]) or 100
        serving = num(r["식품중량"]) or base
        scale = serving / base
        out.append({
            "code": r["식품코드"],
            "name": r["식품명"],
            "origin": r["식품기원명"],
            "serving": f"{serving:g}{unit(r['식품중량'] or r['영양성분함량기준량'])}",
            "rank": origin_rank(r["식품기원명"]),
            **{k: round(num(r[c]) * scale, 1) for k, c in NUT.items()},
        })
    with open(HERE / "foods_seed.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(out[0]))
        w.writeheader()
        w.writerows(out)

    # 자체 점검: 행 수 그대로, 코드 중복 없음, 막국수(산업체급식) 1인분 632.4ml × 83kcal/100ml ≈ 525kcal
    assert len(out) == len(rows) == len({o["code"] for o in out})
    mak = next(o for o in out if o["code"] == "D703-184000000-0001")
    assert abs(mak["kcal"] - 524.9) < 1, mak
    print(f"{len(out)}개 → foods_seed.csv, 1인분 0kcal {sum(o['kcal'] == 0 for o in out)}개")


if __name__ == "__main__":
    main()
