import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import A2uiBlock from "./A2uiBlock";
import productCarousel from "./fixtures/productCarousel.json";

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
