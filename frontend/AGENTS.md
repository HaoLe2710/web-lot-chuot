# AGENTS.md — Frontend Design & Engineering Standard | v1.3 (Confirmed Stack + Bright & Bold)

> **Scope:** Frontend của website Việt Nam, UI Admin, Product Customizer chạy trong trình duyệt và giao diện Shopify quốc tế.
> **Decision status:** **CONFIRMED**: triết lý UX, 6 màu Vibrant Creative Studio — Bright & Bold, Frontend technology stack tại mục 4, Dev hosting target Cloudflare Workers. **CONDITIONAL**: chỉ dùng các thư viện đã chốt khi tính năng cần, API client chỉ khi có OpenAPI thực, Shopify App Extension chỉ khi cần tích hợp. **PROPOSED**: các tiện ích bổ trợ chưa nằm trong stack được duyệt và các giá trị layout. **TBD**: tên/logo, business API contracts, thông số in/sản xuất, Customer adapter compatibility. Admin Dev is deployed manually with vinext and Wrangler. Customer deployment remains separate and unapproved.
> **Placement:** Đặt file tại `frontend/AGENTS.md` trong repository. Root `AGENTS.md` là file điều phối. Đọc `../AGENTS.md` trước file này. Backend frameworks, data access and business boundaries remain owned by `backend/AGENTS.md`.

## 1. Design philosophy — bắt buộc

**Tuyên ngôn:** *Khám phá dễ dàng — Thiết kế tự tin — Mua hàng minh bạch — Sản xuất chính xác — Theo dõi chủ động.*

1. **Human-centered, task-first:** Mỗi trang phục vụ một mục tiêu rõ; giảm số thao tác, không giấu thông tin người mua cần.
2. **Minimalism without missing information:** Ưu tiên phân cấp thông tin, khoảng thở, nội dung cốt lõi; không bỏ giá, chất liệu, kích thước, phí hoặc chính sách quan trọng chỉ để giao diện tối giản.
3. **Consistency:** Cùng một hành động có cùng tên, component, trạng thái và hành vi; không tạo bản sao UI cho từng trang.
4. **Honest feedback & recovery:** Mọi thao tác bất đồng bộ phải có phản hồi loading/success/error; hành động quan trọng có khả năng retry, undo hoặc xác nhận phù hợp; không thông báo thành công giả.
5. **Product-first / Vibrant Creative Studio:** UI sáng, trẻ trung, giàu tương phản; dùng colorblocking có chủ đích cho marketing nhưng ảnh sản phẩm và chất liệu in vẫn là trung tâm.
6. **Frictionless, print-aware customization:** Upload, drag/crop, zoom và preview dễ hiểu; thể hiện đúng tỉ lệ/vùng in đã cấu hình, cảnh báo chất lượng ảnh; có điều khiển thay thế kéo thả.
7. **Composable & schema-driven:** Product type, variant, options và printable template phải điều khiển được UI; tránh `if`/`switch` rải rác theo bốn ngành hàng hiện tại.
8. **Adaptive discovery, not infinite SEO URLs:** Category, facet và curated collection là khái niệm khác nhau. Menu/filters phù hợp ngữ cảnh; không tự tạo trang index cho mọi tổ hợp lọc.
9. **SEO & performance by construction:** Public pages dễ crawl, render nội dung quan trọng sớm; lazy-load editor và hiệu ứng nặng khi cần.
10. **Accessibility & trust:** Mục tiêu WCAG 2.2 AA cho luồng trọng yếu; hỗ trợ keyboard, focus, label, contrast; không dùng đánh giá giả hoặc cam kết sản xuất chưa xác nhận.
11. **Privacy & safety:** Không để lộ ảnh khách hàng hoặc thông tin đơn hàng qua URL/log/public asset; tôn trọng quyền tác phẩm và quyền riêng tư.
12. **Measurable UX:** Đo các hành trình thực (khám phá → cấu hình → custom → giỏ → mua), theo dõi lỗi thực tế và cải tiến dựa trên dữ liệu.

**Ưu tiên khi xung đột:** an toàn/tính đúng dữ liệu → khả năng hoàn tất nhiệm vụ/accessibility → hiệu năng/SEO → bảo trì/mở rộng → hiệu ứng trang trí.

