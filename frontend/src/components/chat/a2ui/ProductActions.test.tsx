import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { fetchWishlist, toggleWishlist } from "../../../api/wishlist";
import { addCartItem, removeCartItem, updateCartItem } from "../../../api/cart";
import ProductActions from "./ProductActions";

vi.mock("../../../context/AuthContext", () => ({ useAuth: () => ({ isAuthenticated: true }) }));
vi.mock("../../../api/wishlist", () => ({
  fetchWishlist: vi.fn(async () => []),
  toggleWishlist: vi.fn(async () => ({ saved: true, product_id: 7, item: null })),
}));

vi.mock("../../../api/auth", () => ({
  getMe: vi.fn(async () => ({ id: 1, style_preferences: { size: "M" } })),
}));
vi.mock("../../../api/cart", () => ({
  fetchCart: vi.fn(async () => ({ items: [], totals: {} })),
  addCartItem: vi.fn(),
  removeCartItem: vi.fn(async () => ({ items: [], totals: {} })),
  updateCartItem: vi.fn(async () => ({ items: [], totals: {} })),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const product = {
  id: 7,
  name: "Linen Shirt",
  slug: "linen-shirt",
  brand: "Acme",
  price: "999.00",
  discount_price: null,
  image_url: null,
  stock: 5,
  sizes: ["S", "M", "L"],
  colors: ["Black", "White"],
};

function renderActions(p: typeof product = product) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <ProductActions product={p} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function cartWith(quantity: number) {
  return {
    items: [
      {
        id: 42,
        product,
        size: "M",
        color: "Black",
        quantity,
        unit_price: "999.00",
        line_total: "999.00",
        added_at: "",
      },
    ],
    totals: {},
  };
}

test("heart wishlists the product with source ai, and the link opens its page", async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <ProductActions product={product} />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  const heart = screen.getByRole("button", { name: "Save Linen Shirt to wishlist" });
  expect(heart.getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(heart);

  await waitFor(() =>
    expect(toggleWishlist).toHaveBeenCalledWith({ product_id: 7, source: "ai" }),
  );
  expect(screen.getByRole("link", { name: /View Linen Shirt/ }).getAttribute("href")).toBe(
    "/products/linen-shirt",
  );
});

test("heart shows saved when the product is already in the wishlist", async () => {
  vi.mocked(fetchWishlist).mockResolvedValueOnce([
    { id: 1, product, source: "manual", in_stock: true, added_at: "2026-01-01T00:00:00Z" },
  ]);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <ProductActions product={product} />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  expect(await screen.findByRole("button", { name: "Remove Linen Shirt from wishlist" })).toBeTruthy();
});

test("select pre-picks the profile size and Add stays disabled until a colour is chosen", async () => {
  vi.mocked(addCartItem).mockResolvedValueOnce(cartWith(1) as never);
  renderActions();

  fireEvent.click(screen.getByRole("button", { name: "Add to Bag" }));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "M" }).getAttribute("aria-pressed")).toBe("true"),
  );
  const add = screen.getByRole("button", { name: "Add" }) as HTMLButtonElement;
  expect(add.disabled).toBe(true);

  fireEvent.click(screen.getByRole("button", { name: "Black" }));
  expect(add.disabled).toBe(false);
  fireEvent.click(add);

  await waitFor(() =>
    expect(addCartItem).toHaveBeenCalledWith({ product_id: 7, size: "M", color: "Black", quantity: 1 }),
  );
});

test("single-option product adds at once, toast offers View cart, Undo removes the line", async () => {
  vi.mocked(addCartItem).mockResolvedValueOnce(cartWith(1) as never);
  renderActions({ ...product, sizes: ["M"], colors: ["Black"] });

  fireEvent.click(screen.getByRole("button", { name: "Add to Bag" }));

  const toast = await screen.findByRole("status");
  expect(toast.textContent).toContain("Added");
  expect(screen.getByRole("link", { name: "View cart" }).getAttribute("href")).toBe("/cart");
  expect(addCartItem).toHaveBeenCalledWith({ product_id: 7, size: "M", color: "Black", quantity: 1 });

  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  await waitFor(() => expect(removeCartItem).toHaveBeenCalledWith(42));
  await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  expect(screen.getByRole("button", { name: "Add to Bag" })).toBeTruthy();
});

test("Undo only takes back one when the line already held the item", async () => {
  vi.mocked(addCartItem).mockResolvedValueOnce(cartWith(3) as never);
  renderActions({ ...product, sizes: ["M"], colors: ["Black"] });

  fireEvent.click(screen.getByRole("button", { name: "Add to Bag" }));
  fireEvent.click(await screen.findByRole("button", { name: "Undo" }));

  await waitFor(() => expect(updateCartItem).toHaveBeenCalledWith(42, 2));
  expect(removeCartItem).not.toHaveBeenCalled();
});

test("stock error shows inline on the product", async () => {
  vi.mocked(addCartItem).mockRejectedValueOnce({ response: { data: { detail: "Only 2 left in stock." } } });
  renderActions({ ...product, sizes: ["M"], colors: ["Black"] });

  fireEvent.click(screen.getByRole("button", { name: "Add to Bag" }));

  expect((await screen.findByRole("alert")).textContent).toBe("Only 2 left in stock.");
  expect(screen.queryByRole("status")).toBeNull();
});
