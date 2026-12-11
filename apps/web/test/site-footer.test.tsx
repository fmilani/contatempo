import { render, screen } from "@testing-library/react"
import { expect, test } from "bun:test"
import { SiteFooter } from "@/components/site-footer"

test("the footer credits felipemco, linking to his site in a new tab", () => {
  render(<SiteFooter />)
  const footer = screen.getByRole("contentinfo")
  expect(footer.textContent).toStartWith("Made with ♥️ by felipemco")
  const link = screen.getByRole("link", { name: "felipemco" })
  expect(link.getAttribute("href")).toBe("https://www.felipem.co")
  expect(link.getAttribute("target")).toBe("_blank")
  expect(screen.getByRole("img", { name: "love" })).toBeTruthy()
})

test("the build line says when this build's code was committed, in the reader's zone", async () => {
  const { BuildDate } = await import("@/components/build-date")
  render(<BuildDate builtAt="2026-12-11T23:55:00Z" commit="a039716" />)
  const time = document.querySelector("time")!
  expect(time.getAttribute("dateTime")).toBe("2026-12-11T23:55:00Z")
  expect(time.getAttribute("title")).toBe("Commit a039716")
  const shown = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
    .format(new Date("2026-12-11T23:55:00Z"))
  expect(time.closest("p")!.textContent).toBe(`Build ${shown}`)
})