## 2. Global visual style & tokens — CONFIRMED PALETTE

### 2.1 Visual direction — CONFIRMED

**Vibrant Creative Studio — Bright & Bold** là hướng nhận diện thị giác **đã chốt** cho Customer storefront. Bản sắc cần: **sáng, trẻ trung, sáng tạo, tương phản cao, dễ mua, dễ nhận diện sản phẩm**. Không tạo cảm giác dark/gaming, premium beige hay monochrome nhạt nhòa. Tính độc đáo đến từ typography, bố cục graphic/editorial, mảng màu có kiểm soát, ảnh thật và trải nghiệm custom.

- **Customer:** nền sáng, hero/section marketing được phép dùng mảng màu lớn, CTA dễ thấy, ảnh in được ưu tiên. Mobile-first.
- **Product listing/detail:** ảnh sản phẩm, tên, giá, chất liệu và hành động mua/custom rõ ràng; dùng nền trắng/Ice White để artwork không bị cạnh tranh thị giác.
- **Customizer:** workspace trung tính (White/Ice White), canvas tập trung vào vật phẩm và màu in thực tế; màu rực chỉ dùng cho CTA, lựa chọn và trạng thái. Không tô màu phủ lên vùng preview khiến khách đánh giá sai màu artwork.
- **Admin:** nền sáng, bố cục task-first/desktop-efficient. Dùng Cobalt cho primary action và focus; không bắt admin sử dụng hero rực màu, gradient, nhãn promo trang trí hoặc giao diện gaming.
- **Shopify:** tuân thủ cùng màu thương hiệu và interaction rules; triển khai theo khả năng Theme/App Extension, không bắt dùng lại React components.
- **Tên INKORA/POP LAB** trong các prototype chỉ là minh họa; không hardcode vào logo, UI copy, SEO, metadata hay sản phẩm thật. **Tên thương hiệu cuối cùng: TBD.**

#### Bảng màu thương hiệu — CONFIRMED, không tự ý thay mã HEX

| Primitive token | HEX | Vai trò chuẩn |
|---|---|---|
| `brand.bright-white` | `#FFFFFF` | Nền chính, khu vực trưng bày, nền card |
| `brand.ice-white` | `#F5F8FF` | Nền phụ, section phân tầng, bề mặt nhẹ |
| `brand.deep-ink` | `#1B2130` | Chữ chính, tiêu đề, tương phản cấu trúc |
| `brand.vivid-cobalt` | `#2359DE` | Màu nhận diện, primary CTA, active/focus và link |
| `brand.vibrant-coral` | `#FF6A4A` | Accent sáng tạo, promotion, điểm nhấn giới hạn |
| `brand.sunny-yellow` | `#FFE681` | Highlight, nhãn sáng tạo, banner nhấn |

**Màu dùng theo ý nghĩa (semantic):**

| Semantic role | Default mapping | Quy tắc |
|---|---|---|
| `surface.page`, `surface.card` | Bright White | Nền bán hàng chính |
| `surface.subtle` | Ice White | Phân khu, card phụ |
| `text.primary` | Deep Ink | Nội dung chính; đảm bảo dễ đọc |
| `action.primary.bg` | Vivid Cobalt | Primary CTA |
| `action.primary.text` | Bright White | Chữ trên CTA cobalt |
| `accent.creative` | Vibrant Coral | Nhãn/chi tiết trang trí, không thay thế màu lỗi |
| `accent.highlight` | Sunny Yellow | Banner/điểm nhấn, dùng chữ Deep Ink |
| `focus.ring` | Vivid Cobalt | Đường focus dễ nhận thấy, kiểm tra trên nền tương ứng |

**Quy tắc phối màu (MUST):**

