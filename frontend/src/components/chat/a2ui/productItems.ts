import { z } from "zod";
import { CommonSchemas } from "@a2ui/web_core/v1_0";
import type { ChatProductCard } from "../../../api/chat";

export const productItemsSchema = z.array(
  z.object({
    product: CommonSchemas.DynamicValue,
    onSelect: CommonSchemas.Action,
  }),
);

export function loadedProducts(items: { product?: unknown }[]): ChatProductCard[] {
  return items
    .map((item) => item.product as ChatProductCard | undefined)
    .filter((product): product is ChatProductCard => !!product);
}
