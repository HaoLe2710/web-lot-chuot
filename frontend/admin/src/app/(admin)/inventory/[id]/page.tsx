import { InventoryItemDetail } from '@/components/inventory-item-detail';

export default async function InventoryItemPage({ params }: Readonly<{ params: Promise<{ id: string }> }>) {
  const { id } = await params;
  return <InventoryItemDetail itemId={id} />;
}
