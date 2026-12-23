# Euclid Studio — Giải tam giác

A static, single-page triangle solver with step-by-step solutions and an interactive Three.js model.
No backend, no database, no login, no AI. Vietnamese UI.

## Hướng dẫn sử dụng (cho người dùng)

1. Bấm **Nhập dữ kiện** (góc trên bên trái) để mở bảng nhập. Chọn loại tam giác (mặc định *Bất kỳ*, không giả định gì thêm).
   Chọn *Vuông* / *Cân* kèm đỉnh nếu đề bài nói rõ; góc cố định theo loại (90° hoặc 60°) được hiện sẵn và khóa lại.
2. Nhập ít nhất 3 dữ kiện, trong đó có ít nhất 1 cạnh. Mỗi hàng là một cặp cạnh và góc đối diện. Số thập phân dùng dấu phẩy hoặc dấu chấm. Góc nhập bằng độ (`36,87`)
   hoặc độ–phút–giây (`36°52'12''`).
3. Bấm **Tính toán** (hoặc Enter), hoặc chọn một **Bài toán mẫu**. Nếu có hai nghiệm, chọn *Nghiệm 1 / Nghiệm 2* cạnh tiêu đề. Khung
   Kết quả ghi **≈** trước giá trị đã làm tròn; không có dấu là giá trị chính xác. Trên hình và trong lời giải dùng **=** và **≈**. Nhãn *Đã cho* đánh dấu dữ kiện (hoặc góc cố định theo
   loại tam giác); giá trị không có nhãn là kết quả tính được. Mở **Đường cao** để xem ba đường cao.
4. **Cách tính kết quả** ở cuối trang mặc định thu gọn. Mở ra để xem từng bước và kết quả của bước đó;
   bấm **Hiện công thức chi tiết** để xem công thức đầy đủ.
5. **Xuất dữ liệu** tải về tệp .txt gồm kết quả và cách tính. **Nhập dữ liệu** nhận tệp đã xuất, hoặc tệp tự viết mỗi dòng
   một dữ kiện như `a = 3`, `C = 90`, `loại = vuông tại C`.
6. Mô hình: kéo để xoay, cuộn/chụm để phóng to, chuột phải/hai ngón để di chuyển. Chế độ **2D** nhìn thẳng từ trên xuống nên
   hình trên màn hình đúng tỷ lệ tuyệt đối; chế độ **3D** vẽ một khối dày có bóng đổ và phối cảnh (độ dày chỉ để minh họa). Menu ba chấm: hiện/ẩn góc, độ dài cạnh, đường cao,
   lưới tọa độ và đặt lại góc nhìn.
7. Nút bánh răng: số chữ số thập phân hiển thị (0–10) và giao diện tối.

## Mathematical engine (`src/math/`)

- `triangle.js` — solver. Cases SSS, SAS, ASA, AAS, SSA (both solutions), plus right / isosceles / equilateral
  constraints **only when the user selects them**. Redundant data is cross-checked (0.1 % for sides, 0.01° for angles);
  contradictions and insufficient data are reported, never filled in.
- Numerically stable formulas: Kahan's Heron, `atan2`-based angles, cancellation-free law of cosines
  (`x² = (y−z)² + 4yz·sin²(X/2)`, `y² + z² − x² = z² + (y−x)(y+x)`), direct SAS angles
  `B = atan2(b·sin A, (c−b) + 2b·sin²(A/2))`, sine of obtuse angles via the exact supplement.
- `verifySolution` re-checks every result independently: angle sum, law of cosines ×3, law of sines, three
  `½·x·y·sin` area formulas and Heron (Heron's tolerance scales with the triangle's condition number).
- `explain.js` — the step-by-step solution; it shows the formulas the solver actually used, as structured formulas
  (`formula.js` builds MathML for display plus a plain-text twin for copy/export).
- `parse.js` — decimal comma/dot and D°M′S″ input.
- Outside the engine: `src/labels.js` (places the figure's labels in screen pixels, clear of the lines and of each
  other), `src/format.js` (display rounding, "=" vs "≈", no trailing zeros) and `src/importer.js`
  (validated .txt import).

## Development

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests (Vitest), incl. 2000 random + 1000 near-degenerate triangles
npm run build      # static site in dist/
node tests/e2e/run.mjs http://127.0.0.1:4173/ e2e-out   # UI checks in headless Edge/Chrome (npm run preview first)
```

The E2E script drives a Chromium-based browser over the DevTools Protocol with no extra dependencies. Its parts
(solve, view, input, wide, narrow) run at the same time, each in its own browser: sidebar, every sample, two solutions, copy,
import/export, 2D/3D, options menu, fullscreen, missing and invalid data, and the layout at 1920, 1440, 1024, 768, 390 and
320 px in light and dark (overflow, touch targets, text contrast, label collisions). It writes screenshots and one
`report-<part>.json` per part. Do not run it at the same time as `npm test`: the browsers keep the CPU busy and the
randomized unit tests can then hit their time limit.

## Deployment

`dist/` is a plain static site with relative paths (`base: './'`); it runs from any static host or sub-path.
`.github/workflows/deploy.yml` tests, builds and publishes to **GitHub Pages** (free for public repositories)
on every push to `main`. One-time setup: repository *Settings → Pages → Source: GitHub Actions*.
