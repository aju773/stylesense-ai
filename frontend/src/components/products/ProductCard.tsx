import { Link } from "react-router";
import type { WishlistSource } from "../../api/wishlist";
import { formatPrice } from "../../lib/product";
import AddToBag, { type Choice } from "../cart/AddToBag";
import ProductPhoto from "../common/ProductPhoto";
import SaveButton from "../wishlist/SaveButton";

export interface CardProduct {
  id: number;
  name: string;
  slug: string;
  brand: string;
  price: string;
  discount_price: string | null;
  image_url: string | null;
  stock: number;
  sizes: string[];
  colors: string[];
  rating?: string;
}

interface ProductCardProps {
  product: Omit<CardProduct, "image_url"> & { image_url?: string | null };
  reason?: string | null;
  showAddToBag?: boolean;
  layout?: "grid" | "row";
  saveSource?: WishlistSource;
  choice?: Choice;
  onChoice?: (choice: Choice) => void;
}

function Price({ product }: { product: CardProduct }) {
  return product.discount_price ? (
    <span className="flex items-baseline gap-2">
      <span className="text-sm font-semibold text-[#1A1A1A]">
        {formatPrice(product.discount_price)}
      </span>
      <span className="text-xs text-[#AAA] line-through">{formatPrice(product.price)}</span>
    </span>
  ) : (
    <span className="text-sm font-semibold text-[#1A1A1A]">{formatPrice(product.price)}</span>
  );
}

function Reason({ text, clamp }: { text: string; clamp?: boolean }) {
  return (
    <p className={`text-xs leading-relaxed text-[#777] ${clamp ? "line-clamp-2" : ""}`}>
      <span className="mr-1 text-[#6366F1]">✦</span>
      {text}
    </p>
  );
}

function OutOfStockBadge() {
  return (
    <div className="absolute inset-x-0 top-1/2 z-10 flex -translate-y-1/2 justify-center">
      <span className="bg-[#E5E2E1]/90 backdrop-blur px-4 py-2 text-[10px] font-semibold tracking-[0.15em] uppercase text-[#1A1A1A]">
        Out of Stock
      </span>
    </div>
  );
}

function RowLayout({
  product,
  reason,
  showAddToBag,
  saveSource,
  choice,
  onChoice,
}: { product: CardProduct } & Pick<
  ProductCardProps,
  "reason" | "showAddToBag" | "saveSource" | "choice" | "onChoice"
>) {
  const outOfStock = product.stock === 0;
  return (
    <div className="flex gap-4 py-4 first:pt-0">
      <Link
        to={`/products/${product.slug}`}
        className="relative block w-[104px] shrink-0 overflow-hidden rounded-lg bg-[#F5F5F5]"
      >
        <div className="aspect-[4/5]">
          <ProductPhoto
            src={product.image_url}
            alt={product.name}
            className={`w-full h-full ${outOfStock ? "opacity-60 grayscale-[30%]" : ""}`}
          />
        </div>
        {outOfStock && <OutOfStockBadge />}
      </Link>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-[10px] uppercase tracking-[0.12em] text-[#777]">
              {product.brand}
            </p>
            <Link
              to={`/products/${product.slug}`}
              className="block truncate text-sm text-[#1A1A1A] hover:underline"
            >
              {product.name}
            </Link>
          </div>
          <SaveButton className="shrink-0" source={saveSource} product={product} />
        </div>
        {reason && <Reason text={reason} />}
        <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
          <Price product={product} />
          {showAddToBag && (
            <div className="w-[150px]">
              <AddToBag product={product} choice={choice} onChoice={onChoice} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function GridLayout({
  product,
  reason,
  showAddToBag,
  saveSource,
}: { product: CardProduct } & Pick<
  ProductCardProps,
  "reason" | "showAddToBag" | "saveSource"
>) {
  const outOfStock = product.stock === 0;
  return (
    <div className="group relative flex flex-col">
      <Link to={`/products/${product.slug}`} className="block">
        <div className="relative mb-3 aspect-[4/5] overflow-hidden rounded-lg">
          <ProductPhoto
            src={product.image_url}
            alt={product.name}
            className={`w-full h-full ${outOfStock ? "opacity-60 grayscale-[30%]" : ""}`}
          />
          <div className="absolute inset-0 bg-black/0 transition-colors duration-200 group-hover:bg-black/5" />
          {outOfStock && <OutOfStockBadge />}
        </div>
        <div className={`space-y-1 ${outOfStock ? "opacity-60" : ""}`}>
          <p className="text-xs tracking-[0.1em] uppercase text-[#777]">{product.brand}</p>
          <h3 className="text-sm font-medium text-[#1A1A1A] transition-colors duration-150 group-hover:underline">
            {product.name}
          </h3>
          <Price product={product} />
          {product.rating != null && Number(product.rating) > 0 && (
            <p className="text-xs text-[#777]">★ {product.rating}</p>
          )}
          {reason && <Reason text={reason} clamp />}
        </div>
      </Link>

      <SaveButton
        className="absolute top-2 right-2 z-10 shadow-sm"
        source={saveSource}
        product={product}
      />

      {showAddToBag && (
        <div className="mt-2">
          <AddToBag product={product} />
        </div>
      )}
    </div>
  );
}

export default function ProductCard({
  product,
  reason,
  showAddToBag = false,
  layout = "grid",
  saveSource,
  choice,
  onChoice,
}: ProductCardProps) {
  const normalized: CardProduct = { ...product, image_url: product.image_url ?? null };
  return layout === "row" ? (
    <RowLayout
      product={normalized}
      reason={reason}
      showAddToBag={showAddToBag}
      saveSource={saveSource}
      choice={choice}
      onChoice={onChoice}
    />
  ) : (
    <GridLayout
      product={normalized}
      reason={reason}
      showAddToBag={showAddToBag}
      saveSource={saveSource}
    />
  );
}
