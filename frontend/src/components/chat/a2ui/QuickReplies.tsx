import { useContext } from "react";
import { z } from "zod";
import { createComponentImplementation } from "@a2ui/react";
import { CommonSchemas } from "@a2ui/web_core/v1_0";
import { InteractiveContext } from "./interactiveContext";

export const QuickRepliesApi = {
  name: "QuickReplies",
  schema: z.object({
    child: CommonSchemas.ComponentId.optional(),
    replies: z.array(z.object({ label: z.string(), onSelect: CommonSchemas.Action })),
  }),
};

export const QuickReplies = createComponentImplementation(QuickRepliesApi, ({ props, buildChild }) => {
  const interactive = useContext(InteractiveContext);
  return (
    <>
      {props.child && buildChild(props.child)}
      <div className="ml-11 mt-3 flex flex-wrap gap-2">
        {props.replies.map((reply) => (
          <button
            key={reply.label}
            type="button"
            disabled={!interactive}
            onClick={() => reply.onSelect()}
            className="rounded-full border border-[#6366F1]/40 px-3 py-1.5 text-xs text-[#6366F1] transition-colors hover:bg-[#6366F1]/10 disabled:cursor-not-allowed disabled:border-[#E5E5E5] disabled:text-[#AAA] disabled:hover:bg-transparent"
          >
            {reply.label}
          </button>
        ))}
      </div>
    </>
  );
});
