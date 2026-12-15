import { expect, test } from "bun:test"
import { joinLabelText, unlinkLabel } from "@/lib/description"

const label = (name: string) => ({ id: "T", name, color: "#000000" })
const joined = (name: string, text: string) => joinLabelText(text, label(name))?.replaceAll("#<label:T>", "<T>") ?? null

// The same rule as the server's label_text_pattern: any case, never the start of a longer word,
// and a name's other characters only as themselves.
test("a label's #name in text is found in any case, as a whole word, its symbols as themselves", () => {
  expect(joined("fix", "Fix #fix, #Fix. #fixed #fix_it #<label:abc>")).toBe("Fix <T>, <T>. #fixed #fix_it #<label:abc>")
  expect(joined("home page", "see #home page now #home pages")).toBe("see <T> now #home pages")
  expect(joined("c++", "#c++ and #c+ and #c++x")).toBe("<T> and #c+ and #c++x")
  expect(joined("ação", "#ação ok #açãox #AÇÃO")).toBe("<T> ok #açãox <T>")
  expect(joined("a.b", "#a.b #axb")).toBe("<T> #axb")
  expect(joined("fix", "nothing here")).toBeNull()
  expect(unlinkLabel("a #<label:T> b #<label:U>", label("fix"))).toBe("a #fix b #<label:U>")
})
