import { OrderDetailPage } from '../../../components/customer-commerce';
export const metadata = { title: 'Chi tiết đơn hàng | deskmat', robots: { index: false, follow: false } };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <OrderDetailPage id={(await params).id} />; }
