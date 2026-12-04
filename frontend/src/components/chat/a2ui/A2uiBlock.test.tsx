import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import A2uiBlock from "./A2uiBlock";
import productCarousel from "./fixtures/productCarousel.json";

afterEach(cleanup);

test("renders a server-built ProductCarousel and reports product clicks", async () => {
  const onAction = vi.fn();
  render(<A2uiBlock messages={productCarousel} onAction={onAction} />);

  expect(await screen.findByText("Linen Shirt")).toBeTruthy();
  expect(screen.getByText("Breathable for summer")).toBeTruthy();
  expect(screen.getByText("Basic Tee")).toBeTruthy();
  expect(document.querySelector("[data-a2ui='product-carousel']")).not.toBeNull();

  fireEvent.click(screen.getByRole("button", { name: /Basic Tee/ }));

  await vi.waitFor(() => expect(onAction).toHaveBeenCalledTimes(1));
  expect(onAction.mock.calls[0][0]).toMatchObject({
    name: "selectProduct",
    surfaceId: "msg-1",
    context: { productId: 8 },
  });
});
