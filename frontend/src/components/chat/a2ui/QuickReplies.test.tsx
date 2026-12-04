import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import quickReplies from "./fixtures/quickReplies.json";
import ChatBubble from "../ChatBubble";

vi.mock("../../../context/AuthContext", () => ({ useAuth: () => ({ isAuthenticated: false }) }));

afterEach(cleanup);

function renderBubble(props: { interactive: boolean; onReply: (text: string) => void }) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <ChatBubble
          role="assistant"
          content={"Want more?\n[[reply:Show me shoes]]\n[[reply:Under 2000]]"}
          ui={quickReplies}
          {...props}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

test("clicking a chip sends its label as a user message, next to the big component", async () => {
  const onReply = vi.fn();
  renderBubble({ interactive: true, onReply });

  fireEvent.click(await screen.findByRole("button", { name: "Show me shoes" }));

  await waitFor(() => expect(onReply).toHaveBeenCalledWith("Show me shoes"));
  expect(screen.getAllByText("Linen Shirt").length).toBeGreaterThan(0);
  expect(screen.getByText("Want more?")).toBeTruthy();
  expect(screen.queryByText(/reply:/)).toBeNull();
});

test("chips on an older message are disabled", async () => {
  const onReply = vi.fn();
  renderBubble({ interactive: false, onReply });

  const chip = await screen.findByRole("button", { name: "Under 2000" });
  expect((chip as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(chip);
  expect(onReply).not.toHaveBeenCalled();
});
