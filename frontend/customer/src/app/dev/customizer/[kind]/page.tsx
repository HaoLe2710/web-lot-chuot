import { notFound } from 'next/navigation';
import { ProductCustomizer } from '@/components/product-customizer';
import { customizerFixture } from '@/lib/customizer-fixtures';

type PageProps = Readonly<{ params: Promise<{ kind: string }> }>;

export default async function CustomizerDevelopmentPage({ params }: PageProps) {
  if (process.env.NODE_ENV === 'production') notFound();
  const { kind } = await params;
  if (kind !== 'phone-case' && kind !== 'desk-mat') notFound();
  return <main className="customizer-page"><ProductCustomizer product={customizerFixture(kind)} /></main>;
}
