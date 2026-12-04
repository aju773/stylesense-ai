import { z } from "zod";
import { createComponentImplementation } from "@a2ui/react";
import { CommonSchemas } from "@a2ui/web_core/v1_0";
import type { ChatProductCard } from "../../../api/chat";
import PicksBlock from "../PicksBlock";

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
  <PicksBlock
    products={props.products
      .map((item) => item.product as ChatProductCard | undefined)
      .filter((product): product is ChatProductCard => !!product)}
  />
));