1. **Vivid Cobalt + chữ trắng** là cặp CTA mặc định (contrast xấp xỉ **5.91:1**); **Coral + Deep Ink** (~**5.67:1**) và **Yellow + Deep Ink** (~**12.92:1**) là cặp chữ/nhãn phù hợp. Đây là tính toán cặp màu; vẫn phải test trạng thái, font, kích thước và nền thực tế.
2. **Không dùng chữ trắng trên Coral** (~**2.83:1**) hoặc trên Yellow (~**1.24:1**) cho nội dung thông thường; phải dùng Deep Ink hoặc cặp màu đã được kiểm tra.
3. Mỗi viewport/section có **một điểm nhấn hành động chủ đạo**; Coral và Yellow chỉ bổ trợ, không cạnh tranh với CTA. Không sử dụng cả Cobalt/Coral/Yellow ở mọi card, table, form và control.
4. Không dùng dark header/hero toàn màn hình như mặc định, neon glow, cyberpunk/gaming gradients, shadow màu đậm, giao diện quá pastel, be/nâu đất hoặc monochrome thiếu tương phản.
5. Product images phải dễ nhận diện ngay cả khi bỏ tên: ảnh thực/mockup đúng hình dáng, góc nhìn, tỉ lệ và chất liệu của **tranh nhôm, túi in, lót chuột, ốp lưng**. Không chỉ dùng icon/khối màu để đại diện nhóm hàng ở bản production.
6. Không lấy Coral/Yellow làm màu `error`/`warning` hay thông báo vận hành chỉ vì chúng có sẵn trong palette; màu trạng thái (`success`, `warning`, `danger`, `info`) là **semantic độc lập**, chọn bằng tiêu chuẩn tương phản và xác nhận ở UI Kit.
7. Những sắc độ hover, border, muted text, shadow và disabled **chưa chốt mã HEX**; bổ sung qua token design-review thay vì tự thêm nhiều màu thương hiệu mới ở từng trang. Không tự đổi sáu màu chính khi triển khai.

**Điểm cân bằng thị giác:** hình ảnh sản phẩm mang màu sắc riêng; các trang bán hàng, bộ lọc, form, checkout và admin luôn ưu tiên tính đọc được và thao tác hơn colorblocking. Trang marketing có thể dùng mảng vàng/coral lớn; Product Detail và Customizer cần tiết chế hơn.

### 2.2 Token contract & Global Styling (MUST)

- Một **source of truth** cho design tokens ở frontend; xuất semantic CSS variables tương thích **Tailwind CSS v4** và ánh xạ cho Shopify Theme khi triển khai. Không giữ hai bộ giá trị màu song song. **Không tái sử dụng palette Ink/Bone/Lime cũ** trong mã mới; khi migrate token cũ phải kiểm tra chỗ đang sử dụng trước khi xóa.
- Ba lớp: **primitive** (6 màu CONFIRMED và các giá trị kỹ thuật đã kiểm chứng) → **semantic** (background/text/action/status) → **component** (chỉ khi cần); business component chỉ dùng semantic/component tokens. Token primitive không được rải khắp JSX/CSS.
- Tokenize: colors, font family/size/line height/weight, spacing, radii, border, shadow, motion, z-index, breakpoints, content width và control sizes.
- Giữ scale khởi điểm từ specification hiện tại: spacing cơ sở 4px, control Customer khoảng 48px/Admin khoảng 40px; responsive mốc tham khảo 640/1024/1440px; max content width tham khảo 1280px. **Có thể tinh chỉnh sau khi review UI; không hardcode lặp lại.**
- Font phải hỗ trợ tiếng Việt và Latin; typography hiện đại, đậm nét vừa đủ, heading rõ hierarchy, không dùng font display làm khó đọc thông tin mua hàng. **Be Vietnam Pro là candidate**, chưa khóa font gia đình. Quản lý font loading để giảm layout shift. Không chia sẻ file font bản quyền.
- Focus visible rõ (gợi ý 2–3px hoặc tiêu chuẩn tương đương, kiểm tra thực tế); mọi trạng thái semantic (`success/warning/error/info`) phải có icon/text hoặc nhãn, không chỉ truyền đạt bằng màu. Nội dung thường ≥4.5:1, text lớn ≥3:1, ranh giới control quan trọng ≥3:1 theo ngữ cảnh WCAG.
- **Styling đã chốt:** Tailwind CSS v4 + CSS Variables. Khai báo token và base style ở đúng một nơi; component sử dụng Tailwind utilities/semantic tokens, không lặp mã HEX trong JSX. Chỉ dùng CSS module hoặc CSS riêng khi Tailwind không phù hợp (canvas/editor, hiệu ứng đặc thù), có phạm vi rõ ràng. Không thêm CSS-in-JS/styling engine khác.
- CSS reset/base chỉ ở một nơi; không gắn quy tắc global cho từng component gây side effects; ưu tiên scoped utilities/classes.
- Motion nhẹ, có `prefers-reduced-motion`; không auto-play gây cản trở thao tác.

