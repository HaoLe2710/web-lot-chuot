'use client';

export default function ErrorPage({
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  return (
    <main className="grid min-h-screen place-items-center bg-ice-white px-6">
      <section className="w-full max-w-lg rounded-3xl border border-line bg-bright-white p-8 text-center">
        <h1 className="text-2xl font-semibold tracking-tight text-deep-ink">Không tải được bảng điều khiển</h1>
        <p className="mt-3 text-sm leading-6 text-muted">Hãy thử tải lại nội dung.</p>
        <button
          className="mt-6 min-h-10 rounded-xl bg-vivid-cobalt px-5 py-2.5 text-sm font-semibold text-bright-white"
          onClick={retry}
          type="button"
        >
          Thử lại
        </button>
      </section>
    </main>
  );
}
