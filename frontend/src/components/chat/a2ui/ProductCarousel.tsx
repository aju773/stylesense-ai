import { z } from "zod";
import { createComponentImplementation } from "@a2ui/react";
import { CommonSchemas } from "@a2ui/web_core/v1_0";
import type { ChatProductCard } from "../../../api/chat";
import { formatPrice } from "../../../lib/product";

export const ProductCarouselApi = {
  name: "ProductCarousel",
  schema: z.object({
    products: z.array(
      z.object({
        product: CommonSchemas.DynamicValue,
        onSelect: CommonSchemas.Action,
      }),
    ),
  }),
};

export const ProductCarousel = createComponentImplementation(ProductCarouselApi, ({ props }) => (
  <div data-a2ui="product-carousel" className="flex snap-x gap-4 overflow-x-auto pb-2">
    {props.products.map((item) => {
      const product = item.product as ChatProductCard | undefined;
      if (!product) return null;
      return (
        <button
          key={product.id}
          type="button"
          onClick={() => item.onSelect()}
          className="w-44 shrink-0 snap-start text-left"
        >
          <div className="aspect-[4/5] overflow-hidden rounded-lg bg-[#F5F5F5]">
            {product.image_url && (
              <img src={product.image_url} alt="" className="h-full w-full object-cover" />
            )}
          </div>
          <p className="mt-2.5 text-[10px] uppercase tracking-[0.15em] text-[#777]">{product.brand}</p>
          <p className="mt-1 text-sm text-[#1A1A1A]">{product.name}</p>
          <p className="mt-1 text-sm font-semibold text-[#1A1A1A]">
            {formatPrice(product.discount_price ?? product.price)}
          </p>
          {product.reason && <p className="mt-1 text-xs leading-relaxed text-[#777]">{product.reason}</p>}
        </button>
      );
    })}
  </div>
));
