import { z } from "zod";
import { createComponentImplementation } from "@a2ui/react";
import { CommonSchemas } from "@a2ui/web_core/v1_0";
import type { ChatProductCard } from "../../../api/chat";
import { formatPrice } from "../../../lib/product";
import ProductCard from "../../products/ProductCard";

export const OutfitBoardApi = {
  name: "OutfitBoard",
  schema: z.object({
    name: z.string(),
    items: z.array(
      z.object({
        product: CommonSchemas.DynamicValue,
        onSelect: CommonSchemas.Action,
      }),
    ),
    total: CommonSchemas.DynamicValue,
  }),
};

export const OutfitBoard = createComponentImplementation(OutfitBoardApi, ({ props }) => {
  const items = props.items
    .map((item) => item.product as ChatProductCard | undefined)
    .filter((product): product is ChatProductCard => !!product);
  return (
    <div className="ml-11 mt-4 border-l-2 border-[#6366F1]/30 pl-5">
      <p className="text-[10px] uppercase tracking-[0.15em] text-[#777]">Complete look</p>
      <h3 className="mb-3 text-base font-semibold text-[#1A1A1A]">{props.name}</h3>
      <div className="divide-y divide-[#E5E5E5]">
        {items.map((p) => (
          <ProductCard key={p.id} product={p} reason={p.reason} showAddToBag saveSource="ai" layout="row" />
        ))}
      </div>
      {typeof props.total === "string" && (
        <p className="mt-3 flex justify-between border-t border-[#E5E5E5] pt-3 text-sm">
          <span className="text-[#777]">Total for {items.length} items</span>
          <span className="font-semibold text-[#1A1A1A]">{formatPrice(props.total)}</span>
        </p>
      )}
    </div>
  );
});
