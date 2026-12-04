import { Link } from "react-router";
import AddToBag from "../../cart/AddToBag";
import type { CardProduct } from "../../products/ProductCard";
import SaveButton from "../../wishlist/SaveButton";

export default function ProductActions({ product }: { product: CardProduct }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        <SaveButton product={product} source="ai" className="border border-[#E5E5E5]" />
        <Link
          to={`/products/${product.slug}`}
          aria-label={`View ${product.name}`}
          className="text-[10px] font-semibold uppercase tracking-[0.15em] text-[#1A1A1A] hover:underline"
        >
          View
        </Link>
      </div>
      <AddToBag product={product} />
    </div>
  );
}
