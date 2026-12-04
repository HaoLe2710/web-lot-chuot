'use client';

export default function ErrorPage({
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  return (
    <main className="grid min-h-screen place-items-center bg-paper px-6">
      <section className="w-full max-w-lg border-t border-line py-8">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Không tải được trang</h1>
        <p className="mt-3 text-sm leading-6 text-muted">Hãy thử tải lại nội dung.</p>
        <button
          className="mt-6 min-h-12 bg-ink px-5 py-3 text-sm font-semibold text-white"
          onClick={retry}
          type="button"
        >
          Thử lại
        </button>
      </section>
    </main>
  );
}
