-- 메뉴 청문회용 메뉴 역할 **초안** (Claude 작성, 검수 전). 0003_hearing.sql 실행 뒤 SQL Editor에서 실행한다.
-- 검수: 틀린 역할은 /admin/menu 의 "청문회 역할"에서 고치거나 이 파일을 고쳐 다시 실행한다(여러 번 실행해도 같다).
-- 기준: staple 밥 / main 주찬·한 그릇 음식 / soup 국·찌개 / side 반찬 / drink 음료.
--       relation은 같은 코너에서 다른 메뉴를 대신하면 replace(주찬·한 그릇), 곁들이면 accompany(밥·국·반찬).
--       이름에 없는 메뉴(직접 입력으로 생긴 메뉴)는 unknown으로 남는다 → 청문회에서 열량 비교를 하지 않는다.
update menus m set hearing_role = r.role, hearing_relation = r.relation
from (values
  ('잡곡밥', 'staple', 'accompany'), ('쌀밥', 'staple', 'accompany'),
  ('김치볶음밥', 'main', 'replace'), ('비빔밥', 'main', 'replace'), ('새우볶음밥', 'main', 'replace'),
  ('미역국', 'soup', 'accompany'), ('콩나물국', 'soup', 'accompany'), ('북엇국', 'soup', 'accompany'),
  ('무국', 'soup', 'accompany'), ('계란국', 'soup', 'accompany'), ('육개장', 'soup', 'accompany'),
  ('시래기국', 'soup', 'accompany'), ('김치찌개', 'soup', 'accompany'), ('된장찌개', 'soup', 'accompany'),
  ('순두부찌개', 'soup', 'accompany'), ('동태찌개', 'soup', 'accompany'),
  ('떡국', 'main', 'replace'),
  ('제육볶음', 'main', 'replace'), ('불고기', 'main', 'replace'), ('닭갈비', 'main', 'replace'),
  ('닭볶음탕', 'main', 'replace'), ('찜닭', 'main', 'replace'), ('갈비찜', 'main', 'replace'),
  ('떡갈비', 'main', 'replace'), ('고등어구이', 'main', 'replace'), ('고등어조림', 'main', 'replace'),
  ('주꾸미볶음', 'main', 'replace'), ('김치찜', 'main', 'replace'), ('수육', 'main', 'replace'),
  ('양념치킨', 'main', 'replace'), ('후라이드치킨', 'main', 'replace'), ('돈까스', 'main', 'replace'),
  ('짜장면', 'main', 'replace'), ('짬뽕', 'main', 'replace'), ('칼국수', 'main', 'replace'),
  ('잔치국수', 'main', 'replace'), ('라면', 'main', 'replace'), ('쫄면', 'main', 'replace'),
  ('파스타', 'main', 'replace'),
  ('떡볶이', 'side', 'accompany'), ('만두', 'side', 'accompany'), ('잡채', 'side', 'accompany'),
  ('배추김치', 'side', 'accompany'), ('깍두기', 'side', 'accompany'), ('열무김치', 'side', 'accompany'),
  ('무생채', 'side', 'accompany'), ('콩나물무침', 'side', 'accompany'), ('시금치나물', 'side', 'accompany'),
  ('숙주나물', 'side', 'accompany'), ('고사리나물', 'side', 'accompany'), ('미역줄기볶음', 'side', 'accompany'),
  ('애호박볶음', 'side', 'accompany'), ('감자채볶음', 'side', 'accompany'), ('어묵볶음', 'side', 'accompany'),
  ('멸치볶음', 'side', 'accompany'), ('소시지볶음', 'side', 'accompany'), ('오징어채볶음', 'side', 'accompany'),
  ('진미채볶음', 'side', 'accompany'), ('계란말이', 'side', 'accompany'), ('계란후라이', 'side', 'accompany'),
  ('계란찜', 'side', 'accompany'), ('동그랑땡', 'side', 'accompany'), ('김치전', 'side', 'accompany'),
  ('감자조림', 'side', 'accompany'), ('두부조림', 'side', 'accompany'), ('메추리알장조림', 'side', 'accompany'),
  ('연근조림', 'side', 'accompany'), ('우엉조림', 'side', 'accompany'), ('콩자반', 'side', 'accompany'),
  ('도토리묵', 'side', 'accompany'), ('그린샐러드', 'side', 'accompany'), ('단무지·피클', 'side', 'accompany')
) as r(name, role, relation)
where m.name = r.name;
