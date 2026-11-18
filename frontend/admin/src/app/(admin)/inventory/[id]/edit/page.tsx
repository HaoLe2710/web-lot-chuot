import { InventoryItemForm } from '@/components/inventory-item-form';

export default async function EditInventoryItemPage({ params }: Readonly<{ params: Promise<{ id: string }> }>) {
  const { id } = await params;
  return <InventoryItemForm itemId={id} />;
}