### 2.3 Layout & interaction contract

| Area | Pattern bắt buộc |
|---|---|
| Homepage | Bright & Bold colorblocking có kiểm soát; hero rõ bán gì, hai đường đi “Mua mẫu có sẵn” và “Tự thiết kế”, bốn danh mục có ảnh thật, bằng chứng tin cậy có thật |
| Collection/Search | Category chips, facet filters theo product type, search/sort, URL state hợp lý, zero-result fallback |
| Product Detail | Gallery trên nền sáng, ảnh chất liệu rõ, title, variant, giá/tình trạng được xác nhận, chính sách, CTA Cobalt cho hành động chính |
| Customizer | Workspace White/Ice White tránh sai lệch cảm nhận màu, canvas/preview nổi bật, panel thuộc tính, upload/crop/zoom/rotate/reset, safe-area khi có template, undo/retry và trạng thái file |
| Cart/Checkout | Rõ item + variant + thiết kế liên quan + tổng giá, không để phí phát sinh bất ngờ; không fake kết quả thanh toán |
| Customer Account | Danh sách/chi tiết đơn, trạng thái và lịch sử phù hợp dữ liệu thật, quyền truy cập được kiểm tra bởi hệ thống cung cấp API |
| Admin | Shell sáng, bảng dữ liệu có tìm kiếm/lọc/sắp xếp/pagination, form validation, cảnh báo trước destructive actions, RBAC-aware UI, không dùng mảng màu promo trong công việc |

Mỗi trang/component có các trạng thái **default, loading, empty, error, disabled** và **success** khi có ý nghĩa; thiết kế responsive trước khi gọi là hoàn thành.

## 3. Architecture & implementation conventions

### 3.1 Module boundaries

- Tách: **App routing/composition** → **Feature/domain modules** → **Shared UI** → **Data-access/API adapters** → **Design tokens/utils**.
- `shared/ui` chứa primitive thật sự dùng chung; `features/products`, `features/cart`, `features/customizer`, `features/orders`, `features/admin/...` chứa business UI/hook/test tương ứng.
- Không đặt gọi API, mapping phức tạp, thao tác canvas hay quy tắc giá ở component hiển thị thuần túy.
- **Đã chốt Next.js App Router:** Server Components là mặc định cho trang public và dữ liệu ban đầu; chỉ dùng Client Components cho hành vi tương tác thật sự. Dynamic import cho Customizer/biểu đồ/editor khi phù hợp; tránh đặt `"use client"` ở root layout không cần thiết.
- Giữ rõ ranh giới Server/Client: không truyền secrets, hàm xử lý server hoặc object không serialize được vào Client Component; kiểm soát `NEXT_PUBLIC_*` và dữ liệu có thể lộ trong HTML. Không tự xây proxy API khi chưa có contract.
- Một Product UI **đọc cấu hình product type/variant/options/template** chứ không nhân bản Product Detail/Customizer theo từng loại sản phẩm.
- Shopify Theme/Liquid dùng cùng tiêu chuẩn visual/tokens, **không giả định chia sẻ trực tiếp React component**; đưa hành vi chung qua contract hoặc package phù hợp kiến trúc được duyệt.

**Cấu trúc tham khảo cho Next.js App Router, điều chỉnh theo repository thực tế; KHÔNG tái tổ chức mã đang hoạt động khi chưa có lý do:**

```text
frontend/
  src/
    app/                  # Next.js App Router: routes, layouts, metadata
    features/             # products, catalog, customizer, cart, orders, admin...
    shared/
      ui/                 # reusable presentation primitives
      lib/                # utilities, formatters, safe helpers
      api/                # typed client + adapters
      styles/             # tokens/theme/global base
    test/                 # shared test utilities
```

### 3.2 State ownership

