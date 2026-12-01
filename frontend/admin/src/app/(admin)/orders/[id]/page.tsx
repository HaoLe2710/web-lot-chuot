import { OrderDetail } from '@/components/order-detail';

export default async function OrderPage({ params }: Readonly<{ params: Promise<{ id: string }> }>) {
  const { id } = await params;
  return <OrderDetail orderId={id} />;
}
