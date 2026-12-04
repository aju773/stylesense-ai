import { useCallback, useState } from "react";
import { Link } from "react-router";
import type { CartItem } from "../../api/cart";
import { useAddToCart, useRemoveCartItem, useUpdateCartItem } from "../../hooks/useCart";
import { useMe } from "../../hooks/useMe";
import Toast from "../common/Toast";
import type { CardProduct } from "../products/ProductCard";

export function addErrorMessage(error: unknown): string {
  const detail = (error as { response?: { data?: { detail?: string } } }).response?.data?.detail;
  return detail ?? "Couldn't add to bag. Please try again.";
}

export interface Choice {
  size: string | null;
  color: string | null;
}

function preferredSize(product: CardProduct, picked: Choice, profileSize?: string | null) {
  return picked.size ?? (profileSize && product.sizes.includes(profileSize) ? profileSize : null);
}

export function resolveChoice(product: CardProduct, picked: Choice, profileSize?: string | null) {
  const size =
    preferredSize(product, picked, profileSize) ?? (product.sizes.length > 1 ? null : product.sizes[0] ?? "");
  const color = picked.color ?? (product.colors.length > 1 ? null : product.colors[0] ?? "");
  return size !== null && color !== null ? { size, color } : null;
}

export default function AddToBag({
  product,
  choice,
  onChoice,
}: {
  product: CardProduct;
  choice?: Choice;
  onChoice?: (choice: Choice) => void;
}) {
  const [open, setOpen] = useState(false);
  const [ownChoice, setOwnChoice] = useState<Choice>({ size: null, color: null });
  const picked = choice ?? ownChoice;
  const setPicked = onChoice ?? setOwnChoice;
  const color = picked.color;
  const setSize = (size: string) => setPicked({ ...picked, size });
  const setColor = (c: string) => setPicked({ ...picked, color: c });
  const [line, setLine] = useState<CartItem | null>(null);
  const [toast, setToast] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const addToCart = useAddToCart();
  const removeItem = useRemoveCartItem();
  const updateItem = useUpdateCartItem();
  const profileSize = useMe().data?.style_preferences?.size;
  const closeToast = useCallback(() => setToast(false), []);

  const needsSize = product.sizes.length > 1;
  const needsColor = product.colors.length > 1;
  const size = preferredSize(product, picked, profileSize);
  const resolved = resolveChoice(product, picked, profileSize);

  if (product.stock === 0) {
    return (
      <span className="inline-flex w-full items-center justify-center border border-[#E5E5E5] px-4 py-2 text-[11px] uppercase tracking-[0.12em] text-[#AAA]">
        Out of stock
      </span>
    );
  }

  function handleAdd() {
    if (!resolved) return;
    const { size: chosenSize, color: chosenColor } = resolved;
    setError(null);
    addToCart.mutate(
      {
        product_id: product.id,
        size: chosenSize,
        color: chosenColor,
        quantity: 1,
        optimisticProduct: product,
      },
      {
        onSuccess: (cart) => {
          setOpen(false);
          setLine(
            cart.items.find(
              (item) =>
                item.product.id === product.id &&
                item.size === chosenSize &&
                item.color === chosenColor
            ) ?? null
          );
          setToast(true);
        },
        onError: (err) => setError(addErrorMessage(err)),
      }
    );
  }

  function undo() {
    if (!line) return;
    const reset = { onSuccess: () => setLine(null) };
    setToast(false);
    if (line.quantity > 1) updateItem.mutate({ itemId: line.id, quantity: line.quantity - 1 }, reset);
    else removeItem.mutate(line.id, reset);
  }

  const errorLine = error && (
    <p role="alert" className="mt-1.5 text-[11px] text-[#B3261E]">
      {error}
    </p>
  );

  const toastEl = toast && (
    <Toast onClose={closeToast}>
      <span>Added</span>
      <Link to="/cart" className="underline">
        View cart
      </Link>
      {line && (
        <button type="button" onClick={undo} className="underline">
          Undo
        </button>
      )}
    </Toast>
  );

  if (line) {
    return (
      <>
        <span className="inline-flex w-full items-center justify-center gap-1.5 border border-[#2D8A4E] px-4 py-2 text-[11px] uppercase tracking-[0.12em] text-[#2D8A4E]">
          ✓ In your bag
        </span>
        {toastEl}
      </>
    );
  }

  if (!open) {
    return (
      <>
        <button
          type="button"
          disabled={addToCart.isPending}
          onClick={() => (needsSize || needsColor ? setOpen(true) : handleAdd())}
          className="w-full bg-[#1A1A1A] px-4 py-2 text-[11px] uppercase tracking-[0.12em] text-white transition-opacity hover:opacity-85 disabled:opacity-50"
        >
          {addToCart.isPending ? "Adding…" : "Add to Bag"}
        </button>
        {errorLine}
        {toastEl}
      </>
    );
  }

  return (
    <div className="border border-[#E5E5E5] bg-[#F9F7F4] p-2.5">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[10px] uppercase tracking-[0.12em] text-[#777]">
          {needsSize && needsColor ? "Size & colour" : needsSize ? "Size" : "Colour"}
        </span>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="text-xs text-[#AAA] hover:text-[#1A1A1A]"
        >
          ✕
        </button>
      </div>
      {needsSize && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {product.sizes.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSize(s)}
              aria-pressed={size === s}
              className={`min-w-[34px] border px-2 py-1 text-[11px] transition-colors ${
                size === s
                  ? "border-[#1A1A1A] bg-[#1A1A1A] text-white"
                  : "border-[#E5E5E5] bg-white text-[#333] hover:border-[#1A1A1A]"
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      )}
      {needsColor && (
        <div className="mb-2 flex flex-wrap gap-2">
          {product.colors.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setColor(c)}
              aria-label={c}
              aria-pressed={color === c}
              title={c}
              className={`h-6 w-6 rounded-full border-2 transition-all ${
                color === c
                  ? "ring-2 ring-[#1A1A1A] ring-offset-1 border-[#1A1A1A]"
                  : "border-[#E5E5E5] hover:border-[#AAA]"
              }`}
              style={{ backgroundColor: c.toLowerCase() }}
            />
          ))}
        </div>
      )}
      <button
        type="button"
        disabled={!resolved || addToCart.isPending}
        onClick={handleAdd}
        className="w-full bg-[#1A1A1A] px-3 py-1.5 text-[11px] uppercase tracking-[0.12em] text-white disabled:opacity-30"
      >
        {addToCart.isPending ? "Adding…" : "Add"}
      </button>
      {errorLine}
    </div>
  );
}
