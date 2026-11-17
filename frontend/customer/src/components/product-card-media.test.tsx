import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProductCardMedia } from './product-card-media.js';

vi.mock('next/image', () => ({
  default: (props: React.ImgHTMLAttributes<HTMLImageElement>) => <img {...props} />,
}));

describe('ProductCardMedia', () => {
  afterEach(() => cleanup());
  it('shows a placeholder when no public image exists or delivery fails', () => {
    const { rerender } = render(<ProductCardMedia alt="Desk mat" />);
    expect(screen.getByText('Ảnh sản phẩm đang được cập nhật')).toBeTruthy();

    rerender(<ProductCardMedia source="https://res.cloudinary.com/test/thumbnail.jpg" alt="Desk mat" />);
    fireEvent.error(screen.getByRole('img', { name: 'Desk mat' }));
    expect(screen.getByText('Ảnh sản phẩm đang được cập nhật')).toBeTruthy();
    expect(screen.queryByRole('img', { name: 'Desk mat' })).toBeNull();
  });
});
