import { ProductEditor } from '@/components/product-editor';

export default async function EditProductPage({ params, searchParams }: Readonly<{ params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }>) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const initialTab = query.tab === 'variants' || query.tab === 'media' ? query.tab : 'info';
  return <ProductEditor productId={id} initialTab={initialTab} />;
}
