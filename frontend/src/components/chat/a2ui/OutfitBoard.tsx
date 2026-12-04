import { useCallback, useState } from "react";
import { Link } from "react-router";
import { z } from "zod";
import { createComponentImplementation } from "@a2ui/react";
import { CommonSchemas } from "@a2ui/web_core/v1_0";
import type { ChatProductCard } from "../../../api/chat";
import { formatPrice } from "../../../lib/product";
import { useAddToCart } from "../../../hooks/useCart";
import { useMe } from "../../../hooks/useMe";
import { addErrorMessage, resolveChoice, type Choice } from "../../cart/AddToBag";
import Toast from "../../common/Toast";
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
  const [choices, setChoices] = useState<Record<number, Choice>>({});
  const [failures, setFailures] = useState<{ name: string; reason: string }[]>([]);
  const [summary, setSummary] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const addToCart = useAddToCart();
  const profileSize = useMe().data?.style_preferences?.size;
  const closeToast = useCallback(() => setSummary(null), []);
  const empty: Choice = { size: null, color: null };
  const resolved = items.map((p) => resolveChoice(p, choices[p.id] ?? empty, profileSize));
  const ready = resolved.some(Boolean) && resolved.every((r, i) => r || items[i].stock === 0);

  async function addAll() {
    setAdding(true);
    const failed: { name: string; reason: string }[] = [];
    for (const [i, p] of items.entries()) {
      const choice = resolved[i];
      if (!choice) {
        failed.push({ name: p.name, reason: "Out of stock" });
        continue;
      }
      try {
        await addToCart.mutateAsync({ product_id: p.id, ...choice, quantity: 1, optimisticProduct: p });
      } catch (err) {
        failed.push({ name: p.name, reason: addErrorMessage(err) });
      }
    }
    setAdding(false);
    setFailures(failed);
    setSummary(`Added ${items.length - failed.length} of ${items.length}`);
  }

  return (
    <div className="ml-11 mt-4 border-l-2 border-[#6366F1]/30 pl-5">
      <p className="text-[10px] uppercase tracking-[0.15em] text-[#777]">Complete look</p>
      <h3 className="mb-3 text-base font-semibold text-[#1A1A1A]">{props.name}</h3>
      <div className="divide-y divide-[#E5E5E5]">
        {items.map((p) => (
          <ProductCard
            key={p.id}
            product={p}
            reason={p.reason}
            showAddToBag
            saveSource="ai"
            layout="row"
            choice={choices[p.id] ?? empty}
            onChoice={(c) => setChoices((prev) => ({ ...prev, [p.id]: c }))}
          />
        ))}
      </div>
      {typeof props.total === "string" && (
        <p className="mt-3 flex justify-between border-t border-[#E5E5E5] pt-3 text-sm">
          <span className="text-[#777]">Total for {items.length} items</span>
          <span className="font-semibold text-[#1A1A1A]">{formatPrice(props.total)}</span>
        </p>
      )}
      <button
        type="button"
        disabled={!ready || adding}
        onClick={addAll}
        className="mt-3 w-full bg-[#1A1A1A] px-4 py-2 text-[11px] uppercase tracking-[0.12em] text-white disabled:opacity-30"
      >
        {adding ? "Adding…" : "Add whole outfit"}
      </button>
      {!ready && <p className="mt-1.5 text-[11px] text-[#777]">Pick a size and colour for each item first.</p>}
      {failures.length > 0 && (
        <ul role="alert" className="mt-1.5 text-[11px] text-[#B3261E]">
          {failures.map((f) => (
            <li key={f.name}>
              {f.name}: {f.reason}
            </li>
          ))}
        </ul>
      )}
      {summary && (
        <Toast onClose={closeToast}>
          <span>{summary}</span>
          <Link to="/cart" className="underline">
            View cart
          </Link>
        </Toast>
      )}
    </div>
  );
});
