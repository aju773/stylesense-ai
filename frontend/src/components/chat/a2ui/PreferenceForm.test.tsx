import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { updateMe } from "../../../api/auth";
import preferenceForm from "./fixtures/preferenceForm.json";
import ChatBubble from "../ChatBubble";

vi.mock("../../../context/AuthContext", () => ({ useAuth: () => ({ isAuthenticated: true }) }));
vi.mock("../../../api/auth", () => ({
  getMe: vi.fn(async () => ({ id: 1, style_preferences: { vibes: ["Minimalist"] } })),
  updateMe: vi.fn(async (payload) => ({ id: 1, ...payload })),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderBubble(props: { interactive: boolean; onReply: (text: string) => void }) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <ChatBubble role="assistant" content={"What size are you?\n[[ask:preferences]]"} ui={preferenceForm} {...props} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

test("submitting saves preferences to the profile, then sends a summary message", async () => {
  const onReply = vi.fn();
  renderBubble({ interactive: true, onReply });

  fireEvent.change(await screen.findByLabelText("Size"), { target: { value: "M" } });
  fireEvent.change(screen.getByLabelText("Shopping for"), { target: { value: "Women" } });
  fireEvent.change(screen.getByLabelText("Budget up to (₹)"), { target: { value: "2000" } });
  fireEvent.click(screen.getByRole("button", { name: "Save preferences" }));

  await waitFor(() => expect(onReply).toHaveBeenCalledWith("My size is M, I shop for Women, budget up to ₹2000"));
  expect(updateMe).toHaveBeenCalledWith({
    style_preferences: { vibes: ["Minimalist"], size: "M", gender: "Women", budget: { max: 2000 } },
  });
  expect(screen.queryByText(/ask:/)).toBeNull();
});

test("the form on an older message is disabled", async () => {
  renderBubble({ interactive: false, onReply: vi.fn() });

  const button = await screen.findByRole("button", { name: "Save preferences" });
  expect((button as HTMLButtonElement).disabled).toBe(true);
});
