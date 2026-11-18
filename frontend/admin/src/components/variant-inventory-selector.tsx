'use client';

import { useEffect, useState } from 'react';
import type { InventoryItem } from '@pod/global';
import { api } from '@/lib/api';

export function VariantInventorySelector({
  value,
  items,
  onChange,
  disabled = false,
  label,
}: Readonly<{
  value: string | null;
  items: InventoryItem[];
  onChange: (id: string | null) => void;
  disabled?: boolean;
  label: string;
}>) {
  const [search, setSearch] = useState('');
  const [choices, setChoices] = useState(items);
  const [searchError, setSearchError] = useState('');

  useEffect(() => setChoices(items), [items]);
  useEffect(() => {
    const searchTerm = search.trim();
    if (!searchTerm) {
      setChoices(items);
      setSearchError('');
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      void api.GET('/api/v1/admin/inventory/items', { params: { query: { page: 1, pageSize: 100, status: 'ACTIVE', sort: 'code', search: searchTerm } } })
        .then((result) => {
          if (!active) return;
          if (result.error) {
            setSearchError(result.error.detail ?? 'Không thể tìm vật tư.');
          } else {
            setChoices(result.data.data);
            setSearchError('');
          }
        })
        .catch(() => { if (active) setSearchError('Không thể tìm vật tư lúc này.'); });
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [items, search]);

  return <div>
    <label className="mb-1 block text-[11px] font-semibold" htmlFor={label}>{label.startsWith('Vật tư') ? label : `Vật tư liên kết ${label}`}</label>
    <input type="search" aria-label={`Tìm ${label}`} disabled={disabled} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm theo mã hoặc tên vật tư" className="mb-2 min-h-9 w-full rounded-lg border border-line px-3 text-xs disabled:bg-ice-white" />
    {searchError && <p role="alert" className="mb-2 text-[10px] text-[#9A3412]">{searchError}</p>}
    <select id={label} aria-label={label} disabled={disabled} value={value ?? ''} onChange={(event) => onChange(event.target.value || null)} className="min-h-10 w-full rounded-lg border border-line bg-white px-3 text-sm disabled:bg-ice-white">
      <option value="">Không liên kết vật tư</option>
      {value && !choices.some((item) => item.id === value) && <option value={value}>Vật tư đã liên kết ({value})</option>}
      {choices.map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name} · Available {item.availableQty} {item.unit}</option>)}
    </select>
    <p className="mt-1 text-[10px] text-muted">Mapping chỉ xác định phôi cơ sở; tạo hoặc xuất bản sản phẩm không tự động trừ tồn kho.</p>
  </div>;
}
