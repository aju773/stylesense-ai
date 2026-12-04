import { useContext, useState, type FormEvent } from "react";
import { z } from "zod";
import { createComponentImplementation } from "@a2ui/react";
import { InteractiveContext } from "./interactiveContext";
import { useMe, useUpdateMe } from "../../../hooks/useMe";
import { GENDER_CHOICES, SIZE_CHOICES } from "../../../lib/preferences";

export const PreferenceFormApi = { name: "PreferenceForm", schema: z.object({}) };

const fieldClass =
  "w-full rounded-lg border border-[#E5E5E5] bg-white px-3 py-2 text-sm text-[#1A1A1A] focus:border-[#6366F1] focus:outline-none disabled:bg-[#F5F5F5]";

export const PreferenceForm = createComponentImplementation(PreferenceFormApi, ({ context }) => {
  const interactive = useContext(InteractiveContext);
  const { data: me } = useMe();
  const updateMe = useUpdateMe();
  const prefs = me?.style_preferences ?? {};
  const [size, setSize] = useState("");
  const [gender, setGender] = useState("");
  const [budgetMax, setBudgetMax] = useState("");
  const [sent, setSent] = useState(false);
  const disabled = !interactive || sent || updateMe.isPending;
  const chosenSize = size || prefs.size || "";
  const chosenGender = gender || prefs.gender || "";
  const chosenMax = budgetMax || (prefs.budget?.max != null ? String(prefs.budget.max) : "");

  async function submit(event: FormEvent) {
    event.preventDefault();
    const max = chosenMax ? Number(chosenMax) : undefined;
    try {
      await updateMe.mutateAsync({
        style_preferences: {
          ...prefs,
          ...(chosenSize && { size: chosenSize }),
          ...(chosenGender && { gender: chosenGender }),
          ...(max !== undefined && { budget: { ...prefs.budget, max } }),
        },
      });
    } catch {
      return;
    }
    setSent(true);
    const summary = [
      chosenSize && `My size is ${chosenSize}`,
      chosenGender && `I shop for ${chosenGender}`,
      max !== undefined && `budget up to ₹${max}`,
    ].filter(Boolean).join(", ");
    // Sent as a normal chat message so the stylist answers with the new info (D13, D18).
    await context.dispatchAction({ event: { name: "quickReply", context: { label: summary } } });
  }

  return (
    <form onSubmit={submit} className="ml-11 mt-4 max-w-sm space-y-3 rounded-2xl border border-[#E5E5E5] p-4">
      <label className="block text-xs text-[#555]">
        Size
        <select value={chosenSize} onChange={(e) => setSize(e.target.value)} disabled={disabled} className={fieldClass}>
          <option value="">Choose</option>
          {SIZE_CHOICES.map((choice) => <option key={choice}>{choice}</option>)}
        </select>
      </label>
      <label className="block text-xs text-[#555]">
        Shopping for
        <select value={chosenGender} onChange={(e) => setGender(e.target.value)} disabled={disabled} className={fieldClass}>
          <option value="">Choose</option>
          {GENDER_CHOICES.map((choice) => <option key={choice}>{choice}</option>)}
        </select>
      </label>
      <label className="block text-xs text-[#555]">
        Budget up to (₹)
        <input
          type="number"
          min={0}
          value={chosenMax}
          onChange={(e) => setBudgetMax(e.target.value)}
          disabled={disabled}
          className={fieldClass}
        />
      </label>
      {updateMe.isError && <p className="text-xs text-red-600">Could not save your preferences. Try again.</p>}
      <button
        type="submit"
        disabled={disabled || !(chosenSize || chosenGender || chosenMax)}
        className="rounded-full bg-[#1A1A1A] px-4 py-2 text-xs text-white disabled:cursor-not-allowed disabled:bg-[#CCC]"
      >
        Save preferences
      </button>
    </form>
  );
});
