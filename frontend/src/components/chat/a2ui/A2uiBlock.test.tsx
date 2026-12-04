import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import A2uiBlock from "./A2uiBlock";
import productCarousel from "./fixtures/productCarousel.json";
import outfitBoard from "./fixtures/outfitBoard.json";
import comparisonTable from "./fixtures/comparisonTable.json";
import ChatBubble from "../ChatBubble";

vi.mock("../../../context/AuthContext", () => ({ useAuth: () => ({ isAuthenticated: false }) }));

afterEach(cleanup);

test("renders a server-built ProductCarousel as product cards", async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <A2uiBlock messages={productCarousel} onAction={vi.fn()} />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  expect(await screen.findByText("2 picks for you")).toBeTruthy();
  expect(screen.getAllByText("Linen Shirt").length).toBeGreaterThan(0);
  expect(screen.getAllByText("Breathable for summer").length).toBeGreaterThan(0);
  expect(screen.getAllByRole("link", { name: /Basic Tee/ }).length).toBeGreaterThan(0);
});

test("renders a server-built OutfitBoard with its name, items and server total", async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <A2uiBlock messages={outfitBoard} onAction={vi.fn()} />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  expect(await screen.findByText("Weekend Brunch")).toBeTruthy();
  expect(screen.getAllByText("Linen Shirt").length).toBeGreaterThan(0);
  expect(screen.getAllByText("Suede Loafer").length).toBeGreaterThan(0);
  expect(screen.getByText("₹3,998")).toBeTruthy();
});

test("renders a server-built ComparisonTable with the best pick, DB cells and verdicts", async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <A2uiBlock messages={comparisonTable} onAction={vi.fn()} />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  const table = await screen.findByRole("table");
  const headers = within(table).getAllByRole("columnheader");
  expect(headers[1].textContent).toMatch(/Best pick/);
  expect(headers[1].textContent).toMatch(/Linen Shirt/);
  expect(headers[2].textContent).not.toMatch(/Best pick/);
  expect(within(table).getByText("Lighter for summer")).toBeTruthy();
  expect(within(table).getByText("Dressier but pricier")).toBeTruthy();
  expect(within(table).getByText("Stride")).toBeTruthy();
  expect(within(table).getByText("M, L")).toBeTruthy();
  expect(within(table).getByText("White")).toBeTruthy();
  expect(within(table).getAllByText("Out of stock").length).toBeGreaterThan(0);
});

test("gives every ComparisonTable product a heart, a product link and add to bag", async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <A2uiBlock messages={comparisonTable} onAction={vi.fn()} />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  const table = await screen.findByRole("table");
  expect(within(table).getByRole("link", { name: "View Linen Shirt" })).toBeTruthy();
  expect(within(table).getByRole("link", { name: "View Suede Loafer" })).toBeTruthy();
  expect(within(table).getAllByRole("button", { name: /save|wishlist/i })).toHaveLength(2);
  expect(within(table).getByRole("button", { name: "Add to Bag" })).toBeTruthy();
});

test("strips the compare marker line from the visible reply", () => {
  render(<ChatBubble role="assistant" content={"Two options.\n[[compare:7,9]]\nEnjoy!"} />);

  expect(screen.getByText(/Two options\./)).toBeTruthy();
  expect(screen.queryByText(/compare:/)).toBeNull();
});

test("strips the outfit marker line from the visible reply", () => {
  render(<ChatBubble role="assistant" content={"A clean look.\n[[outfit:7,9]] Weekend Brunch\nEnjoy!"} />);

  expect(screen.getByText("A clean look.")).toBeTruthy();
  expect(screen.queryByText(/outfit:/)).toBeNull();
  expect(screen.queryByText(/Weekend Brunch/)).toBeNull();
});
