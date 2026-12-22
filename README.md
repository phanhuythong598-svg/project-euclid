# Euclid — Giải tam giác

A static, single-page triangle solver with step-by-step solutions and an interactive Three.js model.
No backend, no database, no login, no AI. Vietnamese UI.

## Hướng dẫn sử dụng (cho người dùng)

1. Chọn **Loại tam giác** (mặc định *Bất kỳ* — không giả định gì thêm). Chọn *Vuông* / *Cân* kèm đỉnh nếu đề bài nói rõ.
2. Nhập ít nhất 3 dữ kiện, trong đó có ít nhất 1 cạnh. Cạnh **a** đối diện góc **A**, b đối diện B, c đối diện C.
   Dùng dấu phẩy hoặc dấu chấm cho số thập phân (`3,5` hoặc `3.5`). Góc nhập bằng độ (`36,87`) hoặc độ–phút–giây (`36°52'12''`).
3. Bấm **Tính toán** (hoặc Enter). Nếu bài toán có hai nghiệm (trường hợp SSA), chọn *Nghiệm 1 / Nghiệm 2*.
4. **Xem lời giải** để xem công thức và từng bước; **Sao chép** để lấy kết quả dạng văn bản.
5. Mô hình: kéo để xoay, cuộn/chụm hai ngón để phóng to, chuột phải/hai ngón để di chuyển; nút 2D/3D, đường cao, lưới, toàn màn hình.

## Mathematical engine (`src/math/`)

- `triangle.js` — solver. Cases SSS, SAS, ASA, AAS, SSA (both solutions), plus right / isosceles / equilateral
  constraints **only when the user selects them**. Redundant data is cross-checked (0.1 % for sides, 0.01° for angles);
  contradictions and insufficient data are reported, never filled in.
- Numerically stable formulas: Kahan's Heron, `atan2`-based angles, cancellation-free law of cosines
  (`x² = (y−z)² + 4yz·sin²(X/2)`, `y² + z² − x² = z² + (y−x)(y+x)`), direct SAS angles
  `B = atan2(b·sin A, (c−b) + 2b·sin²(A/2))`, sine of obtuse angles via the exact supplement.
- `verifySolution` re-checks every result independently: angle sum, law of cosines ×3, law of sines, three
  `½·x·y·sin` area formulas and Heron (Heron's tolerance scales with the triangle's condition number).
- `explain.js` — the step-by-step text; it shows the formulas the solver actually used.
- `parse.js` — decimal comma/dot and D°M′S″ input.

## Development

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests (Vitest): 52 tests incl. 2000 random + 1000 near-degenerate triangles
npm run build      # static site in dist/
node tests/e2e/run.mjs http://127.0.0.1:4173/ e2e-out   # UI checks in headless Edge/Chrome (npm run preview first)
```

The E2E script drives a Chromium-based browser over the DevTools Protocol with no extra dependencies:
every button, sample problems, two-solution switching, copy, fullscreen, 2D/3D, zoom/reset, invalid input,
desktop 1440×900 and mobile 390/320 px layouts, and console errors. It writes screenshots and `report.json`.

## Deployment

`dist/` is a plain static site with relative paths (`base: './'`); it runs from any static host or sub-path.
`.github/workflows/deploy.yml` tests, builds and publishes to **GitHub Pages** (free for public repositories)
on every push to `main`. One-time setup: repository *Settings → Pages → Source: GitHub Actions*.
