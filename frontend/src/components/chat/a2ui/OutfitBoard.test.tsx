import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { addCartItem } from "../../../api/cart";
import A2uiBlock from "./A2uiBlock";
import outfitBoard from "./fixtures/outfitBoard.json";

vi.mock("../../../context/AuthContext", () => ({ useAuth: () => ({ isAuthenticated: true }) }));
vi.mock("../../../api/wishlist", () => ({ fetchWishlist: vi.fn(async () => []), toggleWishlist: vi.fn() }));
vi.mock("../../../api/auth", () => ({
  getMe: vi.fn(async () => ({ id: 1, style_preferences: { size: "M" } })),
}));
vi.mock("../../../api/cart", () => ({
  fetchCart: vi.fn(async () => ({ items: [], totals: {} })),
  addCartItem: vi.fn(),
  removeCartItem: vi.fn(),
  updateCartItem: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function boardWith(products: Record<string, object>) {
  const messages = structuredClone(outfitBoard) as typeof outfitBoard;
  const data = messages[2].updateDataModel!.value as { products: Record<string, object> };
  for (const [id, patch] of Object.entries(products)) Object.assign(data.products[id], patch);
  return messages;
}

test("whole outfit needs each choice, keeps successes and lists failures", async () => {
  vi.mocked(addCartItem)
    .mockResolvedValueOnce({ items: [], totals: {} } as never)
    .mockRejectedValueOnce({ response: { data: { detail: "Only 2 left in stock." } } });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <A2uiBlock
          messages={boardWith({ "7": { colors: ["Black", "White"] }, "9": { stock: 5 } })}
          onAction={vi.fn()}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  const addAll = (await screen.findByRole("button", { name: "Add whole outfit" })) as HTMLButtonElement;
  expect(addAll.disabled).toBe(true);

  fireEvent.click(screen.getAllByRole("button", { name: "Add to Bag" })[0]);
  fireEvent.click(screen.getByRole("button", { name: "Black" }));
  await waitFor(() => expect(addAll.disabled).toBe(false));
  fireEvent.click(addAll);

  const toast = await screen.findByRole("status");
  expect(toast.textContent).toContain("Added 1 of 2");
  expect(addCartItem).toHaveBeenCalledWith({ product_id: 7, size: "M", color: "Black", quantity: 1 });
  expect(addCartItem).toHaveBeenCalledWith({ product_id: 9, size: "9", color: "", quantity: 1 });
  const failures = screen.getByRole("alert");
  expect(within(failures).getByText(/Suede Loafer/).textContent).toContain("Only 2 left in stock.");
  expect(within(failures).queryByText(/Linen Shirt/)).toBeNull();
});
