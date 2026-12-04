import { z } from "zod";
import { Link } from "react-router";
import { createComponentImplementation } from "@a2ui/react";
import { loadedProducts, productItemsSchema } from "./productItems";
import type { ChatProductCard } from "../../../api/chat";
import { formatPrice } from "../../../lib/product";
import ProductActions from "./ProductActions";

export const ComparisonTableApi = {
  name: "ComparisonTable",
  schema: z.object({
    products: productItemsSchema,
  }),
};

const ROWS: [string, (p: ChatProductCard) => string][] = [
  ["Price", (p) => formatPrice(p.discount_price ?? p.price)],
  ["Brand", (p) => p.brand],
  ["Sizes", (p) => p.sizes.join(", ") || "—"],
  ["Colors", (p) => p.colors.join(", ") || "—"],
  ["Stock", (p) => (p.stock > 0 ? "In stock" : "Out of stock")],
  ["Verdict", (p) => p.reason ?? "—"],
];

export const ComparisonTable = createComponentImplementation(ComparisonTableApi, ({ props }) => {
  const products = loadedProducts(props.products);
  return (
    <div className="ml-11 mt-4 overflow-x-auto">
      <table className="w-full border-collapse text-left text-sm">
        <thead>
          <tr>
            <th scope="col" className="w-20" />
            {products.map((p, i) => (
              <th key={p.id} scope="col" className="border-b border-[#E5E5E5] p-2 align-bottom font-semibold text-[#1A1A1A]">
                {i === 0 && (
                  <span className="mb-1 block text-[10px] uppercase tracking-[0.15em] text-[#6366F1]">Best pick</span>
                )}
                <Link to={`/products/${p.slug}`} className="hover:underline">
                  {p.name}
                </Link>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ROWS.map(([label, cell]) => (
            <tr key={label} className="border-b border-[#E5E5E5]">
              <th scope="row" className="p-2 text-[10px] font-normal uppercase tracking-[0.15em] text-[#777]">
                {label}
              </th>
              {products.map((p, i) => (
                <td key={p.id} className={`p-2 text-[#1A1A1A] ${i === 0 ? "bg-[#6366F1]/5" : ""}`}>
                  {cell(p)}
                </td>
              ))}
            </tr>
          ))}
          <tr>
            <th scope="row" className="p-2">
              <span className="sr-only">Actions</span>
            </th>
            {products.map((p) => (
              <td key={p.id} className="p-2 align-top">
                <ProductActions product={p} />
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
});
