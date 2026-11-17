import { ProductEditor } from '@/components/product-editor';

export default async function EditProductPage({ params }: Readonly<{ params: Promise<{ id: string }> }>) {
  const { id } = await params;
  return <ProductEditor productId={id} />;
}
