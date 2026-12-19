'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiProblemMessage } from '@/lib/api';

const loginSchema = z.object({ email: z.email('Nhập email hợp lệ.'), password: z.string().min(1, 'Nhập mật khẩu.') });
type LoginValues = z.infer<typeof loginSchema>;

export default function AdminLoginPage() {
  const router = useRouter();
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const { register, handleSubmit, formState: { errors } } = useForm<LoginValues>({ resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '' } });

  useEffect(() => {
    setHydrated(true);
  }, []);

  const submit = handleSubmit(async (values) => {
    setBusy(true);
    setServerError('');
    try {
      const response = await fetch('/api/v1/admin/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(values), credentials: 'same-origin' });
      if (!response.ok) {
        setServerError(await apiProblemMessage(response, 'Không thể đăng nhập. Vui lòng thử lại.'));
        return;
      }
      router.replace('/');
      router.refresh();
    } catch {
      setServerError('Không thể kết nối dịch vụ xác thực.');
    } finally {
      setBusy(false);
    }
  });

  return <main className="grid min-h-screen bg-ice-white p-5 sm:place-items-center"><section className="mx-auto my-auto w-full max-w-[27rem] rounded-[2rem] border border-line bg-white p-6 shadow-[0_25px_80px_-50px_rgba(27,33,48,.4)] sm:p-9"><a href="/" className="flex items-center gap-3 font-semibold"><span className="grid h-10 w-10 place-items-center rounded-2xl bg-vivid-cobalt text-lg font-bold text-white">P</span>Studio quản trị</a><p className="mt-8 text-xs font-bold uppercase tracking-[0.16em] text-vivid-cobalt">Đăng nhập bảo mật</p><h1 className="mt-2 text-3xl font-semibold tracking-[-0.04em]">Chào bạn.</h1><p className="mt-2 text-sm leading-6 text-muted">Dùng tài khoản quản trị đã được cấp quyền catalog.</p><form method="post" action="/login" aria-busy={!hydrated || busy} className="mt-7" onSubmit={(event) => { if (!hydrated) { event.preventDefault(); return; } void submit(event); }}>
      <fieldset disabled={!hydrated || busy} className="m-0 grid min-w-0 gap-4 border-0 p-0">
      <div><label htmlFor="email" className="mb-1.5 block text-sm font-medium">Email</label><input id="email" type="email" autoComplete="username" {...register('email')} aria-invalid={!!errors.email} className="min-h-12 w-full rounded-xl border border-line bg-white px-3.5 text-sm outline-none transition focus:border-vivid-cobalt focus:ring-4 focus:ring-vivid-cobalt/10" />{errors.email && <p className="mt-1 text-xs text-[#B42318]">{errors.email.message}</p>}</div>
      <div><label htmlFor="password" className="mb-1.5 block text-sm font-medium">Mật khẩu</label><input id="password" type="password" autoComplete="current-password" {...register('password')} aria-invalid={!!errors.password} className="min-h-12 w-full rounded-xl border border-line bg-white px-3.5 text-sm outline-none transition focus:border-vivid-cobalt focus:ring-4 focus:ring-vivid-cobalt/10" />{errors.password && <p className="mt-1 text-xs text-[#B42318]">{errors.password.message}</p>}</div>
      {serverError && <p role="alert" className="rounded-xl bg-[#FFF0EB] px-3.5 py-3 text-sm text-[#9A3412]">{serverError}</p>}
      <button disabled={busy} className="min-h-12 w-full rounded-xl bg-vivid-cobalt px-4 text-sm font-semibold text-white transition hover:bg-[#194BC8] disabled:cursor-wait disabled:opacity-70">{busy ? 'Đang xác thực…' : 'Đăng nhập'}</button>
      </fieldset>
      <noscript><p className="mt-4 text-sm text-muted">Bật JavaScript để đăng nhập an toàn.</p></noscript>
    </form><p className="mt-5 text-xs leading-5 text-muted">Phiên đăng nhập được giữ trong cookie HttpOnly cùng miền. Quyền truy cập vẫn được kiểm tra tại API.</p></section></main>;
}