- **URL/query:** search, sort, shareable filters, pagination nếu phù hợp.
- **Server state:** dùng Next.js server fetching cho initial/public data; **TanStack Query khi cần** client refetch/mutation/cache/invalidation. Không giữ cùng một dữ liệu ở nhiều cache không có chiến lược đồng bộ.
- **Local UI state:** ưu tiên React `useState`/`useReducer` cho dialog, tab, local form step và trạng thái tạm thời; không tạo global store khi chưa cần.
- **Editor state:** dùng Zustand cho ảnh/layers/transforms/selection, undo-redo và dữ liệu tương tác giữa nhiều component khi cần; không trộn với state thanh toán, auth, hay dữ liệu server.
- Dữ liệu thiết kế liên quan đơn hàng phải tham chiếu được **bản thiết kế/phiên bản** đã xác nhận, nhưng cấu trúc lưu là vấn đề contract chưa chốt với Backend.

### 3.3 Coding conventions (MUST)

| Chủ đề | Quy định |
|---|---|
| Language | **TypeScript strict bắt buộc** cho React/Next.js; không `any`, `@ts-ignore` hoặc non-null assertion tùy tiện; dùng `unknown` + narrowing khi cần |
| Files | React component `PascalCase.tsx`, hooks `useX.ts`, utilities `camelCase.ts` hoặc theo convention repo; folders feature theo convention thống nhất |
| Components | Nhỏ, có trách nhiệm rõ, typed props; composition thay vì component chứa hàng chục boolean variants |
| Imports | Dùng alias/path convention đã chốt, tránh circular dependencies và deep import vào nội bộ feature khác |
| Types | Ưu tiên types sinh từ schema/contract được xác nhận; không tự tạo DTO mâu thuẫn với API |
| Errors | Error state có message cho người dùng và retry hợp lý, log kỹ thuật không lộ thông tin cá nhân |
| Forms | **React Hook Form + Zod** (`@hookform/resolvers` khi cần), label thật, thông báo theo field; frontend validation chỉ hỗ trợ UX, không thay thế validation từ API |
| Effects | Tránh derived state trong `useEffect`; cleanup listeners/timers/subscriptions/object URLs |
| Async | Chống double submit, abort/ignore response quá hạn nếu cần; không báo success trước khi xác nhận |
| Accessibility | Semantic HTML, keyboard, visible focus, ARIA đúng vai trò, alt text mang ý nghĩa |
| I18n | Không rải text tùy tiện; format tiền tệ/ngày/số theo locale, không hardcode timezone/giá |
| Security | Không đưa secrets vào bundle, không tin dữ liệu/HTML ngoài, không expose URL private media |
| Testing | **Vitest + Testing Library** cho unit/component, **Playwright** cho E2E và **axe** cho a11y tự động; kèm kiểm tra bàn phím thủ công |

- **Không** xây accessibility primitives phức tạp (Dialog, Select, Popover, Menu) từ đầu nếu đã có thư viện đáng tin.
- Tránh abstraction khi chỉ có một use case; tạo shared abstraction khi thấy trùng lặp thực sự.
- Không chỉnh code chưa liên quan; không format hàng loạt ngoài scope; không thêm deps chỉ để giải bài toán vốn được nền tảng hỗ trợ.
- Khi refactor, giữ behavior/contract, có regression tests.

### 3.4 Package management & dependency discipline (MUST)

- **pnpm là package manager duy nhất** cho frontend React. Commit `pnpm-lock.yaml`; không sinh thêm `package-lock.json`/`yarn.lock`. Trong CI dùng `pnpm install --frozen-lockfile`.
- Agent đọc `package.json`, `pnpm-lock.yaml`, scripts và dependency versions trước khi cài; pin versions qua lockfile, tránh nâng cấp major đồng loạt khi không liên quan task.
- Tất cả dependency mới phải có lý do, scope sử dụng, kiểm tra license/security/compatibility và đánh giá bundle impact; ưu tiên library trong danh sách đã chốt.
- Không đưa logic cần secret vào browser; không commit `.env` chứa secrets. Không thêm package chỉ để thay thế tính năng chuẩn của nền tảng.
- Khi feature chưa cần Tiptap, Recharts, Uppy, Konva hoặc TanStack Query thì **chưa cài**; "CONFIRMED" là **chốt lựa chọn khi cần**, không có nghĩa phải cài tất cả ngay.

## 4. Frontend technology stack — CONFIRMED

