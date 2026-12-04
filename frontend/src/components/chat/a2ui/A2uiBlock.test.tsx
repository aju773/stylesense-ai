import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import A2uiBlock from "./A2uiBlock";
import productCarousel from "./fixtures/productCarousel.json";
import outfitBoard from "./fixtures/outfitBoard.json";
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

test("strips the outfit marker line from the visible reply", () => {
  render(<ChatBubble role="assistant" content={"A clean look.\n[[outfit:7,9]] Weekend Brunch\nEnjoy!"} />);

  expect(screen.getByText("A clean look.")).toBeTruthy();
  expect(screen.queryByText(/outfit:/)).toBeNull();
  expect(screen.queryByText(/Weekend Brunch/)).toBeNull();
});
