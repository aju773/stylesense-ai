import { z } from "zod";
import { createComponentImplementation } from "@a2ui/react";
import { loadedProducts, productItemsSchema } from "./productItems";
import PicksBlock from "../PicksBlock";

export const ProductCarouselApi = {
  name: "ProductCarousel",
  schema: z.object({
    products: productItemsSchema,
  }),
};

export const ProductCarousel = createComponentImplementation(ProductCarouselApi, ({ props }) => (
  <PicksBlock
    products={loadedProducts(props.products)}
  />
));