**Đây là stack chính thức đã được chủ dự án phê duyệt.** Agent MUST sử dụng stack tương ứng cho những tính năng thuộc phạm vi FE, không tự thay thế framework/package manager/styling/UI library. Trước khi cài đặt, kiểm tra phiên bản tương thích trong repository và tài liệu chính thức; việc chốt tên thư viện **không đồng nghĩa đã cài đặt** hay chốt phiên bản chính xác. Nếu mã hiện hữu khác quyết định mới, báo cáo chênh lệch và đề xuất đường migration an toàn, không tự rewrite toàn repo.

### 4.1 Approved stack & usage boundaries

| Hạng mục | Lựa chọn **CONFIRMED** | Điều kiện/quy tắc triển khai |
|---|---|---|
| **Framework** | **Next.js App Router + React + TypeScript Strict** | Web Việt Nam/Admin; ưu tiên Server Components cho nội dung public/SEO; client khi cần tương tác |
| **Package Manager** | **pnpm** | Một lockfile; scripts nhất quán; CI dùng `--frozen-lockfile` |
| **Styling** | **Tailwind CSS v4 + CSS Variables** | Dùng semantic tokens, không hardcode 6 màu rải rác |
| **UI Components** | **shadcn/ui + Radix UI** | Dựa vào primitives accessible; chỉnh sửa source component theo Design System |
| **Icons** | **Lucide** (`lucide-react` cho React) | Một icon family thống nhất; icon chức năng quan trọng có nhãn/tooltip |
| **Forms** | **React Hook Form + Zod** | Form validation/typed schema phía FE; lỗi API phải được map về UX |
| **Server State** | **Next.js server fetching; TanStack Query khi cần** | Query cho client mutations/refetch/caching phức tạp, không giữ cache trùng tùy tiện |
| **Local/Editor State** | **React State + Zustand** | React state cho local; Zustand cho shared editor/interaction state phức tạp |
| **API Client** | **openapi-fetch + openapi-typescript khi có API contract** | Chỉ generate theo OpenAPI được xác nhận; không tự tạo endpoint/DTO |
| **Admin Tables** | **TanStack Table** | Sorting/filter/pagination, rõ local hoặc server mode |
| **Product Customizer** | **React Konva + Konva** | Engine tương tác canvas được chọn; vẫn bắt buộc technical spike mobile/transform/memory |
| **Upload** | **Uppy** | Khi triển khai upload; transport/resumable/storage phải chờ API/storage contract |
| **CMS Editor** | **Tiptap** | Khi có chức năng tạo/chỉnh sửa nội dung rich text; sanitize & validate khi lưu/hiển thị |
| **Analytics Charts** | **Recharts** | Chỉ tải ở màn analytics, hiển thị số liệu có nguồn thật |
| **Testing** | **Vitest + Testing Library + Playwright + axe** | Unit/component/E2E/a11y tự động, kèm manual keyboard UX review |
| **Shopify** | **Liquid + Online Store 2.0 Theme + App Extension khi cần** | Shopify quốc tế; ưu tiên native theme, sections/blocks, checkout trước khi mở rộng bằng app |

**Ý nghĩa của điều kiện:** `TanStack Query khi cần`, API client `khi có contract`, và Shopify `App Extension khi cần` đều là phần của quyết định **CONFIRMED**; chỉ **thời điểm kích hoạt** phụ thuộc tính năng/hợp đồng thực tế. **Konva đã được chọn**, technical spike chỉ là bước nghiệm thu tính khả thi chứ không biến lựa chọn trở lại PROPOSED.

### 4.2 Supporting packages / built-ins — không phải stack được chốt thêm

- Có thể sử dụng **phụ thuộc hỗ trợ trực tiếp** của stack đã duyệt khi thực sự cần: `@hookform/resolvers` (RHF/Zod), `class-variance-authority`, `clsx`, `tailwind-merge` (biến thể class UI), và gói `@testing-library/*`/axe Playwright tương ứng. Cài theo yêu cầu kỹ thuật, không tạo stack thay thế.
- **Native ưu tiên:** `fetch`, `URLSearchParams`, `Intl`, `Date`, Next.js Metadata API, `next/image` và khả năng sẵn có của Next.js/Shopify.
- Các công cụ trong bản cũ như **TanStack Virtual, dnd-kit, Embla, Sonner, date-fns, nuqs, MSW, Sentry, Style Dictionary** là **OPTIONAL/PROPOSED**, không tự mặc định đã chốt. Chỉ thêm khi có nhu cầu được chứng minh và không tạo chức năng trùng lặp.
- ESLint/Prettier và các công cụ phân tích chất lượng nên dựa trên cấu hình tương thích với phiên bản Next.js/TypeScript hiện có; không đổi formatter hoặc lint config toàn repo ngoài phạm vi task.
- **Tránh:** hai form libraries, hai global state managers, nhiều UI kits, Axios song song với `openapi-fetch` khi không có lý do, WYSIWYG/canvas engine thứ hai, hoặc animation library lớn chỉ để trang trí.

