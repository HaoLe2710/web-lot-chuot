import {
  Boxes,
  ClipboardList,
  Gauge,
  Image as ImageIcon,
  Layers3,
  Settings2,
} from 'lucide-react';
import { BackendConnection } from '@pod/global';

const apiBaseUrl = process.env.NEXT_PUBLIC_API_BASE_URL ?? '';

const futureAreas = [
  { label: 'Sản phẩm', icon: Boxes },
  { label: 'Đơn hàng', icon: ClipboardList },
  { label: 'Kho phôi', icon: Layers3 },
  { label: 'Hình ảnh', icon: ImageIcon },
  { label: 'Cài đặt', icon: Settings2 },
];

export default function AdminHomePage() {
  return (
    <main className="min-h-screen bg-ice-white text-deep-ink lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <aside className="border-b border-line bg-bright-white px-5 py-5 lg:min-h-screen lg:border-b-0 lg:border-r lg:px-6 lg:py-8">
        <a className="flex items-center gap-3 font-semibold tracking-tight" href="#overview">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-vivid-cobalt text-bright-white">
            <Gauge aria-hidden="true" className="h-5 w-5" />
          </span>
          <span>Khu vực quản trị</span>
        </a>

        <nav aria-label="Điều hướng quản trị" className="mt-8">
          <p className="mb-3 px-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
            Không gian làm việc
          </p>
          <ul className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-1">
            <li>
              <a
                aria-current="page"
                className="flex min-h-11 items-center gap-3 rounded-xl bg-ice-white px-3 text-sm font-semibold text-vivid-cobalt"
                href="#overview"
              >
                <Gauge aria-hidden="true" className="h-4 w-4" />
                Tổng quan
              </a>
            </li>
            {futureAreas.map(({ label, icon: Icon }) => (
              <li key={label}>
                <span
                  aria-disabled="true"
                  className="flex min-h-11 cursor-not-allowed items-center gap-3 rounded-xl px-3 text-sm text-muted"
                  title="Chưa được triển khai"
                >
                  <Icon aria-hidden="true" className="h-4 w-4" />
                  {label}
                  <span className="ml-auto text-[10px] uppercase tracking-wide">Sắp tới</span>
                </span>
              </li>
            ))}
          </ul>
        </nav>

        <div className="mt-8 hidden rounded-2xl bg-sunny-yellow/55 p-4 text-sm leading-6 text-deep-ink lg:block">
          <p className="font-semibold">Nền tảng đang khởi tạo</p>
          <p className="mt-1 text-xs leading-5 text-deep-ink/75">
            Các mục quản trị sẽ mở khi quy trình tương ứng được triển khai.
          </p>
        </div>
      </aside>

      <section id="overview" className="min-w-0 px-5 py-7 sm:px-8 lg:px-12 lg:py-10">
        <header className="mx-auto flex max-w-6xl flex-col gap-5 border-b border-line pb-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
              Bảng điều khiển
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-[-0.04em] sm:text-4xl">
              Tổng quan hệ thống
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
              Shell quản trị nền tảng. Chưa có dữ liệu hay thao tác nghiệp vụ nào được giả lập.
            </p>
          </div>
          <span className="inline-flex w-fit items-center rounded-full border border-line bg-bright-white px-3 py-2 text-xs font-medium text-muted">
            Development
          </span>
        </header>

        <div className="admin-grid mx-auto mt-7 grid max-w-6xl gap-5 rounded-3xl border border-line bg-bright-white/70 p-4 sm:p-6 lg:grid-cols-[minmax(0,1fr)_17rem] lg:p-8">
          <div className="flex flex-col justify-between gap-7">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
                Kết nối backend
              </p>
              <h2 className="mt-3 max-w-xl text-3xl font-semibold leading-tight tracking-[-0.04em] sm:text-4xl">
                Một điểm kiểm tra chung cho hai ứng dụng.
              </h2>
              <p className="mt-3 max-w-lg text-sm leading-6 text-muted">
                Customer và Admin cùng gọi health endpoint của một Fastify API.
              </p>
            </div>
            <BackendConnection apiBaseUrl={apiBaseUrl} />
          </div>

          <div className="relative min-h-56 overflow-hidden rounded-2xl bg-ice-white p-5">
            <div aria-hidden="true" className="absolute -right-10 -top-12 h-44 w-44 rounded-full bg-sunny-yellow" />
            <div aria-hidden="true" className="absolute -bottom-12 -left-8 h-40 w-40 rounded-full bg-vibrant-coral" />
            <div className="relative flex h-full min-h-48 flex-col justify-between rounded-xl border border-line bg-bright-white/90 p-4">
              <div className="flex items-center justify-between text-xs text-muted">
                <span>API</span>
                <span className="rounded-full bg-ice-white px-2.5 py-1 font-medium text-deep-ink">/api/v1</span>
              </div>
              <div>
                <div aria-hidden="true" className="mb-3 h-1.5 w-12 rounded-full bg-vivid-cobalt" />
                <p className="text-lg font-semibold tracking-tight">Health endpoint</p>
                <p className="mt-1 text-xs leading-5 text-muted">Liveness và PostgreSQL readiness</p>
              </div>
              <div className="flex items-center gap-2 text-xs font-medium text-muted">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-vivid-cobalt" />
                Contract sinh từ TypeBox
              </div>
            </div>
          </div>
        </div>

        <section aria-labelledby="foundation-title" className="mx-auto mt-8 max-w-6xl">
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
                Phạm vi hiện tại
              </p>
              <h2 id="foundation-title" className="mt-2 text-xl font-semibold tracking-tight">
                Các lớp nền tảng
              </h2>
            </div>
            <span className="hidden text-xs text-muted sm:inline">Không có dữ liệu mô phỏng</span>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {[
              {
                title: 'Backend API',
                description: 'Fastify · TypeBox · OpenAPI',
                accent: 'bg-vivid-cobalt',
              },
              {
                title: 'Cơ sở dữ liệu',
                description: 'Aiven PostgreSQL · Drizzle',
                accent: 'bg-vibrant-coral',
              },
              {
                title: 'Giao diện dùng chung',
                description: 'Tokens và trạng thái kết nối',
                accent: 'bg-sunny-yellow',
              },
            ].map((item) => (
              <article
                key={item.title}
                className="rounded-2xl border border-line bg-bright-white p-5"
              >
                <span
                  aria-hidden="true"
                  className={'block h-1.5 w-10 rounded-full ' + item.accent}
                >
                </span>
                <h3 className="mt-5 font-semibold">{item.title}</h3>
                <p className="mt-1 text-sm text-muted">{item.description}</p>
              </article>
            ))}
          </div>
        </section>
      </section>
    </main>
  );
}
