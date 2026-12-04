import type { CardProduct } from "../components/products/ProductCard";

export function addErrorMessage(error: unknown): string {
  const detail = (error as { response?: { data?: { detail?: string } } }).response?.data?.detail;
  return detail ?? "Couldn't add to bag. Please try again.";
}

export interface Choice {
  size: string | null;
  color: string | null;
}

export function preferredSize(product: CardProduct, picked: Choice, profileSize?: string | null) {
  return picked.size ?? (profileSize && product.sizes.includes(profileSize) ? profileSize : null);
}

export function resolveChoice(product: CardProduct, picked: Choice, profileSize?: string | null) {
  const size =
    preferredSize(product, picked, profileSize) ?? (product.sizes.length > 1 ? null : product.sizes[0] ?? "");
  const color = picked.color ?? (product.colors.length > 1 ? null : product.colors[0] ?? "");
  return size !== null && color !== null ? { size, color } : null;
}
