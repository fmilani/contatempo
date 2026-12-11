import { render, screen } from "@testing-library/react"
import { expect, test } from "bun:test"
import { SiteFooter } from "@/components/site-footer"

test("the footer credits felipemco, linking to his site in a new tab", () => {
  render(<SiteFooter />)
  const footer = screen.getByRole("contentinfo")
  expect(footer.textContent).toBe("Made with ♥️ by felipemco")
  const link = screen.getByRole("link", { name: "felipemco" })
  expect(link.getAttribute("href")).toBe("https://www.felipem.co")
  expect(link.getAttribute("target")).toBe("_blank")
  expect(screen.getByRole("img", { name: "love" })).toBeTruthy()
})