### 4.3 Shopify adaptation — cùng Design System, khác runtime

- **Liquid + Shopify Online Store 2.0** là hướng storefront quốc tế chính thức; ưu tiên sections, blocks, theme settings, native products/cart/checkout/customers và SEO của Shopify. **App Extension** chỉ phát triển khi theme/native features không đáp ứng yêu cầu đã xác nhận.
- Không cố dùng Next.js làm Shopify theme hoặc đưa React runtime vào mọi trang Liquid. Với chức năng custom cần canvas, chỉ nhúng/khởi tạo phần tương tác thích hợp sau khi kiểm chứng tích hợp, bundle size, quyền API và luồng lưu thiết kế.
- Cùng dùng 6 màu chính thức, semantic tokens, UX rules và dữ liệu/contract tương thích khi đã xác nhận; **không mặc định dùng chung React components hoặc đồng bộ hai chiều tất cả data**.
- Không tự triển khai checkout riêng, payment, inventory sync, webhooks hoặc chia sẻ dữ liệu với Backend khi chưa có thỏa thuận ownership/integration.

## 5. Product Customizer — quy định kỹ thuật UI

- Canvas là **công cụ tương tác**, không phải nguồn dữ liệu sản xuất có thẩm quyền.
- Vùng in (physical dimensions, bleed, safe area, mask) phải đi từ cấu hình đã xác nhận cho variant/template; không tạo hình học giả rồi dùng để sản xuất.
- Image upload: kiểm tra type/size, thông báo lỗi, giữ ảnh gốc (nếu hạ tầng hỗ trợ), tạo preview hiệu quả, quản lý object URL và cleanup tài nguyên.
- Transform phải hoạt động với các trường hợp zoom, rotate, crop, thay variant/orientation, touch và kích thước màn hình khác nhau.
- Không để undo/redo hoặc retry phá mất bản thiết kế đang làm. Phân biệt **draft, preview và confirmed snapshot** trong UI nếu workflow hỗ trợ.
- DPI và chất lượng ảnh phải được tính theo pixel thực và kích thước in; nếu chưa có thông số nhà xưởng, chỉ hiển thị là **ước tính**, không tự gọi là đạt chuẩn in.
- Không dùng `canvas.toDataURL()` hoặc ảnh screenshot/mockup làm file in cuối; phần xuất file sản xuất phụ thuộc backend/renderer được thiết kế sau.
- Khi kết nối mua hàng, không khẳng định giá, lưu bản thiết kế, đặt đơn hay xử lý thanh toán thành công nếu chưa có phản hồi từ hệ thống thật.

## 6. SEO, performance, accessibility & test gates

- **SEO:** Mọi trang công khai quan trọng có title, description, canonical, internal links/breadcrumbs và structured data phù hợp; sitemap/index policy theo loại trang. Không index cart, checkout, account, customer designs hoặc URL facet vô hạn.
- **Rendering:** Nội dung SEO cốt lõi sẵn trong HTML render khi khả thi; editor, chart và 3D nặng tải khi cần. Ưu tiên LCP image, không lazy-load hero above the fold.
- **Core Web Vitals targets:** LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1 tại p75; đo thực, không claim đạt chỉ từ review code.
- **Responsive:** kiểm tra tối thiểu mobile 390px, tablet 768px, desktop 1440px và các breakpoint gây vấn đề; không tràn ngang, hỗ trợ touch.
- **Accessibility:** Tab order, focus management, escape behavior, screen-reader labels, disabled states, contrast, reduced motion; customizer có phương án thay thế drag khi phù hợp.
- **PR gate:** lint + typecheck + unit/integration + E2E trọng yếu tùy phạm vi + a11y smoke + review UI; ghi rõ những bài test không chạy được.

