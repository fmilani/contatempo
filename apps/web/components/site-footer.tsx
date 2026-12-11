import { BuildDate } from "./build-date"

// At the very bottom of every page, below the first screen: the page above it fills at least the
// screen's height, so this is only seen by scrolling. The credit on the left, and on the right
// when this build's code was committed: around the tab bar where there's room, else above it.
function SiteFooter() {
  return (
    <footer className="site-footer">
      <p>
        Made with{" "}
        <span role="img" aria-label="love">
          ♥️
        </span>{" "}
        by{" "}
        <a href="https://www.felipem.co" target="_blank" rel="noopener">
          felipemco
        </a>
      </p>
      <BuildDate />
    </footer>
  )
}

export { SiteFooter }
