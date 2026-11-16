import { ArrowDownRight, ArrowUpRight, ImagePlus, MoveUpRight } from 'lucide-react';
import { BackendConnection } from '@pod/global';

const apiBaseUrl = process.env.NEXT_PUBLIC_API_BASE_URL ?? '';

export default function CustomerHomePage() {
  return (
    <main className="min-h-screen bg-page px-5 pb-10 pt-5 sm:px-8 lg:px-12">
      <header className="mx-auto flex w-full max-w-7xl items-center justify-between border-b border-line pb-5">
        <a className="inline-flex items-center gap-3 text-sm font-semibold tracking-tight" href="#top">
          <span aria-hidden="true" className="grid h-9 w-9 grid-cols-2 gap-1 rounded-xl bg-vivid-cobalt p-2">
            <span className="rounded-sm bg-bright-white" />
            <span className="rounded-sm bg-sunny-yellow" />
            <span className="rounded-sm bg-vibrant-coral" />
            <span className="rounded-sm bg-bright-white" />
          </span>
          <span>In theo cách của bạn</span>
        </a>
        <a
          className="hidden items-center gap-2 text-sm font-medium text-deep-ink transition-colors hover:text-vivid-cobalt sm:inline-flex"
          href="#ket-noi"
        >
          Kiểm tra kết nối
          <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
        </a>
      </header>

      <section
        id="top"
        className="mx-auto grid w-full max-w-7xl gap-10 py-10 sm:py-14 lg:grid-cols-[1.02fr_0.98fr] lg:items-center lg:gap-16 lg:py-20"
      >
        <div className="max-w-2xl">
          <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-line bg-bright-white px-3.5 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted">
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-vibrant-coral" />
            Không gian sáng tạo
          </div>
          <h1 className="max-w-[12ch] text-5xl font-semibold leading-[1.04] tracking-[-0.055em] text-deep-ink sm:text-6xl lg:text-7xl">
            Một hình ảnh.
            <span className="block text-vivid-cobalt">Dấu ấn của riêng bạn.</span>
          </h1>
          <p className="mt-6 max-w-xl text-base leading-7 text-muted sm:text-lg sm:leading-8">
            Cửa hàng sản phẩm in theo thiết kế đang được khởi tạo. Trang này là điểm bắt đầu để kiểm tra kết nối hệ thống.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <a
              className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-vivid-cobalt px-5 py-3 text-sm font-semibold text-bright-white transition-transform hover:-translate-y-0.5"
              href="#ket-noi"
            >
              Xem trạng thái kết nối
              <MoveUpRight aria-hidden="true" className="h-4 w-4" />
            </a>
            <span className="inline-flex items-center gap-2 px-2 text-sm text-muted">
              <ImagePlus aria-hidden="true" className="h-4 w-4" />
              Hình minh họa, chưa phải sản phẩm
            </span>
          </div>

          <div id="ket-noi" className="mt-10 scroll-mt-8">
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-muted">
              Kết nối hệ thống
            </p>
            <BackendConnection apiBaseUrl={apiBaseUrl} />
          </div>
        </div>

        <div className="relative mx-auto w-full max-w-xl">
          <div className="absolute -right-2 top-6 z-10 hidden rotate-3 rounded-lg bg-sunny-yellow px-4 py-2 text-xs font-bold tracking-wide text-deep-ink shadow-sm sm:block">
            BẢN PHÁC THẢO
          </div>
          <div className="customer-grid relative aspect-[1.08/1] overflow-hidden rounded-[2rem] border border-line bg-ice-white p-5 sm:p-8">
            <div className="absolute left-5 top-5 flex items-center gap-2 rounded-full bg-bright-white/90 px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted sm:left-8 sm:top-8">
              Khu vực thiết kế
            </div>
            <div className="absolute inset-[18%] rounded-[1.4rem] border border-dashed border-vivid-cobalt/40 bg-bright-white/80 shadow-[0_22px_70px_-40px_rgba(27,33,48,0.38)]">
              <div aria-hidden="true" className="absolute -left-1.5 -top-1.5 h-3 w-3 border-l-2 border-t-2 border-vivid-cobalt" />
              <div aria-hidden="true" className="absolute -right-1.5 -top-1.5 h-3 w-3 border-r-2 border-t-2 border-vivid-cobalt" />
              <div aria-hidden="true" className="absolute -bottom-1.5 -left-1.5 h-3 w-3 border-b-2 border-l-2 border-vivid-cobalt" />
              <div aria-hidden="true" className="absolute -bottom-1.5 -right-1.5 h-3 w-3 border-b-2 border-r-2 border-vivid-cobalt" />
              <div aria-hidden="true" className="absolute left-[17%] top-[20%] h-[43%] w-[43%] rotate-[-9deg] rounded-[1.8rem] bg-vivid-cobalt sm:rounded-[2.4rem]" />
              <div aria-hidden="true" className="absolute bottom-[15%] right-[14%] h-[38%] w-[38%] rounded-full bg-vibrant-coral" />
              <div aria-hidden="true" className="absolute right-[23%] top-[12%] h-[23%] w-[23%] rotate-12 rounded-[1rem] bg-sunny-yellow sm:rounded-[1.4rem]" />
              <div aria-hidden="true" className="absolute bottom-[28%] left-[29%] h-[18%] w-[18%] rounded-full border-[8px] border-bright-white sm:border-[12px]" />
            </div>
            <div className="absolute bottom-5 left-5 flex items-center gap-2 text-xs font-medium text-muted sm:bottom-8 sm:left-8">
              <ArrowDownRight aria-hidden="true" className="h-4 w-4 text-vivid-cobalt" />
              Kích thước vùng in sẽ phụ thuộc sản phẩm
            </div>
          </div>
          <p className="mt-3 text-right text-xs text-muted">
            Minh họa giao diện · không đại diện cho bản in thực tế
          </p>
        </div>
      </section>

      <footer className="mx-auto flex w-full max-w-7xl flex-col gap-2 border-t border-line pt-5 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
        <span>Khởi tạo nền tảng thương mại sản phẩm in theo yêu cầu</span>
        <span>Customer storefront · Foundation</span>
      </footer>
    </main>
  );
}