## 7. Agent execution contract

1. Đọc root `AGENTS.md`, file này, repo thực tế và feature liên quan **trước** khi thay đổi.
2. Phân biệt **CONFIRMED/CONDITIONAL/PROPOSED/TBD**. **Phải dùng đúng 6 màu Bright & Bold ở mục 2 và stack tại mục 4**; không hồi phục Ink/Bone/Lime từ prototype cũ, không tự thay stack. Không tự phê duyệt tên thương hiệu, API/Backend hoặc thông số in.
3. Triển khai tập trung, ưu tiên tái sử dụng component/lib phù hợp; không tự tạo bộ UI/documentation mới khi đã có.
4. Mỗi thay đổi phải đáp ứng UX states, responsive, accessibility, SEO (nếu là public page) và regression tests phù hợp. Với trang có màu, kiểm tra đủ tương phản ở trạng thái bình thường/hover/focus/disabled.
5. Handoff ngắn: đã thay đổi gì, test thực tế gì, còn rủi ro/chưa chốt gì.

> Đây là tài liệu **Frontend** áp dụng cho web Việt Nam, giao diện Admin, Customizer trên trình duyệt và Shopify storefront. **Không quy định Backend framework/database/storage/architecture**. Các quyết định đó thuộc `backend/AGENTS.md`. Dev provider target is documented in root `AGENTS.md`, with migration status in `docs/PROJECT_STATUS.md`.

## 8. Dev hosting and Next.js Workers compatibility

- Admin Dev is deployed as the separate Cloudflare Worker `web-lot-chuot-admin-dev` using vinext 1.4.9 and Wrangler. Its `workers.dev` origin is configured on Render as `ADMIN_ORIGIN`. Customer's Worker name `web-lot-chuot-customer-dev` has a locally verified vinext/Wrangler config, but the owner has reserved its deployment. No Customer `src/**`, UI or business logic was changed during that preparation. See [infrastructure readiness](../docs/deployment/infrastructure-migration/08-final-readiness-report.md).
- Cloudflare documents vinext as beta and recommends it for Next.js Workers. Admin's compatibility check reported 16 supported and 2 partial items. Customer's reported 13 supported, 2 partial and 0 unsupported items. The Customer partials concern Next Image optimization and `reactStrictMode` wrapping. Review each app's required routes before relying on its Worker deployment.
- Workers Free has a 10 ms CPU/request limit, 128 MB per-isolate memory, a 64 MiB Worker bundle limit and 100,000 requests/day/account. Dynamic SSR, authentication, BFF routes and metadata need deployed measurement. Keep cookies, Origin/CSRF, idempotency and user-specific responses isolated from shared caches.
- Admin's same-origin BFF keeps ordinary upstream requests bounded with `ADMIN_BFF_UPSTREAM_TIMEOUT_MS` and uses a separate `ADMIN_BFF_READINESS_TIMEOUT_MS`. Admin checks the existing readiness endpoint on entry and retries only this read-only check a fixed number of times. Render Free sleep is accepted for Dev.
- Network timeouts must be reported as service unavailability, not a business rejection or expired session. Preserve authentication cookies unless the API explicitly returns unauthorized. Never automatically retry side-effect mutations. When a supported idempotent command is manually retried, preserve its Idempotency-Key and exact request body.
- Customer source is actively owned in parallel. Changes to Customer UI or business logic still require that owner's scope. The separately authorized Worker hosting preparation added only package/deployment configuration and dependencies. Customer source consumes `NEXT_PUBLIC_API_BASE_URL` for server-side catalog calls and `NEXT_PUBLIC_SITE_URL` for product canonical metadata. Customer API/BFF integration and guest-cart session behavior remain unimplemented.
- `next/image` currently uses remote Cloudinary and Customer Unsplash URLs. Confirm image sizing/cropping behavior on the chosen adapter. Do not add a paid image service or new storage provider silently.
- Never expose database credentials, JWT signing secret, Cloudinary API secret or operator tokens in frontend bindings or client bundles. Keep `API_BASE_URL` server-side where supported. Treat `NEXT_PUBLIC_API_BASE_URL` as public build/runtime config.
