"use client"

import {
  createSwipeActions,
  definePrimitive,
  live,
  type SwipeDraft,
  type SwipeOpen,
  type SwipeSide,
} from "@ui-sdk/core"
import { createParts } from "@ui-sdk/react/primitive"

type EntrySwipeOptions = { onDelete?: (id: string) => void }

// Pressing in these edits text or a time, where a sideways drag selects rather than swipes.
const EDITING = "input, [contenteditable], [role='spinbutton']"

// A list's rows swipe toward the start to show Delete; a swipe past half the row deletes at once.
// Only touch and pens swipe: a mouse drag selects text, and the trash shows on hover anyway.
const entrySwipe = definePrimitive({
  name: "entry-swipe",
  options: { onDelete: "callback" },
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- types context.options()
  state: (options: EntrySwipeOptions) => ({
    open: null as SwipeOpen | null,
    swiping: null as SwipeDraft | null,
  }),
  live: ["swiping"],
  api: (context) => ({
    swipe: createSwipeActions(context, {
      key: "open",
      draft: "swiping",
      fullSwipe: () => 0.5,
      onFullSwipe: (key, side) => {
        if (side !== "end") return false
        context.options().onDelete?.(key)
        return true
      },
    }),
  }),
  slots: (slot) => ({
    row: slot<{ value: string }>({
      props: { value: "string" },
      on: {
        pointerdown: (event, { el, api, key }) => {
          const pointer = event as PointerEvent
          if (pointer.pointerType === "mouse") return
          if ((pointer.target as Element | null)?.closest(EDITING)) return
          api.swipe.pointerdown(pointer, key, el!)
        },
      },
      bind: (el, { api, key }) => api.swipe.bindRow(el, key),
    }),
    content: slot<{ value: string }>({
      props: { value: "string" },
      live: live((state, { api, key }) => api.swipe.contentAttrs(state, key)),
    }),
    actions: slot<{ id: string; row: string; side: SwipeSide }>({
      props: { id: "string", row: "string", side: "string" },
      attrs: (state, { api, props }) => api.swipe.actionsAttrs(state, props.row, props.side),
      bind: (el, { api, props }) => api.swipe.bindActions(el, props.row, props.side),
    }),
  }),
  // A gesture: agents delete with the row's trash, which asks the person first.
  agent: { shown: () => false },
})

const {
  Root: EntrySwipe,
  Row: EntrySwipeRow,
  Content: EntrySwipeContent,
  Actions: EntrySwipeActions,
} = createParts(entrySwipe, { row: "li", content: "div", actions: "div" })

export { EntrySwipe, EntrySwipeActions, EntrySwipeContent, EntrySwipeRow }
