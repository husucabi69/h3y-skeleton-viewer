# H3Y 전신 골격 242 — 스튜디오 뷰어

`husucabi69/h3y-anatomy-studio`와 별개로 운영하는 **검수 전용 독립 웹 뷰어**입니다.
H3Y ANATOMY STUDIO 3.0.0 (Loop 세분화 UHD) 패키지의 원본 GLB를 브라우저에서 그대로 서빙합니다.

- 개별 뼈 **242개** (`assets/bones/<부위>/<slug>.glb`)
- 임상 모듈 **71개** (`assets/modules/`)
- 부위별 묶음 **13개** (`assets/regions/`)
- 전신 경량 마스터 **1개** (`assets/master/h3y-full-skeleton-bone-master.glb`)
- 매니페스트: `assets/index.json` (한국어·영문 명칭, 부위, 삼각형 수, 파일 크기, bbox)

## 근육 레이어 통합 준비 (P0 v1.3)

- 기존 336개 GLB는 그대로 보존. 새 GLB는 `assets/muscles/` 아래에 추가만 한다.
- `assets/index.json`의 `muscles`는 배열이며 현재 두장근 양측 P0 v1.3 1건이다. 원본 GLB와 셰이더·2K 텍스처 7장을 추가했으며 임상 승인은 보류한다.
- 항목 필수 키: `slug`, `ko`, `side` (R/L/C/B), `url`, `tris`, `bytes`, `anchors` (원본에 대응하는 origin/insertion 배열), `contentHash` (실제 GLB의 SHA-256). 혼합 GLB라면 `meshNames`로 정확한 근육/건 메쉬 이름을 명시할 수 있다. `shader`는 별도 공급자 이름(선택).
- 뼈/모듈/부위/전신 항목의 `muscle: ["<등록 slug>"]`가 오버레이를 지정한다. 좌표계 H3Y-FULLSKEL-FRAME-v1 유지; 근육을 개별 원점으로 이동하지 않는다. 항목 변경 시 이전 로드와 믹서 정리.
- `h3y-muscle-shader.js`가 근육·건을 분리하며, 혼합 GLB의 골격 참조 메쉬는 숨긴다. 기존 디스크·인대 재질 모드는 유지하고 피질골 적용은 골격 레이어로 제한한다.
- 공급자 `H3YMuscleLayer.register(name, {prepare(args) {...}})`는 `{THREE,gltf,meshes,item,renderer,quality}`를 받으며 `{update(dt),setQuality(level),dispose()}` API를 반환한다. 원본 FIBER/COLOR/부착 가중치·스킨·모프는 보존한다. 공급자 미지정 시 정적 PBR 재질, 지정했지만 미등록이면 오류 표시. 원본 animation clip이 있을 때만 AnimationMixer로 재생하며, 실제 P0 가중치 수축 알고리즘은 후속 공급자 통합에서 연결한다.
- 모든 기존 GLB는 Git blob SHA-1(접두사 git-)으로, 신규 근육은 SHA-256으로 URL 캐시 키를 부여한다. `node scripts/verify-manifest.mjs`는 필수 키, 참조, 실제 해시, 로컬 HTTP 200을 검사한다. `H3Y_VERIFY_BASE_URL` 지정 시 배포 주소 HTTP만 검사한다(파일 해시 독립 검증은 로컬 checkout 사용). GitHub Actions에서 실행.
- 검수: `node --test scripts/muscle-layer.test.mjs`. 정지/조작 DPR 상한과 고밀도 감축 정책은 v4.2 유지.

## 뷰어 기능

- **모드 전환**: 개별 뼈 242 / 임상 모듈 71 / 부위별 13 / 전신
- **부위 필터 + 검색**(한글·영문·slug·FMA)
- 뼈를 고르면 그 뼈만 단독 로드 → `Box3` 기반 자동 정중앙 프레이밍
- **◀ 이전 / 다음 ▶**, 전체 목록 시트
- **정면 · 측면 · 후면 · 위(상면)** 원터치 시점, **질감 끔 · 0.5 · 1.0**
- 한 손가락 회전(관성) · 두 손가락 핀치 확대 + 동시 이동 · 두 번 탭 줌
- **다크 스튜디오 / 화이트 스튜디오** 전환 (우측 상단)
- 화면에 한글 이름 · 영문 slug · 삼각형 수 · 파일 크기 표시

## v4.2 (2026-11-28)

