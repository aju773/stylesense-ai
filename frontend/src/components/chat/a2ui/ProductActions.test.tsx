import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { fetchWishlist, toggleWishlist } from "../../../api/wishlist";
import ProductActions from "./ProductActions";

vi.mock("../../../context/AuthContext", () => ({ useAuth: () => ({ isAuthenticated: true }) }));
vi.mock("../../../api/wishlist", () => ({
  fetchWishlist: vi.fn(async () => []),
  toggleWishlist: vi.fn(async () => ({ saved: true, product_id: 7, item: null })),
}));

afterEach(cleanup);

const product = {
  id: 7,
  name: "Linen Shirt",
  slug: "linen-shirt",
  brand: "Acme",
  price: "999.00",
  discount_price: null,
  image_url: null,
};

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
