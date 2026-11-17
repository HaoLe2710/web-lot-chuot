import { ArrowRight, Boxes, Layers3, Tags } from 'lucide-react';

const sections = [
  { href: '/products', title: 'Sản phẩm', detail: 'Tạo bản nháp, quản lý biến thể và xuất bản.', icon: Boxes, color: 'bg-[#EAF0FF] text-vivid-cobalt' },
  { href: '/categories', title: 'Danh mục', detail: 'Sắp xếp cây danh mục cho cửa hàng.', icon: Layers3, color: 'bg-[#FFF0EB] text-[#D94D31]' },
  { href: '/product-types', title: 'Loại sản phẩm', detail: 'Định nghĩa nhóm sản phẩm linh hoạt.', icon: Tags, color: 'bg-[#FFF8D6] text-deep-ink' },
];

export default function AdminHomePage() {
  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-vivid-cobalt">Catalog workspace</p><h1 className="mt-2 text-3xl font-semibold tracking-[-0.04em] sm:text-4xl">Chào mừng trở lại.</h1><p className="mt-2 max-w-xl text-sm leading-6 text-muted">Quản lý nội dung sản phẩm POD từ một nơi. Dữ liệu hiển thị được lấy từ backend đang kết nối.</p></div>
        <a href="/products/new" className="inline-flex min-h-11 w-fit items-center gap-2 rounded-xl bg-vivid-cobalt px-4 text-sm font-semibold text-white shadow-sm hover:bg-[#194BC8]">Tạo sản phẩm <ArrowRight className="h-4 w-4" /></a>
      </div>
      <section aria-label="Khu vực quản trị catalog" className="mt-8 grid gap-4 md:grid-cols-3">
        {sections.map(({ href, title, detail, icon: Icon, color }) => <a key={href} href={href} className="group rounded-3xl border border-line bg-white p-5 transition-shadow hover:shadow-[0_18px_55px_-35px_rgba(27,33,48,.35)] sm:p-6"><span className={`grid h-11 w-11 place-items-center rounded-2xl ${color}`}><Icon className="h-5 w-5" aria-hidden="true" /></span><h2 className="mt-5 flex items-center justify-between font-semibold">{title}<ArrowRight className="h-4 w-4 text-muted transition-transform group-hover:translate-x-1" /></h2><p className="mt-2 text-sm leading-6 text-muted">{detail}</p></a>)}
      </section>
      <section className="mt-7 rounded-3xl border border-line bg-white p-5 sm:p-7"><p className="text-xs font-bold uppercase tracking-[0.15em] text-muted">Nguyên tắc catalog</p><div className="mt-4 grid gap-4 text-sm leading-6 text-deep-ink/80 sm:grid-cols-3"><p><strong className="text-deep-ink">Bản nháp trước.</strong><br />Sản phẩm chỉ xuất hiện với khách sau khi backend xác nhận đủ điều kiện xuất bản.</p><p><strong className="text-deep-ink">Giá từ biến thể.</strong><br />Mỗi mức giá được lưu dưới dạng decimal chính xác, không tính bằng số thực.</p><p><strong className="text-deep-ink">Thông số in chưa cấu hình.</strong><br />Không có thông số sản xuất nào được tự điền vào sản phẩm.</p></div></section>
    </div>
  );
}