- **4K 무손실 피질골 텍스처**: `assets/tex/bone_albedo_4k.webp` · `bone_normal_4k.webp` ·
  `bone_roughness_4k.webp` — 4096×4096 WebP **lossless**(quality 100), 3장 합계 **14.6 MB**
  (알베도 7.03 · 노멀 4.33 · 거칠기 3.21 MB). 1024 원본을 4096 으로 올린 저주파 위에
  4096 고유의 골원 결·다공질(기공 10,400개, 0.08~0.24 mm)과 0.5 mm 최미세 옥타브를 새로 얹었다.
  생성 스크립트: `work/fullskeleton/make_tex_4096.py`(단계별 실행: detail/albedo/roughness/normal).
  - 무손실 검증: 저장된 WebP 를 디코드한 픽셀이 재계산 결과와 **완전 일치**(maxdiff 0).
  - 폴백: 4K WebP 를 못 읽는 브라우저는 v4 2048 JPG 3장으로 자동 전환.
- **실시간 그림자**: 키라이트 1개, 2048(고밀도 모델 1024) PCFSoft. 모델 바운딩 스피어에
  맞춰 그림자 카메라를 매번 재-fit(초점(focus) 모델은 실제 해부 좌표에 있으므로 중심을 따라감).
  `bias -0.0004`, `normalBias = clamp(r×0.012, 0.0005, 0.02)`. 뼈·디스크·인대 모두
  `castShadow/receiveShadow = true`.
  - **전신(242) 모드에서는 자동 OFF** — 하단 버튼이 `그림자 자동 OFF` 로 바뀐다.
  - 개별 뼈·임상 모듈·부위별에서는 ON. 하단 `그림자 ON/OFF` 토글, 선택은 localStorage 기억.
- **정지 시 DPR 3.0**: 조작 중 `min(devicePixelRatio, 2.0)`, 손을 멈추고 150 ms 뒤
  `min(devicePixelRatio, 3.0)`. 고밀도 모델은 한 단계 낮춤(45만↑ 2.5 / 90만↑ 2.0).

## 스튜디오 테마

| | 다크 (기본) | 화이트 |
|---|---|---|
| 배경 | `#07090d` ~ `#161b24` | `#f4f6f9` ~ `#ffffff` |
| 키라이트 | `0xfff1dc` 1.15 | `0xffffff` 0.92 |
| 림라이트 | `0xffd9a8` 0.55 | `0xfff6ea` 0.20 |
| 필라이트 | `0xd4deee` 0.35 | `0xeef3ff` 0.55 |

## 피질골 셰이더 (`h3y-bone-shader.js`)

이 파일은 뷰어 전용 오버라이드입니다(원본 패키지 파일은 무수정).

- 저주파·중주파 얼룩과 굵은 균열망을 제거하고, 1,450/620 스케일의 **미세 다공질·골결**만 남김
- 색: 하이라이트 `#dfd0b4` · 중간톤 `#b59a72` · 틈새 AO `#2e2114`
- roughness **0.38~0.50** (매끈한 치밀골 반광) + 프레넬 림(서브서피스 느낌)
- 봉합선·오목한 틈은 GLB에 구워진 COLOR_0(B 채널, cavity)로만 표현
- `질감 끔/0.5/1.0` = 셰이더 `uQuality` 단계

## 딥링크

`#b=<slug>` (개별 뼈), `#m=<module>` (임상 모듈), `#r=<region>` (부위), `#all` (전신)
예: `index.html#b=femur_R`

## 라이선스 / 출처

BodyParts3D, © The Database Center for Life Science (DBCLS), licensed under CC BY 4.0.
Adaptation for H3Y Anatomy Studio, full-skeleton 3.0.0 (welded, Loop-subdivided, re-normalled, re-framed, occlusion-baked).
three.js r147 — MIT.

## P0 v1.3 검수판

- 머리·목 모듈: `index.html#m=head_neck`. 기존 하악골·치아 포함 57개 골격 유지. 원본 P0 내 골격 8개는 중복 렌더링에서 제외한다.
- 원본 GLB SHA-256: 179477d520cfb65c85072b67e44e2dbeb772f94c02ca5e5ad1b9c55347a6675c. 기시 8개·정지 2개 anchor 및 footprint 원본을 보존한다. 수축 슬라이더는 공급자 셰이더의 uAmount(색/거칠기)만 조정한다. 실제 정점 변형용 weight, skin, morph, animation clip이 원본 GLB에 없어 기하학적 수축을 구현했다고 주장하지 않는다. FIBER.w는 근건이행부 정보로 유지한다.
- CC BY 4.0 골격 출처 고지 유지. P0 v1.3 임상 검수 전.
